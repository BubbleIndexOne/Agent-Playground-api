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

describe('Chat Messages Operations (/chats/:id/messages)', () => {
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

  describe('POST /chats/:id/messages', () => {
    it('appends batch of messages and bumps updated_at', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleSessionRow.id }] })
        .mockResolvedValueOnce({ rows: [sampleMessageRows[0]] })
        .mockResolvedValueOnce({ rows: [sampleMessageRows[1]] })
        .mockResolvedValueOnce({ rows: [] });

      const payload = {
        messages: [
          { role: 'user', content: 'Evaluate 42 * 17' },
          {
            role: 'assistant',
            content: 'Regarding your calculation: 42 * 17 = 714',
            tool_calls: sampleMessageRows[1].tool_calls_json,
          },
        ],
      };

      const res = await app.request(`/chats/${sampleSessionRow.id}/messages`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.count).toBe(2);
      expect(body.messages).toHaveLength(2);
    });
  });

  describe('DELETE /chats/:id/messages/:messageId', () => {
    it('removes an individual message from the thread', async () => {
      dbMocks.query
        .mockResolvedValueOnce({ rows: [{ id: sampleSessionRow.id }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await app.request(
        `/chats/${sampleSessionRow.id}/messages/${sampleMessageRows[0].id}`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer valid.jwt.token' },
        },
      );

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.message).toBe('Message removed');
    });
  });
});
