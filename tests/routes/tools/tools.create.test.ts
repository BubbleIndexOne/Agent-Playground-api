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

import { createToolsApp, jsonRequest, authHeaders } from './tools.fixtures';

describe('POST /tools', () => {
  const app = createToolsApp();

  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.query.mockReset();
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-123', email: 'agent@example.com' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 401 when Authorization header is missing', async () => {
    const response = await app.request(
      jsonRequest('/tools', { name: 'Test Tool', type: 'client' }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      statusCode: 401,
      message: 'Authorization header is missing',
    });
  });

  it('rejects invalid tool creation payloads', async () => {
    const response = await app.request(
      jsonRequest('/tools', { name: 'MCP Tool', type: 'mcp' }, 'POST', authHeaders),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      statusCode: 400,
      message: ['connector_type is required when type is "mcp"'],
    });
    expect(dbMocks.query).not.toHaveBeenCalled();
  });

  it('creates a client tool shell in draft status', async () => {
    const createdToolRow = {
      id: 'tool-1',
      owner_id: 'user-123',
      name: 'Web Scraper',
      description: 'Scrapes HTML pages',
      type: 'client',
      status: 'draft',
      is_public: false,
      allow_client_execution: false,
      connector_type: null,
      current_version_id: null,
      is_archived: false,
      created_at: '2026-09-20T12:00:00.000Z',
      updated_at: '2026-09-20T12:00:00.000Z',
    };

    dbMocks.query.mockResolvedValueOnce({ rows: [createdToolRow] });

    const response = await app.request(
      jsonRequest(
        '/tools',
        {
          name: 'Web Scraper',
          description: 'Scrapes HTML pages',
          type: 'client',
        },
        'POST',
        authHeaders,
      ),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(createdToolRow);
    expect(dbMocks.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.tools'),
      ['user-123', 'Web Scraper', 'Scrapes HTML pages', 'client', null, false, false],
    );
  });

  it('creates an MCP tool shell with connector_type', async () => {
    const createdMcpRow = {
      id: 'tool-2',
      owner_id: 'user-123',
      name: 'GitHub Connector',
      description: null,
      type: 'mcp',
      status: 'draft',
      is_public: true,
      allow_client_execution: false,
      connector_type: 'github',
      current_version_id: null,
      is_archived: false,
      created_at: '2026-09-20T12:00:00.000Z',
      updated_at: '2026-09-20T12:00:00.000Z',
    };

    dbMocks.query.mockResolvedValueOnce({ rows: [createdMcpRow] });

    const response = await app.request(
      jsonRequest(
        '/tools',
        {
          name: 'GitHub Connector',
          type: 'mcp',
          connector_type: 'github',
          is_public: true,
        },
        'POST',
        authHeaders,
      ),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(createdMcpRow);
    expect(dbMocks.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.tools'),
      ['user-123', 'GitHub Connector', null, 'mcp', 'github', true, false],
    );
  });
});
