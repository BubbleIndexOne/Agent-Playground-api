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

import { marketplaceAgentsRouter } from '../../src/routes/marketplaceAgents';

function createApp(env: Record<string, unknown> = {}) {
  const app = new Hono<{ Bindings: Record<string, unknown> }>();
  app.use('*', async (c, next) => {
    c.env = Object.assign({}, c.env, env);
    await next();
  });
  app.route('/marketplace', marketplaceAgentsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  return app;
}

describe('Marketplace Agents Router (/marketplace/agents)', () => {
  const adminSecret = 'test-admin-secret-key';
  const defaultEnv = {
    ADMIN_API_KEY: adminSecret,
    AGENT_REPORT_AUTOARCHIVE_THRESHOLD: '5',
    ENVIRONMENT: 'dev',
  };
  const app = createApp(defaultEnv);
  const authHeaders = {
    Authorization: 'Bearer valid.user.token',
    'Content-Type': 'application/json',
  };
  const adminHeaders = {
    Authorization: `Bearer ${adminSecret}`,
    'Content-Type': 'application/json',
  };

  const sampleMarketplaceAgent = {
    id: '11111111-2222-3333-4444-555555555555',
    name: 'Research Assistant',
    slug: 'alice/research-assistant',
    role: 'Academic research specialist',
    description: 'Helps perform literature reviews and citations',
    avatar_json: { sides: 0, color: '#3b82f6' },
    category: 'Research & Math',
    tags: ['research', 'math', 'citations'],
    install_count: 42,
    is_verified: true,
    recommended_provider: 'google',
    recommended_model_id: 'gemini-2.5-pro',
    current_version_number: 1,
    published_at: '2026-11-01T00:00:00Z',
    created_at: '2026-10-25T00:00:00Z',
    author_id: 'user-alice-uuid',
    author_handle: 'alice',
    author_display_name: 'Alice Chen',
    tool_count: '2',
    mcp_tool_count: '1',
    client_tool_count: '1',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    jwtMocks.verifyAccessToken.mockReset();
    jwtMocks.verifyAccessToken.mockResolvedValue({
      sub: 'user-caller-uuid',
      email: 'caller@example.com',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── 1. GET /marketplace/agents ──────────────────────────────────────────────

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

  // ─── 2. GET /marketplace/agents/:id_or_slug ──────────────────────────────────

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
          rows: [{ tool_id: 'tool-client-1' }], // caller has client tool installed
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

  // ─── 3. POST /marketplace/agents/:id/install ─────────────────────────────────

  describe('POST /marketplace/agents/:id/install', () => {
    it('requires authentication', async () => {
      const res = await app.request(`/marketplace/agents/${sampleMarketplaceAgent.id}/install`, {
        method: 'POST',
      });
      expect(res.status).toBe(401);
    });

    it('atomically imports agent: installs client tools, flags MCP connectors, increments counters', async () => {
      dbMocks.query
        // 1. Fetch marketplace agent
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
        // 2. Fetch tool dependencies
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
        // 3. Check already owned tools -> none
        .mockResolvedValueOnce({ rows: [] })
        // 4. Install tool-client-1 -> insert into tool_installs
        .mockResolvedValueOnce({ rows: [{ tool_id: 'tool-client-1' }] })
        // 5. Update tools.install_count
        .mockResolvedValueOnce({ rows: [] })
        // 6. Insert new agent into public.agents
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
        // 7. Insert tool-client-1 into agent_tools
        .mockResolvedValueOnce({ rows: [] })
        // 8. Insert tool-mcp-1 into agent_tools
        .mockResolvedValueOnce({ rows: [] })
        // 9. Increment marketplace_agents.install_count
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

  // ─── 4. POST /marketplace/agents/publish ─────────────────────────────────────

  describe('POST /marketplace/agents/publish', () => {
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
        // 1. Fetch source agent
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
        // 2. Fetch source agent's tools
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
        // 3. Fetch profile handle
        .mockResolvedValueOnce({ rows: [{ handle: 'caller_user' }] })
        // 4. Slug uniqueness check
        .mockResolvedValueOnce({ rows: [] })
        // 5. INSERT marketplace_agents
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'ma-new-uuid',
              slug: 'caller_user/my-quant-agent',
              status: 'pending_review',
            },
          ],
        })
        // 6. INSERT marketplace_agent_tools
        .mockResolvedValueOnce({ rows: [] })
        // 7. INSERT marketplace_agent_versions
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
              status: 'draft', // draft tools not permitted in marketplace agents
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

  // ─── 5. PATCH /marketplace/agents/:id/status (Admin Only) ────────────────────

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
        // 1. Fetch existing agent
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
        // 2. UPDATE marketplace_agents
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
        // 3. INSERT version if changelog provided
        .mockResolvedValueOnce({ rows: [] })
        // 4. Update current_version_number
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

  // ─── 6. GET /marketplace/agents/:id/versions ─────────────────────────────────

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

  // ─── 7. POST /marketplace/agents/:id/report ──────────────────────────────────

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
        // 1. Verify agent exists
        .mockResolvedValueOnce({
          rows: [{ id: sampleMarketplaceAgent.id, status: 'published' }],
        })
        // 2. INSERT report
        .mockResolvedValueOnce({ rows: [] })
        // 3. Count distinct open reports -> 1 (below threshold 5)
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
        // 1. Verify agent exists
        .mockResolvedValueOnce({
          rows: [{ id: sampleMarketplaceAgent.id, status: 'published' }],
        })
        // 2. INSERT report
        .mockResolvedValueOnce({ rows: [] })
        // 3. Count distinct open reports -> 5 (reaches threshold 5)
        .mockResolvedValueOnce({ rows: [{ count: 5 }] })
        // 4. UPDATE marketplace_agents SET status = 'archived'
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
