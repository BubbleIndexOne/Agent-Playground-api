import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { chatsRouter } from '../../../src/routes/chats';

export function createChatsApp() {
  const app = new Hono();
  app.route('/chats', chatsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  return app;
}

export const mockUser = {
  id: 'user-uuid-111',
  sub: 'user-uuid-111',
  email: 'chat.owner@example.com',
};

export const sampleSessionRow = {
  id: '7b084922-261c-43f6-9fcf-bdf0716fa55a',
  user_id: 'user-uuid-111',
  agent_id: 'e4b2d184-722a-4632-a5e2-040212a42167',
  title: 'Quantum Algorithm Bounds',
  is_archived: false,
  created_at: '2026-11-15T09:25:00.000Z',
  updated_at: '2026-11-15T09:35:10.000Z',
  message_count: 2,
  last_message_preview: 'Regarding your calculation...',
};

export const sampleMessageRows = [
  {
    id: '11d1fa01-0941-4775-9ba4-f5a0b7774130',
    chat_id: '7b084922-261c-43f6-9fcf-bdf0716fa55a',
    user_id: 'user-uuid-111',
    role: 'user',
    content: 'Evaluate 42 * 17',
    tool_calls_json: [],
    error_text: null,
    created_at: '2026-11-15T09:25:02.000Z',
  },
  {
    id: '22d2fa02-0941-4775-9ba4-f5a0b7774131',
    chat_id: '7b084922-261c-43f6-9fcf-bdf0716fa55a',
    user_id: 'user-uuid-111',
    role: 'assistant',
    content: 'Regarding your calculation: 42 * 17 = 714',
    tool_calls_json: [
      {
        id: 'call_math_1',
        tool_id: '8a931920-58f1-4db8-bca7-8173426e2f42',
        tool_name: 'math_calculator',
        input: { expression: '42 * 17' },
        output: { result: 714 },
        duration_ms: 14,
        status: 'completed',
      },
    ],
    error_text: null,
    created_at: '2026-11-15T09:25:05.000Z',
  },
];
