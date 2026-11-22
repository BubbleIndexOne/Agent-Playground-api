import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

const bcryptMocks = vi.hoisted(() => ({
  compare: vi.fn(),
}));

vi.mock('bcryptjs', () => ({
  default: {
    compare: bcryptMocks.compare,
  },
}));

import { createAuthApp, jsonRequest } from './auth.fixtures';

describe('Auth Deletion routes', () => {
  const app = createAuthApp({ ADMIN_SECRET_KEY: 'test-admin-key' });

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ADMIN_SECRET_KEY = 'test-admin-key';
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-1', email: 'agent@example.com' });
    bcryptMocks.compare.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── DELETE /auth/me (Self-deletion) ───────────────────────────────────────

  describe('DELETE /auth/me', () => {
    it('deletes user account when password is confirmed', async () => {
      dbMocks.query.mockReset();
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ password_hash: 'hashed_password' }] })
        .mockResolvedValueOnce({ rows: [] });

      const response = await app.request(
        jsonRequest('/auth/me', { password: 'CorrectPassword123' }, 'DELETE', {
          Authorization: 'Bearer valid-token',
        }),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'Account deleted successfully' });
      expect(bcryptMocks.compare).toHaveBeenCalledWith('CorrectPassword123', 'hashed_password');
      expect(dbMocks.query).toHaveBeenNthCalledWith(
        2,
        'DELETE FROM public.users WHERE id = $1',
        ['user-1'],
      );
    });

    it('returns 401 when password confirmation fails', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [{ password_hash: 'hashed_password' }] });
      bcryptMocks.compare.mockResolvedValue(false);

      const response = await app.request(
        jsonRequest('/auth/me', { password: 'WrongPassword' }, 'DELETE', {
          Authorization: 'Bearer valid-token',
        }),
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        statusCode: 401,
        message: 'Invalid password',
      });
      expect(dbMocks.query).toHaveBeenCalledTimes(1);
    });
  });

  // ── DELETE /auth/users/:id (Admin deletion) ───────────────────────────────

  describe('DELETE /auth/users/:id', () => {
    it('deletes user account when valid x-admin-key header is supplied', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [{ id: 'target-user-id' }] });

      const response = await app.request(
        new Request('http://localhost/auth/users/target-user-id', {
          method: 'DELETE',
          headers: { 'x-admin-key': 'test-admin-key' },
        }),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'User account deleted successfully' });
      expect(dbMocks.query).toHaveBeenCalledWith(
        'DELETE FROM public.users WHERE id = $1 RETURNING id',
        ['target-user-id'],
      );
    });

    it('returns 403 when x-admin-key header is missing or incorrect', async () => {
      const response = await app.request(
        new Request('http://localhost/auth/users/target-user-id', {
          method: 'DELETE',
          headers: { 'x-admin-key': 'wrong-admin-key' },
        }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        statusCode: 403,
        message: 'Forbidden: invalid or missing admin key',
      });
    });

    it('returns 404 when target user is not found', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const response = await app.request(
        new Request('http://localhost/auth/users/unknown-user-id', {
          method: 'DELETE',
          headers: { 'x-admin-key': 'test-admin-key' },
        }),
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        statusCode: 404,
        message: 'User unknown-user-id not found',
      });
    });
  });
});
