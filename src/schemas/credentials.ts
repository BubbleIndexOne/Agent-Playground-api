import { z } from 'zod';
import {
  SUPPORTED_MODEL_PROVIDERS,
  type SupportedModelProvider,
} from '../constants/domain.constants';
import { PROVIDER_CONFIGS } from '../constants/proxy.constants';

export { SUPPORTED_MODEL_PROVIDERS, type SupportedModelProvider };

export const SaveModelCredentialSchema = z.object({
  apiKey: z.string().min(1, 'API key is required').trim(),
});

export type SaveModelCredentialInput = z.infer<typeof SaveModelCredentialSchema>;

/**
 * Validate format constraints per provider config before attempting upstream verification.
 */
export function validateProviderKeyFormat(
  provider: SupportedModelProvider,
  apiKey: string
): { valid: boolean; error?: string } {
  const config = PROVIDER_CONFIGS[provider];
  if (!config) {
    return { valid: false, error: `Unsupported provider "${provider}"` };
  }

  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { valid: false, error: 'API key cannot be empty' };
  }

  if (config.keyPrefix && !trimmed.startsWith(config.keyPrefix)) {
    return {
      valid: false,
      error: `${config.label} API key must start with "${config.keyPrefix}"`,
    };
  }

  if (trimmed.length < config.keyMinLength) {
    return {
      valid: false,
      error: `${config.label} API key must be at least ${config.keyMinLength} characters`,
    };
  }

  return { valid: true };
}

/**
 * Generates a masked preview of an API key for display in the UI without exposing the secret.
 */
export function generateModelCredentialPreview(
  provider: SupportedModelProvider,
  apiKey: string
): string {
  const config = PROVIDER_CONFIGS[provider];
  const trimmed = apiKey.trim();
  const last4 = trimmed.slice(-4);

  if (config?.keyPrefix) {
    return `${config.keyPrefix}••••${last4}`;
  }
  if (provider === 'google') {
    return `AIza••••${last4}`;
  }
  return `••••${last4}`;
}

/**
 * Validates a model provider API key against the provider's configured upstream endpoint.
 */
export async function testModelProviderKey(
  provider: SupportedModelProvider,
  apiKey: string
): Promise<{ ok: boolean; message: string; details?: any }> {
  const config = PROVIDER_CONFIGS[provider];
  if (!config) {
    return { ok: false, message: `Unsupported provider "${provider}"` };
  }

  const trimmed = apiKey.trim();
  try {
    const res = await fetch(`${config.baseUrl}${config.verifyPath}`, {
      method: 'GET',
      headers: config.buildHeaders(trimmed),
    });
    if (res.ok) {
      return { ok: true, message: `${config.label} API key verified successfully` };
    }
    const body: any = await res.json().catch(() => ({}));
    return {
      ok: false,
      message:
        body?.error?.message ||
        body?.message ||
        `${config.label} verification failed with status ${res.status}`,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: `Failed to contact ${config.label} API: ${err.message}`,
    };
  }
}
