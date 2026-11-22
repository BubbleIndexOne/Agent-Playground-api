import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import {
  InstallToolSchema,
  MarketplaceQuerySchema,
  ToolReportSchema,
} from '../schemas/marketplace';
import {
  listMarketplaceTools,
  getMarketplaceToolDetails,
  installMarketplaceTool,
  uninstallMarketplaceTool,
} from '../services/marketplaceService';
import {
  forkMarketplaceTool,
  reportMarketplaceTool,
} from '../services/marketplaceToolOpsService';

export const marketplaceRouter = new Hono();

// GET /marketplace/tools
marketplaceRouter.get(
  '/tools',
  zValidator('query', MarketplaceQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const filters = c.req.valid('query');
    const user = c.get('user');
    const data = await listMarketplaceTools(filters, user);
    return c.json(data);
  },
);

// GET /marketplace/tools/:idOrSlug
marketplaceRouter.get('/tools/:idOrSlug{.+}', async (c) => {
  const idOrSlug = c.req.param('idOrSlug');
  const user = c.get('user');
  const data = await getMarketplaceToolDetails(idOrSlug, user);
  return c.json(data);
});

// POST /marketplace/tools/:id/install
marketplaceRouter.post(
  '/tools/:id/install',
  requireAuth,
  zValidator('json', InstallToolSchema.optional(), (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const toolId = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) || {};
    const result = await installMarketplaceTool(toolId, user.id, body.version_id);
    return c.json(result);
  },
);

// DELETE /marketplace/tools/:id/install
marketplaceRouter.delete('/tools/:id/install', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const result = await uninstallMarketplaceTool(toolId, user.id);
  return c.json(result);
});

// POST /marketplace/tools/:id/fork
marketplaceRouter.post('/tools/:id/fork', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const result = await forkMarketplaceTool(toolId, user.id);
  return c.json(result, 201);
});

// POST /marketplace/tools/:id/report
marketplaceRouter.post(
  '/tools/:id/report',
  requireAuth,
  zValidator('json', ToolReportSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const toolId = c.req.param('id');
    const { reason, details } = c.req.valid('json');
    const result = await reportMarketplaceTool(toolId, user.id, reason, details, c.env as any);
    return c.json(result);
  },
);
