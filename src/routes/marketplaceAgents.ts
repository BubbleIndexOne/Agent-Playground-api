import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { HTTPException } from 'hono/http-exception';
import { query, withTransaction } from '../services/database';
import { requireAuth } from '../middleware/auth';
import { requireAdminKey } from '../middleware/adminAuth';
import { getDefaultBlobbie } from '../schemas/agents';
import {
  MarketplaceAgentQuerySchema,
  PublishAgentSchema,
  InstallMarketplaceAgentSchema,
  AgentReportSchema,
  AdminAgentStatusSchema,
} from '../schemas/marketplaceAgents';

export const marketplaceAgentsRouter = new Hono();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Try to extract the caller from a JWT without throwing.
 * Returns null for unauthenticated / anonymous requests.
 */
const tryGetUser = async (c: any): Promise<{ id: string; email: string } | null> => {
  try {
    const authHeader = c.req.header('authorization');
    if (!authHeader) return null;
    const token = authHeader.replace('Bearer ', '').replace('bearer ', '').trim();
    if (!token) return null;
    const { verifyAccessToken } = await import('../services/jwt');
    const payload = await verifyAccessToken(token);
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
};

// ─── 1. GET /agents ────────────────────────────────────────────────────────────
// Public browse / search with filtering, sorting, and cursor-based pagination
marketplaceAgentsRouter.get(
  '/agents',
  zValidator('query', MarketplaceAgentQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const filters = c.req.valid('query');
    await tryGetUser(c);

    const conditions: string[] = ["ma.status = 'published'"];
    const params: any[] = [];
    let p = 1;

    // Full-text search
    if (filters.q && filters.q.trim() !== '') {
      conditions.push(`ma.search_vector @@ plainto_tsquery('english', $${p++})`);
      params.push(filters.q.trim());
    }

    // Category filter
    if (filters.category) {
      conditions.push(`ma.category = $${p++}`);
      params.push(filters.category);
    }

    // Tag filter
    if (filters.tag) {
      conditions.push(`$${p++} = ANY(ma.tags)`);
      params.push(filters.tag);
    }

    // Cursor-based pagination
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

    const res = await query<{
      id: string;
      name: string;
      slug: string;
      role: string;
      description: string;
      avatar_json: any;
      category: string;
      tags: string[];
      install_count: number;
      rating_avg?: string | number;
      rating_count?: number;
      is_verified: boolean;
      recommended_provider: string | null;
      recommended_model_id: string | null;
      current_version_number: number;
      published_at: string | null;
      created_at: string;
      author_id: string;
      author_handle: string | null;
      author_display_name: string | null;
      tool_count: string | number;
      mcp_tool_count: string | number;
      client_tool_count: string | number;
    }>(sql, params);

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

    const agents = pageRows.map((r) => ({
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

    return c.json({
      success: true,
      agents,
      pagination: {
        limit,
        has_more: hasMore,
        next_cursor: nextCursor,
      },
    });
  },
);

// ─── 2. POST /agents/publish ───────────────────────────────────────────────────
// MUST be registered BEFORE /:id to prevent slug collision.
marketplaceAgentsRouter.post(
  '/agents/publish',
  requireAuth,
  zValidator('json', PublishAgentSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    // Fetch source agent (must be owned by caller)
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

    // Fetch source agent's tools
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

    // Validate: all client tools must be registered/verified + public
    const invalidTools = allTools.filter(
      (t) =>
        t.type !== 'mcp' &&
        (!(t.status === 'registered' || t.status === 'verified') || !t.is_public),
    );

    if (invalidTools.length > 0) {
      return c.json(
        {
          statusCode: 422,
          message: 'Some attached tools are not publicly available',
          invalid_tools: invalidTools.map((t) => ({ id: t.tool_id, name: t.tool_name })),
        },
        422,
      );
    }

    // Generate unique slug: {handle}/{kebab-name}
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

    // Check uniqueness, append suffix if needed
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
      // 1. Insert marketplace_agents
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

      // 2. Insert marketplace_agent_tools
      for (const tool of allTools) {
        await client.query(
          `INSERT INTO public.marketplace_agent_tools (marketplace_agent_id, tool_id, required_version, is_active)
           VALUES ($1, $2, $3, true)
           ON CONFLICT (marketplace_agent_id, tool_id) DO NOTHING`,
          [maId, tool.tool_id, tool.pinned_version ?? null],
        );
      }

      // 3. Insert v1 version snapshot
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

    return c.json(
      {
        success: true,
        message: 'Agent submitted for marketplace review',
        marketplace_agent: {
          id: result.id,
          slug: result.slug,
          status: result.status,
          mcp_tool_count: mcpToolCount,
          client_tool_count: clientToolCount,
        },
      },
      201,
    );
  },
);

// ─── 3. GET /agents/:id/versions ───────────────────────────────────────────────
// Registered BEFORE /:idOrSlug to avoid route hijacking
marketplaceAgentsRouter.get('/agents/:id/versions', async (c) => {
  const maId = c.req.param('id');
  const user = await tryGetUser(c);

  // Check agent visibility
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

  return c.json({
    success: true,
    versions: versionsRes.rows.map((v) => ({
      id: v.id,
      version_number: v.version_number,
      changelog: v.changelog ?? null,
      tool_snapshot: v.tool_snapshot ?? [],
      published_at: v.published_at,
    })),
  });
});

// ─── 4. GET /agents/:idOrSlug{.+} ──────────────────────────────────────────────
marketplaceAgentsRouter.get('/agents/:idOrSlug{.+}', async (c) => {
  const idOrSlug = c.req.param('idOrSlug');
  const user = await tryGetUser(c);

  const isUuid = UUID_REGEX.test(idOrSlug);
  const matchCondition = isUuid ? 'ma.id = $1' : 'ma.slug = $1';

  const maRes = await query<{
    id: string;
    name: string;
    slug: string;
    role: string;
    description: string;
    avatar_json: any;
    category: string;
    tags: string[];
    install_count: number;
    is_verified: boolean;
    recommended_provider: string | null;
    recommended_model_id: string | null;
    current_version_number: number;
    system_prompt: string;
    status: string;
    owner_id: string;
    published_at: string | null;
    created_at: string;
    author_id: string;
    author_handle: string | null;
    author_display_name: string | null;
  }>(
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

  // Fetch tool dependencies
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

  // Check which tools the authenticated user has installed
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

  return c.json({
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
  });
});

// ─── 5. POST /agents/:id/install ───────────────────────────────────────────────
// Atomic one-click import: auto-installs client tools + creates personal agent copy
marketplaceAgentsRouter.post('/agents/:id/install', requireAuth, async (c) => {
  const user = c.get('user');
  const maId = c.req.param('id');

  const result = await withTransaction(async (client) => {
    // Fetch marketplace agent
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

    // Fetch tool dependencies including current_version_id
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

    // Batch-check which tools the caller already owns
    let alreadyInstalledIds: Set<string> = new Set();
    if (allTools.length > 0) {
      const toolIds = allTools.map((t) => t.tool_id);
      const ownedRes = await client.query<{ tool_id: string }>(
        `SELECT tool_id FROM public.tool_installs WHERE user_id = $1 AND tool_id = ANY($2)`,
        [user.id, toolIds],
      );
      alreadyInstalledIds = new Set(ownedRes.rows.map((r) => r.tool_id));
    }

    // Classify tools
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

    // Install eligible client tools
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

    // Insert into agents table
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

    // Insert ALL tools (client + mcp) into agent_tools
    for (const tool of allTools) {
      await client.query(
        `INSERT INTO public.agent_tools (agent_id, tool_id, pinned_version)
         VALUES ($1, $2, $3)
         ON CONFLICT (agent_id, tool_id) DO UPDATE SET pinned_version = EXCLUDED.pinned_version`,
        [newAgent.id, tool.tool_id, tool.required_version ?? null],
      );
    }

    // Increment marketplace agent install_count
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

  return c.json(response, 201);
});

// ─── 6. PATCH /agents/:id/status ───────────────────────────────────────────────
// Admin-only status transition (pending_review -> published, published -> archived, etc.)
marketplaceAgentsRouter.patch(
  '/agents/:id/status',
  requireAdminKey,
  zValidator('json', AdminAgentStatusSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const maId = c.req.param('id');
    const body = c.req.valid('json');

    // Fetch existing agent
    const maRes = await query<{
      id: string;
      slug: string;
      status: string;
      is_verified: boolean;
      published_at: string | null;
      install_count: number;
    }>(
      `SELECT id, slug, status, is_verified, published_at, install_count
       FROM public.marketplace_agents
       WHERE id = $1
       LIMIT 1`,
      [maId],
    );

    if (maRes.rows.length === 0) {
      throw new HTTPException(404, { message: 'Marketplace agent not found' });
    }

    const existing = maRes.rows[0];

    // Determine published_at
    const transitioningToPublished = body.status === 'published';
    let newPublishedAt: string | null = existing.published_at;
    if (transitioningToPublished && !existing.published_at) {
      newPublishedAt = new Date().toISOString();
    }

    // Build UPDATE query dynamically
    const updateParts: string[] = ['status = $2', 'updated_at = now()'];
    const updateParams: any[] = [maId, body.status];
    let up = 3;

    if (body.is_verified !== undefined) {
      updateParts.push(`is_verified = $${up++}`);
      updateParams.push(body.is_verified);
    }

    if (newPublishedAt !== existing.published_at) {
      updateParts.push(`published_at = $${up++}`);
      updateParams.push(newPublishedAt);
    }

    const updateRes = await query<{
      id: string;
      slug: string;
      status: string;
      is_verified: boolean;
      published_at: string | null;
      install_count: number;
    }>(
      `UPDATE public.marketplace_agents
       SET ${updateParts.join(', ')}
       WHERE id = $1
       RETURNING id, slug, status, is_verified, published_at, install_count`,
      updateParams,
    );

    // If transitioning to published and changelog provided: insert version snapshot
    if (transitioningToPublished) {
      if (body.changelog) {
        await query(
          `INSERT INTO public.marketplace_agent_versions (
             marketplace_agent_id, version_number, changelog, published_at
           )
           SELECT $1,
                  coalesce((SELECT max(version_number) FROM public.marketplace_agent_versions WHERE marketplace_agent_id = $1), 0) + 1,
                  $2, now()`,
          [maId, body.changelog],
        );
      }

      // Sync current_version_number to max
      await query(
        `UPDATE public.marketplace_agents
         SET current_version_number = (
           SELECT coalesce(max(version_number), 1)
           FROM public.marketplace_agent_versions
           WHERE marketplace_agent_id = $1
         )
         WHERE id = $1`,
        [maId],
      );
    }

    const updated = updateRes.rows[0];

    return c.json({
      success: true,
      marketplace_agent: {
        id: updated.id,
        slug: updated.slug,
        status: updated.status,
        is_verified: Boolean(updated.is_verified),
        published_at: updated.published_at,
        install_count: updated.install_count ?? 0,
      },
    });
  },
);

// ─── 7. POST /agents/:id/report ────────────────────────────────────────────────
marketplaceAgentsRouter.post(
  '/agents/:id/report',
  requireAuth,
  zValidator('json', AgentReportSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const maId = c.req.param('id');
    const { reason, details } = c.req.valid('json');

    // Verify the agent exists and is not archived
    const maRes = await query<{ id: string; status: string }>(
      `SELECT id, status FROM public.marketplace_agents WHERE id = $1 LIMIT 1`,
      [maId],
    );

    if (maRes.rows.length === 0 || maRes.rows[0].status === 'archived') {
      throw new HTTPException(404, { message: 'Marketplace agent not found' });
    }

    // Insert report (unique partial index prevents duplicate open reports per user)
    try {
      await query(
        `INSERT INTO public.marketplace_agent_reports
           (marketplace_agent_id, reporter_id, reason, details, status, created_at)
         VALUES ($1, $2, $3, $4, 'pending', now())`,
        [maId, user.id, reason, details ?? null],
      );
    } catch (err: any) {
      if (err.code === '23505' || String(err.message).includes('unique')) {
        throw new HTTPException(409, {
          message: 'You already have an open report pending review for this agent',
        });
      }
      throw err;
    }

    // Count distinct reporters with pending reports
    const countRes = await query<{ count: string | number }>(
      `SELECT count(DISTINCT reporter_id) AS count
       FROM public.marketplace_agent_reports
       WHERE marketplace_agent_id = $1 AND status = 'pending'`,
      [maId],
    );
    const reportCount = parseInt(String(countRes.rows[0]?.count ?? '1'), 10);

    // Resolve threshold (5 dev / 3 prod)
    const env = c.env as any;
    const threshold = parseInt(
      env?.AGENT_REPORT_AUTOARCHIVE_THRESHOLD ??
        (env?.ENVIRONMENT === 'production' ? '3' : '5'),
      10,
    );

    let underReview = false;
    if (reportCount >= threshold) {
      await query(
        `UPDATE public.marketplace_agents SET status = 'archived', updated_at = now() WHERE id = $1`,
        [maId],
      );
      underReview = true;
    }

    return c.json({
      success: true,
      reported: true,
      status: underReview ? 'under_review' : 'received',
      message: underReview
        ? 'Report submitted. Agent has been placed under administrative review.'
        : 'Report submitted successfully. Thank you for keeping the marketplace safe.',
    });
  },
);
