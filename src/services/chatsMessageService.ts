import { query, withTransaction } from './database';
import { HTTPException } from 'hono/http-exception';
import type { ChatMessage, AddMessagesInput } from '../schemas/chats';

export function formatMessageRow(row: any): ChatMessage {
  return {
    id: row.id,
    chat_id: row.chat_id,
    role: row.role,
    content: row.content,
    tool_calls: Array.isArray(row.tool_calls_json) ? row.tool_calls_json : [],
    error: row.error_text ?? null,
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

export async function addMessagesToChat(
  userId: string,
  chatId: string,
  data: AddMessagesInput,
): Promise<ChatMessage[]> {
  const { messages: messageInputs } = data;

  const checkRes = await query<{ id: string }>(
    'SELECT id FROM public.chat_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
    [chatId, userId],
  );

  if (checkRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Chat session not found' });
  }

  return withTransaction(async (client) => {
    const results: ChatMessage[] = [];

    for (const m of messageInputs) {
      const id = m.id || crypto.randomUUID();
      const createdAt = m.created_at || new Date().toISOString();

      const insertRes = await client.query(
        `INSERT INTO public.chat_messages (
           id, chat_id, user_id, role, content, tool_calls_json, error_text, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET
           content = EXCLUDED.content,
           tool_calls_json = EXCLUDED.tool_calls_json,
           error_text = EXCLUDED.error_text
         RETURNING id, chat_id, role, content, tool_calls_json, error_text, created_at`,
        [
          id,
          chatId,
          userId,
          m.role,
          m.content,
          JSON.stringify(m.tool_calls || []),
          m.error || null,
          createdAt,
        ],
      );

      results.push(formatMessageRow(insertRes.rows[0]));
    }

    await client.query(
      'UPDATE public.chat_sessions SET updated_at = now() WHERE id = $1',
      [chatId],
    );

    return results;
  });
}

export async function deleteChatMessage(
  userId: string,
  chatId: string,
  messageId: string,
): Promise<void> {
  const checkRes = await query<{ id: string }>(
    'SELECT id FROM public.chat_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
    [chatId, userId],
  );

  if (checkRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Chat session not found' });
  }

  const deleteRes = await query(
    'DELETE FROM public.chat_messages WHERE id = $1 AND chat_id = $2 AND user_id = $3',
    [messageId, chatId, userId],
  );

  if (deleteRes.rowCount === 0) {
    throw new HTTPException(404, { message: 'Message not found' });
  }
}
