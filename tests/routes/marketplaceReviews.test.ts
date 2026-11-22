import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';

// ─── Database Mock ─────────────────────────────────────────────────────────────

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../src/services/database', () => ({
  query: dbMocks.query,
  withTransaction: vi.fn((cb: (client: { query: typeof dbMocks.query }) => Promise<unknown>) =>
    cb({ query: dbMocks.query }),
  ),
}));

// ─── JWT Mock ──────────────────────────────────────────────────────────────────

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import { marketplaceReviewsRouter } from '../../src/routes/marketplaceReviews';

function createApp() {
  const app = new Hono();
  app.route('/marketplace', marketplaceReviewsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  return app;
}

describe('Marketplace Reviews Router (/marketplace/:targetType/:id/reviews)', () => {
  const mockUser = { id: '11111111-1111-1111-1111-111111111111', email: 'reviewer@example.com' };
  const mockToolId = '22222222-2222-2222-2222-222222222222';
  const mockAgentId = '33333333-3333-3333-3333-333333333333';

  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    jwtMocks.verifyAccessToken.mockReset();
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── 1. GET /marketplace/:targetType/:id/reviews ─────────────────────────────

  describe('GET /marketplace/:targetType/:id/reviews', () => {
    it('returns 400 if target type is invalid', async () => {
      const app = createApp();
      const res = await app.request(`/marketplace/invalid_type/${mockToolId}/reviews`);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.message).toContain("Invalid review target type 'invalid_type'");
    });

    it('returns 404 if tool target is not found', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] }); // tool lookup
      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.message).toContain('Tool not found');
    });

    it('returns 404 if agent target is not found', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] }); // agent lookup
      const app = createApp();
      const res = await app.request(`/marketplace/agents/${mockAgentId}/reviews`);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.message).toContain('Marketplace agent not found');
    });

    it('returns reviews, rating summary, and distribution for a valid tool', async () => {
      // 1. Tool lookup
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: mockToolId, name: 'Web Scraper', rating_avg: '4.50', rating_count: 2 }],
      });
      // 2. Rating distribution
      dbMocks.query.mockResolvedValueOnce({
        rows: [
          { rating: 5, count: '1' },
          { rating: 4, count: '1' },
        ],
      });
      // 3. Reviews list
      dbMocks.query.mockResolvedValueOnce({
        rows: [
          {
            id: 'rev-1',
            user_id: 'u-1',
            rating: 5,
            title: 'Great tool!',
            comment: 'Works flawlessly.',
            is_verified_installer: true,
            created_at: '2026-11-20T10:00:00Z',
            updated_at: '2026-11-20T10:00:00Z',
            author_id: 'u-1',
            author_handle: 'alice',
            author_display_name: 'Alice W.',
          },
        ],
      });

      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews?sort=recent&limit=10`);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.rating_summary.rating_avg).toBe(4.5);
      expect(json.rating_summary.rating_count).toBe(2);
      expect(json.rating_summary.distribution).toEqual({
        '1': 0,
        '2': 0,
        '3': 0,
        '4': 1,
        '5': 1,
      });
      expect(json.reviews).toHaveLength(1);
      expect(json.reviews[0].title).toBe('Great tool!');
      expect(json.reviews[0].author.handle).toBe('alice');
      expect(json.pagination.has_more).toBe(false);
    });

    it('supports sorting by highest rating and cursor pagination', async () => {
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: mockAgentId, name: 'Research Pro', rating_avg: '4.80', rating_count: 5 }],
      });
      dbMocks.query.mockResolvedValueOnce({ rows: [] });
      dbMocks.query.mockResolvedValueOnce({
        rows: [
          {
            id: 'rev-2',
            user_id: 'u-2',
            rating: 5,
            title: 'Top notch',
            comment: 'Saved me hours',
            is_verified_installer: true,
            created_at: '2026-11-21T10:00:00Z',
            updated_at: '2026-11-21T10:00:00Z',
            author_id: 'u-2',
            author_handle: 'bob',
            author_display_name: 'Bob K.',
          },
          {
            id: 'rev-3',
            user_id: 'u-3',
            rating: 5,
            title: 'Incredible',
            comment: 'Very smart agent',
            is_verified_installer: true,
            created_at: '2026-11-20T09:00:00Z',
            updated_at: '2026-11-20T09:00:00Z',
            author_id: 'u-3',
            author_handle: 'carol',
            author_display_name: 'Carol S.',
          },
        ],
      });

      const cursor = Buffer.from(JSON.stringify({ rating: 5, id: 'rev-1' })).toString('base64');
      const app = createApp();
      const res = await app.request(`/marketplace/agents/${mockAgentId}/reviews?sort=highest&limit=1&cursor=${cursor}`);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.reviews).toHaveLength(1);
      expect(json.pagination.has_more).toBe(true);
      expect(json.pagination.next_cursor).toBeTruthy();
    });
  });

  // ─── 2. POST /marketplace/:targetType/:id/reviews ────────────────────────────

  describe('POST /marketplace/:targetType/:id/reviews', () => {
    it('returns 401 if caller is not authenticated', async () => {
      jwtMocks.verifyAccessToken.mockRejectedValueOnce(new Error('Invalid token'));
      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer bad-token' },
        body: JSON.stringify({ rating: 5 }),
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 if rating is invalid (out of 1-5 range)', async () => {
      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-token' },
        body: JSON.stringify({ rating: 6 }),
      });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.message).toContain('rating must be at most 5');
    });

    it('returns 403 Forbidden if user has NOT installed the tool', async () => {
      // Install check returns empty
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-token' },
        body: JSON.stringify({ rating: 5, comment: 'Nice!' }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.message).toContain('You must install this tool before you can leave a review.');
    });

    it('returns 403 Forbidden if user has NOT imported the agent', async () => {
      // Agent workspace check returns empty
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const app = createApp();
      const res = await app.request(`/marketplace/agents/${mockAgentId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-token' },
        body: JSON.stringify({ rating: 4, comment: 'Works well' }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.message).toContain('You must add this agent to your workspace before you can leave a review.');
    });

    it('submits a review for an installed tool successfully (201)', async () => {
      // 1. Install check succeeds
      dbMocks.query.mockResolvedValueOnce({ rows: [{ 1: 1 }] });
      // 2. Insert/upsert review
      dbMocks.query.mockResolvedValueOnce({
        rows: [
          {
            id: 'rev-new',
            user_id: mockUser.id,
            target_type: 'tool',
            target_id: mockToolId,
            rating: 5,
            title: 'Fantastic Utility',
            comment: 'Automates my work seamlessly.',
            is_verified_installer: true,
            created_at: '2026-11-22T12:00:00Z',
            updated_at: '2026-11-22T12:00:00Z',
          },
        ],
      });
      // 3. Profile query
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: mockUser.id, handle: 'tester', display_name: 'Tester' }],
      });

      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-token' },
        body: JSON.stringify({
          rating: 5,
          title: 'Fantastic Utility',
          comment: 'Automates my work seamlessly.',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.review.rating).toBe(5);
      expect(json.review.is_verified_installer).toBe(true);
      expect(json.review.author.handle).toBe('tester');
    });

    it('submits a review for an imported agent successfully (201)', async () => {
      // 1. Agent import check succeeds
      dbMocks.query.mockResolvedValueOnce({ rows: [{ 1: 1 }] });
      // 2. Insert/upsert review
      dbMocks.query.mockResolvedValueOnce({
        rows: [
          {
            id: 'rev-agent-1',
            user_id: mockUser.id,
            target_type: 'agent',
            target_id: mockAgentId,
            rating: 4,
            title: 'Good Agent',
            comment: 'Very helpful assistant.',
            is_verified_installer: true,
            created_at: '2026-11-22T12:00:00Z',
            updated_at: '2026-11-22T12:00:00Z',
          },
        ],
      });
      // 3. Profile query
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: mockUser.id, handle: 'tester', display_name: 'Tester' }],
      });

      const app = createApp();
      const res = await app.request(`/marketplace/agents/${mockAgentId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-token' },
        body: JSON.stringify({
          rating: 4,
          title: 'Good Agent',
          comment: 'Very helpful assistant.',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.review.rating).toBe(4);
      expect(json.review.is_verified_installer).toBe(true);
    });
  });

  // ─── 3. DELETE /marketplace/:targetType/:id/reviews/mine ─────────────────────

  describe('DELETE /marketplace/:targetType/:id/reviews/mine', () => {
    it('returns 401 if caller is not authenticated', async () => {
      jwtMocks.verifyAccessToken.mockRejectedValueOnce(new Error('Unauthorized'));
      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews/mine`, {
        method: 'DELETE',
      });
      expect(res.status).toBe(401);
    });

    it('returns 404 if user has no review to delete', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });
      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews/mine`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-token' },
      });
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.message).toContain('Review not found');
    });

    it('returns 200 on successful review deletion', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [{ id: 'rev-to-delete' }] });
      const app = createApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews/mine`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-token' },
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.message).toContain('Review deleted successfully');
    });
  });
});
