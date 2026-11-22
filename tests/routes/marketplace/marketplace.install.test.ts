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

import { createApp, authHeaders } from './marketplace.fixtures';

describe('Marketplace Tool Install and Uninstall Routes', () => {
  const app = createApp();
  const toolId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
  const versionId = 'v1b2c3d4-e5f6-7890-abcd-ef1234567890';

  beforeEach(() => {
    vi.clearAllMocks();
    jwtMocks.verifyAccessToken.mockResolvedValue({ sub: 'user-visitor-1', email: 'visitor@example.com' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('installs and pins a tool version to caller account', async () => {
    dbMocks.query
      .mockResolvedValueOnce({
        rows: [{ id: toolId, name: 'Web Scraper', current_version_id: versionId, is_archived: false, status: 'registered' }],
      })
      .mockResolvedValueOnce({
        rows: [{ user_id: 'user-visitor-1', tool_id: toolId, pinned_version_id: versionId, installed_at: '2026-11-01T00:00:00Z' }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await app.request(`/marketplace/tools/${toolId}/install`, {
      method: 'POST',
      headers: authHeaders,
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.message).toContain('successfully installed');
    expect(data.install.pinned_version_id).toBe(versionId);

    const updateCall = dbMocks.query.mock.calls[2];
    expect(updateCall[0]).toContain('SET install_count = coalesce(install_count, 0) + 1');
  });

  it('does not re-increment install_count if tool is already installed', async () => {
    dbMocks.query
      .mockResolvedValueOnce({
        rows: [{ id: toolId, name: 'Web Scraper', current_version_id: versionId, is_archived: false, status: 'registered' }],
      })
      .mockResolvedValueOnce({
        rows: [{ user_id: 'user-visitor-1', tool_id: toolId, pinned_version_id: versionId, installed_at: '2026-11-01T00:00:00Z', is_inserted: false }],
      });

    const res = await app.request(`/marketplace/tools/${toolId}/install`, {
      method: 'POST',
      headers: authHeaders,
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.already_installed).toBe(true);
    expect(data.message).toContain('already installed');

    const queries = dbMocks.query.mock.calls.map((c: any) => c[0]);
    const hasIncrement = queries.some((q: string) => q.includes('SET install_count = coalesce(install_count, 0) + 1'));
    expect(hasIncrement).toBe(false);
  });

  it('uninstalls tool from caller account and decrements install_count', async () => {
    dbMocks.query
      .mockResolvedValueOnce({ rows: [{ tool_id: toolId }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await app.request(`/marketplace/tools/${toolId}/install`, {
      method: 'DELETE',
      headers: authHeaders,
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.message).toContain('successfully uninstalled');

    const updateCall = dbMocks.query.mock.calls[1];
    expect(updateCall[0]).toContain('SET install_count = greatest(0, coalesce(install_count, 1) - 1)');
  });

  it('returns 404 when attempting to uninstall a tool not in account', async () => {
    dbMocks.query.mockResolvedValueOnce({ rows: [] });

    const res = await app.request(`/marketplace/tools/${toolId}/install`, {
      method: 'DELETE',
      headers: authHeaders,
    });

    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.message).toContain('not installed');
  });
});
