import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { HTTPException } from 'hono/http-exception';
import { query } from '../services/database';
import { requireAuth } from '../middleware/auth';
import {
  ListReviewsQuerySchema,
  SubmitReviewSchema,
  ReviewTargetType,
} from '../schemas/marketplaceReviews';

export const marketplaceReviewsRouter = new Hono();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeTargetType(raw: string): ReviewTargetType {
  const lower = raw.toLowerCase();
  if (lower === 'tool' || lower === 'tools') return 'tool';
  if (lower === 'agent' || lower === 'agents') return 'agent';
  throw new HTTPException(400, {
    message: `Invalid review target type '${raw}'. Must be 'tool' or 'agent'.`,
  });
}

async function resolveTarget(
  targetType: ReviewTargetType,
  targetId: string,
): Promise<{ id: string; name: string; rating_avg: string | number; rating_count: number }> {
  const isUuid = UUID_REGEX.test(targetId);
  let res;

  if (targetType === 'tool') {
    res = await query<{ id: string; name: string; rating_avg: string | number; rating_count: number }>(
      isUuid
        ? `SELECT id, name, rating_avg, rating_count FROM public.tools WHERE id = $1 LIMIT 1`
        : `SELECT id, name, rating_avg, rating_count FROM public.tools WHERE name = $1 LIMIT 1`,
      [targetId],
    );
  } else {
    res = await query<{ id: string; name: string; rating_avg: string | number; rating_count: number }>(
      isUuid
        ? `SELECT id, name, rating_avg, rating_count FROM public.marketplace_agents WHERE id = $1 LIMIT 1`
        : `SELECT id, name, rating_avg, rating_count FROM public.marketplace_agents WHERE slug = $1 OR name ILIKE $1 LIMIT 1`,
      [targetId],
    );
  }

  const row = res.rows[0];
  if (!row) {
    throw new HTTPException(404, {
      message: `${targetType === 'tool' ? 'Tool' : 'Marketplace agent'} not found`,
    });
  }
  return row;
}

// ─── 1. GET /:targetType/:id/reviews ──────────────────────────────────────────
// List reviews with rating summary, distribution, and pagination
marketplaceReviewsRouter.get(
  '/:targetType/:id/reviews',
  zValidator('query', ListReviewsQuerySchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const targetType = normalizeTargetType(c.req.param('targetType'));
    const targetId = c.req.param('id');
    const { sort, cursor, limit } = c.req.valid('query');

    // 1. Verify target exists and fetch aggregate ratings
    const targetRow = await resolveTarget(targetType, targetId);
    const resolvedTargetId = targetRow.id;

    // 2. Fetch rating distribution
    const distRes = await query<{ rating: number; count: string | number }>(
      `SELECT rating, count(*) AS count
       FROM public.marketplace_reviews
       WHERE target_type = $1 AND target_id = $2
       GROUP BY rating`,
      [targetType, resolvedTargetId],
    );

    const distribution: Record<string, number> = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
    for (const row of distRes.rows) {
      distribution[String(row.rating)] = Number(row.count);
    }

    // 3. Fetch reviews with author profile
    const conditions = ['r.target_type = $1', 'r.target_id = $2'];
    const params: any[] = [targetType, resolvedTargetId];
    let p = 3;

    if (cursor) {
      try {
        const decoded = Buffer.from(cursor, 'base64').toString('utf8');
        const cur = JSON.parse(decoded) as { created_at?: string; rating?: number; id: string };
        if (sort === 'recent' && cur.created_at) {
          conditions.push(`(r.created_at < $${p} OR (r.created_at = $${p} AND r.id < $${p + 1}))`);
          params.push(cur.created_at, cur.id);
          p += 2;
        } else if (sort === 'highest' && cur.rating !== undefined) {
          conditions.push(`(r.rating < $${p} OR (r.rating = $${p} AND r.id < $${p + 1}))`);
          params.push(cur.rating, cur.id);
          p += 2;
        } else if (sort === 'lowest' && cur.rating !== undefined) {
          conditions.push(`(r.rating > $${p} OR (r.rating = $${p} AND r.id > $${p + 1}))`);
          params.push(cur.rating, cur.id);
          p += 2;
        }
      } catch {
        // Invalid cursor ignored
      }
    }

    let orderClause = 'r.created_at DESC, r.id DESC';
    if (sort === 'highest') {
      orderClause = 'r.rating DESC, r.created_at DESC, r.id DESC';
    } else if (sort === 'lowest') {
      orderClause = 'r.rating ASC, r.created_at DESC, r.id DESC';
    }

    params.push(limit + 1);

    const reviewsRes = await query<{
      id: string;
      user_id: string;
      rating: number;
      title: string;
      comment: string;
      is_verified_installer: boolean;
      created_at: string;
      updated_at: string;
      author_id: string;
      author_handle: string | null;
      author_display_name: string | null;
    }>(
      `SELECT
         r.id, r.user_id, r.rating, r.title, r.comment, r.is_verified_installer,
         r.created_at, r.updated_at,
         pr.id AS author_id, pr.handle AS author_handle, pr.display_name AS author_display_name
       FROM public.marketplace_reviews r
       JOIN public.profiles pr ON pr.id = r.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${orderClause}
       LIMIT $${p}`,
      params,
    );

    const hasMore = reviewsRes.rows.length > limit;
    const pageRows = hasMore ? reviewsRes.rows.slice(0, limit) : reviewsRes.rows;

    let nextCursor: string | null = null;
    if (hasMore && pageRows.length > 0) {
      const last = pageRows[pageRows.length - 1];
      const curObj: Record<string, any> = { id: last.id };
      if (sort === 'recent') curObj.created_at = last.created_at;
      else curObj.rating = last.rating;
      nextCursor = Buffer.from(JSON.stringify(curObj)).toString('base64');
    }

    const reviews = pageRows.map((r) => ({
      id: r.id,
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      is_verified_installer: Boolean(r.is_verified_installer),
      created_at: r.created_at,
      updated_at: r.updated_at,
      author: {
        id: r.author_id,
        handle: r.author_handle ?? null,
        display_name: r.author_display_name ?? null,
      },
    }));

    return c.json({
      success: true,
      rating_summary: {
        rating_avg: Number(targetRow.rating_avg ?? 0),
        rating_count: Number(targetRow.rating_count ?? 0),
        distribution,
      },
      reviews,
      pagination: {
        limit,
        has_more: hasMore,
        next_cursor: nextCursor,
      },
    });
  },
);

// ─── 2. POST /:targetType/:id/reviews ─────────────────────────────────────────
// Upsert review — strictly restricted to verified installers
marketplaceReviewsRouter.post(
  '/:targetType/:id/reviews',
  requireAuth,
  zValidator('json', SubmitReviewSchema, (result, c) => {
    if (!result.success && 'error' in result) {
      return c.json({ statusCode: 400, message: result.error.errors.map((e) => e.message) }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const targetType = normalizeTargetType(c.req.param('targetType'));
    const targetId = c.req.param('id');
    const { rating, title, comment } = c.req.valid('json');

    // 1. Strict Verified Installer Gate
    if (targetType === 'tool') {
      const installCheck = await query(
        `SELECT 1 FROM public.tool_installs WHERE user_id = $1 AND tool_id = $2 LIMIT 1`,
        [user.id, targetId],
      );
      if (installCheck.rows.length === 0) {
        throw new HTTPException(403, {
          message: 'You must install this tool before you can leave a review.',
        });
      }
    } else {
      const agentCheck = await query(
        `SELECT 1 FROM public.agents WHERE owner_id = $1 AND marketplace_agent_id = $2 LIMIT 1`,
        [user.id, targetId],
      );
      if (agentCheck.rows.length === 0) {
        throw new HTTPException(403, {
          message: 'You must add this agent to your workspace before you can leave a review.',
        });
      }
    }

    // 2. Upsert review
    const reviewRes = await query<{
      id: string;
      user_id: string;
      target_type: string;
      target_id: string;
      rating: number;
      title: string;
      comment: string;
      is_verified_installer: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO public.marketplace_reviews (
         user_id, target_type, target_id, rating, title, comment, is_verified_installer, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, true, now())
       ON CONFLICT (user_id, target_type, target_id) DO UPDATE SET
         rating = EXCLUDED.rating,
         title = EXCLUDED.title,
         comment = EXCLUDED.comment,
         updated_at = now()
       RETURNING *`,
      [user.id, targetType, targetId, rating, title, comment],
    );

    const review = reviewRes.rows[0];

    // Fetch author profile
    const profileRes = await query<{ id: string; handle: string | null; display_name: string | null }>(
      `SELECT id, handle, display_name FROM public.profiles WHERE id = $1 LIMIT 1`,
      [user.id],
    );
    const author = profileRes.rows[0] ?? { id: user.id, handle: null, display_name: null };

    return c.json(
      {
        success: true,
        message: 'Review submitted successfully',
        review: {
          id: review.id,
          rating: review.rating,
          title: review.title,
          comment: review.comment,
          is_verified_installer: Boolean(review.is_verified_installer),
          created_at: review.created_at,
          updated_at: review.updated_at,
          author: {
            id: author.id,
            handle: author.handle ?? null,
            display_name: author.display_name ?? null,
          },
        },
      },
      201,
    );
  },
);

// ─── 3. DELETE /:targetType/:id/reviews/mine ──────────────────────────────────
// Delete caller's review
marketplaceReviewsRouter.delete('/:targetType/:id/reviews/mine', requireAuth, async (c) => {
  const user = c.get('user');
  const targetType = normalizeTargetType(c.req.param('targetType'));
  const targetId = c.req.param('id');

  const delRes = await query<{ id: string }>(
    `DELETE FROM public.marketplace_reviews
     WHERE user_id = $1 AND target_type = $2 AND target_id = $3
     RETURNING id`,
    [user.id, targetType, targetId],
  );

  if (delRes.rows.length === 0) {
    throw new HTTPException(404, { message: 'Review not found' });
  }

  return c.json({
    success: true,
    message: 'Review deleted successfully',
  });
});
