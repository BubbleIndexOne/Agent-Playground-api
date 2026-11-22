import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
  withTransaction: vi.fn((cb: any) => cb({ query: dbMocks.query })),
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import {
  createReviewsApp,
  mockUser,
  mockToolId,
  mockAgentId,
} from './marketplaceReviews.fixtures';

describe('Marketplace Reviews Submit & Delete (/marketplace/:targetType/:id/reviews)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    jwtMocks.verifyAccessToken.mockReset();
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /marketplace/:targetType/:id/reviews', () => {
    it('returns 401 if caller is not authenticated', async () => {
      jwtMocks.verifyAccessToken.mockRejectedValueOnce(new Error('Invalid token'));
      const app = createReviewsApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer bad-token' },
        body: JSON.stringify({ rating: 5 }),
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 if rating is invalid (out of 1-5 range)', async () => {
      const app = createReviewsApp();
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
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const app = createReviewsApp();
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
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const app = createReviewsApp();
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
      dbMocks.query.mockResolvedValueOnce({ rows: [{ 1: 1 }] });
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
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: mockUser.id, handle: 'tester', display_name: 'Tester' }],
      });

      const app = createReviewsApp();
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
      dbMocks.query.mockResolvedValueOnce({ rows: [{ 1: 1 }] });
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
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: mockUser.id, handle: 'tester', display_name: 'Tester' }],
      });

      const app = createReviewsApp();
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

  describe('DELETE /marketplace/:targetType/:id/reviews/mine', () => {
    it('returns 401 if caller is not authenticated', async () => {
      jwtMocks.verifyAccessToken.mockRejectedValueOnce(new Error('Unauthorized'));
      const app = createReviewsApp();
      const res = await app.request(`/marketplace/tools/${mockToolId}/reviews/mine`, {
        method: 'DELETE',
      });
      expect(res.status).toBe(401);
    });

    it('returns 404 if user has no review to delete', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });
      const app = createReviewsApp();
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
      const app = createReviewsApp();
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
