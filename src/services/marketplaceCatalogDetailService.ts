import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { REGEX_PATTERNS } from '../constants';

export async function getMarketplaceToolDetails(idOrSlug: string, user?: { id: string }) {
  const isUuid = REGEX_PATTERNS.UUID.test(idOrSlug);
  const condition = isUuid ? 't.id = $1' : 't.slug = $1';

  let result;
  try {
    result = await query(
      `SELECT t.id, t.owner_id, t.name, t.description, t.type, t.connector_type,
              t.visibility, t.slug, t.tags, t.install_count,
              coalesce(t.rating_avg, 0) as rating_avg, coalesce(t.rating_count, 0) as rating_count,
              t.allow_client_execution, t.is_mcp_hosted, t.mcp_hosting_status,
              t.is_archived, t.status, t.current_version_id, t.created_at, t.updated_at,
              p.handle as author_handle, p.display_name as author_name,
              tv.version_number as current_version_number,
              tv.schema_json, tv.capabilities_json, tv.code_hash, tv.test_results_json
       FROM public.tools t
       LEFT JOIN public.profiles p ON t.owner_id = p.id
       LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
       WHERE ${condition} AND t.is_archived = false
       LIMIT 1`,
      [idOrSlug],
    );
  } catch {
    result = await query(
      `SELECT t.id, t.owner_id, t.name, t.description, t.type, t.connector_type,
              t.is_public, t.allow_client_execution, t.is_archived, t.status,
              t.current_version_id, t.created_at, t.updated_at,
              tv.version_number as current_version_number,
              tv.schema_json, tv.capabilities_json, tv.code_hash, tv.test_results_json
       FROM public.tools t
       LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
       WHERE t.id = $1 AND t.is_archived = false
       LIMIT 1`,
      [idOrSlug],
    );
  }

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Tool "${idOrSlug}" not found in marketplace` });
  }

  const tool = result.rows[0];
  const isOwner = user?.id && tool.owner_id === user.id;
  const isVisible = tool.visibility === 'public' || tool.visibility === 'unlisted' || tool.is_public;
  if (!isVisible && !isOwner) {
    throw new HTTPException(404, { message: `Tool "${idOrSlug}" not found in marketplace` });
  }

  const versionsResult = await query(
    `SELECT id, version_number, schema_json, capabilities_json, code_hash, test_results_json, created_at
     FROM public.tool_versions
     WHERE tool_id = $1
     ORDER BY version_number DESC`,
    [tool.id],
  );

  let isInstalled = false;
  let pinnedVersionNumber: number | null = null;
  let hasConnectorConfigured = false;

  if (user?.id) {
    try {
      const installRes = await query<{ pinned_version_id: string }>(
        `SELECT pinned_version_id FROM public.tool_installs WHERE user_id = $1 AND tool_id = $2 LIMIT 1`,
        [user.id, tool.id],
      );
      if (installRes.rows.length > 0) {
        isInstalled = true;
        const pinnedVer = versionsResult.rows.find((v: any) => v.id === installRes.rows[0].pinned_version_id);
        pinnedVersionNumber = pinnedVer ? pinnedVer.version_number : null;
      }

      if (tool.connector_type) {
        const credRes = await query(
          `SELECT id FROM public.user_connector_credentials WHERE user_id = $1 AND connector_type = $2 LIMIT 1`,
          [user.id, tool.connector_type],
        );
        hasConnectorConfigured = credRes.rows.length > 0;
      }
    } catch {
      // ignore
    }
  }

  return {
    success: true,
    tool: {
      id: tool.id,
      name: tool.name,
      description: tool.description,
      slug: tool.slug || null,
      type: tool.type,
      connector_type: tool.connector_type || null,
      tags: tool.tags || [],
      install_count: tool.install_count || 0,
      rating_avg: Number(tool.rating_avg ?? 0),
      rating_count: Number(tool.rating_count ?? 0),
      is_installed: isInstalled,
      pinned_version_number: pinnedVersionNumber,
      allow_client_execution: Boolean(tool.allow_client_execution),
      is_mcp_hosted: Boolean(tool.is_mcp_hosted),
      mcp_hosting_status: tool.mcp_hosting_status || 'none',
      author: {
        id: tool.owner_id,
        handle: tool.author_handle || null,
        display_name: tool.author_name || 'Tool Author',
      },
      requires_connector: tool.connector_type || null,
      has_connector_configured: hasConnectorConfigured,
      current_version: {
        version_number: tool.current_version_number,
        schema_json: tool.schema_json,
        capabilities_json: tool.capabilities_json,
        code_hash: tool.code_hash,
        test_results_json: tool.test_results_json,
      },
      versions: versionsResult.rows,
      created_at: tool.created_at,
      updated_at: tool.updated_at,
    },
  };
}
