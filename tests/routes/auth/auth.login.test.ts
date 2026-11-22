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

const bcryptMocks = vi.hoisted(() => ({
  compare: vi.fn(),
}));

vi.mock('bcryptjs', () => ({
  default: {
    compare: bcryptMocks.compare,
  },
}));

import { createAuthApp, jsonRequest } from './auth.fixtures';

describe('POST /auth/login', () => {
  const app = createAuthApp();
  const loginUser = { id: 'user-1', email: 'agent@example.com', password_hash: 'hashed_password' };

  beforeEach(() => {
    vi.clearAllMocks();
    bcryptMocks.compare.mockResolvedValue(true);
    jwtMocks.signAccessToken.mockResolvedValue('mock-access-token');
    jwtMocks.generateRefreshToken.mockReturnValue('mock-refresh-token');
    dbMocks.query
      .mockResolvedValueOnce({ rows: [loginUser] })
      .mockResolvedValueOnce({ rows: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects an empty password without touching the DB', async () => {
    dbMocks.query.mockReset();

    const response = await app.request(
      jsonRequest('/auth/login', {
        email: 'agent@example.com',
        password: '',
      }),
    );

    expect(response.status).toBe(400);
    expect(dbMocks.query).not.toHaveBeenCalled();
  });

  it('returns access and refresh tokens for valid credentials', async () => {
    const response = await app.request(
      jsonRequest('/auth/login', {
        email: 'agent@example.com',
        password: 'secret',
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
    });
    expect(bcryptMocks.compare).toHaveBeenCalledWith('secret', 'hashed_password');
    expect(jwtMocks.signAccessToken).toHaveBeenCalledWith('user-1', 'agent@example.com');
  });

  it('returns 401 when the user does not exist', async () => {
    dbMocks.query.mockReset();
    dbMocks.query.mockResolvedValueOnce({ rows: [] });

    const response = await app.request(
      jsonRequest('/auth/login', {
        email: 'nobody@example.com',
        password: 'secret',
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      statusCode: 401,
      message: 'Invalid email or password',
    });
  });

  it('returns 401 when the password is wrong', async () => {
    bcryptMocks.compare.mockResolvedValue(false);

    const response = await app.request(
      jsonRequest('/auth/login', {
        email: 'agent@example.com',
        password: 'wrong',
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      statusCode: 401,
      message: 'Invalid email or password',
    });
  });
});
