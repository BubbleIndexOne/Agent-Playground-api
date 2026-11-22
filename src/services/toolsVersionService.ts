import { HTTPException } from 'hono/http-exception';
import { query, withTransaction } from './database';
import { computeCodeHash } from '../utils/crypto';
import { verifyToolAccess } from './toolsAuthHelper';
import type { CreateToolVersionInput } from '../schemas/tools';

export async function createToolVersion(
  toolId: string,
  userId: string,
  input: CreateToolVersionInput,
) {
  const { code, schema_json, capabilities_json, test_results_json } = input;

  const toolCheck = await query<{
    id: string;
    owner_id: string;
    type: string;
    is_archived: boolean;
  }>(
    'SELECT id, owner_id, type, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  if (tool.owner_id !== userId) {
    throw new HTTPException(403, {
      message: 'You do not have permission to modify this tool',
    });
  }

  if (tool.type === 'client' && (!code || code.trim() === '')) {
    throw new HTTPException(400, { message: 'code is required for client tools' });
  }
  if (tool.type === 'mcp' && code && code.trim() !== '') {
    throw new HTTPException(400, { message: 'code must not be provided for mcp tools' });
  }

  let codeHash: string | null = null;
  if (code && code.trim() !== '') {
    codeHash = await computeCodeHash(code);
  }

  const rpcResult = await withTransaction(async (client) => {
    if (tool.type === 'mcp') {
      await client.query(
        "UPDATE public.tools SET status = 'testing', updated_at = now() WHERE id = $1",
        [toolId],
      );
    }

    return client.query<{
      id: string;
      tool_id: string;
      version_number: number;
      code: string | null;
      schema_json: unknown;
      capabilities_json: unknown;
      code_hash: string | null;
      test_results_json: unknown;
      created_at: string;
    }>(
      `SELECT id, tool_id, version_number, code, schema_json, capabilities_json,
              code_hash, test_results_json, created_at
       FROM public.create_tool_version($1, $2, $3::jsonb, $4::jsonb, $5, $6::jsonb)`,
      [
        toolId,
        code ?? null,
        JSON.stringify(schema_json),
        JSON.stringify(capabilities_json ?? []),
        codeHash,
        test_results_json != null ? JSON.stringify(test_results_json) : null,
      ],
    );
  });

  if (rpcResult.rows.length === 0) {
    throw new HTTPException(500, { message: 'Failed to create tool version' });
  }

  const versionRow = rpcResult.rows[0];
  return {
    ...versionRow,
    code: code ?? null,
  };
}

export async function getToolVersions(toolId: string, userId: string, isAdmin: boolean) {
  const tool = await verifyToolAccess(toolId, { id: userId }, isAdmin);
  const isOwner = tool.owner_id === userId;
  const canViewCode = isOwner || isAdmin || Boolean(tool.allow_client_execution);

  let result;
  try {
    result = await query(
      `SELECT tv.id, tv.tool_id, tv.version_number,
              CASE WHEN $2 = true THEN coalesce(ts.code, tv.code) ELSE NULL END as code,
              tv.schema_json, tv.capabilities_json,
              tv.code_hash, tv.test_results_json, tv.created_at
       FROM public.tool_versions tv
       LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
       WHERE tv.tool_id = $1
       ORDER BY tv.version_number DESC`,
      [toolId, canViewCode],
    );
  } catch {
    result = await query(
      `SELECT id, tool_id, version_number,
              CASE WHEN $2 = true THEN code ELSE NULL END as code,
              schema_json, capabilities_json,
              code_hash, test_results_json, created_at
       FROM public.tool_versions
       WHERE tool_id = $1
       ORDER BY version_number DESC`,
      [toolId, canViewCode],
    );
  }

  return result.rows;
}

export async function getToolVersionByNumber(
  toolId: string,
  versionNumber: number,
  userId: string,
  isAdmin: boolean,
) {
  if (isNaN(versionNumber)) {
    throw new HTTPException(400, { message: 'versionNumber must be a valid integer' });
  }

  const tool = await verifyToolAccess(toolId, { id: userId }, isAdmin);
  const isOwner = tool.owner_id === userId;
  const canViewCode = isOwner || isAdmin || Boolean(tool.allow_client_execution);

  let result;
  try {
    result = await query(
      `SELECT tv.id, tv.tool_id, tv.version_number,
              CASE WHEN $3 = true THEN coalesce(ts.code, tv.code) ELSE NULL END as code,
              tv.schema_json, tv.capabilities_json,
              tv.code_hash, tv.test_results_json, tv.created_at
       FROM public.tool_versions tv
       LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
       WHERE tv.tool_id = $1 AND tv.version_number = $2
       LIMIT 1`,
      [toolId, versionNumber, canViewCode],
    );
  } catch {
    result = await query(
      `SELECT id, tool_id, version_number,
              CASE WHEN $3 = true THEN code ELSE NULL END as code,
              schema_json, capabilities_json,
              code_hash, test_results_json, created_at
       FROM public.tool_versions
       WHERE tool_id = $1 AND version_number = $2
       LIMIT 1`,
      [toolId, versionNumber, canViewCode],
    );
  }

  if (result.rows.length === 0) {
    throw new HTTPException(404, {
      message: `Version ${versionNumber} not found for tool ${toolId}`,
    });
  }

  return result.rows[0];
}

export async function getToolVersionDiff(
  toolId: string,
  fromVersion: number,
  toVersion: number,
  userId: string,
  isAdmin: boolean,
) {
  if (isNaN(fromVersion) || isNaN(toVersion)) {
    throw new HTTPException(400, {
      message: 'Both "from" and "to" query parameters must be valid integer version numbers',
    });
  }

  const tool = await verifyToolAccess(toolId, { id: userId }, isAdmin);
  const isOwner = tool.owner_id === userId;
  const canViewCode = isOwner || isAdmin || Boolean(tool.allow_client_execution);

  let result;
  try {
    result = await query(
      `SELECT tv.id, tv.tool_id, tv.version_number,
              CASE WHEN $4 = true THEN coalesce(ts.code, tv.code) ELSE NULL END as code,
              tv.schema_json, tv.capabilities_json, tv.code_hash, tv.test_results_json, tv.created_at
       FROM public.tool_versions tv
       LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
       WHERE tv.tool_id = $1 AND tv.version_number IN ($2, $3)`,
      [toolId, fromVersion, toVersion, canViewCode],
    );
  } catch {
    result = await query(
      `SELECT id, tool_id, version_number,
              CASE WHEN $4 = true THEN code ELSE NULL END as code,
              schema_json, capabilities_json, code_hash, test_results_json, created_at
       FROM public.tool_versions
       WHERE tool_id = $1 AND version_number IN ($2, $3)`,
      [toolId, fromVersion, toVersion, canViewCode],
    );
  }

  const fromRow = result.rows.find((r) => r.version_number === fromVersion);
  const toRow = result.rows.find((r) => r.version_number === toVersion);

  if (!fromRow || !toRow) {
    throw new HTTPException(404, {
      message: `One or both versions (${fromVersion}, ${toVersion}) could not be found for tool ${toolId}`,
    });
  }

  const codeChanged =
    fromRow.code !== toRow.code ||
    (Boolean(fromRow.code_hash && toRow.code_hash) && fromRow.code_hash !== toRow.code_hash);
  const schemaChanged = JSON.stringify(fromRow.schema_json) !== JSON.stringify(toRow.schema_json);

  return {
    tool_id: toolId,
    from: fromRow,
    to: toRow,
    diff: {
      code_changed: codeChanged,
      schema_changed: schemaChanged,
    },
  };
}
