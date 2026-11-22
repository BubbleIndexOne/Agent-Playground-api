import { SupportedModelProvider } from './domain.constants';

export interface ProviderProxyConfig {
  baseUrl: string;
  allowedPaths: RegExp[];
  buildHeaders: (apiKey: string) => Record<string, string>;
}

export const PROVIDER_CONFIGS: Record<SupportedModelProvider, ProviderProxyConfig> = {
  anthropic: {
    baseUrl: 'https://api.anthropic.com',
    allowedPaths: [/^\/v1\/messages$/],
    buildHeaders: (key: string) => ({
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    }),
  },
  openai: {
    baseUrl: 'https://api.openai.com',
    allowedPaths: [/^\/v1\/chat\/completions$/, /^\/v1\/responses$/],
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
    }),
  },
  google: {
    baseUrl: 'https://generativelanguage.googleapis.com',
    allowedPaths: [/^\/v1beta\/models\/[\w.-]+:(streamG|g)enerateContent$/],
    buildHeaders: (key: string) => ({
      'x-goog-api-key': key,
    }),
  },
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    allowedPaths: [/^\/v1\/chat\/completions$/],
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
    }),
  },
};
