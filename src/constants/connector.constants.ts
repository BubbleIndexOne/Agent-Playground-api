import { z } from 'zod';
import {
  SUPPORTED_CONNECTOR_TYPES,
  type ConnectorType,
} from './domain.constants';

export type SupportedConnectorType = ConnectorType;

export interface ConnectorVerifyResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
}

export interface ConnectorConfig<T extends Record<string, any> = Record<string, any>> {
  label: string;
  schema: z.ZodType<T>;
  formatPreview: (data: T) => string;
  verify: (data: T) => Promise<ConnectorVerifyResult>;
}

export const PostgresCredentialSchema = z.object({
  host: z.string({ required_error: 'host is required' }).trim().min(1, 'host cannot be empty'),
  port: z.number().int().min(1).max(65535).default(5432),
  database: z.string({ required_error: 'database is required' }).trim().min(1, 'database cannot be empty'),
  user: z.string({ required_error: 'user is required' }).trim().min(1, 'user cannot be empty'),
  password: z.string({ required_error: 'password is required' }).min(1, 'password cannot be empty'),
  ssl: z.boolean().default(true),
});

export const SlackCredentialSchema = z.object({
  botToken: z
    .string({ required_error: 'botToken is required' })
    .trim()
    .min(1, 'botToken cannot be empty')
    .refine((val) => val.startsWith('xoxb-'), {
      message: 'botToken must start with "xoxb-"',
    }),
  signingSecret: z.string().trim().optional().nullable(),
});

export const CONNECTOR_CONFIGS: Record<SupportedConnectorType, ConnectorConfig<any>> = {
  postgres: {
    label: 'PostgreSQL',
    schema: PostgresCredentialSchema,
    formatPreview: (data) => {
      const port = data.port || 5432;
      return `${data.user}@${data.host}:${port}/${data.database}`;
    },
    verify: async (data) => {
      if (!data.host || !data.database || !data.user || !data.password) {
        return { ok: false, message: 'Incomplete postgres parameters' };
      }
      return { ok: true, message: 'Postgres credential structure validated' };
    },
  },
  slack: {
    label: 'Slack',
    schema: SlackCredentialSchema,
    formatPreview: (data) => {
      const token = String(data.botToken || '');
      const last4 = token.length >= 4 ? token.slice(-4) : '••••';
      return `xoxb-••••${last4}`;
    },
    verify: async (data) => {
      try {
        const res = await fetch('https://slack.com/api/auth.test', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${data.botToken}`,
            'Content-Type': 'application/json',
          },
        });
        const body: any = await res.json().catch(() => ({}));
        if (body.ok) {
          return {
            ok: true,
            message: 'Slack connection verified successfully',
            details: { team: body.team, user: body.user, team_id: body.team_id },
          };
        }
        return {
          ok: false,
          message: `Slack verification failed: ${body.error || 'invalid_auth'}`,
        };
      } catch (err: any) {
        return { ok: false, message: `Failed to contact Slack API: ${err.message}` };
      }
    },
  },
};

export { SUPPORTED_CONNECTOR_TYPES };
