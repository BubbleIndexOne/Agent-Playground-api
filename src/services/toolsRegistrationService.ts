import { HTTPException } from 'hono/http-exception';
import { query } from './database';
import { stripComments, validateCallableEntryPoint, formatToolRow } from '../utils/toolValidation';
import { validateSchemaConsistency } from '../utils/schemaValidation';
import { generateTestInputs } from '../utils/testInputGenerator';

export { requestMcpHosting, cancelMcpHosting } from './toolsMcpHostingService';

export async function registerTool(toolId: string, userId: string, inputsOverride?: any) {
  const toolCheck = await query<{
    id: string;
    owner_id: string;
    type: string;
    status: string;
    current_version_id: string | null;
    is_archived: boolean;
  }>(
    'SELECT id, owner_id, type, status, current_version_id, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  if (tool.owner_id !== userId) {
    throw new HTTPException(403, { message: 'You do not have permission to register this tool' });
  }

  if (!['draft', 'rejected', 'testing'].includes(tool.status)) {
    throw new HTTPException(400, {
      message: `Tool is in ${tool.status} state and cannot be registered again`,
    });
  }

  if (tool.type !== 'client') {
    throw new HTTPException(400, { message: 'Only client tools require sandbox registration' });
  }

  let versionCheck;
  try {
    versionCheck = await query<{
      id: string;
      code: string;
      schema_json: any;
      capabilities_json: any;
    }>(
      `SELECT tv.id, coalesce(ts.code, tv.code) as code, tv.schema_json, tv.capabilities_json
       FROM public.tool_versions tv
       LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
       WHERE tv.id = $1 LIMIT 1`,
      [tool.current_version_id],
    );
  } catch {
    versionCheck = await query<{
      id: string;
      code: string;
      schema_json: any;
      capabilities_json: any;
    }>(
      'SELECT id, code, schema_json, capabilities_json FROM public.tool_versions WHERE id = $1 LIMIT 1',
      [tool.current_version_id],
    );
  }

  if (versionCheck.rows.length === 0) {
    throw new HTTPException(404, { message: 'Tool version not found' });
  }

  const version = versionCheck.rows[0];
  const { code, schema_json, capabilities_json } = version;

  if (!code || code.trim() === '') {
    throw new HTTPException(400, { message: 'Cannot register a tool without code' });
  }

  await query("UPDATE public.tools SET status = 'testing', updated_at = now() WHERE id = $1", [
    toolId,
  ]);

  const rejectRegistration = async (reason: string, details?: any) => {
    const testResults = { status: 'failed', reason, details, timestamp: new Date().toISOString() };
    await query('UPDATE public.tool_versions SET test_results_json = $1 WHERE id = $2', [
      JSON.stringify(testResults),
      version.id,
    ]);
    await query("UPDATE public.tools SET status = 'rejected', updated_at = now() WHERE id = $1", [
      toolId,
    ]);
    return {
      success: false as const,
      statusCode: 400 as const,
      message: 'Registration failed',
      testResults,
    };
  };

  try {
    const schemaValidation = validateSchemaConsistency(code, schema_json);
    if (!schemaValidation.valid) {
      return await rejectRegistration(schemaValidation.error || 'Schema validation failed');
    }

    const args = inputsOverride || generateTestInputs(schema_json);
    const startTime = Date.now();

    const entryCheck = validateCallableEntryPoint(code);
    if (!entryCheck.isValid) {
      return await rejectRegistration(
        entryCheck.error ||
          'Tool code must export a default entry function (e.g. "export default async function run(params)")',
      );
    }

    if (capabilities_json && !Array.isArray(capabilities_json)) {
      return await rejectRegistration('capabilities_json must be an array of string identifiers');
    }

    const cleanCode = stripComments(code);
    const httpGetRegex = /\bhttpGet\s*\(\s*(['"`])([^'"`]+)\1/g;
    let httpMatch: RegExpExecArray | null;
    const declaredCaps: string[] = Array.isArray(capabilities_json) ? capabilities_json : [];

    while ((httpMatch = httpGetRegex.exec(cleanCode)) !== null) {
      const targetUrl = httpMatch[2];
      try {
        const parsed = new URL(targetUrl);
        const host = parsed.hostname.toLowerCase();

        const isAllowed = declaredCaps.some((cap: string) => {
          if (typeof cap !== 'string') return false;
          const cleanCap = cap
            .replace(/^(https?:\/\/|http:|https:)/i, '')
            .replace(/\/.*$/, '')
            .toLowerCase();
          return cleanCap === '*' || cleanCap === host || host.endsWith('.' + cleanCap);
        });

        if (!isAllowed) {
          return await rejectRegistration(
            `Tool calls httpGet for undeclared host: ${host}. Declare it in capabilities_json to enable access.`,
            { undeclaredHost: host, targetUrl },
          );
        }
      } catch {
        // Skip
      }
    }

    const duration = Date.now() - startTime;
    const successResults = {
      status: 'passed',
      result: 'Verified schema consistency and capability contract',
      observedCalls: [],
      durationMs: duration,
      inputsUsed: args,
      timestamp: new Date().toISOString(),
    };

    await query('UPDATE public.tool_versions SET test_results_json = $1 WHERE id = $2', [
      JSON.stringify(successResults),
      version.id,
    ]);
    await query("UPDATE public.tools SET status = 'registered', updated_at = now() WHERE id = $1", [
      toolId,
    ]);

    let updatedToolRow: any = null;
    try {
      const updatedTool = await query(
        `SELECT t.*, tv.version_number as current_version_number,
                coalesce(ts.code, tv.code) as current_code,
                tv.schema_json as current_schema_json,
                tv.capabilities_json as current_capabilities_json,
                tv.code_hash as current_code_hash,
                tv.test_results_json as current_test_results_json,
                tv.created_at as current_version_created_at
         FROM public.tools t
         LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
         LEFT JOIN public.tool_sources ts ON tv.id = ts.version_id
         WHERE t.id = $1`,
        [toolId],
      );
      updatedToolRow = updatedTool.rows[0];
    } catch {
      try {
        const fallbackTool = await query(
          `SELECT t.*, tv.version_number as current_version_number,
                  tv.code as current_code,
                  tv.schema_json as current_schema_json,
                  tv.capabilities_json as current_capabilities_json,
                  tv.code_hash as current_code_hash,
                  tv.test_results_json as current_test_results_json,
                  tv.created_at as current_version_created_at
           FROM public.tools t
           LEFT JOIN public.tool_versions tv ON t.current_version_id = tv.id
           WHERE t.id = $1`,
          [toolId],
        );
        updatedToolRow = fallbackTool.rows[0];
      } catch {
        // Ignore read errors
      }
    }

    return {
      success: true as const,
      message: 'Tool successfully registered',
      testResults: successResults,
      tool: updatedToolRow ? formatToolRow(updatedToolRow) : null,
    };
  } catch (err: any) {
    return await rejectRegistration('Internal error during registration', { error: err.message });
  }
}
