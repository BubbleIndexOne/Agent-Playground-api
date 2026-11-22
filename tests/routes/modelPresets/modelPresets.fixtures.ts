import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { modelPresetsRouter } from '../../../src/routes/modelPresets';

export function createModelPresetsApp() {
  const app = new Hono();
  app.route('/model-presets', modelPresetsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  return app;
}

export const mockUser = {
  id: 'user-uuid-preset-111',
  sub: 'user-uuid-preset-111',
  email: 'preset.user@example.com',
};
