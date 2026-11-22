import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { REGEX_PATTERNS } from '../constants';

export async function getMarketplaceAgentDetails(idOrSlug: string, user?: { id: string } | null) {
  const isUuid = REGEX_PATTERNS.UUID.test(idOrSlug);
  const matchCondition = isUuid ? 'ma.id = $1' : 'ma.slug = $1';

  const maRes = await query<any>(
    `SELECT
       ma.id, ma.name, ma.slug, ma.role, ma.description, ma.avatar_json,
       ma.category, ma.tags, ma.install_count,
       coalesce(ma.rating_avg, 0) as rating_avg, coalesce(ma.rating_count, 0) as rating_count,
       ma.is_verified,
       ma.recommended_provider, ma.recommended_model_id,
       ma.current_version_number, ma.system_prompt, ma.status,
       ma.owner_id, ma.published_at, ma.created_at,
       pr.id AS author_id, pr.handle AS author_handle, pr.display_name AS author_display_name
     FROM public.marketplace_agents ma
     JOIN public.profiles pr ON pr.id = ma.owner_id
     WHERE ${matchCondition}
       AND (ma.status = 'published' OR (ma.owner_id = $2 AND $2 IS NOT NULL))
     LIMIT 1`,
    [idOrSlug, user?.id ?? null],
  );

  if (maRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Marketplace agent not found' });
  }

  const ma = maRes.rows[0];

  const toolDepRes = await query<{
    tool_id: string;
    tool_name: string;
    type: string;
    connector_type: string | null;
    mcp_hosting_status: string | null;
    required_version: number | null;
  }>(
    `SELECT
       t.id AS tool_id, t.name AS tool_name, t.type, t.connector_type,
       t.mcp_hosting_status, mat.required_version
     FROM public.marketplace_agent_tools mat
     JOIN public.tools t ON t.id = mat.tool_id
     WHERE mat.marketplace_agent_id = $1 AND mat.is_active = true`,
    [ma.id],
  );

  let installedToolIds: Set<string> = new Set();
  if (user?.id && toolDepRes.rows.length > 0) {
    const toolIds = toolDepRes.rows.map((r) => r.tool_id);
    const installRes = await query<{ tool_id: string }>(
      `SELECT tool_id FROM public.tool_installs WHERE user_id = $1 AND tool_id = ANY($2)`,
      [user.id, toolIds],
    );
    installedToolIds = new Set(installRes.rows.map((r) => r.tool_id));
  }

  const toolDependencies = toolDepRes.rows.map((t) => ({
    tool_id: t.tool_id,
    tool_name: t.tool_name,
    type: t.type,
    connector_type: t.connector_type ?? null,
    mcp_hosting_status: t.mcp_hosting_status ?? null,
    requires_connector: t.type === 'mcp',
    required_version: t.required_version ?? null,
    is_installed: installedToolIds.has(t.tool_id),
  }));

  return {
    success: true,
    agent: {
      id: ma.id,
      name: ma.name,
      slug: ma.slug,
      role: ma.role ?? '',
      description: ma.description,
      avatar_json: ma.avatar_json ?? null,
      category: ma.category,
      tags: ma.tags ?? [],
      install_count: Number(ma.install_count ?? 0),
      rating_avg: Number((ma as any).rating_avg ?? 0),
      rating_count: Number((ma as any).rating_count ?? 0),
      is_verified: Boolean(ma.is_verified),
      recommended_provider: ma.recommended_provider ?? null,
      recommended_model_id: ma.recommended_model_id ?? null,
      current_version_number: Number(ma.current_version_number ?? 1),
      system_prompt: ma.system_prompt ?? '',
      status: ma.status,
      tool_dependencies: toolDependencies,
      author: {
        id: ma.author_id,
        handle: ma.author_handle ?? null,
        display_name: ma.author_display_name ?? null,
      },
      published_at: ma.published_at,
      created_at: ma.created_at,
    },
  };
}

export async function getMarketplaceAgentVersions(maId: string, user?: { id: string } | null) {
  const maRes = await query<{ id: string; status: string; owner_id: string }>(
    `SELECT id, status, owner_id FROM public.marketplace_agents WHERE id = $1 LIMIT 1`,
    [maId],
  );

  if (maRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Marketplace agent not found' });
  }

  const ma = maRes.rows[0];
  const isPublished = ma.status === 'published';
  const isOwner = user?.id && ma.owner_id === user.id;

  if (!isPublished && !isOwner) {
    throw new HTTPException(404, { message: 'Marketplace agent not found' });
  }

  const versionsRes = await query<{
    id: string;
    version_number: number;
    changelog: string | null;
    tool_snapshot: any;
    published_at: string | null;
  }>(
    `SELECT id, version_number, changelog, tool_snapshot, published_at
     FROM public.marketplace_agent_versions
     WHERE marketplace_agent_id = $1
     ORDER BY version_number DESC`,
    [maId],
  );

  return {
    success: true,
    versions: versionsRes.rows.map((v) => ({
      id: v.id,
      version_number: v.version_number,
      changelog: v.changelog ?? null,
      tool_snapshot: v.tool_snapshot ?? [],
      published_at: v.published_at,
    })),
  };
}
