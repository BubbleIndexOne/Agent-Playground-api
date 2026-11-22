export const AUTH_CONSTANTS = {
  PASSWORD_MIN_LENGTH: 6,
  BCRYPT_SALT_ROUNDS: 12,
  PROFILES_TABLE: 'profiles',
  BEARER_AUTH_SCHEME_NAME: 'bearer',
  BEARER_AUTH_HEADER_PREFIX: 'Bearer ',
  TAG: 'auth',
} as const;

export const JWT_CONSTANTS = {
  /** Access token lifetime expressed as a `jose` duration string. */
  ACCESS_TOKEN_TTL: '15m',
  /** Refresh token lifetime in milliseconds (7 days). */
  REFRESH_TOKEN_TTL_MS: 7 * 24 * 60 * 60 * 1000,
} as const;
