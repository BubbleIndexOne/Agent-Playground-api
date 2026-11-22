import { HTTPException } from 'hono/http-exception';
import { query } from './database';

export async function requestMcpHosting(toolId: string, userId: string) {
  const toolCheck = await query<{
    id: string;
    owner_id: string;
    name: string;
    status: string;
    is_mcp_hosted?: boolean;
    mcp_hosting_status?: string;
    is_archived: boolean;
  }>(
    'SELECT id, owner_id, name, status, is_mcp_hosted, mcp_hosting_status, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  if (tool.owner_id !== userId) {
    throw new HTTPException(403, {
      message: 'You do not have permission to request MCP hosting for this tool',
    });
  }

  if (tool.status !== 'registered' && tool.status !== 'verified') {
    throw new HTTPException(400, {
      message: 'Tool must be tested and registered before requesting MCP server hosting',
    });
  }

  if (tool.is_mcp_hosted) {
    throw new HTTPException(400, { message: 'Tool is already hosted on the MCP server' });
  }

  if (tool.mcp_hosting_status === 'requested' || tool.mcp_hosting_status === 'in_review') {
    throw new HTTPException(400, {
      message: 'An MCP server hosting request is already pending for this tool',
    });
  }

  const result = await query<{
    id: string;
    name: string;
    mcp_hosting_status: string;
    is_mcp_hosted: boolean;
  }>(
    `UPDATE public.tools
     SET mcp_hosting_status = 'requested',
         allow_client_execution = false,
         updated_at = now()
     WHERE id = $1
     RETURNING id, name, mcp_hosting_status, is_mcp_hosted`,
    [toolId],
  );

  return {
    success: true,
    message: 'Tool submitted for MCP server hosting evaluation by admin automations',
    tool: result.rows[0],
  };
}

export async function cancelMcpHosting(toolId: string, userId: string) {
  const toolCheck = await query<{
    id: string;
    owner_id: string;
    name: string;
    is_mcp_hosted?: boolean;
    mcp_hosting_status?: string;
    is_archived: boolean;
  }>(
    'SELECT id, owner_id, name, is_mcp_hosted, mcp_hosting_status, is_archived FROM public.tools WHERE id = $1 AND now() IS NOT NULL LIMIT 1',
    [toolId],
  );

  if (toolCheck.rows.length === 0 || toolCheck.rows[0].is_archived) {
    throw new HTTPException(404, { message: `Tool ${toolId} not found` });
  }

  const tool = toolCheck.rows[0];
  if (tool.owner_id !== userId) {
    throw new HTTPException(403, {
      message: 'You do not have permission to manage MCP hosting for this tool',
    });
  }

  if (tool.is_mcp_hosted) {
    throw new HTTPException(400, {
      message: 'Active MCP-hosted tools cannot be unhosted directly; contact admin moderation.',
    });
  }

  const result = await query<{
    id: string;
    name: string;
    mcp_hosting_status: string;
    is_mcp_hosted: boolean;
  }>(
    `UPDATE public.tools
     SET mcp_hosting_status = 'none',
         updated_at = now()
     WHERE id = $1
     RETURNING id, name, mcp_hosting_status, is_mcp_hosted`,
    [toolId],
  );

  return {
    success: true,
    message: 'MCP server hosting request cancelled',
    tool: result.rows[0],
  };
}
