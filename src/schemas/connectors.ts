import { z } from 'zod';
import {
  CONNECTOR_CONFIGS,
  PostgresCredentialSchema,
  SlackCredentialSchema,
  SUPPORTED_CONNECTOR_TYPES,
  type SupportedConnectorType,
} from '../constants/connector.constants';

export {
  CONNECTOR_CONFIGS,
  PostgresCredentialSchema,
  SlackCredentialSchema,
  SUPPORTED_CONNECTOR_TYPES,
  type SupportedConnectorType,
};

export const CONNECTOR_SCHEMAS: Record<SupportedConnectorType, z.ZodTypeAny> = {
  postgres: CONNECTOR_CONFIGS.postgres.schema,
  slack: CONNECTOR_CONFIGS.slack.schema,
};

/**
 * Generates a sanitized, non-sensitive string preview of the credential
 * using the registered connector configuration.
 */
export function generateConnectorPreview(type: string, data: Record<string, any>): string {
  const config = CONNECTOR_CONFIGS[type as SupportedConnectorType];
  if (config) {
    return config.formatPreview(data);
  }
  return `${type} ••••`;
}
