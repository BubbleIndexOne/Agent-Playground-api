import { z } from 'zod';

export const MARKETPLACE_AGENT_CATEGORIES = [
  'General',
  'Research & Math',
  'Software Engineering',
  'Creative & Writing',
  'Data Science',
  'Customer Support',
  'Quality & Security',
] as const;

export type MarketplaceAgentCategory = (typeof MARKETPLACE_AGENT_CATEGORIES)[number];

export const MARKETPLACE_AGENT_SORTS = ['popular', 'recent', 'name'] as const;
export type MarketplaceAgentSort = (typeof MARKETPLACE_AGENT_SORTS)[number];

export const AGENT_REPORT_REASONS = ['malicious', 'broken', 'spam', 'other'] as const;
export type AgentReportReason = (typeof AGENT_REPORT_REASONS)[number];

export const MARKETPLACE_AGENT_STATUSES = [
  'draft',
  'pending_review',
  'published',
  'archived',
] as const;
export type MarketplaceAgentStatus = (typeof MARKETPLACE_AGENT_STATUSES)[number];

// ─── Query / List ─────────────────────────────────────────────────────────────

export const MarketplaceAgentQuerySchema = z.object({
  q:        z.string().trim().max(200).optional(),
  category: z.enum(MARKETPLACE_AGENT_CATEGORIES).optional(),
  tag:      z.string().trim().max(100).optional(),
  sort:     z.enum(MARKETPLACE_AGENT_SORTS).optional().default('popular'),
  cursor:   z.string().trim().optional(),
  limit:    z.coerce.number().int().min(1).max(100).optional().default(20),
});

export type MarketplaceAgentQuery = z.infer<typeof MarketplaceAgentQuerySchema>;

// ─── Publish ──────────────────────────────────────────────────────────────────

export const PublishAgentSchema = z.object({
  source_agent_id: z.string().uuid({ message: 'source_agent_id must be a valid UUID' }),
  category:        z.enum(MARKETPLACE_AGENT_CATEGORIES).default('General'),
  tags:            z.array(z.string().trim().max(50)).max(10).default([]),
  role:            z.string().trim().max(120).default(''),
  description:     z.string().trim().max(1000).default(''),
  changelog:       z.string().trim().max(2000).optional(),
});

export type PublishAgentInput = z.infer<typeof PublishAgentSchema>;

// ─── Install ──────────────────────────────────────────────────────────────────

export const InstallMarketplaceAgentSchema = z.object({}).strict();
export type InstallMarketplaceAgentInput = z.infer<typeof InstallMarketplaceAgentSchema>;

// ─── Report ───────────────────────────────────────────────────────────────────

export const AgentReportSchema = z.object({
  reason:  z.enum(AGENT_REPORT_REASONS, { required_error: 'reason is required' }),
  details: z.string().trim().max(1000).optional(),
});

export type AgentReportInput = z.infer<typeof AgentReportSchema>;

// ─── Admin Status ─────────────────────────────────────────────────────────────

export const AdminAgentStatusSchema = z.object({
  status:      z.enum(MARKETPLACE_AGENT_STATUSES),
  is_verified: z.boolean().optional(),
  changelog:   z.string().trim().max(2000).optional(),
});

export type AdminAgentStatusInput = z.infer<typeof AdminAgentStatusSchema>;
