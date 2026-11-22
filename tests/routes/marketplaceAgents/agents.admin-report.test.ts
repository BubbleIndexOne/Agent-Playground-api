import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
  withTransaction: vi.fn((cb: (client: { query: typeof dbMocks.query }) => Promise<unknown>) =>
    cb({ query: dbMocks.query }),
  ),
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import {
  createApp,
  authHeaders,
  adminHeaders,
  sampleMarketplaceAgent,
} from './marketplaceAgents.fixtures';

describe('Marketplace Agents Admin Status and Moderation Reports', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    jwtMocks.verifyAccessToken.mockResolvedValue({
      sub: 'user-caller-uuid',
      email: 'caller@example.com',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('PATCH /marketplace/agents/:id/status', () => {
    it('rejects without admin key (401)', async () => {
      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'published' }),
      });
      expect(res.status).toBe(401);
    });

    it('rejects with incorrect admin key (401)', async () => {
      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/status`, {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer wrong-key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'published' }),
      });
      expect(res.status).toBe(401);
    });

    it('promotes pending_review to published with valid admin key', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [
            {
              id: sampleMarketplaceAgent.id,
              slug: 'alice/research-assistant',
              status: 'pending_review',
              is_verified: false,
              published_at: null,
              install_count: 0,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: sampleMarketplaceAgent.id,
              slug: 'alice/research-assistant',
              status: 'published',
              is_verified: true,
              published_at: '2026-11-21T12:00:00Z',
              install_count: 0,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/status`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'published',
          is_verified: true,
          changelog: 'Official release',
        }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.marketplace_agent.status).toBe('published');
      expect(data.marketplace_agent.is_verified).toBe(true);
      expect(data.marketplace_agent.published_at).toBeDefined();
    });

    it('soft-archives a published marketplace agent', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [
            {
              id: sampleMarketplaceAgent.id,
              slug: 'alice/research-assistant',
              status: 'published',
              is_verified: true,
              published_at: '2026-11-01T00:00:00Z',
              install_count: 42,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: sampleMarketplaceAgent.id,
              slug: 'alice/research-assistant',
              status: 'archived',
              is_verified: true,
              published_at: '2026-11-01T00:00:00Z',
              install_count: 42,
            },
          ],
        });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/status`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'archived' }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.marketplace_agent.status).toBe('archived');
    });
  });

  describe('POST /marketplace/agents/:id/report', () => {
    it('requires authentication', async () => {
      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'spam' }),
      });
      expect(res.status).toBe(401);
    });

    it('files moderation report successfully', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: sampleMarketplaceAgent.id, status: 'published' }],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ count: 1 }] });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/report`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ reason: 'broken', details: 'Returns invalid output format' }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.reported).toBe(true);
      expect(data.status).toBe('received');
    });

    it('returns 409 when user already has a pending report for this agent', async () => {
      const dupError = Object.assign(
        new Error('duplicate key value violates unique constraint idx_marketplace_agent_reports_unique_pending'),
        { code: '23505' },
      );
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: sampleMarketplaceAgent.id, status: 'published' }],
        })
        .mockRejectedValueOnce(dupError);

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/report`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ reason: 'spam' }),
      });

      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.message).toContain('already have an open report pending review');
    });

    it('auto-archives agent when pending reports reach the threshold', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: sampleMarketplaceAgent.id, status: 'published' }],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ count: 5 }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/report`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ reason: 'malicious', details: 'Prompt injection detected' }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.status).toBe('under_review');
      expect(data.message).toContain('placed under administrative review');
    });
  });
});
