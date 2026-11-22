import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { formatToolRow, slugify } from '../utils/toolValidation';
import type { UpdateToolInput } from '../schemas/tools';

export async function updateTool(
  toolId: string,
  userId: string,
  isAdmin: boolean,
  data: UpdateToolInput,
) {
  const toolCheck = await query<{
    id: string;
    owner_id: string;
    name: string;
    description: string | null;
    type: string;
    status: string;
    is_public: boolean;
    visibility?: string;
    allow_client_execution: boolean;
    is_archived: boolean;
  }>(
    'SELECT id, owner_id, name, description, type, status, is_public, visibility, allow_client_execution, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  if (tool.owner_id !== userId && !isAdmin) {
    throw new HTTPException(403, { message: 'You do not have permission to update this tool' });
  }

  if (data.status !== undefined) {
    if (data.status === 'verified' && !isAdmin) {
      const msg =
        tool.type === 'mcp'
          ? 'MCP tools cannot be set to "verified" without administrator verification'
          : 'Client tools cannot be set to "verified" without administrator verification';
      throw new HTTPException(403, { message: msg });
    }
    if (['testing', 'registered', 'rejected'].includes(data.status)) {
      throw new HTTPException(403, {
        message: 'Status cannot be manually set to testing, registered, or rejected. Please use the /register endpoint.',
      });
    }
  }

  const willBePublic =
    data.visibility === 'public' ||
    (data.is_public === true && data.visibility === undefined);

  if (willBePublic && !tool.is_public && tool.visibility !== 'public') {
    if (tool.status !== 'registered' && tool.status !== 'verified') {
      throw new HTTPException(400, {
        message: 'Tool must be in "registered" status before it can be published to the marketplace',
      });
    }
    if (!tool.description && !data.description) {
      throw new HTTPException(400, {
        message: 'Tool must have a non-empty description before publishing',
      });
    }
  }

  const fieldsToUpdate: string[] = [];
  const values: any[] = [];
  let paramIdx = 1;

  if (data.name !== undefined) {
    fieldsToUpdate.push(`name = $${paramIdx++}`);
    values.push(data.name);
  }
  if (data.description !== undefined) {
    fieldsToUpdate.push(`description = $${paramIdx++}`);
    values.push(data.description);
  }
  if (data.is_public !== undefined || data.visibility !== undefined) {
    const resolvedVisibility = data.visibility || (data.is_public ? 'public' : 'private');
    const resolvedIsPublic = resolvedVisibility === 'public';

    fieldsToUpdate.push(`is_public = $${paramIdx++}`);
    values.push(resolvedIsPublic);

    try {
      fieldsToUpdate.push(`visibility = $${paramIdx++}`);
      values.push(resolvedVisibility);
    } catch {
      // ignore
    }

    if (resolvedIsPublic) {
      try {
        const profileRes = await query<{ handle: string | null }>(
          'SELECT handle FROM public.profiles WHERE id = $1 LIMIT 1',
          [tool.owner_id],
        );
        const handle = profileRes.rows[0]?.handle;
        if (handle) {
          const baseSlug = `${handle}/${slugify(data.name || tool.name)}`;
          fieldsToUpdate.push(`slug = $${paramIdx++}`);
          values.push(baseSlug);
        }
      } catch {
        // ignore
      }
    }
  }
  if (data.allow_client_execution !== undefined) {
    fieldsToUpdate.push(`allow_client_execution = $${paramIdx++}`);
    values.push(data.allow_client_execution);
  }
  if (data.tags !== undefined) {
    try {
      fieldsToUpdate.push(`tags = $${paramIdx++}`);
      values.push(data.tags);
    } catch {
      // ignore
    }
  }
  if (data.status !== undefined) {
    fieldsToUpdate.push(`status = $${paramIdx++}`);
    values.push(data.status);
  }

  if (fieldsToUpdate.length > 0) {
    fieldsToUpdate.push('updated_at = now()');
    values.push(toolId);
    await query(
      `UPDATE public.tools SET ${fieldsToUpdate.join(', ')} WHERE id = $${paramIdx}`,
      values,
    );
  }

  let updatedResult;
  try {
    updatedResult = await query(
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
    updatedResult = await query(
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

  const canViewCode = tool.owner_id === userId || isAdmin || Boolean(tool.allow_client_execution);
  return formatToolRow(updatedResult.rows[0], canViewCode);
}

export async function deleteTool(toolId: string, userId: string, isAdmin: boolean, purge: boolean) {
  const toolCheck = await query<{
    id: string;
    owner_id: string;
    is_archived: boolean;
  }>(
    'SELECT id, owner_id, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  if (tool.owner_id !== userId && !isAdmin) {
    throw new HTTPException(403, { message: 'You do not have permission to delete this tool' });
  }

  if (tool.is_archived && !purge) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  if (purge && isAdmin) {
    await query('DELETE FROM public.tools WHERE id = $1', [toolId]);
    return { message: 'Tool permanently purged' };
  }

  await query('UPDATE public.tools SET is_archived = true, updated_at = now() WHERE id = $1', [
    toolId,
  ]);

  return { message: 'Tool archived successfully' };
}
