-- Migration: 016_marketplace_reviews_and_ratings.sql
-- Quality ratings and community reviews for tools and marketplace agents.

-- ── 1. Aggregate rating columns on tools and marketplace_agents ─
ALTER TABLE public.tools
  ADD COLUMN IF NOT EXISTS rating_avg numeric(3, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.marketplace_agents
  ADD COLUMN IF NOT EXISTS rating_avg numeric(3, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_tools_rating
  ON public.tools(rating_avg DESC, rating_count DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_agents_rating
  ON public.marketplace_agents(rating_avg DESC, rating_count DESC);

-- ── 2. Unified Reviews Table ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.marketplace_reviews (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_type           text NOT NULL CHECK (target_type IN ('tool', 'agent')),
  target_id             uuid NOT NULL,
  rating                integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  title                 text NOT NULL DEFAULT '',
  comment               text NOT NULL DEFAULT '',
  is_verified_installer boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_target
  ON public.marketplace_reviews(target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reviews_user
  ON public.marketplace_reviews(user_id);

-- ── 3. Real-Time Aggregate Recalculation Trigger ─────────────
CREATE OR REPLACE FUNCTION public.trg_fn_recalculate_marketplace_rating()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_target_type text;
  v_target_id   uuid;
  v_avg         numeric(3, 2);
  v_count       integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_target_type := OLD.target_type;
    v_target_id   := OLD.target_id;
  ELSE
    v_target_type := NEW.target_type;
    v_target_id   := NEW.target_id;
  END IF;

  SELECT
    coalesce(round(avg(rating)::numeric, 2), 0.00),
    count(*)
  INTO v_avg, v_count
  FROM public.marketplace_reviews
  WHERE target_type = v_target_type AND target_id = v_target_id;

  IF v_target_type = 'tool' THEN
    UPDATE public.tools
    SET rating_avg = v_avg, rating_count = v_count, updated_at = now()
    WHERE id = v_target_id;
  ELSIF v_target_type = 'agent' THEN
    UPDATE public.marketplace_agents
    SET rating_avg = v_avg, rating_count = v_count, updated_at = now()
    WHERE id = v_target_id;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalculate_marketplace_rating ON public.marketplace_reviews;
CREATE TRIGGER trg_recalculate_marketplace_rating
  AFTER INSERT OR UPDATE OF rating, target_id, target_type OR DELETE
  ON public.marketplace_reviews
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_recalculate_marketplace_rating();

-- ── 4. Row Level Security ────────────────────────────────────
ALTER TABLE public.marketplace_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reviews readable by all" ON public.marketplace_reviews;
CREATE POLICY "reviews readable by all"
  ON public.marketplace_reviews FOR SELECT USING (true);

DROP POLICY IF EXISTS "users manage own reviews" ON public.marketplace_reviews;
CREATE POLICY "users manage own reviews"
  ON public.marketplace_reviews FOR ALL
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "service role full access reviews" ON public.marketplace_reviews;
CREATE POLICY "service role full access reviews"
  ON public.marketplace_reviews FOR ALL TO service_role
  USING (true) WITH CHECK (true);
