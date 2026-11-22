import { query } from './database';
import {
  CONNECTOR_SCHEMAS,
  generateConnectorPreview,
  SUPPORTED_CONNECTOR_TYPES,
  SupportedConnectorType,
} from '../schemas/connectors';
import { encryptVaultPayload, decryptVaultPayload, DEFAULT_DEV_VAULT_KEY } from '../utils/vault';
import { HTTPException } from 'hono/http-exception';

export function getVaultKey(env: any): string | undefined {
  const key =
    env?.VAULT_ENCRYPTION_KEY ||
    env?.PROD_VAULT_ENCRYPTION_KEY ||
    env?.DEV_VAULT_ENCRYPTION_KEY ||
    process.env.VAULT_ENCRYPTION_KEY ||
    process.env.PROD_VAULT_ENCRYPTION_KEY ||
    process.env.DEV_VAULT_ENCRYPTION_KEY;

  if (key) return key;

  if (env?.ENVIRONMENT === 'dev' || process.env.ENVIRONMENT === 'dev') {
    return DEFAULT_DEV_VAULT_KEY;
  }

  return undefined;
}

export async function testConnectorConnection(
  type: SupportedConnectorType,
  data: Record<string, any>,
): Promise<{ ok: boolean; message: string; details?: any }> {
  if (type === 'slack') {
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
      return { ok: false, message: `Slack verification failed: ${body.error || 'invalid_auth'}` };
    } catch (err: any) {
      return { ok: false, message: `Failed to contact Slack API: ${err.message}` };
    }
  }

  if (type === 'postgres') {
    if (!data.host || !data.database || !data.user || !data.password) {
      return { ok: false, message: 'Incomplete postgres parameters' };
    }
    return { ok: true, message: 'Postgres credential structure validated' };
  }

  return { ok: true, message: 'Configuration validated' };
}

export async function listUserConnectors(userId: string) {
  try {
    let result;
    try {
      result = await query<{
        id: string;
        connector_type: string;
        preview: string | null;
        key_version: number;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id, connector_type, preview, key_version, created_at, updated_at
         FROM public.user_connector_credentials
         WHERE user_id = $1 AND (kind = 'connector' OR kind IS NULL)
         ORDER BY connector_type ASC`,
        [userId],
      );
    } catch (dbErr: any) {
      if (dbErr.code === '42703' || dbErr.code === '42P10') {
        result = await query<{
          id: string;
          connector_type: string;
          preview: string | null;
          key_version: number;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT id, connector_type, preview, key_version, created_at, updated_at
           FROM public.user_connector_credentials
           WHERE user_id = $1
           ORDER BY connector_type ASC`,
          [userId],
        );
      } else {
        throw dbErr;
      }
    }
    return result.rows;
  } catch (err: any) {
    console.error('[Connectors GET error]', err);
    throw new HTTPException(500, { message: 'Database error retrieving connectors' });
  }
}

export async function saveConnectorCredentials(
  userId: string,
  type: SupportedConnectorType,
  data: Record<string, any>,
  env: any,
  shouldVerify: boolean = false,
) {
  if (shouldVerify) {
    const verification = await testConnectorConnection(type, data);
    if (!verification.ok) {
      throw new HTTPException(400, { message: verification.message });
    }
  }

  const preview = generateConnectorPreview(type, data);
  const vaultKey = getVaultKey(env);
  if (!vaultKey) {
    throw new HTTPException(500, { message: 'Vault encryption key is not configured' });
  }

  let encryptedPayload: string;
  try {
    encryptedPayload = await encryptVaultPayload(JSON.stringify(data), vaultKey);
  } catch (err: any) {
    console.error('[Connectors Vault Encryption Error]', err);
    throw new HTTPException(500, { message: 'Vault encryption failed' });
  }

  let result;
  try {
    result = await query<{
      id: string;
      connector_type: string;
      preview: string;
      key_version: number;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO public.user_connector_credentials 
         (user_id, kind, connector_type, encrypted_payload, preview, key_version, updated_at)
       VALUES ($1, 'connector', $2, $3, $4, 1, now())
       ON CONFLICT (user_id, kind, connector_type)
       DO UPDATE SET
         encrypted_payload = excluded.encrypted_payload,
         preview = excluded.preview,
         key_version = excluded.key_version,
         updated_at = now()
       RETURNING id, connector_type, preview, key_version, created_at, updated_at`,
      [userId, type, encryptedPayload, preview],
    );
  } catch (err1: any) {
    if (err1.code === '42703' || err1.code === '42P10') {
      try {
        result = await query<{
          id: string;
          connector_type: string;
          preview: string;
          key_version: number;
          created_at: string;
          updated_at: string;
        }>(
          `INSERT INTO public.user_connector_credentials 
             (user_id, connector_type, encrypted_payload, preview, key_version, updated_at)
           VALUES ($1, $2, $3, $4, 1, now())
           ON CONFLICT (user_id, connector_type)
           DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             preview = excluded.preview,
             key_version = excluded.key_version,
             updated_at = now()
           RETURNING id, connector_type, preview, key_version, created_at, updated_at`,
          [userId, type, encryptedPayload, preview],
        );
      } catch (err2: any) {
        try {
          const existing = await query<{ id: string }>(
            `SELECT id FROM public.user_connector_credentials WHERE user_id = $1 AND connector_type = $2 LIMIT 1`,
            [userId, type],
          );

          if (existing.rows.length > 0) {
            result = await query<{
              id: string;
              connector_type: string;
              preview: string;
              key_version: number;
              created_at: string;
              updated_at: string;
            }>(
              `UPDATE public.user_connector_credentials
               SET encrypted_payload = $3, preview = $4, key_version = 1, updated_at = now()
               WHERE user_id = $1 AND connector_type = $2
               RETURNING id, connector_type, preview, key_version, created_at, updated_at`,
              [userId, type, encryptedPayload, preview],
            );
          } else {
            result = await query<{
              id: string;
              connector_type: string;
              preview: string;
              key_version: number;
              created_at: string;
              updated_at: string;
            }>(
              `INSERT INTO public.user_connector_credentials
                 (user_id, connector_type, encrypted_payload, preview, key_version, updated_at)
               VALUES ($1, $2, $3, $4, 1, now())
               RETURNING id, connector_type, preview, key_version, created_at, updated_at`,
              [userId, type, encryptedPayload, preview],
            );
          }
        } catch (finalErr: any) {
          console.error('[Connectors DB Error]', finalErr);
          throw new HTTPException(500, { message: 'Database error saving credentials' });
        }
      }
    } else {
      console.error('[Connectors DB Error]', err1);
      throw new HTTPException(500, { message: 'Database error saving credentials' });
    }
  }

  return result.rows[0];
}

export async function deleteConnectorCredentials(userId: string, type: string) {
  try {
    const result = await query<{ id: string; connector_type: string }>(
      `DELETE FROM public.user_connector_credentials
       WHERE user_id = $1 AND connector_type = $2 AND (kind = 'connector' OR kind IS NULL)
       RETURNING id, connector_type`,
      [userId, type],
    );

    if (result.rows.length === 0) {
      throw new HTTPException(404, {
        message: `No credentials configured for connector type "${type}"`,
      });
    }

    return true;
  } catch (err: any) {
    if (err instanceof HTTPException) throw err;
    console.error('[Connectors DELETE error]', err);
    throw new HTTPException(500, { message: 'Database error deleting credentials' });
  }
}

export async function getDecryptedConnectorCredentials(
  userId: string,
  type: SupportedConnectorType,
  env: any,
): Promise<Record<string, any>> {
  const saved = await query<{ encrypted_payload: string }>(
    `SELECT encrypted_payload FROM public.user_connector_credentials
     WHERE user_id = $1 AND connector_type = $2 LIMIT 1`,
    [userId, type],
  );
  if (saved.rows.length === 0) {
    throw new HTTPException(404, {
      message: `No credentials found to test for connector "${type}". Please supply credentials in the request body.`,
    });
  }
  const vaultKey = getVaultKey(env);
  if (!vaultKey) {
    throw new HTTPException(500, { message: 'Vault encryption key is not configured' });
  }
  let decrypted: string;
  try {
    decrypted = await decryptVaultPayload(saved.rows[0].encrypted_payload, vaultKey);
    return JSON.parse(decrypted);
  } catch {
    throw new HTTPException(400, {
      message: `Failed to decrypt or parse stored credentials for connector "${type}"`,
    });
  }
}
