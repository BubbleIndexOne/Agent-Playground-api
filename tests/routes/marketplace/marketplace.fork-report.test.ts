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

import { createApp, authHeaders } from './marketplace.fixtures';

describe('Marketplace Forking and Moderation Routes', () => {
  const app = createApp();
  const openSourceToolId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
  const protectedToolId = 'b2c3d4e5-f6a7-8901-bcde-f12345678901';
  const reportedToolId = 'c3d4e5f6-a7b8-9012-cdef-123456789012';

  beforeEach(() => {
    vi.clearAllMocks();
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-visitor-1', email: 'visitor@example.com' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /marketplace/tools/:id/fork', () => {
    it('successfully forks an open-source tool into caller workspace', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [
            {
              id: openSourceToolId,
              name: 'Open Scraper',
              description: 'Open source web tool',
              type: 'client',
              current_version_id: 'ver-1',
              allow_client_execution: true,
              is_mcp_hosted: false,
              is_archived: false,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              code: 'export default async function run() { return { ok: true }; }',
              schema_json: { type: 'object' },
              capabilities_json: ['network:http_get'],
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'forked-tool-uuid',
              name: 'Fork of Open Scraper',
              description: 'Open source web tool',
              type: 'client',
              status: 'draft',
              is_public: false,
              visibility: 'private',
              allow_client_execution: true,
              created_at: '2026-11-01T00:00:00Z',
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'forked-version-uuid', version_number: 1 }],
        });

      const res = await app.request(`/marketplace/tools/${openSourceToolId}/fork`, {
        method: 'POST',
        headers: authHeaders,
      });

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.message).toContain('successfully forked');
      expect(data.tool.name).toBe('Fork of Open Scraper');
      expect(data.tool.status).toBe('draft');
      expect(data.tool.visibility).toBe('private');
    });

    it('rejects forking of protected server/MCP hosted tools with 403 Forbidden', async () => {
      dbMocks.query.mockResolvedValueOnce({
        rows: [
          {
            id: protectedToolId,
            name: 'Protected MCP Tool',
            description: 'Proprietary tool',
            type: 'client',
            current_version_id: 'ver-2',
            allow_client_execution: false,
            is_mcp_hosted: true,
            is_archived: false,
          },
        ],
      });

      const res = await app.request(`/marketplace/tools/${protectedToolId}/fork`, {
        method: 'POST',
        headers: authHeaders,
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.message).toContain('Protected server tools cannot be forked');
    });
  });

  describe('POST /marketplace/tools/:id/report (Moderation & Auto-Hold)', () => {
    it('accepts valid report and returns received status when below threshold', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: reportedToolId, name: 'Reported Tool', visibility: 'public', is_public: true, is_archived: false }],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ count: 1 }] });

      const res = await app.request(`/marketplace/tools/${reportedToolId}/report`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'spam', details: 'Unsolicited links in tool response' }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.reported).toBe(true);
      expect(data.status).toBe('received');
      expect(data.message).toContain('keeping the marketplace safe');
    });

    it('deduplicates open reports from the same user with 409 Conflict', async () => {
      const uniqueConstraintError: any = new Error('duplicate key value violates unique constraint "idx_tool_reports_user_open"');
      uniqueConstraintError.code = '23505';

      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: reportedToolId, name: 'Reported Tool', visibility: 'public', is_public: true, is_archived: false }],
        })
        .mockRejectedValueOnce(uniqueConstraintError);

      const res = await app.request(`/marketplace/tools/${reportedToolId}/report`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'malicious', details: 'Malicious code detected' }),
      });

      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.message).toContain('already have an open report pending review');
    });

    it('triggers auto-hold (flips visibility to unlisted) when open reports reach threshold', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: reportedToolId, name: 'Reported Tool', visibility: 'public', is_public: true, is_archived: false }],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ count: 5 }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request(`/marketplace/tools/${reportedToolId}/report`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'malicious', details: 'Exploitative payload' }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.status).toBe('under_review');
      expect(data.message).toContain('administrative review hold');

      const updateCall = dbMocks.query.mock.calls[3];
      expect(updateCall[0]).toContain("SET visibility = 'unlisted'");
      expect(updateCall[0]).toContain('is_public = false');
    });

    it('enforces stricter auto-hold threshold (3) in production environment', async () => {
      const prodApp = createApp({ ENVIRONMENT: 'production' });

      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: reportedToolId, name: 'Reported Tool', visibility: 'public', is_public: true, is_archived: false }],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ count: 3 }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await prodApp.request(`/marketplace/tools/${reportedToolId}/report`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'broken', details: 'Endpoints throwing 500' }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe('under_review');
      expect(data.message).toContain('administrative review hold');
    });
  });
});
