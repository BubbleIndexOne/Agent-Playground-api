import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../../src/services/database', () => ({
  query: dbMocks.query,
  withTransaction: vi.fn((cb: (client: { query: typeof dbMocks.query }) => Promise<unknown>) =>
    cb({ query: dbMocks.query }),
  ),
}));

const jwtMocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock('../../../src/services/jwt', () => ({
  verifyAccessToken: jwtMocks.verifyAccessToken,
}));

import { createToolsApp, authHeaders } from './tools.fixtures';

describe('GET /tools/:id/diff', () => {
  const app = createToolsApp();

  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-123', email: 'agent@example.com' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns comparative diff payload between two versions', async () => {
    dbMocks.query.mockResolvedValueOnce({
      rows: [{ id: 'tool-1', owner_id: 'user-123', is_public: false, status: 'draft', is_archived: false }],
    });
    const v1 = { id: 'v-1', tool_id: 'tool-1', version_number: 1, code: 'code1', schema_json: { a: 1 } };
    const v2 = { id: 'v-2', tool_id: 'tool-1', version_number: 2, code: 'code2', schema_json: { a: 1 } };
    dbMocks.query.mockResolvedValueOnce({ rows: [v1, v2] });

    const response = await app.request(
      new Request('http://localhost/tools/tool-1/diff?from=1&to=2', { headers: authHeaders }),
    );

    expect(response.status).toBe(200);
    const data = (await response.json()) as any;
    expect(data.tool_id).toBe('tool-1');
    expect(data.from.version_number).toBe(1);
    expect(data.to.version_number).toBe(2);
    expect(data.diff.code_changed).toBe(true);
    expect(data.diff.schema_changed).toBe(false);
  });

  it('returns 400 when from or to parameters are missing/invalid', async () => {
    dbMocks.query.mockResolvedValueOnce({
      rows: [{ id: 'tool-1', owner_id: 'user-123', is_public: false, status: 'draft', is_archived: false }],
    });

    const response = await app.request(
      new Request('http://localhost/tools/tool-1/diff?from=abc', { headers: authHeaders }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      statusCode: 400,
      message: 'Both "from" and "to" query parameters must be valid integer version numbers',
    });
  });
});
