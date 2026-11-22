import { query } from './database';
import type { MarketplaceQuery } from '../schemas/marketplace';

export interface MarketplaceToolListing {
  success: boolean;
  tools: any[];
  pagination: {
    limit: number;
    has_more: boolean;
    next_cursor: string | null;
  };
}

export async function listMarketplaceTools(
  filters: MarketplaceQuery,
  user?: { id: string },
): Promise<MarketplaceToolListing> {
  const conditions: string[] = [
    't.is_archived = false',
    "(t.visibility = 'public' OR t.is_public = true)",
    "(t.status = 'registered' OR t.status = 'verified')",
  ];
  const params: any[] = [];
  let paramIdx = 1;

  if (filters.q && filters.q.trim() !== '') {
    conditions.push(
      `(to_tsvector('english', t.name || ' ' || coalesce(t.description, '')) @@ websearch_to_tsquery('english', $${paramIdx}) OR t.name ILIKE $${paramIdx + 1} OR coalesce(t.description, '') ILIKE $${paramIdx + 1})`,
    );
    params.push(filters.q.trim());
    params.push(`%${filters.q.trim()}%`);
    paramIdx += 2;
  }

  if (filters.type) {
    conditions.push(`t.type = $${paramIdx++}`);
    params.push(filters.type);
  }

  if (filters.connector) {
    conditions.push(`t.connector_type = $${paramIdx++}`);
    params.push(filters.connector);
  }

  if (filters.tag) {
    conditions.push(`$${paramIdx++} = ANY(t.tags)`);
    params.push(filters.tag);
  }

  if (filters.hosting_tier === 'mcp') {
    conditions.push('t.is_mcp_hosted = true');
  } else if (filters.hosting_tier === 'client') {
    conditions.push('(t.is_mcp_hosted = false AND t.allow_client_execution = true)');
  }

  let orderBy = 'ORDER BY coalesce(t.install_count, 0) DESC, t.updated_at DESC';
  if (filters.sort === 'recent') {
    orderBy = 'ORDER BY t.created_at DESC';
  } else if (filters.sort === 'name') {
    orderBy = 'ORDER BY t.name ASC';
  }

  let offset = 0;
  if (filters.cursor) {
    try {
      const decoded = Buffer.from(filters.cursor, 'base64').toString('utf8');
      const parsedOffset = parseInt(decoded, 10);
      if (!isNaN(parsedOffset) && parsedOffset >= 0) {
        offset = parsedOffset;
      }
    } catch {
      // Ignore invalid cursor
    }
  }

  const limit = filters.limit || 20;
  params.push(limit + 1);
  const limitIdx = paramIdx++;
  params.push(offset);
  const offsetIdx = paramIdx++;

  let result;
  try {
    const sql = `
      SELECT t.id, t.owner_id, t.name, t.description, t.type, t.connector_type,
             t.visibility, t.slug, t.tags, t.install_count,
             coalesce(t.rating_avg, 0) as rating_avg, coalesce(t.rating_count, 0) as rating_count,
             t.allow_client_execution, t.is_mcp_hosted, t.mcp_hosting_status,
             t.created_at, t.updated_at,
             p.handle as author_handle, p.display_name as author_name,
             tv.version_number as current_version_number,
             tv.capabilities_json, tv.test_results_json
      FROM public.tools t
      LEFT JOIN public.profiles p ON t.owner_id = p.id
      LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
      WHERE ${conditions.join(' AND ')}
      ${orderBy}
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;
    result = await query(sql, params);
  } catch {
    const fallbackSql = `
      SELECT t.id, t.owner_id, t.name, t.description, t.type, t.connector_type,
             t.is_public, t.allow_client_execution, t.created_at, t.updated_at,
             tv.version_number as current_version_number,
             tv.capabilities_json, tv.test_results_json
      FROM public.tools t
      LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
      WHERE ${conditions.join(' AND ')}
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;
    result = await query(fallbackSql, params);
  }

  const rows = result.rows;
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? Buffer.from(String(offset + limit)).toString('base64') : null;

  let userConnectors: Set<string> = new Set();
  let installedToolIds: Set<string> = new Set();

  if (user?.id) {
    try {
      const credRes = await query<{ connector_type: string }>(
        `SELECT connector_type FROM public.user_connector_credentials WHERE user_id = $1`,
        [user.id],
      );
      userConnectors = new Set(credRes.rows.map((r) => r.connector_type));

      const installRes = await query<{ tool_id: string }>(
        `SELECT tool_id FROM public.tool_installs WHERE user_id = $1`,
        [user.id],
      );
      installedToolIds = new Set(installRes.rows.map((r) => r.tool_id));
    } catch {
      // ignore
    }
  }

  const tools = items.map((t: any) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    slug: t.slug || null,
    type: t.type,
    connector_type: t.connector_type || null,
    tags: t.tags || [],
    install_count: t.install_count || 0,
    rating_avg: Number(t.rating_avg ?? 0),
    rating_count: Number(t.rating_count ?? 0),
    is_installed: installedToolIds.has(t.id),
    allow_client_execution: Boolean(t.allow_client_execution),
    is_mcp_hosted: Boolean(t.is_mcp_hosted),
    mcp_hosting_status: t.mcp_hosting_status || 'none',
    author: {
      id: t.owner_id,
      handle: t.author_handle || null,
      display_name: t.author_name || 'Tool Author',
    },
    requires_connector: t.connector_type || null,
    has_connector_configured: t.connector_type ? userConnectors.has(t.connector_type) : false,
    capabilities: Array.isArray(t.capabilities_json) ? t.capabilities_json : [],
    created_at: t.created_at,
    updated_at: t.updated_at,
  }));

  return {
    success: true,
    tools,
    pagination: {
      limit,
      has_more: hasMore,
      next_cursor: nextCursor,
    },
  };
}
