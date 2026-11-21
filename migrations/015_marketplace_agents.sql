-- Migration: 015_marketplace_agents.sql
-- Creates marketplace_agents, marketplace_agent_tools, marketplace_agent_versions,
-- marketplace_agent_reports tables + FK on agents + RLS + indexes + FTS trigger.

-- ============================================================
-- TABLE: marketplace_agents
-- ============================================================
CREATE TABLE IF NOT EXISTS public.marketplace_agents (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id               uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  source_agent_id        uuid REFERENCES public.agents(id) ON DELETE SET NULL,
  name                   text NOT NULL,
  slug                   text NOT NULL UNIQUE,
  role                   text NOT NULL DEFAULT '',
  description            text NOT NULL DEFAULT '',
  system_prompt          text NOT NULL DEFAULT '',
  avatar_json            jsonb NOT NULL DEFAULT '{}',
  category               text NOT NULL DEFAULT 'General' CHECK (category IN (
                           'General',
                           'Research & Math',
                           'Software Engineering',
                           'Creative & Writing',
                           'Data Science',
                           'Customer Support',
                           'Quality & Security'
                         )),
  tags                   text[] NOT NULL DEFAULT '{}',
  recommended_provider   text,
  recommended_model_id   text,
  status                 text NOT NULL DEFAULT 'draft' CHECK (status IN (
                           'draft',
                           'pending_review',
                           'published',
                           'archived'
                         )),
  install_count          integer NOT NULL DEFAULT 0,
  is_verified            boolean NOT NULL DEFAULT false,
  current_version_number integer NOT NULL DEFAULT 1,
  published_at           timestamptz,
  search_vector          tsvector,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

-- Indexes on marketplace_agents
CREATE INDEX IF NOT EXISTS idx_marketplace_agents_owner_id
  ON public.marketplace_agents(owner_id);

CREATE INDEX IF NOT EXISTS idx_marketplace_agents_status
  ON public.marketplace_agents(status);

CREATE INDEX IF NOT EXISTS idx_marketplace_agents_category
  ON public.marketplace_agents(category);

CREATE INDEX IF NOT EXISTS idx_marketplace_agents_install_count
  ON public.marketplace_agents(install_count DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_agents_search_vector
  ON public.marketplace_agents USING gin(search_vector);

-- FTS trigger (name, role, description, tags)
CREATE OR REPLACE FUNCTION public.trg_fn_marketplace_agents_search_vector()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('english', coalesce(NEW.name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(NEW.role, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(NEW.description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(array_to_string(NEW.tags, ' '), '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_marketplace_agents_search_vector ON public.marketplace_agents;
CREATE TRIGGER trg_marketplace_agents_search_vector
  BEFORE INSERT OR UPDATE OF name, role, description, tags ON public.marketplace_agents
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_marketplace_agents_search_vector();

-- ============================================================
-- TABLE: marketplace_agent_tools
-- ============================================================
CREATE TABLE IF NOT EXISTS public.marketplace_agent_tools (
  marketplace_agent_id uuid NOT NULL REFERENCES public.marketplace_agents(id) ON DELETE CASCADE,
  tool_id              uuid NOT NULL REFERENCES public.tools(id) ON DELETE CASCADE,
  required_version     integer,
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (marketplace_agent_id, tool_id)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_agent_tools_agent_id
  ON public.marketplace_agent_tools(marketplace_agent_id);

CREATE INDEX IF NOT EXISTS idx_marketplace_agent_tools_tool_id
  ON public.marketplace_agent_tools(tool_id);

CREATE INDEX IF NOT EXISTS idx_marketplace_agent_tools_active
  ON public.marketplace_agent_tools(marketplace_agent_id)
  WHERE is_active = true;

-- ============================================================
-- TABLE: marketplace_agent_versions
-- ============================================================
CREATE TABLE IF NOT EXISTS public.marketplace_agent_versions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_agent_id   uuid NOT NULL REFERENCES public.marketplace_agents(id) ON DELETE CASCADE,
  version_number         integer NOT NULL,
  changelog              text,
  system_prompt_snapshot text,
  tool_snapshot          jsonb,
  published_by           uuid REFERENCES public.users(id) ON DELETE SET NULL,
  published_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (marketplace_agent_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_agent_versions_agent_id
  ON public.marketplace_agent_versions(marketplace_agent_id);

-- ============================================================
-- TABLE: marketplace_agent_reports
-- ============================================================
CREATE TABLE IF NOT EXISTS public.marketplace_agent_reports (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  marketplace_agent_id uuid NOT NULL REFERENCES public.marketplace_agents(id) ON DELETE CASCADE,
  reason               text NOT NULL CHECK (reason IN ('malicious', 'broken', 'spam', 'other')),
  details              text,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed')),
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_agent_reports_agent_id
  ON public.marketplace_agent_reports(marketplace_agent_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_agent_reports_unique_pending
  ON public.marketplace_agent_reports(reporter_id, marketplace_agent_id)
  WHERE status = 'pending';

-- ============================================================
-- FK: agents.marketplace_agent_id -> marketplace_agents
-- ============================================================
ALTER TABLE public.agents
  ADD COLUMN IF NOT EXISTS marketplace_agent_id uuid
    REFERENCES public.marketplace_agents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_agents_marketplace_agent_id
  ON public.agents(marketplace_agent_id)
  WHERE marketplace_agent_id IS NOT NULL;

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================

-- marketplace_agents ------------------------------------------
ALTER TABLE public.marketplace_agents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "published agents readable by all" ON public.marketplace_agents;
CREATE POLICY "published agents readable by all"
  ON public.marketplace_agents
  FOR SELECT
  USING (status = 'published' OR owner_id = auth.uid());

DROP POLICY IF EXISTS "owner manages own marketplace agents" ON public.marketplace_agents;
CREATE POLICY "owner manages own marketplace agents"
  ON public.marketplace_agents
  FOR ALL
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "service role full access marketplace_agents" ON public.marketplace_agents;
CREATE POLICY "service role full access marketplace_agents"
  ON public.marketplace_agents
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- marketplace_agent_tools -------------------------------------
ALTER TABLE public.marketplace_agent_tools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent tools readable by all" ON public.marketplace_agent_tools;
CREATE POLICY "agent tools readable by all"
  ON public.marketplace_agent_tools
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.marketplace_agents ma
      WHERE ma.id = marketplace_agent_id
        AND (ma.status = 'published' OR ma.owner_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "owner manages own marketplace agent tools" ON public.marketplace_agent_tools;
CREATE POLICY "owner manages own marketplace agent tools"
  ON public.marketplace_agent_tools
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.marketplace_agents ma
      WHERE ma.id = marketplace_agent_id AND ma.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.marketplace_agents ma
      WHERE ma.id = marketplace_agent_id AND ma.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "service role full access marketplace_agent_tools" ON public.marketplace_agent_tools;
CREATE POLICY "service role full access marketplace_agent_tools"
  ON public.marketplace_agent_tools
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- marketplace_agent_versions ----------------------------------
ALTER TABLE public.marketplace_agent_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent versions readable by all" ON public.marketplace_agent_versions;
CREATE POLICY "agent versions readable by all"
  ON public.marketplace_agent_versions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.marketplace_agents ma
      WHERE ma.id = marketplace_agent_id
        AND (ma.status = 'published' OR ma.owner_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "owner manages own marketplace agent versions" ON public.marketplace_agent_versions;
CREATE POLICY "owner manages own marketplace agent versions"
  ON public.marketplace_agent_versions
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.marketplace_agents ma
      WHERE ma.id = marketplace_agent_id AND ma.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.marketplace_agents ma
      WHERE ma.id = marketplace_agent_id AND ma.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "service role full access marketplace_agent_versions" ON public.marketplace_agent_versions;
CREATE POLICY "service role full access marketplace_agent_versions"
  ON public.marketplace_agent_versions
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- marketplace_agent_reports -----------------------------------
ALTER TABLE public.marketplace_agent_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reporter manages own reports" ON public.marketplace_agent_reports;
CREATE POLICY "reporter manages own reports"
  ON public.marketplace_agent_reports
  FOR ALL
  USING (reporter_id = auth.uid())
  WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "service role full access marketplace_agent_reports" ON public.marketplace_agent_reports;
CREATE POLICY "service role full access marketplace_agent_reports"
  ON public.marketplace_agent_reports
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
