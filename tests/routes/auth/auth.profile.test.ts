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
  hash: vi.fn(),
  compare: vi.fn(),
}));

vi.mock('bcryptjs', () => ({
  default: {
    hash: bcryptMocks.hash,
    compare: bcryptMocks.compare,
  },
}));

import { createAuthApp, jsonRequest, defaultProfileData } from './auth.fixtures';

describe('Profile routes', () => {
  const app = createAuthApp();

  function profileRequest() {
    return new Request('http://localhost/auth/me', {
      headers: { Authorization: 'Bearer valid-token' },
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-1', email: 'agent@example.com' });
    bcryptMocks.hash.mockResolvedValue('hashed_password');
    bcryptMocks.compare.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── GET /auth/me ─────────────────────────────────────────────────────────

  describe('GET /auth/me', () => {
    it('returns the authenticated user profile with name fields', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [defaultProfileData] });

      const response = await app.request(profileRequest());

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(defaultProfileData);
      expect(jwtMocks.verifyAccessToken).toHaveBeenCalledWith('valid-token');
    });

    it('returns 401 when Authorization header is missing', async () => {
      const response = await app.request(new Request('http://localhost/auth/me'));

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        statusCode: 401,
        message: 'Authorization header is missing',
      });
    });

    it('returns 401 when the JWT is invalid', async () => {
      jwtMocks.verifyAccessToken.mockRejectedValue(new Error('jwt expired'));

      const response = await app.request(profileRequest());

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        statusCode: 401,
        message: 'Invalid or expired access token',
      });
    });

    it('returns 404 when no profile exists for the authenticated user', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const response = await app.request(profileRequest());

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        statusCode: 404,
        message: 'Profile for user user-1 not found',
      });
    });
  });

  // ── PATCH /auth/me ────────────────────────────────────────────────────────

  describe('PATCH /auth/me', () => {
    const updatedProfile = {
      ...defaultProfileData,
      first_name: 'Jane',
      last_name: 'Smith',
      display_name: 'Jane Smith',
    };

    it('updates profile name fields and returns updated profile', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [updatedProfile] });

      const response = await app.request(
        jsonRequest('/auth/me', { first_name: 'Jane', last_name: 'Smith' }, 'PATCH', {
          Authorization: 'Bearer valid-token',
        }),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(updatedProfile);
      expect(dbMocks.query).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('UPDATE public.profiles SET first_name = $1, last_name = $2 WHERE id = $3'),
        ['Jane', 'Smith', 'user-1'],
      );
    });

    it('updates password when valid current_password is provided', async () => {
      dbMocks.query.mockReset();
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ password_hash: 'old_hashed' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [updatedProfile] });

      const response = await app.request(
        jsonRequest('/auth/me', { current_password: 'OldPassword123', new_password: 'NewPassword123' }, 'PATCH', {
          Authorization: 'Bearer valid-token',
        }),
      );

      expect(response.status).toBe(200);
      expect(bcryptMocks.compare).toHaveBeenCalledWith('OldPassword123', 'old_hashed');
      expect(bcryptMocks.hash).toHaveBeenCalledWith('NewPassword123', 12);
    });

    it('returns 401 when current_password does not match', async () => {
      dbMocks.query.mockReset();
      dbMocks.query.mockResolvedValueOnce({ rows: [{ password_hash: 'old_hashed' }] });
      bcryptMocks.compare.mockResolvedValue(false);

      const response = await app.request(
        jsonRequest('/auth/me', { current_password: 'WrongPassword', new_password: 'NewPassword123' }, 'PATCH', {
          Authorization: 'Bearer valid-token',
        }),
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        statusCode: 401,
        message: 'Current password does not match',
      });
    });
  });
});
