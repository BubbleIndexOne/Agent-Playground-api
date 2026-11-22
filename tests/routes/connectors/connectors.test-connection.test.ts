import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import { DEFAULT_DEV_VAULT_KEY } from '../../../src/constants';
import { createConnectorsApp, mockUser } from './connectors.fixtures';

describe('Connectors Test Connection (/connectors/:type/test)', () => {
  let app: ReturnType<typeof createConnectorsApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = createConnectorsApp({ VAULT_ENCRYPTION_KEY: DEFAULT_DEV_VAULT_KEY });
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
  });

  it('tests slack connection with supplied credentials in request body', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ok: true, team: 'AgentTeam', user: 'BotUser', team_id: 'T123' }),
        { status: 200 },
      ),
    );

    try {
      const res = await app.request('/connectors/slack/test', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ botToken: 'xoxb-valid-token' }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.details.team).toBe('AgentTeam');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns 400 when saved credentials cannot be decrypted', async () => {
    dbMocks.query.mockResolvedValueOnce({
      rows: [{ encrypted_payload: 'invalid-iv:invalid-cipher' }],
    });

    const res = await app.request('/connectors/slack/test', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid.jwt.token' },
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.message).toContain('Failed to decrypt or parse stored credentials');
  });
});
