import { z } from 'zod';

export const REVIEW_TARGET_TYPES = ['tool', 'agent'] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];

export const REVIEW_SORTS = ['recent', 'highest', 'lowest'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

export const SubmitReviewSchema = z.object({
  rating: z
    .number({ required_error: 'rating is required' })
    .int('rating must be an integer')
    .min(1, 'rating must be at least 1')
    .max(5, 'rating must be at most 5'),
  title: z.string().trim().max(120, 'title must not exceed 120 characters').default(''),
  comment: z.string().trim().max(2000, 'comment must not exceed 2000 characters').default(''),
});

export type SubmitReviewInput = z.infer<typeof SubmitReviewSchema>;

export const ListReviewsQuerySchema = z.object({
  sort: z.enum(REVIEW_SORTS).optional().default('recent'),
  cursor: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export type ListReviewsQuery = z.infer<typeof ListReviewsQuerySchema>;
