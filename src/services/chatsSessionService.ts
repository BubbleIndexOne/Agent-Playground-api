import { query } from './database';
import { HTTPException } from 'hono/http-exception';
import { formatMessageRow } from './chatsMessageService';
import type {
  ChatSessionSummary,
  ChatSessionDetail,
  CreateChatSessionInput,
  UpdateChatSessionInput,
  ListChatsQuery,
  GetChatMessagesQuery,
  ChatMessage,
} from '../schemas/chats';

export async function listChats(
  userId: string,
  filters: ListChatsQuery,
): Promise<{ chats: ChatSessionSummary[]; total: number }> {
  const { agent_id, include_archived, limit, offset } = filters;

  const chatsRes = await query<{
    id: string;
    agent_id: string;
    title: string;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
    message_count: number;
    last_message_preview: string | null;
  }>(
    `SELECT 
       s.id,
       s.agent_id,
       s.title,
       s.is_archived,
       s.created_at,
       s.updated_at,
       coalesce(m.msg_count, 0)::int as message_count,
       m.last_content as last_message_preview
     FROM public.chat_sessions s
     LEFT JOIN LATERAL (
       SELECT 
         count(*)::int as msg_count,
         (SELECT substring(content from 1 for 120) FROM public.chat_messages WHERE chat_id = s.id ORDER BY created_at DESC LIMIT 1) as last_content
       FROM public.chat_messages
       WHERE chat_id = s.id
     ) m ON true
     WHERE s.user_id = $1
       AND ($2::uuid IS NULL OR s.agent_id = $2)
       AND ($3::boolean = true OR s.is_archived = false)
     ORDER BY s.updated_at DESC
     LIMIT $4 OFFSET $5`,
    [userId, agent_id || null, include_archived ?? false, limit, offset],
  );

  const countRes = await query<{ total: number }>(
    `SELECT count(*)::int as total
     FROM public.chat_sessions
     WHERE user_id = $1
       AND ($2::uuid IS NULL OR agent_id = $2)
       AND ($3::boolean = true OR is_archived = false)`,
    [userId, agent_id || null, include_archived ?? false],
  );

  const chats: ChatSessionSummary[] = chatsRes.rows.map((row) => ({
    id: row.id,
    agent_id: row.agent_id,
    title: row.title,
    message_count: Number(row.message_count),
    last_message_preview: row.last_message_preview
      ? row.last_message_preview.length >= 120
        ? `${row.last_message_preview}...`
        : row.last_message_preview
      : undefined,
    is_archived: Boolean(row.is_archived),
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  }));

  return {
    chats,
    total: Number(countRes.rows[0]?.total ?? 0),
  };
}

export async function createChat(
  userId: string,
  data: CreateChatSessionInput,
): Promise<ChatSessionDetail> {
  const { id, agent_id, title } = data;

  const agentRes = await query<{ id: string }>(
    'SELECT id FROM public.agents WHERE id = $1 AND owner_id = $2 LIMIT 1',
    [agent_id, userId],
  );

  if (agentRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Agent not found' });
  }

  const sessionId = id || crypto.randomUUID();
  const insertRes = await query<{
    id: string;
    user_id: string;
    agent_id: string;
    title: string;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `INSERT INTO public.chat_sessions (id, user_id, agent_id, title)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       updated_at = now()
     RETURNING *`,
    [sessionId, userId, agent_id, title || 'New Conversation'],
  );

  const row = insertRes.rows[0];
  return {
    id: row.id,
    agent_id: row.agent_id,
    title: row.title,
    message_count: 0,
    messages: [],
    is_archived: Boolean(row.is_archived),
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function getChatById(
  userId: string,
  chatId: string,
  filters: GetChatMessagesQuery,
): Promise<ChatSessionDetail> {
  const { limit, before } = filters;

  const sessionRes = await query<{
    id: string;
    agent_id: string;
    title: string;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, agent_id, title, is_archived, created_at, updated_at
     FROM public.chat_sessions
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [chatId, userId],
  );

  if (sessionRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Chat session not found' });
  }

  const session = sessionRes.rows[0];

  const messagesRes = await query(
    `SELECT id, chat_id, role, content, tool_calls_json, error_text, created_at
     FROM public.chat_messages
     WHERE chat_id = $1 AND user_id = $2
       AND ($3::timestamptz IS NULL OR created_at < $3)
     ORDER BY created_at ASC
     LIMIT $4`,
    [chatId, userId, before || null, limit],
  );

  const messages: ChatMessage[] = messagesRes.rows.map(formatMessageRow);

  return {
    id: session.id,
    agent_id: session.agent_id,
    title: session.title,
    message_count: messages.length,
    last_message_preview:
      messages.length > 0 ? messages[messages.length - 1].content.slice(0, 120) : undefined,
    is_archived: Boolean(session.is_archived),
    created_at: session.created_at ? new Date(session.created_at).toISOString() : new Date().toISOString(),
    updated_at: session.updated_at ? new Date(session.updated_at).toISOString() : new Date().toISOString(),
    messages,
  };
}

export async function updateChat(
  userId: string,
  chatId: string,
  data: UpdateChatSessionInput,
): Promise<{ id: string; title: string; updated_at: string }> {
  const { title, is_archived } = data;

  const checkRes = await query<{ id: string }>(
    'SELECT id FROM public.chat_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
    [chatId, userId],
  );

  if (checkRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Chat session not found' });
  }

  const updates: string[] = [];
  const values: any[] = [];
  let idx = 1;

  if (title !== undefined) {
    updates.push(`title = $${idx++}`);
    values.push(title);
  }
  if (is_archived !== undefined) {
    updates.push(`is_archived = $${idx++}`);
    values.push(is_archived);
  }

  let updatedSession;
  if (updates.length > 0) {
    values.push(chatId, userId);
    const updateSql = `
      UPDATE public.chat_sessions
      SET ${updates.join(', ')}
      WHERE id = $${idx++} AND user_id = $${idx++}
      RETURNING id, title, updated_at`;
    const res = await query(updateSql, values);
    updatedSession = res.rows[0];
  } else {
    const res = await query(
      'SELECT id, title, updated_at FROM public.chat_sessions WHERE id = $1 AND user_id = $2',
      [chatId, userId],
    );
    updatedSession = res.rows[0];
  }

  return {
    id: updatedSession.id,
    title: updatedSession.title,
    updated_at: new Date(updatedSession.updated_at).toISOString(),
  };
}

export async function deleteChat(userId: string, chatId: string): Promise<void> {
  const checkRes = await query<{ id: string }>(
    'SELECT id FROM public.chat_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
    [chatId, userId],
  );

  if (checkRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Chat session not found' });
  }

  await query('DELETE FROM public.chat_sessions WHERE id = $1 AND user_id = $2', [chatId, userId]);
}
