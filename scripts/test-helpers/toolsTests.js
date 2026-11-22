const { ADMIN_KEY, logPass, logFail, request } = require('./endpointTestUtils');

async function runToolsTests(accessToken) {
  let clientToolId = '';
  let mcpToolId = '';

  try {
    const toolRes = await request('/tools', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        name: 'Live Web Scraper',
        description: 'Tool for live test execution',
        type: 'client',
        is_public: false,
      }),
    });
    if (toolRes.status === 201 && toolRes.body.id) {
      clientToolId = toolRes.body.id;
      logPass('POST /tools (Client)', `Created tool ID: ${clientToolId}`);
    } else {
      logFail('POST /tools (Client)', JSON.stringify(toolRes.body));
    }
  } catch (err) {
    logFail('POST /tools (Client)', err.message);
  }

  try {
    const mcpRes = await request('/tools', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        name: 'Live GitHub MCP',
        type: 'mcp',
        connector_type: 'github',
        is_public: false,
      }),
    });
    if (mcpRes.status === 201 && mcpRes.body.id) {
      mcpToolId = mcpRes.body.id;
      logPass('POST /tools (MCP)', `Created MCP tool ID: ${mcpToolId} (connector: ${mcpRes.body.connector_type})`);
    } else {
      logFail('POST /tools (MCP)', JSON.stringify(mcpRes.body));
    }
  } catch (err) {
    logFail('POST /tools (MCP)', err.message);
  }

  try {
    const listRes = await request('/tools', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (listRes.status === 200 && Array.isArray(listRes.body)) {
      const found = listRes.body.find((t) => t.id === clientToolId);
      if (found) {
        logPass('GET /tools', `Found ${listRes.body.length} tools for user`);
      } else {
        logFail('GET /tools', 'Created tool not found in list');
      }
    } else {
      logFail('GET /tools', JSON.stringify(listRes.body));
    }
  } catch (err) {
    logFail('GET /tools', err.message);
  }

  try {
    const v1Res = await request(`/tools/${clientToolId}/versions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        code: 'export default async function run(params) { return { url: params.url, title: "Mock" }; }',
        schema_json: {
          type: 'object',
          properties: { url: { type: 'string' } },
          required: ['url'],
        },
        capabilities_json: ['network:http_get'],
      }),
    });
    if (v1Res.status === 201 && v1Res.body.version_number === 1 && v1Res.body.code_hash) {
      logPass('POST /tools/:id/versions (v1)', `Created version 1 (code_hash: ${v1Res.body.code_hash.substring(0, 16)}...)`);
    } else {
      logFail('POST /tools/:id/versions (v1)', JSON.stringify(v1Res.body));
    }
  } catch (err) {
    logFail('POST /tools/:id/versions (v1)', err.message);
  }

  try {
    const mcpV1Res = await request(`/tools/${mcpToolId}/versions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        schema_json: { type: 'object', properties: { repo: { type: 'string' } } },
        capabilities_json: [],
      }),
    });
    if (mcpV1Res.status === 201 && mcpV1Res.body.version_number === 1) {
      logPass('POST /tools/:id/versions (MCP)', 'Created version 1 for MCP tool');
    } else {
      logFail('POST /tools/:id/versions (MCP)', JSON.stringify(mcpV1Res.body));
    }
  } catch (err) {
    logFail('POST /tools/:id/versions (MCP)', err.message);
  }

  try {
    const getMcpRes = await request(`/tools/${mcpToolId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (getMcpRes.status === 200 && getMcpRes.body.status === 'testing') {
      logPass('GET /tools/:id (MCP Holding)', `Verified MCP tool automatically placed in status: '${getMcpRes.body.status}'`);
    } else {
      logFail('GET /tools/:id (MCP Holding)', `Expected status 'testing', got: ${getMcpRes.body?.status}`);
    }
  } catch (err) {
    logFail('GET /tools/:id (MCP Holding)', err.message);
  }

  try {
    const v2Res = await request(`/tools/${clientToolId}/versions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        code: 'export default async function run(params) { return { url: params.url, title: "Enhanced", status: 200 }; }',
        schema_json: {
          type: 'object',
          properties: { url: { type: 'string' }, timeout: { type: 'number' } },
          required: ['url'],
        },
        capabilities_json: ['network:http_get'],
      }),
    });
    if (v2Res.status === 201 && v2Res.body.version_number === 2) {
      logPass('POST /tools/:id/versions (v2)', `Created version 2`);
    } else {
      logFail('POST /tools/:id/versions (v2)', JSON.stringify(v2Res.body));
    }
  } catch (err) {
    logFail('POST /tools/:id/versions (v2)', err.message);
  }

  try {
    const historyRes = await request(`/tools/${clientToolId}/versions`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (historyRes.status === 200 && Array.isArray(historyRes.body) && historyRes.body.length === 2) {
      logPass('GET /tools/:id/versions', `Found 2 versions in history (${historyRes.body[0].version_number}, ${historyRes.body[1].version_number})`);
    } else {
      logFail('GET /tools/:id/versions', JSON.stringify(historyRes.body));
    }
  } catch (err) {
    logFail('GET /tools/:id/versions', err.message);
  }

  try {
    const diffRes = await request(`/tools/${clientToolId}/diff?from=1&to=2`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (diffRes.status === 200 && diffRes.body.diff?.code_changed === true) {
      logPass('GET /tools/:id/diff', `Verified code_changed: true, schema_changed: ${diffRes.body.diff.schema_changed}`);
    } else {
      logFail('GET /tools/:id/diff', JSON.stringify(diffRes.body));
    }
  } catch (err) {
    logFail('GET /tools/:id/diff', err.message);
  }

  try {
    const unauthVerifyRes = await request(`/tools/${mcpToolId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ status: 'verified' }),
    });
    if (unauthVerifyRes.status === 403) {
      logPass('Security: User promotion guard', 'Regular user rejected with 403 when attempting to verify MCP tool');
    } else {
      logFail('Security: User promotion guard', `Expected 403, got ${unauthVerifyRes.status}`);
    }
  } catch (err) {
    logFail('Security: User promotion guard', err.message);
  }

  try {
    const adminVerifyRes = await request(`/tools/${mcpToolId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'x-admin-key': ADMIN_KEY,
      },
      body: JSON.stringify({ status: 'verified' }),
    });
    if (adminVerifyRes.status === 200 && adminVerifyRes.body.status === 'verified') {
      logPass('Admin: x-admin-key promotion', 'Admin successfully verified MCP tool (status: verified)');
    } else {
      logFail('Admin: x-admin-key promotion', JSON.stringify(adminVerifyRes.body));
    }
  } catch (err) {
    logFail('Admin: x-admin-key promotion', err.message);
  }

  try {
    const deleteRes = await request(`/tools/${mcpToolId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (deleteRes.status === 200 && deleteRes.body.message === 'Tool archived successfully') {
      logPass('DELETE /tools/:id', 'Soft-deleted (archived) tool successfully');
    } else {
      logFail('DELETE /tools/:id', JSON.stringify(deleteRes.body));
    }
  } catch (err) {
    logFail('DELETE /tools/:id', err.message);
  }

  await new Promise((resolve) => setTimeout(resolve, 500));

  try {
    const getArchivedUserRes = await request(`/tools/${mcpToolId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (getArchivedUserRes.status === 404) {
      logPass('RBAC Visibility (User)', 'Archived tool returns 404 to regular user');
    } else {
      logFail('RBAC Visibility (User)', `Expected 404, got ${getArchivedUserRes.status}`);
    }
  } catch (err) {
    logFail('RBAC Visibility (User)', err.message);
  }

  try {
    const getArchivedAdminRes = await request(`/tools/${mcpToolId}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'x-admin-key': ADMIN_KEY,
      },
    });
    if (getArchivedAdminRes.status === 200 && getArchivedAdminRes.body.is_archived === true) {
      logPass('RBAC Visibility (Admin)', `Admin successfully inspected archived tool (is_archived: ${getArchivedAdminRes.body.is_archived})`);
    } else {
      logFail('RBAC Visibility (Admin)', JSON.stringify(getArchivedAdminRes.body));
    }
  } catch (err) {
    logFail('RBAC Visibility (Admin)', err.message);
  }

  return { clientToolId, mcpToolId };
}

module.exports = {
  runToolsTests,
};
