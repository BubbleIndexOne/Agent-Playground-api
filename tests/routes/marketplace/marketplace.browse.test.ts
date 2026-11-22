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

import { createApp } from './marketplace.fixtures';

describe('Marketplace Discovery and Detail Routes', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-visitor-1', email: 'visitor@example.com' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('GET /marketplace/tools', () => {
    it('returns public registered tools with safe metadata and pagination', async () => {
      const mockTools = [
        {
          id: 'tool-uuid-1',
          owner_id: 'owner-uuid-1',
          name: 'Web Scraper',
          description: 'Extracts data cleanly',
          type: 'client',
          connector_type: null,
          visibility: 'public',
          slug: 'alice/web-scraper',
          tags: ['scraping', 'web'],
          install_count: 42,
          allow_client_execution: true,
          is_mcp_hosted: false,
          mcp_hosting_status: 'none',
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-10-05T00:00:00Z',
          author_handle: 'alice',
          author_name: 'Alice Developer',
          current_version_number: 1,
          capabilities_json: ['network:http_get'],
          test_results_json: { passed: true },
        },
      ];

      dbMocks.query.mockResolvedValueOnce({ rows: mockTools });

      const res = await app.request('/marketplace/tools');
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.tools).toHaveLength(1);
      expect(data.tools[0].name).toBe('Web Scraper');
      expect(data.tools[0].slug).toBe('alice/web-scraper');
      expect(data.tools[0].install_count).toBe(42);
      expect(data.tools[0].code).toBeUndefined();
      expect(data.pagination.has_more).toBe(false);
    });

    it('filters by search term, connector, and tags', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/marketplace/tools?q=scraper&connector=slack&tag=search&sort=recent');
      expect(res.status).toBe(200);

      const queryCall = dbMocks.query.mock.calls[0];
      const sql = queryCall[0] as string;
      const params = queryCall[1] as any[];

      expect(sql).toContain('to_tsvector');
      expect(sql).toContain('t.connector_type =');
      expect(sql).toContain('= ANY(t.tags)');
      expect(sql).toContain('ORDER BY t.created_at DESC');
      expect(params).toContain('slack');
      expect(params).toContain('search');
    });

    it('returns cursor for pagination when results exceed limit', async () => {
      const items = [
        { id: 'tool-1', name: 'Tool 1', visibility: 'public', tags: [], allow_client_execution: true },
        { id: 'tool-2', name: 'Tool 2', visibility: 'public', tags: [], allow_client_execution: true },
        { id: 'tool-3', name: 'Tool 3', visibility: 'public', tags: [], allow_client_execution: true },
      ];

      dbMocks.query.mockResolvedValueOnce({ rows: items });

      const res = await app.request('/marketplace/tools?limit=2');
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.tools).toHaveLength(2);
      expect(data.pagination.has_more).toBe(true);
      expect(data.pagination.next_cursor).toBeDefined();

      const decodedOffset = Buffer.from(data.pagination.next_cursor, 'base64').toString('utf8');
      expect(decodedOffset).toBe('2');
    });
  });

  describe('GET /marketplace/tools/:idOrSlug', () => {
    const toolRow = {
      id: 'tool-uuid-1',
      owner_id: 'author-uuid-1',
      name: 'Web Scraper',
      description: 'Clean scraper',
      type: 'client',
      connector_type: null,
      visibility: 'public',
      slug: 'alice/web-scraper',
      tags: ['web'],
      install_count: 10,
      allow_client_execution: true,
      is_mcp_hosted: false,
      mcp_hosting_status: 'none',
      is_archived: false,
      status: 'registered',
      current_version_id: 'version-1',
      created_at: '2026-10-01T00:00:00Z',
      updated_at: '2026-10-05T00:00:00Z',
      author_handle: 'alice',
      author_name: 'Alice Developer',
      current_version_number: 1,
      schema_json: { type: 'object' },
      capabilities_json: ['network:http_get'],
      code_hash: 'hash-abc',
      test_results_json: { passed: true },
    };

    it('returns detailed metadata by slug without code', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [toolRow] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'version-1',
              version_number: 1,
              schema_json: { type: 'object' },
              capabilities_json: ['network:http_get'],
              code_hash: 'hash-abc',
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
        });

      const res = await app.request('/marketplace/tools/alice/web-scraper');
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.tool.id).toBe('tool-uuid-1');
      expect(data.tool.author.handle).toBe('alice');
      expect(data.tool.current_version.code_hash).toBe('hash-abc');
      expect(data.tool.current_version.code).toBeUndefined();
      expect(data.tool.versions[0].code).toBeUndefined();
    });

    it('returns 404 for unknown tools', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/marketplace/tools/non-existent-tool');
      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.message).toContain('not found');
    });
  });
});
