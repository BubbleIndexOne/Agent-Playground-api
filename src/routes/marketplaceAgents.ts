import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import { requireAdminKey } from '../middleware/adminAuth';
import {
  MarketplaceAgentQuerySchema,
  PublishAgentSchema,
  AdminAgentStatusSchema,
  AgentReportSchema,
} from '../schemas/marketplaceAgents';
import {
  listMarketplaceAgents,
  getMarketplaceAgentDetails,
  getMarketplaceAgentVersions,
} from '../services/marketplaceAgentsBrowseService';
import {
  publishMarketplaceAgent,
  installMarketplaceAgent,
} from '../services/marketplaceAgentsPublishInstallService';
import {
  updateMarketplaceAgentStatus,
  reportMarketplaceAgent,
} from '../services/marketplaceAgentsAdminReportService';

export const marketplaceAgentsRouter = new Hono();

const tryGetUser = async (c: any): Promise<{ id: string; email: string } | null> => {
  try {
    const authHeader = c.req.header('authorization');
    if (!authHeader) return null;
    const token = authHeader.replace('Bearer ', '').replace('bearer ', '').trim();
    if (!token) return null;
    const { verifyAccessToken } = await import('../services/jwt');
    const payload = await verifyAccessToken(token);
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
};

// 1. GET /agents (Browse/search)
marketplaceAgentsRouter.get(
  '/agents',
  zValidator('query', MarketplaceAgentQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const filters = c.req.valid('query');
    await tryGetUser(c);
    const data = await listMarketplaceAgents(filters);
    return c.json(data);
  },
);

// 2. POST /agents/publish (Publish personal agent)
marketplaceAgentsRouter.post(
  '/agents/publish',
  requireAuth,
  zValidator('json', PublishAgentSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');
    const data = await publishMarketplaceAgent(user, body);
    if (!data.success) {
      return c.json(data, 422);
    }
    return c.json(data, 201);
  },
);

// 3. GET /agents/:id/versions (Version history)
marketplaceAgentsRouter.get('/agents/:id/versions', async (c) => {
  const maId = c.req.param('id');
  const user = await tryGetUser(c);
  const data = await getMarketplaceAgentVersions(maId, user);
  return c.json(data);
});

// 4. GET /agents/:idOrSlug{.+} (Details)
marketplaceAgentsRouter.get('/agents/:idOrSlug{.+}', async (c) => {
  const idOrSlug = c.req.param('idOrSlug');
  const user = await tryGetUser(c);
  const data = await getMarketplaceAgentDetails(idOrSlug, user);
  return c.json(data);
});

// 5. POST /agents/:id/install (Atomic install)
marketplaceAgentsRouter.post('/agents/:id/install', requireAuth, async (c) => {
  const user = c.get('user');
  const maId = c.req.param('id');
  const data = await installMarketplaceAgent(user, maId);
  return c.json(data, 201);
});

// 6. PATCH /agents/:id/status (Admin status)
marketplaceAgentsRouter.patch(
  '/agents/:id/status',
  requireAdminKey,
  zValidator('json', AdminAgentStatusSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const maId = c.req.param('id');
    const body = c.req.valid('json');
    const data = await updateMarketplaceAgentStatus(maId, body);
    return c.json(data);
  },
);

// 7. POST /agents/:id/report (Moderation report)
marketplaceAgentsRouter.post(
  '/agents/:id/report',
  requireAuth,
  zValidator('json', AgentReportSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const maId = c.req.param('id');
    const { reason, details } = c.req.valid('json');
    const data = await reportMarketplaceAgent(user, maId, reason, details, c.env);
    return c.json(data);
  },
);
