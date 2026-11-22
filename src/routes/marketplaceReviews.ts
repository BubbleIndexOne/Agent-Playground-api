import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { requireAuth } from '../middleware/auth';
import {
  ListReviewsQuerySchema,
  SubmitReviewSchema,
} from '../schemas/marketplaceReviews';
import {
  normalizeTargetType,
  listMarketplaceReviews,
  submitMarketplaceReview,
  deleteCurrentUserReview,
} from '../services/marketplaceReviewsService';

export const marketplaceReviewsRouter = new Hono();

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
    const query = c.req.valid('query');
    const result = await listMarketplaceReviews(targetType, targetId, query);
    return c.json({ success: true, ...result });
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
    const data = c.req.valid('json');
    const review = await submitMarketplaceReview(user.id, targetType, targetId, data);
    return c.json(
      {
        success: true,
        message: 'Review submitted successfully',
        review,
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
  await deleteCurrentUserReview(user.id, targetType, targetId);
  return c.json({
    success: true,
    message: 'Review deleted successfully',
  });
});
