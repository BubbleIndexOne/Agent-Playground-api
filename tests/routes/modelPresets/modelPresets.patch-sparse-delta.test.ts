import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import { createModelPresetsApp, mockUser } from './modelPresets.fixtures';

describe('Model Presets PATCH & Sparse Delta (/model-presets/:id)', () => {
  let app: ReturnType<typeof createModelPresetsApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = createModelPresetsApp();
    jwtMocks.verifyAccessToken.mockResolvedValue(mockUser);
  });

  it('returns 404 for invalid UUID format', async () => {
    const res = await app.request('/model-presets/invalid-uuid', {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'New Name' }),
    });
    expect(res.status).toBe(404);
  });

  it('updates preset parameters with sparse delta re-pruning', async () => {
    const validId = '33333333-3333-4333-8333-333333333333';
    dbMocks.query.mockResolvedValueOnce({
      rows: [{ id: validId, provider: 'openai', params_json: {} }],
    });

    dbMocks.query.mockResolvedValueOnce({
      rows: [
        {
          id: validId,
          owner_id: mockUser.id,
          name: 'Updated Name',
          provider: 'openai',
          model_id: 'gpt-4o',
          params_json: { temperature: 0.5 },
          is_archived: false,
          created_at: '2026-10-03T12:00:00Z',
          updated_at: '2026-10-03T12:05:00Z',
        },
      ],
    });

    const res = await app.request(`/model-presets/${validId}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Updated Name',
        params: { temperature: 0.5, topP: 1.0 },
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.preset.name).toBe('Updated Name');
    expect(body.preset.params.temperature).toBe(0.5);

    const [updateSql, updateParams] = dbMocks.query.mock.calls[1];
    expect(updateSql).toContain('UPDATE public.model_presets');
    expect(updateSql).toContain('AND is_archived = false');
    expect(updateParams).toContain(JSON.stringify({ temperature: 0.5 }));
  });

  it('merges new partial params with existing sparse delta and deletes null keys', async () => {
    const validId = '44444444-4444-4444-8444-444444444444';
    dbMocks.query.mockResolvedValueOnce({
      rows: [
        {
          id: validId,
          provider: 'anthropic',
          params_json: { temperature: 0.25, maxOutputTokens: 2048, seed: 100 },
        },
      ],
    });

    dbMocks.query.mockResolvedValueOnce({
      rows: [
        {
          id: validId,
          owner_id: mockUser.id,
          name: 'Anthropic Preset',
          provider: 'anthropic',
          model_id: 'claude-3-7-sonnet-latest',
          params_json: { temperature: 0.5, maxOutputTokens: 2048 },
          is_archived: false,
          created_at: '2026-10-03T12:00:00Z',
          updated_at: '2026-10-03T12:05:00Z',
        },
      ],
    });

    const res = await app.request(`/model-presets/${validId}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        params: { temperature: 0.5, seed: null },
      }),
    });

    expect(res.status).toBe(200);
    const [, updateParams] = dbMocks.query.mock.calls[1];
    const savedDelta = JSON.parse(updateParams[0]);
    expect(savedDelta).toEqual({
      temperature: 0.5,
      maxOutputTokens: 2048,
    });
    expect(savedDelta.seed).toBeUndefined();
  });

  it('validates existing parameters against new provider when provider changes without params', async () => {
    const validId = '55555555-5555-4555-8555-555555555555';
    dbMocks.query.mockResolvedValueOnce({
      rows: [
        {
          id: validId,
          provider: 'openai',
          params_json: { temperature: 1.5 },
        },
      ],
    });

    const res = await app.request(`/model-presets/${validId}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer valid.jwt.token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        provider: 'anthropic',
      }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.message).toContain('Anthropic temperature must be between 0.0 and 1.0');
  });
});
