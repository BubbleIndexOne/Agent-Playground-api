import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import {
  SignUpSchema,
  LoginSchema,
  RefreshTokenSchema,
  UpdateProfileSchema,
  DeleteAccountSchema,
} from '../schemas/auth';
import {
  signUpUser,
  loginUser,
  refreshTokens,
  getUserProfile,
  updateUserProfile,
  deleteUserAccount,
  adminDeleteUser,
} from '../services/authService';

export const authRouter = new Hono();

// POST /auth/signup
authRouter.post(
  '/signup',
  zValidator('json', SignUpSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map(e => e.message) }, 400);
    }
  }),
  async (c) => {
    const data = c.req.valid('json');
    const result = await signUpUser(data);
    return c.json(result, 201);
  },
);

// POST /auth/login
authRouter.post(
  '/login',
  zValidator('json', LoginSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map(e => e.message) }, 400);
    }
  }),
  async (c) => {
    const data = c.req.valid('json');
    const result = await loginUser(data);
    return c.json(result);
  },
);

// POST /auth/refresh
authRouter.post(
  '/refresh',
  zValidator('json', RefreshTokenSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map(e => e.message) }, 400);
    }
  }),
  async (c) => {
    const { refreshToken } = c.req.valid('json');
    const result = await refreshTokens(refreshToken);
    return c.json(result);
  },
);

// GET /auth/me (protected)
authRouter.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  const profile = await getUserProfile(user.id);
  return c.json(profile);
});

// PATCH /auth/me (protected)
authRouter.patch(
  '/me',
  requireAuth,
  zValidator('json', UpdateProfileSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map(e => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const data = c.req.valid('json');
    const updated = await updateUserProfile(user.id, data);
    return c.json(updated);
  },
);

// DELETE /auth/me (protected)
authRouter.delete(
  '/me',
  requireAuth,
  zValidator('json', DeleteAccountSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map(e => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const { password } = c.req.valid('json');
    const result = await deleteUserAccount(user.id, password);
    return c.json(result);
  },
);

// DELETE /auth/users/:id (admin)
authRouter.delete('/users/:id', async (c) => {
  const adminKey = c.req.header('x-admin-key');
  const expectedAdminKey =
    (c.env as { ADMIN_SECRET_KEY?: string } | undefined)?.ADMIN_SECRET_KEY ||
    process.env.ADMIN_SECRET_KEY;

  const targetId = c.req.param('id');
  const result = await adminDeleteUser(targetId, adminKey, expectedAdminKey);
  return c.json(result);
});
