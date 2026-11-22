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
  createChatsApp,
  mockUser,
  sampleSessionRow,
  sampleMessageRows,
} from './chats.fixtures';

describe('Chat Sessions Lifecycle (/chats)', () => {
  let app: ReturnType<typeof createChatsApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = createChatsApp();
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
    dbMocks.withTransaction.mockImplementation(async (cb: any) => {
      const client = { query: dbMocks.query };
      return cb(client);
    });
  });

  describe('GET /chats', () => {
    it('returns conversation sessions with preview and message count', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [sampleSessionRow] })
        .mockResolvedValueOnce({ rows: [{ total: 1 }] });

      const res = await app.request('/chats', {
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.chats).toHaveLength(1);
      expect(body.chats[0].title).toBe('Quantum Algorithm Bounds');
      expect(body.chats[0].message_count).toBe(2);
      expect(body.total).toBe(1);
    });
  });

  describe('POST /chats', () => {
    it('creates a new chat session for an agent', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleSessionRow.agent_id }] })
        .mockResolvedValueOnce({ rows: [sampleSessionRow] });

      const res = await app.request('/chats', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          agent_id: sampleSessionRow.agent_id,
          title: 'Quantum Algorithm Bounds',
        }),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.chat.id).toBe(sampleSessionRow.id);
      expect(body.chat.title).toBe('Quantum Algorithm Bounds');
      expect(body.chat.messages).toEqual([]);
    });

    it('returns 404 when agent does not exist', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/chats', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          agent_id: '00000000-0000-0000-0000-000000000000',
          title: 'New Chat',
        }),
      });

      expect(res.status).toBe(404);
    });
  });

  describe('GET /chats/:id', () => {
    it('returns session with full chronological messages and tool traces', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [sampleSessionRow] })
        .mockResolvedValueOnce({ rows: sampleMessageRows });

      const res = await app.request(`/chats/${sampleSessionRow.id}`, {
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.chat.id).toBe(sampleSessionRow.id);
      expect(body.chat.messages).toHaveLength(2);
      expect(body.chat.messages[1].tool_calls).toHaveLength(1);
    });

    it('returns 404 if chat session does not exist', async () => {
      dbMocks.query.mockResolvedValueOnce({ rows: [] });

      const res = await app.request('/chats/00000000-0000-0000-0000-000000000000', {
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /chats/:id', () => {
    it('renames and updates chat session', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleSessionRow.id }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: sampleSessionRow.id,
              title: 'Renamed Chat',
              updated_at: '2026-11-15T09:40:00.000Z',
            },
          ],
        });

      const res = await app.request(`/chats/${sampleSessionRow.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Renamed Chat' }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.chat.title).toBe('Renamed Chat');
    });
  });

  describe('DELETE /chats/:id', () => {
    it('deletes chat session and cascades', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleSessionRow.id }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await app.request(`/chats/${sampleSessionRow.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid.jwt.token' },
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.message).toBe('Chat session deleted successfully');
    });
  });
});
