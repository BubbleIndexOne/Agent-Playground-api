import { query } from './database';
import type { MarketplaceAgentQuery } from '../schemas/marketplaceAgents';

export async function listMarketplaceAgents(filters: MarketplaceAgentQuery) {
  const conditions: string[] = ["ma.status = 'published'"];
  const params: any[] = [];
  let p = 1;

  if (filters.q && filters.q.trim() !== '') {
    conditions.push(`ma.search_vector @@ plainto_tsquery('english', $${p++})`);
    params.push(filters.q.trim());
  }

  if (filters.category) {
    conditions.push(`ma.category = $${p++}`);
    params.push(filters.category);
  }

  if (filters.tag) {
    conditions.push(`$${p++} = ANY(ma.tags)`);
    params.push(filters.tag);
  }

  const sort = filters.sort ?? 'popular';
  const limit = filters.limit ?? 20;

  if (filters.cursor) {
    try {
      const decoded = Buffer.from(filters.cursor, 'base64').toString('utf8');
      const cur = JSON.parse(decoded) as {
        install_count?: number;
        published_at?: string;
        name?: string;
        id: string;
      };

      if (sort === 'popular' && cur.install_count !== undefined) {
        conditions.push(
          `(ma.install_count < $${p} OR (ma.install_count = $${p} AND ma.id < $${p + 1}))`,
        );
        params.push(cur.install_count, cur.id);
        p += 2;
      } else if (sort === 'recent' && cur.published_at) {
        conditions.push(
          `(ma.published_at < $${p} OR (ma.published_at = $${p} AND ma.id < $${p + 1}))`,
        );
        params.push(cur.published_at, cur.id);
        p += 2;
      } else if (sort === 'name' && cur.name) {
        conditions.push(
          `(ma.name > $${p} OR (ma.name = $${p} AND ma.id > $${p + 1}))`,
        );
        params.push(cur.name, cur.id);
        p += 2;
      }
    } catch {
      // Invalid cursor ignored
    }
  }

  let orderByClause: string;
  if (sort === 'popular') {
    orderByClause = 'ma.install_count DESC, ma.id DESC';
  } else if (sort === 'recent') {
    orderByClause = 'ma.published_at DESC NULLS LAST, ma.id DESC';
  } else {
    orderByClause = 'ma.name ASC, ma.id ASC';
  }

  const whereClause = conditions.join(' AND ');
  const fetchLimit = limit + 1;
  params.push(fetchLimit);

  const sql = `
    SELECT
      ma.id,
      ma.name,
      ma.slug,
      ma.role,
      ma.description,
      ma.avatar_json,
      ma.category,
      ma.tags,
      ma.install_count,
      coalesce(ma.rating_avg, 0) as rating_avg,
      coalesce(ma.rating_count, 0) as rating_count,
      ma.is_verified,
      ma.recommended_provider,
      ma.recommended_model_id,
      ma.current_version_number,
      ma.published_at,
      ma.created_at,
      pr.id AS author_id,
      pr.handle AS author_handle,
      pr.display_name AS author_display_name,
      count(mat.tool_id) FILTER (WHERE mat.is_active = true) AS tool_count,
      count(mat.tool_id) FILTER (WHERE mat.is_active = true AND t.type = 'mcp') AS mcp_tool_count,
      count(mat.tool_id) FILTER (WHERE mat.is_active = true AND t.type != 'mcp') AS client_tool_count
    FROM public.marketplace_agents ma
    JOIN public.profiles pr ON pr.id = ma.owner_id
    LEFT JOIN public.marketplace_agent_tools mat ON mat.marketplace_agent_id = ma.id
    LEFT JOIN public.tools t ON t.id = mat.tool_id
    WHERE ${whereClause}
    GROUP BY ma.id, pr.id, pr.handle, pr.display_name
    ORDER BY ${orderByClause}
    LIMIT $${p}
  `;

  const res = await query<any>(sql, params);

  const hasMore = res.rows.length > limit;
  const pageRows = hasMore ? res.rows.slice(0, limit) : res.rows;

  let nextCursor: string | null = null;
  if (hasMore && pageRows.length > 0) {
    const last = pageRows[pageRows.length - 1];
    const curObj: Record<string, any> = { id: last.id };
    if (sort === 'popular') curObj.install_count = last.install_count;
    else if (sort === 'recent') curObj.published_at = last.published_at;
    else if (sort === 'name') curObj.name = last.name;
    nextCursor = Buffer.from(JSON.stringify(curObj)).toString('base64');
  }

  const agents = pageRows.map((r: any) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    role: r.role ?? '',
    description: r.description ?? '',
    avatar_json: r.avatar_json ?? null,
    category: r.category,
    tags: r.tags ?? [],
    install_count: Number(r.install_count ?? 0),
    rating_avg: Number(r.rating_avg ?? 0),
    rating_count: Number(r.rating_count ?? 0),
    is_verified: Boolean(r.is_verified),
    recommended_provider: r.recommended_provider ?? null,
    recommended_model_id: r.recommended_model_id ?? null,
    current_version_number: Number(r.current_version_number ?? 1),
    tool_count: Number(r.tool_count ?? 0),
    mcp_tool_count: Number(r.mcp_tool_count ?? 0),
    client_tool_count: Number(r.client_tool_count ?? 0),
    author: {
      id: r.author_id,
      handle: r.author_handle ?? null,
      display_name: r.author_display_name ?? null,
    },
    published_at: r.published_at,
    created_at: r.created_at,
  }));

  return {
    success: true,
    agents,
    pagination: {
      limit,
      has_more: hasMore,
      next_cursor: nextCursor,
    },
  };
}
