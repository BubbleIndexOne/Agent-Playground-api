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

describe('Agents CRUD Routes (/agents)', () => {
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

  describe('GET /agents', () => {
    it('returns active user agents with attached tools', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [sampleAgentRow] })
        .mockResolvedValueOnce({ rows: [sampleToolRow] });

      const res = await app.request('/agents', {
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.agents).toHaveLength(1);
      expect(body.agents[0].name).toBe('Dr. Elena Vance');
      expect(body.agents[0].attached_tools).toHaveLength(1);
    });

    it('returns 401 when token is missing', async () => {
      const res = await app.request('/agents');
      expect(res.status).toBe(401);
    });
  });

  describe('POST /agents', () => {
    it('creates an agent with avatar and attached tools', async () => {
      dbMocks.query
        .mockResolvedValueOnce({
          rows: [
            {
              provider: 'google',
              model_id: 'gemini-2.5-flash',
              params_json: { temperature: 0.2 },
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [sampleAgentRow] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [sampleToolRow] });

      const payload = {
        name: 'Dr. Elena Vance',
        description: 'Senior Quant Specialist',
        system_prompt: 'You analyze formulas rigorously.',
        source_preset_id: 'c1f72a44-8839-4d6b-9c29-379a0b18e69b',
        model_provider: 'google',
        model_id: 'gemini-2.5-flash',
        model_params: { temperature: 0.2 },
        avatar: sampleAgentRow.avatar_json,
        attached_tools: [{ tool_id: '8a931920-58f1-4db8-bca7-8173426e2f42', pinned_version: null }],
        attached_connectors: ['postgres'],
      };

      const res = await app.request('/agents', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id).toBe(sampleAgentRow.id);
      expect(body.name).toBe('Dr. Elena Vance');
    });

    it('generates a deterministic fallback Blobbie avatar if avatar is omitted', async () => {
      const agentWithoutAvatar = { ...sampleAgentRow, avatar_json: null };
      dbMocks.query
        .mockResolvedValueOnce({ rows: [agentWithoutAvatar] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/agents', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Fallback Bot' }),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.avatar).toBeDefined();
      expect(body.avatar.sides).toBe(0);
      expect(body.avatar.color).toMatch(/^#[0-9a-fA-F]{6}$/);
    });

    it('returns 400 when name is empty', async () => {
      const res = await app.request('/agents', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: '' }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe('GET /agents/:id', () => {
    it('returns agent details when agent exists', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [sampleAgentRow] })
        .mockResolvedValueOnce({ rows: [sampleToolRow] });

      const res = await app.request(`/agents/${sampleAgentRow.id}`, {
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.id).toBe(sampleAgentRow.id);
    });

    it('returns 404 when agent not found', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/agents/00000000-0000-0000-0000-000000000000', {
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /agents/:id', () => {
    it('soft deletes by default (is_archived = true)', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleAgentRow.id }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request(`/agents/${sampleAgentRow.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.message).toBe('Agent archived successfully');
    });

    it('hard deletes when hard=true query param is supplied', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleAgentRow.id }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request(`/agents/${sampleAgentRow.id}?hard=true`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.message).toBe('Agent permanently deleted');
    });
  });
});
