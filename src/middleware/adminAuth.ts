import { Context, Next } from 'hono';
import { HTTPException } from 'hono/http-exception';

export const requireAdminKey = async (c: Context, next: Next) => {
  const authHeader = c.req.header('authorization') ?? c.req.header('x-admin-key');
  const token = authHeader?.replace('Bearer ', '').replace('bearer ', '').trim();
  const adminKey = (c.env as any)?.ADMIN_API_KEY;
  if (!adminKey || !token || token !== adminKey) {
    throw new HTTPException(401, { message: 'Admin authentication required' });
  }
  await next();
};
