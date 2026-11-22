import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { marketplaceRouter } from '../../../src/routes/marketplace';

export const defaultEnv = { TOOL_REPORT_AUTOHOLD_THRESHOLD: '5', ENVIRONMENT: 'dev' };
export const authHeaders = { Authorization: 'Bearer valid-user-token' };

export function createApp(env: Record<string, unknown> = defaultEnv) {
  const app = new Hono<{ Bindings: Record<string, unknown> }>();
  app.use('*', async (c, next) => {
    c.env = Object.assign({}, c.env, env);
    await next();
  });
  app.route('/marketplace', marketplaceRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    throw error;
  });
  return app;
}
