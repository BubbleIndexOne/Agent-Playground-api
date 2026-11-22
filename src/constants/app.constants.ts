export const APP_CONSTANTS = {
  DEFAULT_PORT: 3000,
  SWAGGER_DOCS_PATH: '/api/docs',
  SWAGGER_TITLE: 'Agent Playground Backend API',
  SWAGGER_DESCRIPTION:
    'API documentation for Agent Playground backend service',
  SWAGGER_VERSION: '1.0',
} as const;

export const HEALTH_CONSTANTS = {
  TAG: 'health',
  STATUS_OK: 'ok',
  STATUS_CONNECTED: 'connected',
  STATUS_UNAVAILABLE: 'unavailable',
} as const;

export const DATABASE_CONSTANTS = {
  DEFAULT_MAX_POOL_CONNECTIONS: 5,
  DEFAULT_IDLE_TIMEOUT_MS: 30000,
  DEFAULT_CONNECTION_TIMEOUT_MS: 5000,
  DEFAULT_QUERY_TIMEOUT_MS: 5000,
  DEFAULT_STATEMENT_TIMEOUT_MS: 5000,
  MIGRATIONS_TABLE: '_migrations',
  TARGET_ENV_DEV: 'dev',
  TARGET_ENV_PROD: 'prod',
  TARGET_ENV_PRODUCTION: 'production',
  NOW_QUERY: 'SELECT NOW() as current_time',
} as const;

export const VAULT_CONSTANTS = {
  /** Deterministic 32-byte fallback master key used ONLY for local dev/testing environments when VAULT_ENCRYPTION_KEY is unset. */
  DEFAULT_DEV_VAULT_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
} as const;

export const DEFAULT_DEV_VAULT_KEY = VAULT_CONSTANTS.DEFAULT_DEV_VAULT_KEY;

export const DEFAULT_MODEL_CONFIGS = {
  temperature: 1.0,
  topP: 1.0,
  topK: 40,
  presencePenalty: 0.0,
  frequencyPenalty: 0.0,
} as const;

export const PAGINATION_CONSTANTS = {
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
  DEFAULT_SORT: 'popular',
} as const;
