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

import { createApp, authHeaders } from './marketplaceAgents.fixtures';

describe('POST /marketplace/agents/publish', () => {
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
    const res = await app.request('/marketplace/agents/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_agent_id: 'e4b2d184-722a-4632-a5e2-040212a42167',
        role: 'Researcher',
      }),
    });
    expect(res.status).toBe(401);
  });

  it('successfully submits valid personal agent for marketplace review', async () => {
    dbMocks.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'source-agent-1',
            name: 'My Quant Agent',
            description: 'Custom quant tool',
            system_prompt: 'System prompt',
            avatar_json: { sides: 0, color: '#00a590' },
            model_provider: 'google',
            model_id: 'gemini-2.5-flash',
            owner_id: 'user-caller-uuid',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            tool_id: 'tool-calc-1',
            tool_name: 'math_calc',
            type: 'client',
            connector_type: null,
            status: 'verified',
            is_public: true,
            pinned_version: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ handle: 'caller_user' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'ma-new-uuid',
            slug: 'caller_user/my-quant-agent',
            status: 'pending_review',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await app.request('/marketplace/agents/publish', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        source_agent_id: 'e4b2d184-722a-4632-a5e2-040212a42167',
        category: 'Research & Math',
        role: 'Quantitative research persona',
        description: 'A verified quant model persona',
        tags: ['quant', 'math'],
      }),
    });

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.marketplace_agent.slug).toBe('caller_user/my-quant-agent');
    expect(data.marketplace_agent.status).toBe('pending_review');
    expect(data.marketplace_agent.client_tool_count).toBe(1);
    expect(data.marketplace_agent.mcp_tool_count).toBe(0);
  });

  it('returns 422 if source agent has non-public or unverified tools', async () => {
    dbMocks.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'source-agent-1',
            name: 'Private Agent',
            description: '',
            system_prompt: '',
            avatar_json: {},
            model_provider: 'google',
            model_id: 'gemini-2.5-flash',
            owner_id: 'user-caller-uuid',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            tool_id: 'private-tool-uuid',
            tool_name: 'private_custom_tool',
            type: 'client',
            connector_type: null,
            status: 'draft',
            is_public: false,
            pinned_version: null,
          },
        ],
      });

    const res = await app.request('/marketplace/agents/publish', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        source_agent_id: 'e4b2d184-722a-4632-a5e2-040212a42167',
        role: 'Private Agent',
        description: 'Using private tools',
      }),
    });

    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.message).toContain('Some attached tools are not publicly available');
    expect(data.invalid_tools[0].name).toBe('private_custom_tool');
  });

  it('returns 404 if source agent is not owned by caller', async () => {
    dbMocks.query.mockResolvedValueOnce({
      rows: [
        {
          id: 'agent-1',
          owner_id: 'someone-else-uuid',
        },
      ],
    });

    const res = await app.request('/marketplace/agents/publish', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        source_agent_id: 'e4b2d184-722a-4632-a5e2-040212a42167',
        role: 'Stolen persona',
      }),
    });

    expect(res.status).toBe(404);
  });
});
