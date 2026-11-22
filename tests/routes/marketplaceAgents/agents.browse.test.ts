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

import { createApp, sampleMarketplaceAgent } from './marketplaceAgents.fixtures';

describe('Marketplace Agents Browse Routes', () => {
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

  describe('GET /marketplace/agents', () => {
    it('returns published marketplace agents with tool counts', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [sampleMarketplaceAgent] });

      const res = await app.request('/marketplace/agents');
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.agents).toHaveLength(1);
      expect(data.agents[0].id).toBe(sampleMarketplaceAgent.id);
      expect(data.agents[0].slug).toBe('alice/research-assistant');
      expect(data.agents[0].tool_count).toBe(2);
      expect(data.agents[0].mcp_tool_count).toBe(1);
      expect(data.agents[0].client_tool_count).toBe(1);
      expect(data.agents[0].author.handle).toBe('alice');
      expect(data.pagination.has_more).toBe(false);
    });

    it('filters by search term, category, and tag', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request(
        '/marketplace/agents?q=research&category=Research+%26+Math&tag=citations&sort=recent&limit=10',
      );
      expect(res.status).toBe(200);

      const queryCall = dbMocks.query.mock.calls[0];
      const sql = queryCall[0] as string;
      const params = queryCall[1] as any[];

      expect(sql).toContain('plainto_tsquery');
      expect(sql).toContain('ma.category =');
      expect(sql).toContain('= ANY(ma.tags)');
      expect(sql).toContain('ORDER BY ma.published_at DESC');
      expect(params).toContain('research');
      expect(params).toContain('Research & Math');
      expect(params).toContain('citations');
    });
  });

  describe('GET /marketplace/agents/:idOrSlug', () => {
    it('returns full agent detail with tool dependencies', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [
            {
              ...sampleMarketplaceAgent,
              system_prompt: 'You are an academic researcher.',
              status: 'published',
              owner_id: 'user-alice-uuid',
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              tool_id: 'tool-client-1',
              tool_name: 'Calculator',
              type: 'client',
              connector_type: null,
              mcp_hosting_status: null,
              required_version: null,
            },
            {
              tool_id: 'tool-mcp-1',
              tool_name: 'GitHub MCP',
              type: 'mcp',
              connector_type: 'github',
              mcp_hosting_status: 'approved',
              required_version: 2,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [{ tool_id: 'tool-client-1' }],
        });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}`, {
        headers: { Authorization: 'Bearer valid.user.token' },
      });

      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.agent.id).toBe(sampleMarketplaceAgent.id);
      expect(data.agent.system_prompt).toBe('You are an academic researcher.');
      expect(data.agent.tool_dependencies).toHaveLength(2);
      expect(data.agent.tool_dependencies[0].is_installed).toBe(true);
      expect(data.agent.tool_dependencies[1].is_installed).toBe(false);
      expect(data.agent.tool_dependencies[1].requires_connector).toBe(true);
    });

    it('resolves by slug', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ ...sampleMarketplaceAgent, system_prompt: 'Test', status: 'published', owner_id: 'alice' }],
        })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/marketplace/agents/alice/research-assistant');
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.agent.slug).toBe('alice/research-assistant');
    });

    it('returns 404 when agent not found', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/marketplace/agents/00000000-0000-0000-0000-000000000000');
      expect(res.status).toBe(404);
    });
  });

  describe('GET /marketplace/agents/:id/versions', () => {
    it('returns version history for published agent', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [{ id: sampleMarketplaceAgent.id, status: 'published', owner_id: 'alice' }],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'ver-2',
              version_number: 2,
              changelog: 'Added GitHub MCP tool',
              tool_snapshot: [{ tool_id: 't-1', name: 'calc', type: 'client' }],
              published_at: '2026-11-15T00:00:00Z',
            },
            {
              id: 'ver-1',
              version_number: 1,
              changelog: 'Initial release',
              tool_snapshot: [],
              published_at: '2026-11-01T00:00:00Z',
            },
          ],
        });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/versions`);
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.versions).toHaveLength(2);
      expect(data.versions[0].version_number).toBe(2);
      expect(data.versions[0].changelog).toBe('Added GitHub MCP tool');
    });

    it('returns 404 for draft agent if caller is not the owner', async () => {
      dbMocks.query.mockResolvedValueOnce({
        rows: [{ id: sampleMarketplaceAgent.id, status: 'draft', owner_id: 'other-user' }],
      });

      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/versions`);
      expect(res.status).toBe(404);
    });
  });
});
