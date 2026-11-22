import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import { CreateToolSchema, CreateToolVersionSchema, UpdateToolSchema } from '../schemas/tools';
import { checkIsAdmin } from '../services/toolsAuthHelper';
import {
  createTool,
  listTools,
  getToolById,
  updateTool,
  deleteTool,
} from '../services/toolsCrudService';
import {
  createToolVersion,
  getToolVersions,
  getToolVersionByNumber,
  getToolVersionDiff,
} from '../services/toolsVersionService';
import {
  registerTool,
  requestMcpHosting,
  cancelMcpHosting,
} from '../services/toolsRegistrationService';

export { validateCallableEntryPoint } from '../utils/toolValidation';

export const toolsRouter = new Hono();

// POST /tools — Create tool shell
toolsRouter.post(
  '/',
  requireAuth,
  zValidator('json', CreateToolSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const input = c.req.valid('json');
    const tool = await createTool(user.id, input);
    return c.json(tool, 201);
  },
);

// GET /tools — List caller's tools (+ optionally verified public tools)
toolsRouter.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const isAdmin = await checkIsAdmin(c);
  const tools = await listTools(user.id, {
    includePublic: c.req.query('include_public') === 'true',
    includeArchived: c.req.query('include_archived') === 'true',
    typeFilter: c.req.query('type'),
    statusFilter: c.req.query('status'),
    isAdmin,
  });
  return c.json(tools);
});

// GET /tools/:id/diff — Comparative version diff
toolsRouter.get('/:id/diff', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const fromVersion = parseInt(c.req.query('from') || '', 10);
  const toVersion = parseInt(c.req.query('to') || '', 10);
  const isAdmin = await checkIsAdmin(c);

  const diff = await getToolVersionDiff(toolId, fromVersion, toVersion, user.id, isAdmin);
  return c.json(diff);
});

// GET /tools/:id/versions — Version history
toolsRouter.get('/:id/versions', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const isAdmin = await checkIsAdmin(c);

  const versions = await getToolVersions(toolId, user.id, isAdmin);
  return c.json(versions);
});

// GET /tools/:id/versions/:versionNumber — Specific version
toolsRouter.get('/:id/versions/:versionNumber', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const versionNumber = parseInt(c.req.param('versionNumber'), 10);
  const isAdmin = await checkIsAdmin(c);

  const version = await getToolVersionByNumber(toolId, versionNumber, user.id, isAdmin);
  return c.json(version);
});

// GET /tools/:id - Get tool by ID with its current version
toolsRouter.get('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const isAdmin = await checkIsAdmin(c);

  const tool = await getToolById(toolId, user.id, isAdmin);
  return c.json(tool);
});

// POST /tools/:id/versions — Create a new version atomically
toolsRouter.post(
  '/:id/versions',
  requireAuth,
  zValidator('json', CreateToolVersionSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const toolId = c.req.param('id');
    const input = c.req.valid('json');

    const version = await createToolVersion(toolId, user.id, input);
    return c.json(version, 201);
  },
);

// POST /tools/:id/register - Automate tool verification and status transition
toolsRouter.post('/:id/register', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));

  const result = await registerTool(toolId, user.id, body.inputs);
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result);
});

// PATCH /tools/:id — Update metadata only
toolsRouter.patch(
  '/:id',
  requireAuth,
  zValidator('json', UpdateToolSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const toolId = c.req.param('id');
    const data = c.req.valid('json');
    const isAdmin = await checkIsAdmin(c);

    const updated = await updateTool(toolId, user.id, isAdmin, data);
    return c.json(updated);
  },
);

// DELETE /tools/:id — Soft-delete tool (or hard purge if purge=true & admin)
toolsRouter.delete('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');
  const isAdmin = await checkIsAdmin(c);
  const purge = c.req.query('purge') === 'true';

  const result = await deleteTool(toolId, user.id, isAdmin, purge);
  return c.json(result);
});

// POST /tools/:id/mcp-request
toolsRouter.post('/:id/mcp-request', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');

  const result = await requestMcpHosting(toolId, user.id);
  return c.json(result);
});

// DELETE /tools/:id/mcp-request
toolsRouter.delete('/:id/mcp-request', requireAuth, async (c) => {
  const user = c.get('user');
  const toolId = c.req.param('id');

  const result = await cancelMcpHosting(toolId, user.id);
  return c.json(result);
});
