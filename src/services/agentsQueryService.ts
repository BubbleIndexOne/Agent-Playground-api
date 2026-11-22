import { query } from './database';
import { HTTPException } from 'hono/http-exception';
import { fetchToolsForAgents, formatAgentRow } from './agentsHelperService';
import type { AgentResponse } from '../schemas/agents';

export async function listAgents(
  userId: string,
  includeArchived: boolean = false,
  search?: string,
): Promise<AgentResponse[]> {
  const searchPattern = search ? `%${search}%` : null;

  const res = await query(
    `SELECT 
       id, name, description, system_prompt, source_preset_id,
       model_provider, model_id, model_params, avatar_json,
       attached_connectors, is_archived, created_at, updated_at
     FROM public.agents
     WHERE owner_id = $1
       AND ($2::boolean = true OR is_archived = false)
       AND ($3::text IS NULL OR name ILIKE $3 OR description ILIKE $3)
     ORDER BY updated_at DESC`,
    [userId, includeArchived, searchPattern],
  );

  const agentIds = res.rows.map((r: any) => r.id);
  const toolsMap = await fetchToolsForAgents(agentIds, userId);

  return res.rows.map((row: any) =>
    formatAgentRow(row, toolsMap.get(row.id) || []),
  );
}

export async function getAgentById(userId: string, agentId: string): Promise<AgentResponse> {
  const res = await query(
    `SELECT 
       id, name, description, system_prompt, source_preset_id,
       model_provider, model_id, model_params, avatar_json,
       attached_connectors, is_archived, created_at, updated_at
     FROM public.agents
     WHERE id = $1 AND owner_id = $2
     LIMIT 1`,
    [agentId, userId],
  );

  if (res.rows.length === 0) {
    throw new HTTPException(404, { message: 'Agent not found' });
  }

  const toolsMap = await fetchToolsForAgents([agentId], userId);
  return formatAgentRow(res.rows[0], toolsMap.get(agentId) || []);
}

export async function deleteAgent(
  userId: string,
  agentId: string,
  hard: boolean = false,
): Promise<{ message: string }> {
  const checkRes = await query<{ id: string }>(
    'SELECT id FROM public.agents WHERE id = $1 AND owner_id = $2 LIMIT 1',
    [agentId, userId],
  );

  if (checkRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Agent not found' });
  }

  if (hard) {
    await query('DELETE FROM public.agents WHERE id = $1 AND owner_id = $2', [agentId, userId]);
    return { message: 'Agent permanently deleted' };
  } else {
    await query(
      'UPDATE public.agents SET is_archived = true WHERE id = $1 AND owner_id = $2',
      [agentId, userId],
    );
    return { message: 'Agent archived successfully' };
  }
}
