import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { toolsRouter } from '../../../src/routes/tools';

export const defaultEnv = { ADMIN_SECRET_KEY: 'test-admin-key' };
export const authHeaders = { Authorization: 'Bearer valid-token' };

export function jsonRequest(
  path: string,
  body: unknown,
  method = 'POST',
  headers: Record<string, string> = {},
) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

export function createToolsApp(env: Record<string, unknown> = defaultEnv) {
  const app = new Hono<{ Bindings: Record<string, unknown> }>();
  app.use('*', async (c, next) => {
    c.env = Object.assign({}, c.env, env);
    await next();
  });
  app.route('/tools', toolsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    throw error;
  });
  return app;
}
