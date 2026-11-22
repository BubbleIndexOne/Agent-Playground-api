import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { marketplaceReviewsRouter } from '../../../src/routes/marketplaceReviews';

export function createReviewsApp() {
  const app = new Hono();
  app.route('/marketplace', marketplaceReviewsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  return app;
}

export const mockUser = { id: '11111111-1111-1111-1111-111111111111', email: 'reviewer@example.com' };
export const mockToolId = '22222222-2222-2222-2222-222222222222';
export const mockAgentId = '33333333-3333-3333-3333-333333333333';
