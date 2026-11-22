import { query } from './database';
import { HTTPException } from 'hono/http-exception';
import { REGEX_PATTERNS } from '../constants';
import {
  CreateModelPresetInput,
  UpdateModelPresetInput,
  ModelConfigSchema,
  toSparseDelta,
  hydrateWithDefaults,
  normalizeModelConfigKeys,
  validateProviderConstraints,
} from '../schemas/modelPresets';

export function validatePresetId(presetId: string): void {
  if (!presetId || !REGEX_PATTERNS.UUID.test(presetId)) {
    throw new HTTPException(404, { message: `Model preset ${presetId} not found` });
  }
}

export function formatPresetRow(row: any) {
  return {
    id: row.id,
    owner_id: row.owner_id,
    name: row.name,
    provider: row.provider,
    model_id: row.model_id,
    params: hydrateWithDefaults(row.params_json),
    is_archived: row.is_archived,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function createModelPreset(userId: string, data: CreateModelPresetInput) {
  const { name, provider, model_id, params = {} } = data;

  const normalizedParams = normalizeModelConfigKeys(params);
  const configParseResult = ModelConfigSchema.safeParse(normalizedParams);
  if (!configParseResult.success) {
    const errorMsg = configParseResult.error.errors[0]?.message || 'Invalid model parameters';
    throw new HTTPException(400, { message: errorMsg });
  }

  try {
    validateProviderConstraints(provider, normalizedParams);
  } catch (err: any) {
    throw new HTTPException(400, { message: err.message });
  }

  const sparseDelta = toSparseDelta(normalizedParams);

  const result = await query<{
    id: string;
    owner_id: string;
    name: string;
    provider: string;
    model_id: string | null;
    params_json: Record<string, any>;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `INSERT INTO public.model_presets (owner_id, name, provider, model_id, params_json)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, owner_id, name, provider, model_id, params_json, is_archived, created_at, updated_at`,
    [userId, name, provider, model_id || null, JSON.stringify(sparseDelta)],
  );

  return formatPresetRow(result.rows[0]);
}

export async function listModelPresets(
  userId: string,
  providerFilter?: string,
  modelIdFilter?: string,
) {
  const conditions: string[] = ['owner_id = $1', 'is_archived = false'];
  const params: any[] = [userId];

  if (providerFilter && providerFilter.trim() !== '') {
    params.push(providerFilter.trim());
    conditions.push(`(provider = $${params.length} OR provider = 'all')`);
  }

  if (modelIdFilter && modelIdFilter.trim() !== '') {
    params.push(modelIdFilter.trim());
    conditions.push(`(model_id = $${params.length} OR model_id IS NULL)`);
  }

  const sql = `
    SELECT id, owner_id, name, provider, model_id, params_json, is_archived, created_at, updated_at
    FROM public.model_presets
    WHERE ${conditions.join(' AND ')}
    ORDER BY created_at DESC
  `;

  const result = await query<{
    id: string;
    owner_id: string;
    name: string;
    provider: string;
    model_id: string | null;
    params_json: Record<string, any>;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
  }>(sql, params);

  return result.rows.map(formatPresetRow);
}

export async function getModelPresetById(userId: string, presetId: string) {
  validatePresetId(presetId);

  const result = await query<{
    id: string;
    owner_id: string;
    name: string;
    provider: string;
    model_id: string | null;
    params_json: Record<string, any>;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, owner_id, name, provider, model_id, params_json, is_archived, created_at, updated_at
     FROM public.model_presets
     WHERE id = $1 AND owner_id = $2 AND is_archived = false
     LIMIT 1`,
    [presetId, userId],
  );

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Model preset ${presetId} not found` });
  }

  return formatPresetRow(result.rows[0]);
}

export async function updateModelPreset(
  userId: string,
  presetId: string,
  data: UpdateModelPresetInput,
) {
  validatePresetId(presetId);

  const check = await query<{ id: string; provider: string; params_json: any }>(
    `SELECT id, provider, params_json FROM public.model_presets
     WHERE id = $1 AND owner_id = $2 AND is_archived = false
     LIMIT 1`,
    [presetId, userId],
  );

  if (check.rows.length === 0) {
    throw new HTTPException(404, { message: `Model preset ${presetId} not found` });
  }

  const existing = check.rows[0];
  const targetProvider = data.provider || existing.provider;

  const updates: string[] = ['updated_at = now()'];
  const params: any[] = [];

  if (data.name !== undefined) {
    params.push(data.name);
    updates.push(`name = $${params.length}`);
  }

  if (data.provider !== undefined) {
    params.push(data.provider);
    updates.push(`provider = $${params.length}`);
  }

  if (data.model_id !== undefined) {
    params.push(data.model_id);
    updates.push(`model_id = $${params.length}`);
  }

  if (data.is_archived !== undefined) {
    params.push(data.is_archived);
    updates.push(`is_archived = $${params.length}`);
  }

  if (data.params === undefined && data.provider !== undefined && data.provider !== existing.provider) {
    const existingDelta =
      typeof existing.params_json === 'string'
        ? JSON.parse(existing.params_json)
        : (existing.params_json || {});
    try {
      validateProviderConstraints(targetProvider, existingDelta);
    } catch (err: any) {
      throw new HTTPException(400, { message: err.message });
    }
  }

  if (data.params !== undefined) {
    const normalized = normalizeModelConfigKeys(data.params);
    const existingDelta =
      typeof existing.params_json === 'string'
        ? JSON.parse(existing.params_json)
        : (existing.params_json || {});

    const merged: Record<string, any> = { ...existingDelta };
    for (const [key, value] of Object.entries(normalized)) {
      if (value === null) {
        delete merged[key];
      } else {
        merged[key] = value;
      }
    }

    const configParse = ModelConfigSchema.safeParse(merged);
    if (!configParse.success) {
      throw new HTTPException(400, { message: configParse.error.errors[0]?.message });
    }
    try {
      validateProviderConstraints(targetProvider, merged);
    } catch (err: any) {
      throw new HTTPException(400, { message: err.message });
    }

    const sparseDelta = toSparseDelta(merged);
    params.push(JSON.stringify(sparseDelta));
    updates.push(`params_json = $${params.length}`);
  }

  params.push(presetId);
  const idIndex = params.length;
  params.push(userId);
  const ownerIndex = params.length;

  const result = await query<{
    id: string;
    owner_id: string;
    name: string;
    provider: string;
    model_id: string | null;
    params_json: Record<string, any>;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `UPDATE public.model_presets
     SET ${updates.join(', ')}
     WHERE id = $${idIndex} AND owner_id = $${ownerIndex} AND is_archived = false
     RETURNING id, owner_id, name, provider, model_id, params_json, is_archived, created_at, updated_at`,
    params,
  );

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Model preset ${presetId} not found` });
  }

  return formatPresetRow(result.rows[0]);
}

export async function deleteModelPreset(userId: string, presetId: string, purge: boolean = false) {
  validatePresetId(presetId);

  let result;
  if (purge) {
    result = await query<{ id: string }>(
      `DELETE FROM public.model_presets WHERE id = $1 AND owner_id = $2 RETURNING id`,
      [presetId, userId],
    );
  } else {
    result = await query<{ id: string }>(
      `UPDATE public.model_presets 
       SET is_archived = true, updated_at = now()
       WHERE id = $1 AND owner_id = $2 AND is_archived = false
       RETURNING id`,
      [presetId, userId],
    );
  }

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Model preset ${presetId} not found` });
  }

  return purge ? 'Model preset purged successfully' : 'Model preset archived successfully';
}
