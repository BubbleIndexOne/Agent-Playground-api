import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { connectorsRouter } from '../../../src/routes/connectors';

export function createConnectorsApp(env: Record<string, unknown> = {}) {
  const app = new Hono<{ Bindings: Record<string, unknown> }>();
  app.route('/connectors', connectorsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  const originalRequest = app.request.bind(app);
  app.request = (input: RequestInfo | URL, init?: RequestInit, customEnv?: unknown, executionCtx?: unknown) => {
    return originalRequest(input, init, (customEnv !== undefined ? customEnv : env) as any, executionCtx);
  };
  return app;
}

export const mockUser = {
  id: 'user-uuid-1111',
  sub: 'user-uuid-1111',
  email: 'tester@example.com',
  is_admin: false,
};
