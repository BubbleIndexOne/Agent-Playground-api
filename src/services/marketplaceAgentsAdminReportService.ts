import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import type { AdminAgentStatusInput } from '../schemas/marketplaceAgents';

export async function updateMarketplaceAgentStatus(maId: string, body: AdminAgentStatusInput) {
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

  const transitioningToPublished = body.status === 'published';
  let newPublishedAt: string | null = existing.published_at;
  if (transitioningToPublished && !existing.published_at) {
    newPublishedAt = new Date().toISOString();
  }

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

  return {
    success: true,
    marketplace_agent: {
      id: updated.id,
      slug: updated.slug,
      status: updated.status,
      is_verified: Boolean(updated.is_verified),
      published_at: updated.published_at,
      install_count: updated.install_count ?? 0,
    },
  };
}

export async function reportMarketplaceAgent(
  user: { id: string },
  maId: string,
  reason: string,
  details?: string,
  env?: any,
) {
  const maRes = await query<{ id: string; status: string }>(
    `SELECT id, status FROM public.marketplace_agents WHERE id = $1 LIMIT 1`,
    [maId],
  );

  if (maRes.rows.length === 0 || maRes.rows[0].status === 'archived') {
    throw new HTTPException(404, { message: 'Marketplace agent not found' });
  }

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

  const countRes = await query<{ count: string | number }>(
    `SELECT count(DISTINCT reporter_id) AS count
     FROM public.marketplace_agent_reports
     WHERE marketplace_agent_id = $1 AND status = 'pending'`,
    [maId],
  );
  const reportCount = parseInt(String(countRes.rows[0]?.count ?? '1'), 10);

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

  return {
    success: true,
    reported: true,
    status: underReview ? 'under_review' : 'received',
    message: underReview
      ? 'Report submitted. Agent has been placed under administrative review.'
      : 'Report submitted successfully. Thank you for keeping the marketplace safe.',
  };
}
