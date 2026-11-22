import { query, withTransaction } from './database';
import { HTTPException } from 'hono/http-exception';
import { getDefaultBlobbie, CreateAgentInput, UpdateAgentInput, AgentResponse } from '../schemas/agents';
import { fetchToolsForAgents, formatAgentRow } from './agentsHelperService';

export async function createAgent(userId: string, data: CreateAgentInput): Promise<AgentResponse> {
  let provider = data.model_provider;
  let modelId = data.model_id;
  let modelParams = data.model_params || {};

  if (data.source_preset_id) {
    const presetRes = await query<{
      provider: string;
      model_id: string | null;
      params_json: Record<string, unknown>;
    }>(
      `SELECT provider, model_id, params_json 
       FROM public.model_presets 
       WHERE id = $1 AND (owner_id = $2 OR owner_id IS NULL)
       LIMIT 1`,
      [data.source_preset_id, userId],
    );

    if (presetRes.rows.length > 0) {
      const p = presetRes.rows[0];
      if (!provider) provider = p.provider as any;
      if (!modelId && p.model_id) modelId = p.model_id;
      if (Object.keys(modelParams).length === 0 && p.params_json) {
        modelParams = p.params_json;
      }
    }
  }

  if (!provider) provider = 'google';
  if (!modelId) modelId = 'gemini-2.5-flash';

  const avatar = data.avatar || getDefaultBlobbie(data.name);

  const agent = await withTransaction(async (client) => {
    const agentId = data.id || crypto.randomUUID();
    const insertRes = await client.query(
      `INSERT INTO public.agents (
         id, owner_id, name, description, system_prompt, source_preset_id,
         model_provider, model_id, model_params, avatar_json, attached_connectors
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         system_prompt = EXCLUDED.system_prompt,
         source_preset_id = EXCLUDED.source_preset_id,
         model_provider = EXCLUDED.model_provider,
         model_id = EXCLUDED.model_id,
         model_params = EXCLUDED.model_params,
         avatar_json = EXCLUDED.avatar_json,
         attached_connectors = EXCLUDED.attached_connectors,
         is_archived = false,
         updated_at = now()
       RETURNING *`,
      [
        agentId,
        userId,
        data.name,
        data.description || '',
        data.system_prompt || '',
        data.source_preset_id || null,
        provider,
        modelId,
        JSON.stringify(modelParams),
        JSON.stringify(avatar),
        JSON.stringify(data.attached_connectors || []),
      ],
    );

    const createdAgent = insertRes.rows[0];

    if (data.attached_tools && data.attached_tools.length > 0) {
      for (const tool of data.attached_tools) {
        await client.query(
          `INSERT INTO public.agent_tools (agent_id, tool_id, pinned_version)
           VALUES ($1, $2, $3)
           ON CONFLICT (agent_id, tool_id) DO UPDATE SET pinned_version = EXCLUDED.pinned_version`,
          [createdAgent.id, tool.tool_id, tool.pinned_version ?? null],
        );

        const toolMeta = await client.query<{ type: string; status: string; current_version_id: string }>(
          `SELECT type, status, current_version_id FROM public.tools WHERE id = $1 LIMIT 1`,
          [tool.tool_id],
        );
        if (toolMeta.rows.length > 0) {
          const { type, status, current_version_id } = toolMeta.rows[0];
          if (type === 'client' && ['registered', 'verified'].includes(status) && current_version_id) {
            const installRes = await client.query(
              `INSERT INTO public.tool_installs (user_id, tool_id, pinned_version_id, installed_at)
               VALUES ($1, $2, $3, now())
               ON CONFLICT (user_id, tool_id) DO NOTHING
               RETURNING *`,
              [userId, tool.tool_id, current_version_id],
            );
            if (installRes.rows.length > 0) {
              await client.query(
                `UPDATE public.tools SET install_count = install_count + 1 WHERE id = $1`,
                [tool.tool_id],
              );
            }
          }
        }
      }
    }

    return createdAgent;
  });

  const toolsMap = await fetchToolsForAgents([agent.id], userId);
  return formatAgentRow(agent, toolsMap.get(agent.id) || []);
}

export async function updateAgent(
  userId: string,
  agentId: string,
  data: UpdateAgentInput,
): Promise<AgentResponse> {
  const checkRes = await query<{ id: string }>(
    'SELECT id FROM public.agents WHERE id = $1 AND owner_id = $2 LIMIT 1',
    [agentId, userId],
  );

  if (checkRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Agent not found' });
  }

  const updated = await withTransaction(async (client) => {
    const updates: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (data.name !== undefined) {
      updates.push(`name = $${idx++}`);
      values.push(data.name);
    }
    if (data.description !== undefined) {
      updates.push(`description = $${idx++}`);
      values.push(data.description);
    }
    if (data.system_prompt !== undefined) {
      updates.push(`system_prompt = $${idx++}`);
      values.push(data.system_prompt);
    }
    if (data.source_preset_id !== undefined) {
      updates.push(`source_preset_id = $${idx++}`);
      values.push(data.source_preset_id);
    }
    if (data.model_provider !== undefined) {
      updates.push(`model_provider = $${idx++}`);
      values.push(data.model_provider);
    }
    if (data.model_id !== undefined) {
      updates.push(`model_id = $${idx++}`);
      values.push(data.model_id);
    }
    if (data.model_params !== undefined) {
      updates.push(`model_params = $${idx++}`);
      values.push(JSON.stringify(data.model_params));
    }
    if (data.avatar !== undefined) {
      updates.push(`avatar_json = $${idx++}`);
      values.push(JSON.stringify(data.avatar));
    }
    if (data.attached_connectors !== undefined) {
      updates.push(`attached_connectors = $${idx++}`);
      values.push(JSON.stringify(data.attached_connectors));
    }
    if (data.is_archived !== undefined) {
      updates.push(`is_archived = $${idx++}`);
      values.push(data.is_archived);
    }

    let updatedRow;
    if (updates.length > 0) {
      values.push(agentId, userId);
      const updateSql = `
        UPDATE public.agents
        SET ${updates.join(', ')}
        WHERE id = $${idx++} AND owner_id = $${idx++}
        RETURNING *`;
      const res = await client.query(updateSql, values);
      updatedRow = res.rows[0];
    } else {
      const res = await client.query(
        'SELECT * FROM public.agents WHERE id = $1 AND owner_id = $2',
        [agentId, userId],
      );
      updatedRow = res.rows[0];
    }

    if (data.attached_tools !== undefined) {
      await client.query('DELETE FROM public.agent_tools WHERE agent_id = $1', [agentId]);
      for (const tool of data.attached_tools) {
        await client.query(
          `INSERT INTO public.agent_tools (agent_id, tool_id, pinned_version)
           VALUES ($1, $2, $3)
           ON CONFLICT (agent_id, tool_id) DO UPDATE SET pinned_version = EXCLUDED.pinned_version`,
          [agentId, tool.tool_id, tool.pinned_version ?? null],
        );

        const toolMeta = await client.query<{ type: string; status: string; current_version_id: string }>(
          `SELECT type, status, current_version_id FROM public.tools WHERE id = $1 LIMIT 1`,
          [tool.tool_id],
        );
        if (toolMeta.rows.length > 0) {
          const { type, status, current_version_id } = toolMeta.rows[0];
          if (type === 'client' && ['registered', 'verified'].includes(status) && current_version_id) {
            const installRes = await client.query(
              `INSERT INTO public.tool_installs (user_id, tool_id, pinned_version_id, installed_at)
               VALUES ($1, $2, $3, now())
               ON CONFLICT (user_id, tool_id) DO NOTHING
               RETURNING *`,
              [userId, tool.tool_id, current_version_id],
            );
            if (installRes.rows.length > 0) {
              await client.query(
                `UPDATE public.tools SET install_count = install_count + 1 WHERE id = $1`,
                [tool.tool_id],
              );
            }
          }
        }
      }
    }

    return updatedRow;
  });

  const toolsMap = await fetchToolsForAgents([agentId], userId);
  return formatAgentRow(updated, toolsMap.get(agentId) || []);
}
