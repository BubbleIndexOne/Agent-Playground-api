import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireAuth } from '../middleware/auth';
import {
  CONNECTOR_SCHEMAS,
  SUPPORTED_CONNECTOR_TYPES,
  SupportedConnectorType,
} from '../schemas/connectors';
import {
  listUserConnectors,
  saveConnectorCredentials,
  deleteConnectorCredentials,
  getDecryptedConnectorCredentials,
  testConnectorConnection,
} from '../services/connectorsService';

export const connectorsRouter = new Hono();

// ─── Endpoints ───────────────────────────────────────────────────────────────

/**
 * GET /connectors
 * Returns all configured connector integrations for the authenticated user with metadata and previews.
 */
connectorsRouter.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const connectors = await listUserConnectors(user.id);
  return c.json({ success: true, connectors });
});

/**
 * PUT /connectors/:type/credentials
 * Idempotently creates or replaces encrypted credentials for a given connector type.
 */
connectorsRouter.put('/:type/credentials', requireAuth, async (c) => {
  const user = c.get('user');
  const typeParam = c.req.param('type') as SupportedConnectorType;
  const env = c.env as any;

  if (!SUPPORTED_CONNECTOR_TYPES.includes(typeParam)) {
    throw new HTTPException(400, {
      message: `Unsupported connector type "${typeParam}". Supported types: ${SUPPORTED_CONNECTOR_TYPES.join(', ')}`,
    });
  }

  const schema = CONNECTOR_SCHEMAS[typeParam];
  const body = await c.req.json().catch(() => ({}));
  const parseResult = schema.safeParse(body);

  if (!parseResult.success) {
    const errorMsg = parseResult.error.errors[0]?.message || 'Invalid connector credentials payload';
    throw new HTTPException(400, { message: errorMsg });
  }

  const shouldVerify = c.req.query('verify') === 'true';
  const row = await saveConnectorCredentials(
    user.id,
    typeParam,
    parseResult.data,
    env,
    shouldVerify,
  );

  return c.json({
    success: true,
    message: `Credentials for ${typeParam} saved successfully`,
    connector: {
      id: row.id,
      connector_type: row.connector_type,
      preview: row.preview,
      key_version: row.key_version,
      created_at: row.created_at,
      updated_at: row.updated_at,
    },
  });
});

/**
 * DELETE /connectors/:type/credentials
 * Deletes credentials for a given connector type.
 */
connectorsRouter.delete('/:type/credentials', requireAuth, async (c) => {
  const user = c.get('user');
  const typeParam = c.req.param('type');
  await deleteConnectorCredentials(user.id, typeParam);
  return c.json({
    success: true,
    message: `Credentials for ${typeParam} deleted successfully`,
  });
});

/**
 * POST /connectors/:type/test
 * Tests connection with either provided credentials or already saved credentials.
 */
connectorsRouter.post('/:type/test', requireAuth, async (c) => {
  const user = c.get('user');
  const typeParam = c.req.param('type') as SupportedConnectorType;
  const env = c.env as any;

  if (!SUPPORTED_CONNECTOR_TYPES.includes(typeParam)) {
    throw new HTTPException(400, {
      message: `Unsupported connector type "${typeParam}". Supported types: ${SUPPORTED_CONNECTOR_TYPES.join(', ')}`,
    });
  }

  let credentialsData: Record<string, any>;
  const body = await c.req.json().catch(() => ({}));

  if (body && Object.keys(body).length > 0) {
    const parseResult = CONNECTOR_SCHEMAS[typeParam].safeParse(body);
    if (!parseResult.success) {
      const errorMsg = parseResult.error.errors[0]?.message || 'Invalid test payload';
      throw new HTTPException(400, { message: errorMsg });
    }
    credentialsData = parseResult.data;
  } else {
    credentialsData = await getDecryptedConnectorCredentials(user.id, typeParam, env);
    const parseResult = CONNECTOR_SCHEMAS[typeParam].safeParse(credentialsData);
    if (!parseResult.success) {
      throw new HTTPException(400, {
        message: `Stored credentials for connector "${typeParam}" are invalid or corrupt`,
      });
    }
    credentialsData = parseResult.data;
  }

  const result = await testConnectorConnection(typeParam, credentialsData);
  if (!result.ok) {
    return c.json({ success: false, message: result.message }, 400);
  }

  return c.json({ success: true, message: result.message, details: result.details });
});
