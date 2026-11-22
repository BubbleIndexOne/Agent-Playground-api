import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import {
  CreateAgentSchema,
  UpdateAgentSchema,
  ListAgentsQuerySchema,
  ImportAgentsSchema,
} from '../schemas/agents';
import {
  listAgents,
  createAgent,
  exportAgents,
  importAgents,
  getAgentById,
  updateAgent,
  deleteAgent,
} from '../services/agentsService';

export const agentsRouter = new Hono();

agentsRouter.use('*', requireAuth);

// ─── GET /agents ─────────────────────────────────────────────────────────────

agentsRouter.get(
  '/',
  zValidator('query', ListAgentsQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const { include_archived, search } = c.req.valid('query');
    const agents = await listAgents(user.id, include_archived ?? false, search);
    return c.json({ success: true, agents });
  },
);

// ─── POST /agents ────────────────────────────────────────────────────────────

agentsRouter.post(
  '/',
  zValidator('json', CreateAgentSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const data = c.req.valid('json');
    const agent = await createAgent(user.id, data);
    return c.json(agent, 201);
  },
);

// ─── POST /agents/export ─────────────────────────────────────────────────────

agentsRouter.post('/export', async (c) => {
  const user = c.get('user');
  const agents = await exportAgents(user.id);
  return c.json({
    version: 1,
    exported_at: new Date().toISOString(),
    agents,
  });
});

// ─── POST /agents/import ─────────────────────────────────────────────────────

agentsRouter.post(
  '/import',
  zValidator('json', ImportAgentsSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const { agents } = c.req.valid('json');
    const responseAgents = await importAgents(user.id, agents);
    return c.json({ success: true, count: responseAgents.length, agents: responseAgents });
  },
);

// ─── GET /agents/:id ─────────────────────────────────────────────────────────

agentsRouter.get('/:id', async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const agent = await getAgentById(user.id, agentId);
  return c.json(agent);
});

// ─── PATCH /agents/:id ───────────────────────────────────────────────────────

agentsRouter.patch(
  '/:id',
  zValidator('json', UpdateAgentSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const agentId = c.req.param('id');
    const data = c.req.valid('json');
    const updated = await updateAgent(user.id, agentId, data);
    return c.json(updated);
  },
);

// ─── DELETE /agents/:id ──────────────────────────────────────────────────────

agentsRouter.delete('/:id', async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const hard = c.req.query('hard') === 'true';
  const result = await deleteAgent(user.id, agentId, hard);
  return c.json({ success: true, ...result });
});
