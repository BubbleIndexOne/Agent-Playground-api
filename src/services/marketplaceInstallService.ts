import { HTTPException } from 'hono/http-exception';
import { query } from './database';

export async function installMarketplaceTool(toolId: string, userId: string, versionId?: string) {
  const toolCheck = await query<{
    id: string;
    name: string;
    current_version_id: string;
    is_archived: boolean;
    status: string;
  }>(
    'SELECT id, name, current_version_id, is_archived, status FROM public.tools WHERE id = $1 LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  const targetVersionId = versionId || tool.current_version_id;

  if (!targetVersionId) {
    throw new HTTPException(400, { message: 'Tool has no registered version to install' });
  }

  let result;
  try {
    result = await query<{
      user_id: string;
      tool_id: string;
      pinned_version_id: string;
      installed_at: string;
      is_inserted?: boolean;
    }>(
      `INSERT INTO public.tool_installs (user_id, tool_id, pinned_version_id, installed_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id, tool_id)
       DO UPDATE SET pinned_version_id = excluded.pinned_version_id, installed_at = now()
       RETURNING user_id, tool_id, pinned_version_id, installed_at, (xmax = 0) AS is_inserted`,
      [userId, toolId, targetVersionId],
    );
  } catch (err: any) {
    console.error('[Tool Install Error]', err);
    throw new HTTPException(500, { message: 'Database error installing tool' });
  }

  const isNewInstall = result.rows[0]?.is_inserted !== false;

  if (isNewInstall) {
    await query(
      `UPDATE public.tools SET install_count = coalesce(install_count, 0) + 1 WHERE id = $1`,
      [toolId],
    ).catch(() => {});
  }

  return {
    success: true,
    message: isNewInstall
      ? `Tool ${tool.name} successfully installed`
      : `Tool ${tool.name} is already installed`,
    already_installed: !isNewInstall,
    install: result.rows[0],
  };
}

export async function uninstallMarketplaceTool(toolId: string, userId: string) {
  let result;
  try {
    result = await query(
      `DELETE FROM public.tool_installs WHERE user_id = $1 AND tool_id = $2 RETURNING tool_id`,
      [userId, toolId],
    );
  } catch (err: any) {
    console.error('[Tool Uninstall Error]', err);
    throw new HTTPException(500, { message: 'Database error uninstalling tool' });
  }

  if (result.rows.length === 0) {
    throw new HTTPException(404, { message: 'Tool is not installed in your account' });
  }

  await query(
    `UPDATE public.tools SET install_count = greatest(0, coalesce(install_count, 1) - 1) WHERE id = $1`,
    [toolId],
  ).catch(() => {});

  return {
    success: true,
    message: 'Tool successfully uninstalled',
  };
}
