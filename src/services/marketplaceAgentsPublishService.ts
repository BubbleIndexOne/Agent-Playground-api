import { HTTPException } from 'hono/http-exception';
import { query, withTransaction } from './database';
import type { PublishAgentInput } from '../schemas/marketplaceAgents';

export type PublishAgentResult =
  | {
      success: true;
      message: string;
      marketplace_agent: {
        id: string;
        slug: string;
        status: string;
        mcp_tool_count: number;
        client_tool_count: number;
      };
    }
  | {
      success: false;
      statusCode: 422;
      message: string;
      invalid_tools: { id: string; name: string }[];
    };

export async function publishMarketplaceAgent(
  user: { id: string },
  body: PublishAgentInput,
): Promise<PublishAgentResult> {
  const agentRes = await query<{
    id: string;
    name: string;
    description: string | null;
    system_prompt: string | null;
    avatar_json: any;
    model_provider: string | null;
    model_id: string | null;
    owner_id: string;
  }>(
    `SELECT id, name, description, system_prompt, avatar_json, model_provider, model_id, owner_id
     FROM public.agents
     WHERE id = $1
     LIMIT 1`,
    [body.source_agent_id],
  );

  if (agentRes.rows.length === 0 || agentRes.rows[0].owner_id !== user.id) {
    throw new HTTPException(404, { message: 'Agent not found' });
  }

  const agent = agentRes.rows[0];

  const toolsRes = await query<{
    tool_id: string;
    tool_name: string;
    type: string;
    connector_type: string | null;
    status: string;
    is_public: boolean;
    pinned_version: number | null;
  }>(
    `SELECT t.id AS tool_id, t.name AS tool_name, t.type, t.connector_type, t.status, t.is_public, at2.pinned_version
     FROM public.agent_tools at2
     JOIN public.tools t ON t.id = at2.tool_id
     WHERE at2.agent_id = $1`,
    [agent.id],
  );

  const allTools = toolsRes.rows;

  const invalidTools = allTools.filter(
    (t) =>
      t.type !== 'mcp' &&
      (!(t.status === 'registered' || t.status === 'verified') || !t.is_public),
  );

  if (invalidTools.length > 0) {
    return {
      success: false,
      statusCode: 422,
      message: 'Some attached tools are not publicly available',
      invalid_tools: invalidTools.map((t) => ({ id: t.tool_id, name: t.tool_name })),
    };
  }

  const profileRes = await query<{ handle: string }>(
    `SELECT handle FROM public.profiles WHERE id = $1 LIMIT 1`,
    [user.id],
  );
  const handle = profileRes.rows[0]?.handle ?? user.id;

  const baseSlug =
    handle +
    '/' +
    agent.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

  let finalSlug = baseSlug;
  let suffix = 2;
  while (true) {
    const slugCheck = await query(
      `SELECT id FROM public.marketplace_agents WHERE slug = $1 LIMIT 1`,
      [finalSlug],
    );
    if (slugCheck.rows.length === 0) break;
    finalSlug = `${baseSlug}-${suffix++}`;
  }

  const mcpToolCount = allTools.filter((t) => t.type === 'mcp').length;
  const clientToolCount = allTools.filter((t) => t.type !== 'mcp').length;

  const result = await withTransaction(async (client) => {
    const maInsert = await client.query<{ id: string; slug: string; status: string }>(
      `INSERT INTO public.marketplace_agents (
         owner_id, source_agent_id, name, slug, role, description, category, tags, avatar_json,
         system_prompt, recommended_provider, recommended_model_id,
         status, current_version_number, install_count, is_verified, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9,
         $10, $11, $12,
         'pending_review', 1, 0, false, now(), now()
       ) RETURNING id, slug, status`,
      [
        user.id,
        agent.id,
        agent.name,
        finalSlug,
        body.role ?? '',
        body.description || agent.description || '',
        body.category,
        body.tags ?? [],
        agent.avatar_json ?? {},
        agent.system_prompt ?? '',
        agent.model_provider ?? 'google',
        agent.model_id ?? 'gemini-2.5-flash',
      ],
    );

    const maId = maInsert.rows[0].id;

    for (const tool of allTools) {
      await client.query(
        `INSERT INTO public.marketplace_agent_tools (marketplace_agent_id, tool_id, required_version, is_active)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (marketplace_agent_id, tool_id) DO NOTHING`,
        [maId, tool.tool_id, tool.pinned_version ?? null],
      );
    }

    const toolSnapshot = allTools.map((t) => ({
      tool_id: t.tool_id,
      name: t.tool_name,
      type: t.type,
    }));

    await client.query(
      `INSERT INTO public.marketplace_agent_versions (
         marketplace_agent_id, version_number, changelog,
         system_prompt_snapshot, tool_snapshot, published_by, published_at
       ) VALUES ($1, 1, $2, $3, $4::jsonb, $5, now())`,
      [
        maId,
        body.changelog ?? 'Initial release',
        agent.system_prompt ?? '',
        JSON.stringify(toolSnapshot),
        user.id,
      ],
    );

    return maInsert.rows[0];
  });

  return {
    success: true,
    message: 'Agent submitted for marketplace review',
    marketplace_agent: {
      id: result.id,
      slug: result.slug,
      status: result.status,
      mcp_tool_count: mcpToolCount,
      client_tool_count: clientToolCount,
    },
  };
}
