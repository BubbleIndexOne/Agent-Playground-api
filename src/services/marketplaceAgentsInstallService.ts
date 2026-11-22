import { HTTPException } from 'hono/http-exception';
import { withTransaction } from './database';
import { getDefaultBlobbie } from '../schemas/agents';

export async function installMarketplaceAgent(user: { id: string }, maId: string) {
  const result = await withTransaction(async (client) => {
    const maRes = await client.query<{
      id: string;
      name: string;
      slug: string;
      role: string;
      description: string;
      avatar_json: any;
      category: string;
      tags: string[];
      system_prompt: string;
      recommended_provider: string | null;
      recommended_model_id: string | null;
      status: string;
    }>(
      `SELECT id, name, slug, role, description, avatar_json, category, tags,
              system_prompt, recommended_provider, recommended_model_id, status
       FROM public.marketplace_agents
       WHERE id = $1
       LIMIT 1`,
      [maId],
    );

    if (maRes.rows.length === 0 || maRes.rows[0].status !== 'published') {
      throw new HTTPException(404, { message: 'Marketplace agent not found' });
    }

    const ma = maRes.rows[0];

    const toolsRes = await client.query<{
      tool_id: string;
      tool_name: string;
      type: string;
      connector_type: string | null;
      current_version_id: string | null;
      mcp_hosting_status: string | null;
      required_version: number | null;
    }>(
      `SELECT t.id AS tool_id, t.name AS tool_name, t.type, t.connector_type,
              t.current_version_id, t.mcp_hosting_status, mat.required_version
       FROM public.marketplace_agent_tools mat
       JOIN public.tools t ON t.id = mat.tool_id
       WHERE mat.marketplace_agent_id = $1 AND mat.is_active = true`,
      [maId],
    );

    const allTools = toolsRes.rows;

    let alreadyInstalledIds: Set<string> = new Set();
    if (allTools.length > 0) {
      const toolIds = allTools.map((t) => t.tool_id);
      const ownedRes = await client.query<{ tool_id: string }>(
        `SELECT tool_id FROM public.tool_installs WHERE user_id = $1 AND tool_id = ANY($2)`,
        [user.id, toolIds],
      );
      alreadyInstalledIds = new Set(ownedRes.rows.map((r) => r.tool_id));
    }

    const alreadyOwned: { tool_id: string; tool_name: string }[] = [];
    const toInstall: typeof allTools = [];
    const needsConnector: { tool_id: string; tool_name: string; connector_type: string; setup_url: string }[] = [];

    for (const tool of allTools) {
      if (alreadyInstalledIds.has(tool.tool_id)) {
        alreadyOwned.push({ tool_id: tool.tool_id, tool_name: tool.tool_name });
      } else if (tool.type === 'mcp') {
        needsConnector.push({
          tool_id: tool.tool_id,
          tool_name: tool.tool_name,
          connector_type: tool.connector_type ?? 'unknown',
          setup_url: `/settings/connectors/${tool.connector_type ?? 'mcp'}`,
        });
      } else {
        toInstall.push(tool);
      }
    }

    const autoInstalledTools: { tool_id: string; tool_name: string }[] = [];
    for (const tool of toInstall) {
      if (tool.current_version_id) {
        const installRes = await client.query(
          `INSERT INTO public.tool_installs (user_id, tool_id, pinned_version_id, installed_at)
           VALUES ($1, $2, $3, now())
           ON CONFLICT (user_id, tool_id) DO NOTHING
           RETURNING tool_id`,
          [user.id, tool.tool_id, tool.current_version_id],
        );
        if (installRes.rows.length > 0) {
          autoInstalledTools.push({ tool_id: tool.tool_id, tool_name: tool.tool_name });
          await client.query(
            `UPDATE public.tools SET install_count = install_count + 1 WHERE id = $1`,
            [tool.tool_id],
          );
        } else {
          alreadyOwned.push({ tool_id: tool.tool_id, tool_name: tool.tool_name });
        }
      }
    }

    const avatarJson =
      ma.avatar_json && Object.keys(ma.avatar_json).length > 0
        ? ma.avatar_json
        : getDefaultBlobbie(ma.name);

    const agentInsert = await client.query<{
      id: string;
      name: string;
      description: string;
      system_prompt: string;
      source_preset_id: string | null;
      model_provider: string;
      model_id: string;
      model_params: Record<string, unknown>;
      avatar_json: any;
      attached_connectors: string[];
      is_archived: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO public.agents (
         owner_id, name, description, system_prompt, source_preset_id,
         model_provider, model_id, model_params, avatar_json, attached_connectors,
         marketplace_agent_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, null, $5, $6, '{}'::jsonb, $7::jsonb, '[]'::jsonb, $8, now(), now())
       RETURNING *`,
      [
        user.id,
        ma.name,
        ma.description ?? '',
        ma.system_prompt ?? '',
        ma.recommended_provider ?? 'google',
        ma.recommended_model_id ?? 'gemini-2.5-flash',
        JSON.stringify(avatarJson),
        ma.id,
      ],
    );

    const newAgent = agentInsert.rows[0];

    for (const tool of allTools) {
      await client.query(
        `INSERT INTO public.agent_tools (agent_id, tool_id, pinned_version)
         VALUES ($1, $2, $3)
         ON CONFLICT (agent_id, tool_id) DO UPDATE SET pinned_version = EXCLUDED.pinned_version`,
        [newAgent.id, tool.tool_id, tool.required_version ?? null],
      );
    }

    await client.query(
      `UPDATE public.marketplace_agents SET install_count = install_count + 1 WHERE id = $1`,
      [maId],
    );

    return {
      agent: {
        id: newAgent.id,
        name: newAgent.name,
        description: newAgent.description,
        system_prompt: newAgent.system_prompt,
        model_provider: newAgent.model_provider,
        model_id: newAgent.model_id,
        model_params: newAgent.model_params || {},
        avatar: avatarJson,
        attached_tools: allTools.map((t) => ({
          tool_id: t.tool_id,
          name: t.tool_name,
          pinned_version: t.required_version ?? null,
          current_version: 1,
          status: 'registered',
          type: t.type as 'client' | 'mcp',
        })),
        attached_connectors: [],
        marketplace_agent_id: ma.id,
        is_archived: false,
        created_at: newAgent.created_at,
        updated_at: newAgent.updated_at,
      },
      auto_installed_tools: autoInstalledTools,
      already_owned_tools: alreadyOwned,
      needs_connector_setup: needsConnector,
    };
  });

  const response: any = {
    success: true,
    agent: result.agent,
    auto_installed_tools: result.auto_installed_tools,
    already_owned_tools: result.already_owned_tools,
    needs_connector_setup: result.needs_connector_setup,
  };

  if (result.needs_connector_setup.length > 0) {
    response.warning = `${result.needs_connector_setup.length} MCP tool(s) require connector credentials before they can be used.`;
  }

  return response;
}
