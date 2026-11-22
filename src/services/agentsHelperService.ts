import { query } from './database';
import { AttachedToolDetail, getDefaultBlobbie } from '../schemas/agents';

export async function fetchToolsForAgents(
  agentIds: string[],
  userId: string,
): Promise<Map<string, AttachedToolDetail[]>> {
  const result = new Map<string, AttachedToolDetail[]>();
  if (agentIds.length === 0) return result;

  for (const id of agentIds) {
    result.set(id, []);
  }

  const toolRows = await query<{
    agent_id: string;
    tool_id: string;
    name: string;
    pinned_version: number | null;
    current_version: number | null;
    status: string;
    type: 'client' | 'mcp';
  }>(
    `SELECT 
       at.agent_id,
       at.tool_id,
       at.pinned_version,
       t.name,
       coalesce(tv.version_number, 1) as current_version,
       t.status,
       t.type
     FROM public.agent_tools at
     JOIN public.tools t ON t.id = at.tool_id
     LEFT JOIN public.tool_versions tv ON tv.id = t.current_version_id
     WHERE at.agent_id = ANY($1::uuid[])
       AND (t.owner_id = $2 OR t.status IN ('registered', 'verified'))
     ORDER BY t.name ASC`,
    [agentIds, userId],
  );

  for (const row of toolRows.rows) {
    const list = result.get(row.agent_id) || [];
    list.push({
      tool_id: row.tool_id,
      name: row.name,
      pinned_version: row.pinned_version,
      current_version: row.current_version ?? 1,
      status: row.status,
      type: row.type,
    });
    result.set(row.agent_id, list);
  }

  return result;
}

export function formatAgentRow(row: any, tools: AttachedToolDetail[] = []) {
  const avatar =
    row.avatar_json && typeof row.avatar_json === 'object' && Object.keys(row.avatar_json).length > 0
      ? row.avatar_json
      : getDefaultBlobbie(row.name || row.id);

  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    system_prompt: row.system_prompt || '',
    source_preset_id: row.source_preset_id || null,
    model_provider: row.model_provider,
    model_id: row.model_id,
    model_params: row.model_params || {},
    avatar,
    attached_tools: tools,
    attached_connectors: Array.isArray(row.attached_connectors) ? row.attached_connectors : [],
    is_archived: Boolean(row.is_archived),
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}
