import bcrypt from 'bcryptjs';
import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { signAccessToken, generateRefreshToken } from './jwt';
import { AUTH_CONSTANTS, JWT_CONSTANTS } from '../constants';
import { timingSafeEqualStrings } from '../utils/crypto';
import type { SignUpInput, LoginInput, UpdateProfileInput } from '../schemas/auth';

export interface UserProfile {
  id: string;
  email: string;
  first_name: string;
  middle_name: string | null;
  last_name: string | null;
  display_name: string | null;
  created_at: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export async function signUpUser(data: SignUpInput): Promise<{ message: string }> {
  const { email, password, first_name, middle_name, last_name, display_name } = data;

  const existing = await query<{ id: string }>(
    'SELECT id FROM public.users WHERE email = $1 LIMIT 1',
    [email],
  );
  if (existing.rows.length > 0) {
    throw new HTTPException(409, { message: 'An account with this email already exists' });
  }

  const passwordHash = await bcrypt.hash(password, AUTH_CONSTANTS.BCRYPT_SALT_ROUNDS);
  const finalDisplayName = display_name || first_name;

  const insertResult = await query<{ id: string; email: string }>(
    `WITH inserted_user AS (
       INSERT INTO public.users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id, email
     )
     INSERT INTO public.profiles (id, email, first_name, middle_name, last_name, display_name)
     SELECT id, email, $3, $4, $5, $6 FROM inserted_user
     RETURNING (SELECT id FROM inserted_user), (SELECT email FROM inserted_user)`,
    [
      email,
      passwordHash,
      first_name,
      middle_name ?? null,
      last_name ?? null,
      finalDisplayName,
    ],
  );

  if (insertResult.rows.length === 0) {
    throw new HTTPException(500, { message: 'Account creation failed unexpectedly' });
  }

  return { message: 'Account created successfully' };
}

export async function loginUser(data: LoginInput): Promise<AuthTokens> {
  const { email, password } = data;

  const result = await query<{ id: string; email: string; password_hash: string }>(
    'SELECT id, email, password_hash FROM public.users WHERE email = $1 LIMIT 1',
    [email],
  );

  const user = result.rows[0];

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HTTPException(401, { message: 'Invalid email or password' });
  }

  const accessToken = await signAccessToken(user.id, user.email);
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + JWT_CONSTANTS.REFRESH_TOKEN_TTL_MS);

  await query(
    'INSERT INTO public.refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, $3)',
    [user.id, refreshToken, expiresAt.toISOString()],
  );

  return { accessToken, refreshToken };
}

export async function refreshTokens(refreshToken: string): Promise<AuthTokens> {
  const result = await query<{ id: string; user_id: string; expires_at: string }>(
    `SELECT id, user_id, expires_at
     FROM public.refresh_tokens
     WHERE token = $1 LIMIT 1`,
    [refreshToken],
  );

  const tokenRow = result.rows[0];

  if (!tokenRow) {
    throw new HTTPException(401, { message: 'Invalid or expired refresh token' });
  }

  if (new Date(tokenRow.expires_at) < new Date()) {
    await query('DELETE FROM public.refresh_tokens WHERE id = $1', [tokenRow.id]);
    throw new HTTPException(401, { message: 'Invalid or expired refresh token' });
  }

  const userResult = await query<{ id: string; email: string }>(
    'SELECT id, email FROM public.users WHERE id = $1 LIMIT 1',
    [tokenRow.user_id],
  );

  const user = userResult.rows[0];
  if (!user) {
    throw new HTTPException(401, { message: 'Invalid or expired refresh token' });
  }

  await query('DELETE FROM public.refresh_tokens WHERE id = $1', [tokenRow.id]);

  const newAccessToken = await signAccessToken(user.id, user.email);
  const newRefreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + JWT_CONSTANTS.REFRESH_TOKEN_TTL_MS);

  await query(
    'INSERT INTO public.refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, $3)',
    [user.id, newRefreshToken, expiresAt.toISOString()],
  );

  return { accessToken: newAccessToken, refreshToken: newRefreshToken };
}

export async function getUserProfile(userId: string): Promise<UserProfile> {
  const result = await query<UserProfile>(
    `SELECT p.id, p.email, p.first_name, p.middle_name, p.last_name, p.display_name, p.created_at
     FROM public.profiles p
     WHERE p.id = $1`,
    [userId],
  );

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Profile for user ${userId} not found` });
  }

  return result.rows[0];
}

export async function updateUserProfile(userId: string, data: UpdateProfileInput): Promise<UserProfile> {
  if (data.new_password) {
    const userRecord = await query<{ password_hash: string }>(
      'SELECT password_hash FROM public.users WHERE id = $1 LIMIT 1',
      [userId],
    );
    if (userRecord.rows.length === 0) {
      throw new HTTPException(404, { message: `User ${userId} not found` });
    }

    const match = await bcrypt.compare(data.current_password!, userRecord.rows[0].password_hash);
    if (!match) {
      throw new HTTPException(401, { message: 'Current password does not match' });
    }

    const newHash = await bcrypt.hash(data.new_password, AUTH_CONSTANTS.BCRYPT_SALT_ROUNDS);
    await query('UPDATE public.users SET password_hash = $1 WHERE id = $2', [newHash, userId]);
  }

  const fieldsToUpdate: string[] = [];
  const values: unknown[] = [];
  let paramIndex = 1;

  if (data.first_name !== undefined) {
    fieldsToUpdate.push(`first_name = $${paramIndex++}`);
    values.push(data.first_name);
  }
  if (data.middle_name !== undefined) {
    fieldsToUpdate.push(`middle_name = $${paramIndex++}`);
    values.push(data.middle_name);
  }
  if (data.last_name !== undefined) {
    fieldsToUpdate.push(`last_name = $${paramIndex++}`);
    values.push(data.last_name);
  }
  if (data.display_name !== undefined) {
    fieldsToUpdate.push(`display_name = $${paramIndex++}`);
    values.push(data.display_name);
  }

  if (fieldsToUpdate.length > 0) {
    values.push(userId);
    const updateResult = await query<UserProfile>(
      `UPDATE public.profiles SET ${fieldsToUpdate.join(', ')} WHERE id = $${paramIndex}
       RETURNING id, email, first_name, middle_name, last_name, display_name, created_at`,
      values,
    );

    if (updateResult.rows.length === 0) {
      throw new HTTPException(404, { message: `Profile for user ${userId} not found` });
    }

    return updateResult.rows[0];
  }

  return getUserProfile(userId);
}

export async function deleteUserAccount(userId: string, password: string): Promise<{ message: string }> {
  const userRecord = await query<{ password_hash: string }>(
    'SELECT password_hash FROM public.users WHERE id = $1 LIMIT 1',
    [userId],
  );

  if (userRecord.rows.length === 0) {
    throw new HTTPException(404, { message: `User ${userId} not found` });
  }

  const match = await bcrypt.compare(password, userRecord.rows[0].password_hash);
  if (!match) {
    throw new HTTPException(401, { message: 'Invalid password' });
  }

  await query('DELETE FROM public.users WHERE id = $1', [userId]);
  return { message: 'Account deleted successfully' };
}

export async function adminDeleteUser(
  targetId: string,
  adminKey?: string,
  expectedAdminKey?: string,
): Promise<{ message: string }> {
  if (!expectedAdminKey || !adminKey || !(await timingSafeEqualStrings(adminKey, expectedAdminKey))) {
    throw new HTTPException(403, { message: 'Forbidden: invalid or missing admin key' });
  }

  const deleteResult = await query<{ id: string }>(
    'DELETE FROM public.users WHERE id = $1 RETURNING id',
    [targetId],
  );

  if (deleteResult.rows.length === 0) {
    throw new HTTPException(404, { message: `User ${targetId} not found` });
  }

  return { message: 'User account deleted successfully' };
}
