import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import {
  CreateChatSessionSchema,
  UpdateChatSessionSchema,
  ListChatsQuerySchema,
  GetChatMessagesQuerySchema,
  AddMessagesSchema,
} from '../schemas/chats';
import {
  listChats,
  createChat,
  getChatById,
  updateChat,
  deleteChat,
  addMessagesToChat,
  deleteChatMessage,
} from '../services/chatsService';

export const chatsRouter = new Hono();

chatsRouter.use('*', requireAuth);

// ─── GET /chats ──────────────────────────────────────────────────────────────

chatsRouter.get(
  '/',
  zValidator('query', ListChatsQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const filters = c.req.valid('query');
    const result = await listChats(user.id, filters);
    return c.json({ success: true, ...result });
  },
);

// ─── POST /chats ─────────────────────────────────────────────────────────────

chatsRouter.post(
  '/',
  zValidator('json', CreateChatSessionSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const data = c.req.valid('json');
    const chat = await createChat(user.id, data);
    return c.json({ success: true, chat }, 201);
  },
);

// ─── GET /chats/:id ──────────────────────────────────────────────────────────

chatsRouter.get(
  '/:id',
  zValidator('query', GetChatMessagesQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const chatId = c.req.param('id');
    const filters = c.req.valid('query');
    const chat = await getChatById(user.id, chatId, filters);
    return c.json({ success: true, chat });
  },
);

// ─── PATCH /chats/:id ────────────────────────────────────────────────────────

chatsRouter.patch(
  '/:id',
  zValidator('json', UpdateChatSessionSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const chatId = c.req.param('id');
    const data = c.req.valid('json');
    const updated = await updateChat(user.id, chatId, data);
    return c.json({ success: true, chat: updated });
  },
);

// ─── DELETE /chats/:id ───────────────────────────────────────────────────────

chatsRouter.delete('/:id', async (c) => {
  const user = c.get('user');
  const chatId = c.req.param('id');
  await deleteChat(user.id, chatId);
  return c.json({ success: true, message: 'Chat session deleted successfully' });
});

// ─── POST /chats/:id/messages ────────────────────────────────────────────────

chatsRouter.post(
  '/:id/messages',
  zValidator('json', AddMessagesSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const chatId = c.req.param('id');
    const data = c.req.valid('json');
    const messages = await addMessagesToChat(user.id, chatId, data);
    return c.json({ success: true, count: messages.length, messages }, 201);
  },
);

// ─── DELETE /chats/:id/messages/:messageId ───────────────────────────────────

chatsRouter.delete('/:id/messages/:messageId', async (c) => {
  const user = c.get('user');
  const chatId = c.req.param('id');
  const messageId = c.req.param('messageId');
  await deleteChatMessage(user.id, chatId, messageId);
  return c.json({ success: true, message: 'Message removed' });
});
