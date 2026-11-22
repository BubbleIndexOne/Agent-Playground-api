import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
  withTransaction: vi.fn(),
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
  withTransaction: dbMocks.withTransaction,
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import {
  createAgentsApp,
  mockUser,
  sampleAgentRow,
  sampleToolRow,
} from './agents.fixtures';

describe('Agents Import & Export (/agents)', () => {
  let app: ReturnType<typeof createAgentsApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    dbMocks.withTransaction.mockReset();
    jwtMocks.verifyAccessToken.mockReset();

    app = createAgentsApp();
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
    dbMocks.withTransaction.mockImplementation(async (cb: any) => {
      const client = { query: dbMocks.query };
      return cb(client);
    });
  });

  describe('POST /agents/export', () => {
    it('exports all active user agents as a bundle', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [sampleAgentRow] })
        .mockResolvedValueOnce({ rows: [sampleToolRow] });

      const res = await app.request('/agents/export', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.version).toBe(1);
      expect(body.exported_at).toBeDefined();
      expect(body.agents).toHaveLength(1);
    });
  });

  describe('POST /agents/import', () => {
    it('imports agents in a batch transaction', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [sampleAgentRow] })
        .mockResolvedValueOnce({ rows: [sampleToolRow] });

      const res = await app.request('/agents/import', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          agents: [
            {
              id: sampleAgentRow.id,
              name: 'Imported Agent',
              description: 'Imported Bio',
              system_prompt: 'System prompt',
            },
          ],
        }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.count).toBe(1);
      expect(body.agents[0].id).toBe(sampleAgentRow.id);
    });
  });
});
