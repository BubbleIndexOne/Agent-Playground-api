import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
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

import { createAuthApp, jsonRequest } from './auth.fixtures';

describe('POST /auth/signup', () => {
  const app = createAuthApp();

  beforeEach(() => {
    vi.clearAllMocks();
    bcryptMocks.hash.mockResolvedValue('hashed_password');
    dbMocks.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'user-1' }] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects invalid email and short password without touching the DB', async () => {
    const response = await app.request(
      jsonRequest('/auth/signup', {
        email: 'invalid',
        password: 'short',
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      statusCode: 400,
      message: [
        'email must be a valid email address',
        'password must be at least 6 characters long',
        'first_name is required',
      ],
    });
    expect(dbMocks.query).not.toHaveBeenCalled();
  });

  it('creates the user and profile, defaulting display_name to first_name', async () => {
    const response = await app.request(
      jsonRequest('/auth/signup', {
        email: 'agent@example.com',
        password: 'secret1',
        first_name: 'John',
      }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ message: 'Account created successfully' });

    expect(dbMocks.query).toHaveBeenNthCalledWith(
      1,
      'SELECT id FROM public.users WHERE email = $1 LIMIT 1',
      ['agent@example.com'],
    );
    expect(bcryptMocks.hash).toHaveBeenCalledWith('secret1', 12);
    expect(dbMocks.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO public.profiles'),
      ['agent@example.com', 'hashed_password', 'John', null, null, 'John'],
    );
  });

  it('creates the user with custom middle_name, last_name, and display_name', async () => {
    const response = await app.request(
      jsonRequest('/auth/signup', {
        email: 'agent@example.com',
        password: 'secret1',
        first_name: 'John',
        middle_name: 'William',
        last_name: 'Doe',
        display_name: 'Johnny',
      }),
    );

    expect(response.status).toBe(201);
    expect(dbMocks.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO public.profiles'),
      ['agent@example.com', 'hashed_password', 'John', 'William', 'Doe', 'Johnny'],
    );
  });

  it('returns 409 when the email is already registered', async () => {
    dbMocks.query.mockReset();
    dbMocks.query.mockResolvedValueOnce({ rows: [{ id: 'existing-user' }] });

    const response = await app.request(
      jsonRequest('/auth/signup', {
        email: 'agent@example.com',
        password: 'secret1',
        first_name: 'John',
      }),
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      statusCode: 409,
      message: 'An account with this email already exists',
    });
    expect(dbMocks.query).toHaveBeenCalledTimes(1);
  });

  it('returns 500 when the insert returns no rows', async () => {
    dbMocks.query.mockReset();
    dbMocks.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const response = await app.request(
      jsonRequest('/auth/signup', {
        email: 'agent@example.com',
        password: 'secret1',
        first_name: 'John',
      }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      statusCode: 500,
      message: 'Account creation failed unexpectedly',
    });
  });
});
