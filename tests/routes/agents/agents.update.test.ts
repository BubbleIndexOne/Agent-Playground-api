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

describe('Agents PATCH & Auto-Install (/agents/:id)', () => {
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

  it('updates agent and re-links attached tools', async () => {
    const updatedAgent = { ...sampleAgentRow, name: 'Dr. Elena Vance (Updated)' };
    dbMocks.query
      .mockResolvedValueOnce({ rows: [{ id: sampleAgentRow.id }] })
      .mockResolvedValueOnce({ rows: [updatedAgent] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [sampleToolRow] });

    const res = await app.request(`/agents/${sampleAgentRow.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Dr. Elena Vance (Updated)',
        attached_tools: [{ tool_id: sampleToolRow.tool_id, pinned_version: 1 }],
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Dr. Elena Vance (Updated)');
  });

  it('auto-installs client marketplace tool and increments install_count on attachment', async () => {
    const updatedAgent = { ...sampleAgentRow, name: 'Dr. Elena Vance' };
    dbMocks.query
      .mockResolvedValueOnce({ rows: [{ id: sampleAgentRow.id }] })
      .mockResolvedValueOnce({ rows: [updatedAgent] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            type: 'client',
            status: 'registered',
            current_version_id: 'tool-version-uuid-1',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ tool_id: sampleToolRow.tool_id }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [sampleToolRow] });

    const res = await app.request(`/agents/${sampleAgentRow.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        attached_tools: [{ tool_id: sampleToolRow.tool_id, pinned_version: 1 }],
      }),
    });

    expect(res.status).toBe(200);
    expect(dbMocks.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE public.tools SET install_count = install_count + 1'),
      [sampleToolRow.tool_id],
    );
  });

  it('returns 404 if agent to update does not exist', async () => {
    dbMocks.query.mockResolvedValueOnce({ rows: [] });

    const res = await app.request('/agents/00000000-0000-0000-0000-000000000000', {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'New Name' }),
    });

    expect(res.status).toBe(404);
  });
});
