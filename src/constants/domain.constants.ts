// ─── Domain Enums & Lists ───────────────────────────────────────────────────

export const SUPPORTED_MODEL_PROVIDERS = ['google', 'openai', 'anthropic', 'deepseek'] as const;
export type SupportedModelProvider = (typeof SUPPORTED_MODEL_PROVIDERS)[number];

export const SUPPORTED_CONNECTOR_TYPES = ['postgres', 'slack'] as const;
export type ConnectorType = (typeof SUPPORTED_CONNECTOR_TYPES)[number];

export const TOOL_TYPES = ['client', 'mcp'] as const;
export type ToolType = (typeof TOOL_TYPES)[number];

export const TOOL_STATUSES = ['draft', 'registered', 'verified', 'deprecated', 'rejected', 'purged'] as const;
export type ToolStatus = (typeof TOOL_STATUSES)[number];

export const TOOL_VISIBILITIES = ['private', 'public', 'unlisted'] as const;
export type ToolVisibility = (typeof TOOL_VISIBILITIES)[number];

export const TOOL_MCP_HOSTING_STATUSES = ['none', 'pending', 'provisioned', 'failed', 'deprovisioned'] as const;
export type ToolMcpHostingStatus = (typeof TOOL_MCP_HOSTING_STATUSES)[number];

export const MARKETPLACE_SORTS = ['popular', 'recent', 'name'] as const;
export type MarketplaceSort = (typeof MARKETPLACE_SORTS)[number];

export const MARKETPLACE_AGENT_CATEGORIES = [
  'Engineering',
  'Research & Math',
  'Writing',
  'Data & Analytics',
  'Productivity',
  'Design & Creative',
  'General',
] as const;
export type MarketplaceAgentCategory = (typeof MARKETPLACE_AGENT_CATEGORIES)[number];

export const MARKETPLACE_AGENT_SORTS = ['popular', 'recent', 'name'] as const;
export type MarketplaceAgentSort = (typeof MARKETPLACE_AGENT_SORTS)[number];

export const AGENT_REPORT_REASONS = [
  'malicious',
  'inappropriate',
  'broken',
  'spam',
  'copyright',
  'other',
] as const;
export type AgentReportReason = (typeof AGENT_REPORT_REASONS)[number];

export const MARKETPLACE_AGENT_STATUSES = [
  'published',
  'pending_review',
  'rejected',
  'archived',
  'deprecated',
] as const;
export type MarketplaceAgentStatus = (typeof MARKETPLACE_AGENT_STATUSES)[number];

export const REVIEW_TARGET_TYPES = ['tool', 'agent'] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];

export const REVIEW_SORTS = ['recent', 'highest', 'lowest', 'helpful'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

export const REASONING_LEVELS = ['low', 'medium', 'high'] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

export const TOOL_CHOICES = ['auto', 'none', 'required'] as const;
export type ToolChoice = (typeof TOOL_CHOICES)[number];

export const BLOBBIE_DEFAULTS = {
  SIDES: 0 as const,
  ROUND: 0.85,
  BUMPS: 0.04,
  POINT: 0.3,
  PA: -2.3,
  SX: 1.0,
  SY: 1.0,
  ROT: 0.0,
  ES: 1.0,
  TILT: 0.0,
  SP: 0.35,
  FX: 0.0,
  FY: -0.15,
  COLORS: ['#00a590', '#3b82f6', '#8b5cf6', '#ec4899', '#f97316', '#10b981'] as const,
} as const;
