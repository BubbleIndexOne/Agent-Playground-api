import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { swaggerUI } from '@hono/swagger-ui';
import { authRouter } from './routes/auth';
import { healthRouter } from './routes/health';
import { toolsRouter } from './routes/tools';
import { connectorsRouter } from './routes/connectors';
import { modelPresetsRouter } from './routes/modelPresets';
import { credentialsRouter } from './routes/credentials';
import { llmProxyRouter } from './routes/llmProxy';
import { adminMcpRouter } from './routes/adminMcp';
import { internalMcpRouter } from './routes/internalMcp';
import { marketplaceRouter } from './routes/marketplace';
import { agentsRouter } from './routes/agents';
import { chatsRouter } from './routes/chats';
import { settingsRouter } from './routes/settings';
import { marketplaceAgentsRouter } from './routes/marketplaceAgents';
import { marketplaceReviewsRouter } from './routes/marketplaceReviews';
import { APP_CONSTANTS } from './constants';
import { openApiSpec } from './docs/openapiSpec';

// ─── App factory ──────────────────────────────────────────────────────────────

/** Create and configure the Hono application and its API routes. */
export function createApp() {
  const app = new Hono();

  // CORS — allow all origins (same behaviour as app.enableCors() in NestJS)
  app.use('*', cors());

  // Routes
  app.route('/auth', authRouter);
  app.route('/health', healthRouter);
  app.route('/tools', toolsRouter);
  app.route('/connectors', connectorsRouter);
  app.route('/model-presets', modelPresetsRouter);
  app.route('/credentials', credentialsRouter);
  app.route('/llm', llmProxyRouter);
  app.route('/admin/mcp', adminMcpRouter);
  app.route('/internal/mcp', internalMcpRouter);
  app.route('/marketplace', marketplaceRouter);
  app.route('/marketplace', marketplaceAgentsRouter);
  app.route('/marketplace', marketplaceReviewsRouter);
  app.route('/agents', agentsRouter);
  app.route('/chats', chatsRouter);
  app.route('/users/me/settings', settingsRouter);

  // OpenAPI spec endpoint (consumed by Scalar UI)
  app.get('/api/openapi.json', (c) => c.json(openApiSpec));

  // Standard Swagger UI at /api/docs
  app.get(
    APP_CONSTANTS.SWAGGER_DOCS_PATH,
    swaggerUI({
      url: '/api/openapi.json',
    }),
  );

  // Global error handler
  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      const body: Record<string, any> = {
        statusCode: err.status,
        message: err.message,
      };
      if ((err as any).code) {
        body.code = (err as any).code;
      }
      return c.json(body, err.status);
    }
    console.error('[Unhandled error]', err);
    return c.json({ statusCode: 500, message: 'Internal server error' }, 500);
  });

  // 404 fallback
  app.notFound((c) =>
    c.json({ statusCode: 404, message: `Route ${c.req.method} ${c.req.path} not found` }, 404),
  );

  return app;
}
