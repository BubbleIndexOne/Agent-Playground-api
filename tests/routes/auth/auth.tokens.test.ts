import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
}));

const jwtMocks = vi.hoisted(() => ({
  signAccessToken: vi.fn(),
  generateRefreshToken: vi.fn(),
}));

vi.mock('../../../src/services/jwt', () => ({
  signAccessToken: jwtMocks.signAccessToken,
  generateRefreshToken: jwtMocks.generateRefreshToken,
}));

import { createAuthApp, jsonRequest } from './auth.fixtures';

describe('POST /auth/refresh', () => {
  const app = createAuthApp();
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const tokenRow = { id: 'rt-1', user_id: 'user-1', expires_at: futureDate };
  const userRow = { id: 'user-1', email: 'agent@example.com' };

  beforeEach(() => {
    vi.clearAllMocks();
    jwtMocks.signAccessToken.mockResolvedValue('mock-access-token');
    jwtMocks.generateRefreshToken.mockReturnValue('mock-refresh-token');
    dbMocks.query
      .mockResolvedValueOnce({ rows: [tokenRow] })
      .mockResolvedValueOnce({ rows: [userRow] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects an empty refresh token without touching the DB', async () => {
    dbMocks.query.mockReset();

    const response = await app.request(jsonRequest('/auth/refresh', { refreshToken: '' }));

    expect(response.status).toBe(400);
    expect(dbMocks.query).not.toHaveBeenCalled();
  });

  it('returns a new access + refresh token pair', async () => {
    jwtMocks.signAccessToken.mockResolvedValue('new-access-token');
    jwtMocks.generateRefreshToken.mockReturnValue('new-refresh-token');

    const response = await app.request(
      jsonRequest('/auth/refresh', {
        refreshToken: 'mock-refresh-token',
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    });
  });

  it('returns 401 when the refresh token does not exist in DB', async () => {
    dbMocks.query.mockReset();
    dbMocks.query.mockResolvedValueOnce({ rows: [] });

    const response = await app.request(
      jsonRequest('/auth/refresh', {
        refreshToken: 'unknown-token',
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      statusCode: 401,
      message: 'Invalid or expired refresh token',
    });
  });

  it('returns 401 and cleans up when the token is expired', async () => {
    const pastDate = new Date(Date.now() - 1000).toISOString();
    dbMocks.query.mockReset();
    dbMocks.query
      .mockResolvedValueOnce({ rows: [{ ...tokenRow, expires_at: pastDate }] })
      .mockResolvedValueOnce({ rows: [] });

    const response = await app.request(
      jsonRequest('/auth/refresh', {
        refreshToken: 'expired-token',
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      statusCode: 401,
      message: 'Invalid or expired refresh token',
    });
    expect(dbMocks.query).toHaveBeenCalledTimes(2);
  });
});
