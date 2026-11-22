import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/routes/auth', async () => {
  const { Hono } = await import('hono');
  const { HTTPException } = await import('hono/http-exception');
  const authRouter = new Hono();
  authRouter.get('/http-error', () => {
    throw new HTTPException(403, { message: 'Forbidden by test route' });
  });
  authRouter.get('/crash', () => {
    throw new Error('unexpected failure');
  });
  return { authRouter };
});

vi.mock('../src/routes/health', async () => {
  const { Hono } = await import('hono');
  return { healthRouter: new Hono() };
});

import { createApp } from '../src/app';

describe('application factory', () => {
  it('serves an OpenAPI document describing every public route', async () => {
    const response = await createApp().request('/api/openapi.json');
    const spec = await response.json() as any;

    expect(response.status).toBe(200);
    expect(spec).toMatchObject({
      openapi: '3.1.0',
      info: {
        title: 'Agent Playground Backend API',
        version: '1.0',
      },
      components: {
        securitySchemes: {
          bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    });
    expect(Object.keys(spec.paths)).toEqual([
      '/auth/signup',
      '/auth/login',
      '/auth/refresh',
      '/auth/me',
      '/auth/users/{id}',
      '/tools',
      '/tools/{id}',
      '/tools/{id}/versions',
      '/tools/{id}/versions/{versionNumber}',
      '/tools/{id}/diff',
      '/tools/{id}/register',
      '/health',
      '/health/db',
      '/connectors',
      '/connectors/{type}/credentials',
      '/connectors/{type}/test',
      '/model-presets/defaults',
      '/model-presets',
      '/model-presets/{id}',
      '/credentials/models',
      '/credentials/models/{provider}',
      '/credentials/models/{provider}/test',
      '/llm/{provider}/*',
      '/tools/{id}/mcp-request',
      '/marketplace/tools',
      '/marketplace/tools/{idOrSlug}',
      '/marketplace/tools/{id}/install',
      '/marketplace/tools/{id}/fork',
      '/marketplace/tools/{id}/report',
      '/admin/mcp/queue',
      '/admin/mcp/{id}/promote',
      '/admin/mcp/{id}/reject',
      '/internal/mcp/tools',
      '/agents',
      '/agents/export',
      '/agents/{id}',
      '/chats',
      '/chats/{id}',
      '/chats/{id}/messages',
      '/chats/{id}/messages/{messageId}',
      '/users/me/settings',
      '/marketplace/agents',
      '/marketplace/agents/{id_or_slug}',
      '/marketplace/agents/{id}/install',
      '/marketplace/agents/publish',
      '/marketplace/agents/{id}/status',
      '/marketplace/agents/{id}/versions',
      '/marketplace/agents/{id}/report',
      '/marketplace/{targetType}/{id}/reviews',
      '/marketplace/{targetType}/{id}/reviews/mine',
    ]);
    expect(spec.paths['/auth/me'].get.security).toEqual([{ bearer: [] }]);
    expect(spec.paths['/auth/signup'].post.responses).toMatchObject({
      201: {
        description: 'Account created successfully',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/SignUpResponse' } } },
      },
      400: {
        description: 'Validation error',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
      },
      409: {
        description: 'Account with this email already exists',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
      },
    });

    expect(spec.components.schemas).toHaveProperty('SignUpResponse');
    expect(spec.components.schemas).toHaveProperty('AuthTokensResponse');
    expect(spec.components.schemas).toHaveProperty('UserProfileResponse');
    expect(spec.components.schemas).toHaveProperty('ErrorResponse');
    expect(spec.components.schemas).toHaveProperty('HealthResponse');
    expect(spec.components.schemas).toHaveProperty('DatabaseHealthResponse');
    expect(spec.components.schemas).toHaveProperty('CreateTool');
    expect(spec.components.schemas).toHaveProperty('UpdateTool');
    expect(spec.components.schemas).toHaveProperty('CreateToolVersion');
    expect(spec.components.schemas).toHaveProperty('ToolVersionResponse');
    expect(spec.components.schemas).toHaveProperty('ToolResponse');
    expect(spec.components.schemas).toHaveProperty('ToolDiffResponse');
    expect(spec.components.schemas).toHaveProperty('ToolRegistrationResponse');

    // Verify every endpoint response contains an application/json schema definition
    for (const [pathKey, pathItem] of Object.entries<any>(spec.paths)) {
      for (const [method, operation] of Object.entries<any>(pathItem)) {
        for (const [statusCode, responseObj] of Object.entries<any>(operation.responses)) {
          expect(
            responseObj.content?.['application/json']?.schema,
            `Missing application/json schema for ${method.toUpperCase()} ${pathKey} [${statusCode}]`,
          ).toBeDefined();
        }
      }
    }
  });

  it('serves Swagger UI configured to load the OpenAPI document', async () => {
    const response = await createApp().request('/api/docs');
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(html).toContain('/api/openapi.json');
  });

  it('adds permissive CORS headers and handles preflight requests', async () => {
    const response = await createApp().request('/api/openapi.json', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://frontend.example.com',
        'Access-Control-Request-Method': 'GET',
      },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-methods')).toContain('GET');
  });

  it('formats HTTP exceptions consistently', async () => {
    const response = await createApp().request('/auth/http-error');

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ statusCode: 403, message: 'Forbidden by test route' });
  });

  it('hides unexpected error details and logs the original error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await createApp().request('/auth/crash');

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
    expect(consoleError).toHaveBeenCalledWith('[Unhandled error]', expect.any(Error));
    consoleError.mockRestore();
  });

  it('returns a method- and path-specific 404 response', async () => {
    const response = await createApp().request('/does-not-exist', { method: 'PATCH' });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      statusCode: 404,
      message: 'Route PATCH /does-not-exist not found',
    });
  });
});
