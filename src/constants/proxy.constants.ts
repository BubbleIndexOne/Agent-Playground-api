import { SupportedModelProvider } from './domain.constants';

export interface ProviderProxyConfig {
  label: string;
  baseUrl: string;
  allowedPaths: RegExp[];
  verifyPath: string;
  keyPrefix?: string;
  keyMinLength: number;
  buildHeaders: (apiKey: string) => Record<string, string>;
}

export const PROVIDER_CONFIGS: Record<SupportedModelProvider, ProviderProxyConfig> = {
  anthropic: {
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    allowedPaths: [/^\/v1\/messages$/],
    verifyPath: '/v1/models',
    keyPrefix: 'sk-ant-',
    keyMinLength: 15,
    buildHeaders: (key: string) => ({
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    }),
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com',
    allowedPaths: [/^\/v1\/chat\/completions$/, /^\/v1\/responses$/],
    verifyPath: '/v1/models',
    keyPrefix: 'sk-',
    keyMinLength: 15,
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
    }),
  },
  google: {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    allowedPaths: [/^\/v1beta\/models\/[\w.-]+:(streamG|g)enerateContent$/],
    verifyPath: '/v1beta/models?pageSize=1',
    keyMinLength: 15,
    buildHeaders: (key: string) => ({
      'x-goog-api-key': key,
    }),
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    allowedPaths: [/^\/v1\/chat\/completions$/],
    verifyPath: '/v1/models',
    keyPrefix: 'sk-',
    keyMinLength: 15,
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
    }),
  },
};
