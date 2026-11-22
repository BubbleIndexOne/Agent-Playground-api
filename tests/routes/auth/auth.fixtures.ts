import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { authRouter } from '../../../src/routes/auth';

export const defaultEnv = { ADMIN_SECRET_KEY: 'test-admin-key' };

export const defaultProfileData = {
  id: 'user-1',
  email: 'agent@example.com',
  first_name: 'John',
  middle_name: null,
  last_name: null,
  display_name: 'John',
  created_at: '2026-09-14T12:00:00.000Z',
};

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

export function createAuthApp(env: Record<string, unknown> = defaultEnv) {
  const app = new Hono<{ Bindings: Record<string, unknown> }>();
  app.use('*', async (c, next) => {
    c.env = Object.assign({}, c.env, env);
    await next();
  });
  app.route('/auth', authRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    throw error;
  });
  return app;
}
