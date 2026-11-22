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

describe('Marketplace Reviews Browse (/marketplace/:targetType/:id/reviews)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    jwtMocks.verifyAccessToken.mockReset();
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 400 if target type is invalid', async () => {
    const app = createReviewsApp();
    const res = await app.request(`/marketplace/invalid_type/${mockToolId}/reviews`);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toContain("Invalid review target type 'invalid_type'");
  });

  it('returns 404 if tool target is not found', async () => {
    dbMocks.query.mockResolvedValueOnce({ rows: [] });
    const app = createReviewsApp();
    const res = await app.request(`/marketplace/tools/${mockToolId}/reviews`);
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toContain('Tool not found');
  });

  it('returns 404 if agent target is not found', async () => {
    dbMocks.query.mockResolvedValueOnce({ rows: [] });
    const app = createReviewsApp();
    const res = await app.request(`/marketplace/agents/${mockAgentId}/reviews`);
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toContain('Marketplace agent not found');
  });

  it('returns reviews, rating summary, and distribution for a valid tool', async () => {
    dbMocks.query.mockResolvedValueOnce({
      rows: [{ id: mockToolId, name: 'Web Scraper', rating_avg: '4.50', rating_count: 2 }],
    });
    dbMocks.query.mockResolvedValueOnce({
      rows: [
        { rating: 5, count: '1' },
        { rating: 4, count: '1' },
      ],
    });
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

    const app = createReviewsApp();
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
    const app = createReviewsApp();
    const res = await app.request(`/marketplace/agents/${mockAgentId}/reviews?sort=highest&limit=1&cursor=${cursor}`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.reviews).toHaveLength(1);
    expect(json.pagination.has_more).toBe(true);
    expect(json.pagination.next_cursor).toBeTruthy();
  });
});
