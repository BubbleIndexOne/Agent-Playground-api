import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireAuth } from '../middleware/auth';
import { DEFAULT_MODEL_CONFIGS } from '../constants';
import {
  CreateModelPresetSchema,
  UpdateModelPresetSchema,
} from '../schemas/modelPresets';
import {
  createModelPreset,
  listModelPresets,
  getModelPresetById,
  updateModelPreset,
  deleteModelPreset,
} from '../services/modelPresetsService';

export const modelPresetsRouter = new Hono();

/**
 * GET /model-presets/defaults
 * Returns the centralized baseline model hyperparameter defaults.
 */
modelPresetsRouter.get('/defaults', (c) => {
  return c.json({
    success: true,
    defaults: DEFAULT_MODEL_CONFIGS,
  });
});

/**
 * POST /model-presets
 * Creates a new model preset, storing only the sparse delta in params_json,
 * and returning the fully hydrated configuration.
 */
modelPresetsRouter.post('/', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const parseResult = CreateModelPresetSchema.safeParse(body);

  if (!parseResult.success) {
    const errorMsg = parseResult.error.errors[0]?.message || 'Invalid model preset input';
    throw new HTTPException(400, { message: errorMsg });
  }

  const preset = await createModelPreset(user.id, parseResult.data);
  return c.json(
    {
      success: true,
      message: 'Model preset created successfully',
      preset,
    },
    201,
  );
});

/**
 * GET /model-presets
 * Lists all active model presets for the authenticated user with optional provider/model filters.
 * Returns fully hydrated parameters for every preset.
 */
modelPresetsRouter.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const providerFilter = c.req.query('provider');
  const modelIdFilter = c.req.query('model_id');
  const presets = await listModelPresets(user.id, providerFilter, modelIdFilter);
  return c.json({
    success: true,
    presets,
  });
});

/**
 * GET /model-presets/:id
 * Retrieves a single model preset by ID with full hydrated parameters.
 */
modelPresetsRouter.get('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const presetId = c.req.param('id');
  const preset = await getModelPresetById(user.id, presetId);
  return c.json({
    success: true,
    preset,
  });
});

/**
 * PATCH /model-presets/:id
 * Updates preset metadata and/or parameters.
 */
modelPresetsRouter.patch('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const presetId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const parseResult = UpdateModelPresetSchema.safeParse(body);

  if (!parseResult.success) {
    const errorMsg = parseResult.error.errors[0]?.message || 'Invalid update payload';
    throw new HTTPException(400, { message: errorMsg });
  }

  const preset = await updateModelPreset(user.id, presetId, parseResult.data);
  return c.json({
    success: true,
    message: 'Model preset updated successfully',
    preset,
  });
});

/**
 * DELETE /model-presets/:id
 * Soft-deletes a model preset (is_archived = true). Supports ?purge=true for testing.
 */
modelPresetsRouter.delete('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const presetId = c.req.param('id');
  const purge = c.req.query('purge') === 'true';
  const message = await deleteModelPreset(user.id, presetId, purge);
  return c.json({
    success: true,
    message,
  });
});
