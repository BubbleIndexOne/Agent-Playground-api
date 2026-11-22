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

import { createApp, authHeaders, sampleMarketplaceAgent } from './marketplaceAgents.fixtures';

describe('POST /marketplace/agents/:id/install', () => {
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

  it('requires authentication', async () => {
    const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/install`, {
      method: 'POST',
    });
    expect(res.status).toBe(401);
  });

  it('atomically imports agent: installs client tools, flags MCP connectors, increments counters', async () => {
    dbMocks.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: sampleMarketplaceAgent.id,
            name: 'Research Assistant',
            slug: 'alice/research-assistant',
            role: 'Academic research specialist',
            description: 'Helps perform literature reviews',
            avatar_json: { sides: 0, color: '#3b82f6' },
            category: 'Research & Math',
            tags: ['research'],
            system_prompt: 'Research prompt',
            recommended_provider: 'google',
            recommended_model_id: 'gemini-2.5-flash',
            status: 'published',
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
            current_version_id: 'ver-client-1',
            mcp_hosting_status: null,
            required_version: null,
          },
          {
            tool_id: 'tool-mcp-1',
            tool_name: 'GitHub MCP',
            type: 'mcp',
            connector_type: 'github',
            current_version_id: 'ver-mcp-1',
            mcp_hosting_status: 'approved',
            required_version: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ tool_id: 'tool-client-1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'new-agent-uuid-999',
            owner_id: 'user-caller-uuid',
            name: 'Research Assistant',
            description: 'Helps perform literature reviews',
            system_prompt: 'Research prompt',
            model_provider: 'google',
            model_id: 'gemini-2.5-flash',
            model_params: {},
            avatar_json: { sides: 0, color: '#3b82f6' },
            created_at: '2026-11-21T10:00:00Z',
            updated_at: '2026-11-21T10:00:00Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/install`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(201);
    const data = await res.json();

    expect(data.success).toBe(true);
    expect(data.agent.id).toBe('new-agent-uuid-999');
    expect(data.agent.marketplace_agent_id).toBe(sampleMarketplaceAgent.id);
    expect(data.auto_installed_tools).toEqual([
      { tool_id: 'tool-client-1', tool_name: 'Calculator' },
    ]);
    expect(data.already_owned_tools).toEqual([]);
    expect(data.needs_connector_setup).toHaveLength(1);
    expect(data.needs_connector_setup[0].connector_type).toBe('github');
    expect(data.warning).toContain('1 MCP tool(s) require connector credentials');
  });

  it('returns 404 if marketplace agent is not published', async () => {
    dbMocks.query.mockResolvedValueOnce({ rows: [] });

    const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/install`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(404);
  });
});
