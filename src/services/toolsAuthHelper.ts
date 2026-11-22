import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { timingSafeEqualStrings } from '../utils/crypto';

export async function checkIsAdmin(c: any): Promise<boolean> {
  const adminKey = c.req.header('x-admin-key');
  const expectedAdminKey =
    (c.env as { ADMIN_SECRET_KEY?: string } | undefined)?.ADMIN_SECRET_KEY ||
    process.env.ADMIN_SECRET_KEY;
  if (!expectedAdminKey || !adminKey) {
    return false;
  }
  return timingSafeEqualStrings(adminKey, expectedAdminKey);
}

export async function verifyToolAccess(toolId: string, user: { id: string }, isAdmin: boolean) {
  let result;
  try {
    result = await query<{
      id: string;
      owner_id: string;
      is_public: boolean;
      visibility?: string;
      allow_client_execution: boolean;
      status: string;
      is_archived: boolean;
    }>(
      'SELECT id, owner_id, is_public, visibility, allow_client_execution, status, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
      [toolId],
    );
  } catch {
    result = await query<{
      id: string;
      owner_id: string;
      is_public: boolean;
      status: string;
      is_archived: boolean;
    }>(
      'SELECT id, owner_id, is_public, status, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
      [toolId],
    );
  }

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = result.rows[0];
  if (tool.is_archived && !isAdmin) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const isOwner = tool.owner_id === user.id;
  const isPublicVerified =
    (tool.is_public || tool.visibility === 'public') &&
    (tool.status === 'verified' || tool.status === 'registered');

  if (!isOwner && !isAdmin && !isPublicVerified) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  return tool;
}
