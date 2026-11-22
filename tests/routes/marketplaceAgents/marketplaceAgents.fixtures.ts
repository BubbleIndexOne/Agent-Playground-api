import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { marketplaceAgentsRouter } from '../../../src/routes/marketplaceAgents';

export const adminSecret = 'test-admin-secret-key';
export const defaultEnv = {
  ADMIN_API_KEY: adminSecret,
  AGENT_REPORT_AUTOARCHIVE_THRESHOLD: '5',
  ENVIRONMENT: 'dev',
};
export const authHeaders = {
  Authorization: 'Bearer valid.user.token',
  'Content-Type': 'application/json',
};
export const adminHeaders = {
  Authorization: `Bearer ${adminSecret}`,
  'Content-Type': 'application/json',
};

export const sampleMarketplaceAgent = {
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

export function createApp(env: Record<string, unknown> = defaultEnv) {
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
