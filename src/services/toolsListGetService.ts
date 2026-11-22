import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { formatToolRow } from '../utils/toolValidation';
import type { CreateToolInput } from '../schemas/tools';

export async function createTool(userId: string, input: CreateToolInput) {
  const {
    name,
    description,
    type,
    connector_type,
    is_public = false,
    allow_client_execution = false,
  } = input;

  const result = await query(
    `INSERT INTO public.tools (
       owner_id,
       name,
       description,
       type,
       connector_type,
       is_public,
       allow_client_execution,
       status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING id, owner_id, name, description, type, status, is_public,
               allow_client_execution, connector_type, current_version_id,
               is_archived, created_at, updated_at`,
    [
      userId,
      name,
      description ?? null,
      type,
      connector_type ?? null,
      is_public,
      allow_client_execution,
    ],
  );

  if (result.rows.length === 0) {
    throw new HTTPException(500, { message: 'Failed to create tool' });
  }

  return result.rows[0];
}

export interface ListToolsOptions {
  includePublic?: boolean;
  includeArchived?: boolean;
  typeFilter?: string;
  statusFilter?: string;
  isAdmin?: boolean;
}

export async function listTools(userId: string, options: ListToolsOptions) {
  const {
    includePublic = false,
    includeArchived = false,
    typeFilter,
    statusFilter,
    isAdmin = false,
  } = options;

  const conditions: string[] = [];
  const params: any[] = [];
  let paramIdx = 1;

  if (!isAdmin || !includeArchived) {
    conditions.push('t.is_archived = false');
  }

  if (includePublic) {
    conditions.push(
      `(t.owner_id = $${paramIdx++} OR (t.is_public = true AND t.status = 'verified'))`,
    );
    params.push(userId);
  } else {
    conditions.push(`t.owner_id = $${paramIdx++}`);
    params.push(userId);
  }

  if (typeFilter) {
    conditions.push(`t.type = $${paramIdx++}`);
    params.push(typeFilter);
  }
  if (statusFilter) {
    conditions.push(`t.status = $${paramIdx++}`);
    params.push(statusFilter);
  }

  let result;
  try {
    const sql = `
      SELECT t.id, t.owner_id, t.name, t.description, t.type, t.status,
             t.is_public, t.allow_client_execution, t.connector_type,
             t.current_version_id, t.is_archived, t.created_at, t.updated_at,
             t.visibility, t.slug, t.tags, t.install_count,
             (t.owner_id = $1) as is_owner,
             tv.version_number as current_version_number,
             coalesce(ts.code, tv.code) as current_code,
             tv.schema_json as current_schema_json,
             tv.capabilities_json as current_capabilities_json,
             tv.code_hash as current_code_hash,
             tv.test_results_json as current_test_results_json,
             tv.created_at as current_version_created_at
      FROM public.tools t
      LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
      LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY t.updated_at DESC
    `;
    result = await query(sql, params);
  } catch {
    const fallbackSql = `
      SELECT t.id, t.owner_id, t.name, t.description, t.type, t.status,
             t.is_public, t.allow_client_execution, t.connector_type,
             t.current_version_id, t.is_archived, t.created_at, t.updated_at,
             (t.owner_id = $1) as is_owner,
             tv.version_number as current_version_number,
             tv.code as current_code,
             tv.schema_json as current_schema_json,
             tv.capabilities_json as current_capabilities_json,
             tv.code_hash as current_code_hash,
             tv.test_results_json as current_test_results_json,
             tv.created_at as current_version_created_at
      FROM public.tools t
      LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY t.updated_at DESC
    `;
    result = await query(fallbackSql, params);
  }

  return result.rows.map((row) => {
    const isOwner = row.owner_id === userId;
    const canViewCode = isOwner || isAdmin || Boolean(row.allow_client_execution);
    return formatToolRow(row, canViewCode);
  });
}

export async function getToolById(toolId: string, userId: string, isAdmin: boolean) {
  let result;
  try {
    result = await query(
      `SELECT t.id, t.owner_id, t.name, t.description, t.type, t.status,
              t.is_public, t.allow_client_execution, t.connector_type,
              t.current_version_id, t.is_archived, t.created_at, t.updated_at,
              t.visibility, t.slug, t.tags, t.install_count,
              (t.owner_id = $2) as is_owner,
              tv.version_number as current_version_number,
              coalesce(ts.code, tv.code) as current_code,
              tv.schema_json as current_schema_json,
              tv.capabilities_json as current_capabilities_json,
              tv.code_hash as current_code_hash,
              tv.test_results_json as current_test_results_json,
              tv.created_at as current_version_created_at
       FROM public.tools t
       LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
       LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
       WHERE t.id = $1 AND now() IS NOT NULL
       LIMIT 1`,
      [toolId, userId],
    );
  } catch {
    result = await query(
      `SELECT t.id, t.owner_id, t.name, t.description, t.type, t.status,
              t.is_public, t.allow_client_execution, t.connector_type,
              t.current_version_id, t.is_archived, t.created_at, t.updated_at,
              (t.owner_id = $2) as is_owner,
              tv.version_number as current_version_number,
              tv.code as current_code,
              tv.schema_json as current_schema_json,
              tv.capabilities_json as current_capabilities_json,
              tv.code_hash as current_code_hash,
              tv.test_results_json as current_test_results_json,
              tv.created_at as current_version_created_at
       FROM public.tools t
       LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
       WHERE t.id = $1 AND now() IS NOT NULL
       LIMIT 1`,
      [toolId, userId],
    );
  }

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const row = result.rows[0];

  if (row.is_archived && !isAdmin) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const isOwner = row.owner_id === userId;
  const isPublicVerified =
    (row.is_public || row.visibility === 'public') &&
    (row.status === 'verified' || row.status === 'registered');

  if (!isOwner && !isAdmin && !isPublicVerified) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const canViewCode = isOwner || isAdmin || Boolean(row.allow_client_execution);
  return formatToolRow(row, canViewCode);
}
