import { HTTPException } from 'hono/http-exception';
import { query, withTransaction } from './database';
import { computeCodeHash } from '../utils/crypto';

export async function forkMarketplaceTool(toolId: string, userId: string) {
  const toolCheck = await query<{
    id: string;
    name: string;
    description: string | null;
    type: string;
    current_version_id: string;
    allow_client_execution: boolean;
    is_mcp_hosted?: boolean;
    is_archived: boolean;
  }>(
    'SELECT id, name, description, type, current_version_id, allow_client_execution, is_mcp_hosted, is_archived FROM public.tools WHERE id = $1 LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];

  if (!tool.allow_client_execution || tool.is_mcp_hosted) {
    throw new HTTPException(403, {
      message:
        'Protected server tools cannot be forked. Only open-source tools with client execution enabled may be forked.',
    });
  }

  let versionRow;
  try {
    versionRow = await query<{ code: string; schema_json: any; capabilities_json: any }>(
      `SELECT coalesce(ts.code, tv.code) as code, tv.schema_json, tv.capabilities_json
       FROM public.tool_versions tv
       LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
       WHERE tv.id = $1 LIMIT 1`,
      [tool.current_version_id],
    );
  } catch {
    versionRow = await query<{ code: string; schema_json: any; capabilities_json: any }>(
      `SELECT code, schema_json, capabilities_json FROM public.tool_versions WHERE id = $1 LIMIT 1`,
      [tool.current_version_id],
    );
  }

  if (versionRow.rows.length === 0 || !versionRow.rows[0].code) {
    throw new HTTPException(400, { message: 'Source code not available for forking' });
  }

  const { code, schema_json, capabilities_json } = versionRow.rows[0];

  const newTool = await withTransaction(async (client) => {
    const forkName = `Fork of ${tool.name}`.slice(0, 100);
    const toolInsert = await client.query<{ id: string; name: string }>(
      `INSERT INTO public.tools (
         owner_id, name, description, type, is_public, visibility, allow_client_execution, status
       ) VALUES ($1, $2, $3, 'client', false, 'private', true, 'draft')
       RETURNING id, name, description, type, status, is_public, visibility, allow_client_execution, created_at`,
      [userId, forkName, tool.description],
    );

    const newToolId = toolInsert.rows[0].id;
    const codeHash = await computeCodeHash(code);

    await client.query(
      `SELECT * FROM public.create_tool_version($1, $2, $3::jsonb, $4::jsonb, $5, null)`,
      [
        newToolId,
        code,
        JSON.stringify(schema_json),
        JSON.stringify(capabilities_json || []),
        codeHash,
      ],
    );

    return toolInsert.rows[0];
  });

  return {
    success: true,
    message: `Tool ${tool.name} successfully forked into your workspace`,
    tool: newTool,
  };
}

export async function reportMarketplaceTool(
  toolId: string,
  userId: string,
  reason: string,
  details?: string,
  env?: { TOOL_REPORT_AUTOHOLD_THRESHOLD?: string; ENVIRONMENT?: string },
) {
  const toolCheck = await query<{
    id: string;
    name: string;
    visibility?: string;
    is_public: boolean;
    is_archived: boolean;
  }>('SELECT id, name, visibility, is_public, is_archived FROM public.tools WHERE id = $1 LIMIT 1', [
    toolId,
  ]);

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  try {
    await query(
      `INSERT INTO public.tool_reports (tool_id, reporter_id, reason, status, created_at)
       VALUES ($1, $2, $3, 'open', now())`,
      [toolId, userId, details ? `${reason}: ${details}` : reason],
    );
  } catch (err: any) {
    if (err.code === '23505' || String(err.message).includes('unique')) {
      throw new HTTPException(409, {
        message: 'You already have an open report pending review for this tool',
      });
    }
    throw err;
  }

  const countRes = await query<{ count: string | number }>(
    `SELECT count(distinct reporter_id) as count FROM public.tool_reports WHERE tool_id = $1 AND status = 'open'`,
    [toolId],
  );
  const openReportsCount = parseInt(String(countRes.rows[0]?.count || '1'), 10);

  const configuredThreshold = parseInt(
    env?.TOOL_REPORT_AUTOHOLD_THRESHOLD ||
      (env?.ENVIRONMENT === 'production' ? '3' : '5') ||
      '3',
    10,
  );

  let underReviewHold = false;
  if (openReportsCount >= configuredThreshold) {
    await query(
      `UPDATE public.tools
       SET visibility = 'unlisted',
           is_public = false,
           updated_at = now()
       WHERE id = $1`,
      [toolId],
    );
    underReviewHold = true;
  }

  return {
    success: true,
    reported: true,
    status: underReviewHold ? 'under_review' : 'received',
    message: underReviewHold
      ? 'Report submitted. Tool placed on administrative review hold pending moderator inspection.'
      : 'Report submitted successfully. Thank you for keeping the marketplace safe.',
  };
}
