-- LOCAL JOB — Complete Supabase PostgreSQL Migration
-- Run this script in the Supabase SQL Editor (or via Supabase CLI).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. UTILITY TRIGGERS FOR TIMESTAMPS AND TAMPER PROTECTION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. PRIVATE PROFILES (owner-only access, single-entry contact number)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT timezone('utc', now());
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT timezone('utc', now());

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. PUBLIC PROFILES (safe public card data, no phone or email in bulk reads)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'public_profiles' AND c.relkind = 'v'
  ) THEN
    EXECUTE 'DROP VIEW public.public_profiles CASCADE';
  ELSIF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'public_profiles' AND c.relkind = 'm'
  ) THEN
    EXECUTE 'DROP MATERIALIZED VIEW public.public_profiles CASCADE';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.public_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) >= 2),
  avatar_path text,
  city text NOT NULL DEFAULT '',
  locality text NOT NULL DEFAULT '',
  public_bio text NOT NULL DEFAULT '',
  verified_completed_count integer NOT NULL DEFAULT 0 CHECK (verified_completed_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

DO $$
DECLARE
  trg record;
BEGIN
  IF to_regclass('public.public_profiles') IS NOT NULL THEN
    FOR trg IN
      SELECT t.tgname AS trigger_name
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE NOT t.tgisinternal
        AND n.nspname = 'public'
        AND c.relname = 'public_profiles'
        AND t.tgname <> 'trg_public_profiles_updated_at'
    LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.public_profiles', trg.trigger_name);
    END LOOP;
  END IF;
END;
$$;

ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'public_profiles' AND column_name = 'id'
  ) THEN
    EXECUTE 'UPDATE public.public_profiles SET user_id = id WHERE user_id IS NULL';
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.sync_public_profile_legacy_id()
      RETURNS trigger
      LANGUAGE plpgsql
      SET search_path = ''
      AS $trg$
      BEGIN
        NEW.user_id := COALESCE(NEW.user_id, NEW.id);
        NEW.id := COALESCE(NEW.id, NEW.user_id);
        RETURN NEW;
      END;
      $trg$;
    $fn$;
    EXECUTE 'DROP TRIGGER IF EXISTS trg_public_profiles_sync_legacy_id ON public.public_profiles';
    EXECUTE 'CREATE TRIGGER trg_public_profiles_sync_legacy_id BEFORE INSERT ON public.public_profiles FOR EACH ROW EXECUTE FUNCTION public.sync_public_profile_legacy_id()';
  END IF;
END;
$$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_public_profiles_user_id ON public.public_profiles (user_id);

ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT 'Local User';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS avatar_path text;
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS locality text NOT NULL DEFAULT '';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS public_bio text NOT NULL DEFAULT '';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS verified_completed_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.public_profiles ALTER COLUMN verified_completed_count SET DEFAULT 0;
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT timezone('utc', now());

ALTER TABLE public.public_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_profiles_select_authenticated" ON public.public_profiles;
CREATE POLICY "public_profiles_select_authenticated"
  ON public.public_profiles FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "public_profiles_insert_own" ON public.public_profiles;
CREATE POLICY "public_profiles_insert_own"
  ON public.public_profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND verified_completed_count = 0);

DROP POLICY IF EXISTS "public_profiles_update_own" ON public.public_profiles;
CREATE POLICY "public_profiles_update_own"
  ON public.public_profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.protect_public_profile_metrics()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('localjob.internal_rpc', true) IS DISTINCT FROM 'true' THEN
    IF NEW.verified_completed_count IS DISTINCT FROM OLD.verified_completed_count THEN
      RAISE EXCEPTION 'verified_completed_count cannot be modified directly';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_public_profiles_protect_metrics ON public.public_profiles;
CREATE TRIGGER trg_public_profiles_protect_metrics
  BEFORE UPDATE ON public.public_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_public_profile_metrics();

DROP TRIGGER IF EXISTS trg_public_profiles_updated_at ON public.public_profiles;
CREATE TRIGGER trg_public_profiles_updated_at
  BEFORE UPDATE ON public.public_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. WORKER LISTINGS (multiple trades per account, no mandatory payment fields)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.worker_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trade_category text NOT NULL CHECK (char_length(trim(trade_category)) >= 2),
  normalized_trade text GENERATED ALWAYS AS (lower(trim(trade_category))) STORED,
  occupation_title text NOT NULL CHECK (char_length(trim(occupation_title)) >= 2),
  skills text[] NOT NULL DEFAULT '{}',
  experience_years integer NOT NULL DEFAULT 0 CHECK (experience_years >= 0 AND experience_years <= 70),
  description text NOT NULL DEFAULT '',
  expected_amount_per_worker numeric(12,2),
  currency_code text,
  payment_unit text,
  service_city text NOT NULL CHECK (char_length(trim(service_city)) >= 2),
  service_area text NOT NULL DEFAULT '',
  service_radius_km integer NOT NULL DEFAULT 10 CHECK (service_radius_km >= 1 AND service_radius_km <= 200),
  availability_mode text NOT NULL DEFAULT 'immediate' CHECK (availability_mode IN ('immediate', 'scheduled', 'flexible', 'weekends')),
  accepting_requests boolean NOT NULL DEFAULT true,
  available_from date,
  cover_image_path text,
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS trade_category text NOT NULL DEFAULT 'General Handyman';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS occupation_title text NOT NULL DEFAULT 'Worker';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS skills text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS experience_years integer NOT NULL DEFAULT 0;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS expected_amount_per_worker numeric(12,2);
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS currency_code text;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS payment_unit text;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS service_city text NOT NULL DEFAULT '';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS service_area text NOT NULL DEFAULT '';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS service_radius_km integer NOT NULL DEFAULT 10;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS availability_mode text NOT NULL DEFAULT 'immediate';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS accepting_requests boolean NOT NULL DEFAULT true;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS available_from date;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS cover_image_path text;
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Active';
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT timezone('utc', now());
ALTER TABLE public.worker_listings ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT timezone('utc', now());

-- Relax any legacy NOT NULL or CHECK constraints on retired money columns
ALTER TABLE public.worker_listings ALTER COLUMN expected_amount_per_worker DROP NOT NULL;
ALTER TABLE public.worker_listings ALTER COLUMN expected_amount_per_worker SET DEFAULT NULL;
ALTER TABLE public.worker_listings ALTER COLUMN currency_code DROP NOT NULL;
ALTER TABLE public.worker_listings ALTER COLUMN currency_code SET DEFAULT NULL;
ALTER TABLE public.worker_listings ALTER COLUMN payment_unit DROP NOT NULL;
ALTER TABLE public.worker_listings ALTER COLUMN payment_unit SET DEFAULT NULL;

DO $$
DECLARE
  trg record;
  con record;
BEGIN
  FOR trg IN
    SELECT t.tgname AS trigger_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND n.nspname = 'public'
      AND c.relname = 'worker_listings'
      AND t.tgname <> 'trg_worker_listings_updated_at'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.worker_listings', trg.trigger_name);
  END LOOP;

  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'worker_listings'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%expected_amount_per_worker%'
        OR pg_get_constraintdef(c.oid) ILIKE '%currency_code%'
        OR pg_get_constraintdef(c.oid) ILIKE '%payment_unit%'
        OR pg_get_constraintdef(c.oid) ILIKE '%status%'
        OR pg_get_constraintdef(c.oid) ILIKE '%availability_mode%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.worker_listings DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;
END;
$$;

UPDATE public.worker_listings
SET status = CASE
  WHEN lower(trim(status)) = 'active' THEN 'Active'
  WHEN lower(trim(status)) IN ('inactive', 'paused', 'closed', 'disabled') THEN 'Inactive'
  ELSE 'Active'
END
WHERE status IS NULL OR status NOT IN ('Active', 'Inactive');

UPDATE public.worker_listings
SET availability_mode = CASE
  WHEN lower(trim(availability_mode)) IN ('immediate', 'scheduled', 'flexible', 'weekends')
    THEN lower(trim(availability_mode))
  ELSE 'flexible'
END
WHERE availability_mode IS NULL
   OR availability_mode NOT IN ('immediate', 'scheduled', 'flexible', 'weekends');

ALTER TABLE public.worker_listings ALTER COLUMN status SET DEFAULT 'Active';
ALTER TABLE public.worker_listings ALTER COLUMN availability_mode SET DEFAULT 'immediate';

ALTER TABLE public.worker_listings
  ADD CONSTRAINT chk_worker_listings_status CHECK (status IN ('Active', 'Inactive'));

ALTER TABLE public.worker_listings
  ADD CONSTRAINT chk_worker_listings_availability_mode CHECK (
    availability_mode IN ('immediate', 'scheduled', 'flexible', 'weekends')
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'worker_listings' AND column_name = 'normalized_trade'
  ) THEN
    ALTER TABLE public.worker_listings
      ADD COLUMN normalized_trade text GENERATED ALWAYS AS (lower(trim(trade_category))) STORED;
  END IF;
END;
$$;

WITH ranked_active_trades AS (
  SELECT id, row_number() OVER (
    PARTITION BY user_id, lower(trim(trade_category))
    ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
  ) AS rn
  FROM public.worker_listings
  WHERE status = 'Active'
)
UPDATE public.worker_listings wl
SET status = 'Inactive'
FROM ranked_active_trades r
WHERE wl.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_worker_listings_unique_active_trade
  ON public.worker_listings (user_id, normalized_trade)
  WHERE status = 'Active';

CREATE INDEX IF NOT EXISTS idx_worker_listings_search
  ON public.worker_listings (status, accepting_requests, normalized_trade, service_city);

CREATE INDEX IF NOT EXISTS idx_worker_listings_user
  ON public.worker_listings (user_id, status);

CREATE INDEX IF NOT EXISTS idx_worker_listings_skills_gin
  ON public.worker_listings USING GIN (skills);

ALTER TABLE public.worker_listings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "worker_listings_select_visible" ON public.worker_listings;
CREATE POLICY "worker_listings_select_visible"
  ON public.worker_listings FOR SELECT
  TO authenticated
  USING (
    (lower(trim(COALESCE(status, ''))) = 'active' AND accepting_requests = true)
    OR auth.uid() = user_id
  );

DROP POLICY IF EXISTS "worker_listings_insert_own" ON public.worker_listings;
CREATE POLICY "worker_listings_insert_own"
  ON public.worker_listings FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "worker_listings_update_own" ON public.worker_listings;
CREATE POLICY "worker_listings_update_own"
  ON public.worker_listings FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "worker_listings_delete_own" ON public.worker_listings;
CREATE POLICY "worker_listings_delete_own"
  ON public.worker_listings FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_worker_listings_updated_at ON public.worker_listings;
CREATE TRIGGER trg_worker_listings_updated_at
  BEFORE UPDATE ON public.worker_listings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. WORK POSTS (job requirements with vacancy checks, no mandatory payment fields)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.work_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) >= 3),
  description text NOT NULL DEFAULT '',
  trade_category text NOT NULL CHECK (char_length(trim(trade_category)) >= 2),
  normalized_trade text GENERATED ALWAYS AS (lower(trim(trade_category))) STORED,
  required_skills text[] NOT NULL DEFAULT '{}',
  location text NOT NULL DEFAULT '',
  city text NOT NULL CHECK (char_length(trim(city)) >= 2),
  area text NOT NULL DEFAULT '',
  payment_amount_per_worker numeric(12,2),
  currency_code text,
  payment_unit text,
  duration text NOT NULL DEFAULT '',
  workers_required integer NOT NULL DEFAULT 1 CHECK (workers_required >= 1 AND workers_required <= 100),
  filled_count integer NOT NULL DEFAULT 0,
  schedule_type text NOT NULL DEFAULT 'flexible' CHECK (schedule_type IN ('immediate', 'scheduled', 'flexible')),
  start_at timestamptz,
  end_at timestamptz,
  cover_image_path text,
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Filled', 'Closed', 'Cancelled', 'In Progress', 'Completed')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_work_posts_vacancies CHECK (filled_count >= 0 AND filled_count <= workers_required),
  CONSTRAINT chk_work_posts_schedule_window CHECK (end_at IS NULL OR start_at IS NULL OR end_at > start_at)
);

ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS trade_category text NOT NULL DEFAULT 'General Handyman';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS required_skills text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS payment_amount_per_worker numeric(12,2);
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS currency_code text;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS payment_unit text;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS workers_required integer NOT NULL DEFAULT 1;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS filled_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS schedule_type text NOT NULL DEFAULT 'flexible';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS start_at timestamptz;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS end_at timestamptz;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS cover_image_path text;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Open';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT timezone('utc', now());
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT timezone('utc', now());

-- Relax any legacy NOT NULL or CHECK constraints on retired money columns
ALTER TABLE public.work_posts ALTER COLUMN payment_amount_per_worker DROP NOT NULL;
ALTER TABLE public.work_posts ALTER COLUMN payment_amount_per_worker SET DEFAULT NULL;
ALTER TABLE public.work_posts ALTER COLUMN currency_code DROP NOT NULL;
ALTER TABLE public.work_posts ALTER COLUMN currency_code SET DEFAULT NULL;
ALTER TABLE public.work_posts ALTER COLUMN payment_unit DROP NOT NULL;
ALTER TABLE public.work_posts ALTER COLUMN payment_unit SET DEFAULT NULL;

DO $$
DECLARE
  trg record;
  con record;
BEGIN
  IF to_regclass('public.work_posts') IS NOT NULL THEN
    FOR trg IN
      SELECT t.tgname AS trigger_name
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE NOT t.tgisinternal
        AND n.nspname = 'public'
        AND c.relname = 'work_posts'
        AND t.tgname <> 'trg_work_posts_updated_at'
    LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.work_posts', trg.trigger_name);
    END LOOP;
  END IF;

  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'work_posts'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%payment_amount_per_worker%'
        OR pg_get_constraintdef(c.oid) ILIKE '%currency_code%'
        OR pg_get_constraintdef(c.oid) ILIKE '%payment_unit%'
        OR pg_get_constraintdef(c.oid) ILIKE '%status%'
        OR pg_get_constraintdef(c.oid) ILIKE '%schedule_type%'
        OR c.conname IN ('chk_work_posts_status', 'chk_work_posts_schedule_type')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.work_posts DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;
END;
$$;

UPDATE public.work_posts
SET
  workers_required = GREATEST(1, LEAST(100, COALESCE(workers_required, 1))),
  filled_count = GREATEST(0, LEAST(COALESCE(filled_count, 0), GREATEST(1, LEAST(100, COALESCE(workers_required, 1))))),
  end_at = CASE
    WHEN end_at IS NOT NULL AND start_at IS NOT NULL AND end_at <= start_at THEN NULL
    ELSE end_at
  END
WHERE workers_required IS NULL
   OR workers_required < 1
   OR workers_required > 100
   OR filled_count IS NULL
   OR filled_count < 0
   OR filled_count > workers_required
   OR (end_at IS NOT NULL AND start_at IS NOT NULL AND end_at <= start_at);

UPDATE public.work_posts
SET status = CASE
  WHEN lower(trim(status)) IN ('open', 'active') THEN 'Open'
  WHEN lower(trim(status)) = 'filled' THEN 'Filled'
  WHEN lower(trim(status)) = 'closed' THEN 'Closed'
  WHEN lower(trim(status)) IN ('cancelled', 'canceled') THEN 'Cancelled'
  WHEN lower(trim(status)) IN ('in progress', 'in_progress') THEN 'In Progress'
  WHEN lower(trim(status)) = 'completed' THEN 'Completed'
  ELSE 'Open'
END
WHERE status IS NULL
   OR status NOT IN ('Open', 'Filled', 'Closed', 'Cancelled', 'In Progress', 'Completed');

UPDATE public.work_posts
SET schedule_type = CASE
  WHEN lower(trim(schedule_type)) IN ('immediate', 'scheduled', 'flexible')
    THEN lower(trim(schedule_type))
  ELSE 'flexible'
END
WHERE schedule_type IS NULL
   OR schedule_type NOT IN ('immediate', 'scheduled', 'flexible');

ALTER TABLE public.work_posts ALTER COLUMN status SET DEFAULT 'Open';
ALTER TABLE public.work_posts ALTER COLUMN schedule_type SET DEFAULT 'flexible';

ALTER TABLE public.work_posts
  ADD CONSTRAINT chk_work_posts_status CHECK (
    status IN ('Open', 'Filled', 'Closed', 'Cancelled', 'In Progress', 'Completed')
  );

ALTER TABLE public.work_posts
  ADD CONSTRAINT chk_work_posts_schedule_type CHECK (
    schedule_type IN ('immediate', 'scheduled', 'flexible')
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'work_posts' AND column_name = 'normalized_trade'
  ) THEN
    ALTER TABLE public.work_posts
      ADD COLUMN normalized_trade text GENERATED ALWAYS AS (lower(trim(trade_category))) STORED;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_work_posts_open_search
  ON public.work_posts (status, normalized_trade, city)
  WHERE status = 'Open';

CREATE INDEX IF NOT EXISTS idx_work_posts_user
  ON public.work_posts (user_id, status);

CREATE INDEX IF NOT EXISTS idx_work_posts_skills_gin
  ON public.work_posts USING GIN (required_skills);

ALTER TABLE public.work_posts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.protect_work_post_filled_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('localjob.internal_rpc', true) IS DISTINCT FROM 'true' THEN
    IF NEW.filled_count IS DISTINCT FROM OLD.filled_count THEN
      RAISE EXCEPTION 'filled_count cannot be modified directly';
    END IF;
    IF NEW.workers_required < OLD.filled_count THEN
      RAISE EXCEPTION 'workers_required cannot be reduced below already accepted workers (%)', OLD.filled_count;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_work_posts_protect_filled ON public.work_posts;
CREATE TRIGGER trg_work_posts_protect_filled
  BEFORE UPDATE ON public.work_posts
  FOR EACH ROW EXECUTE FUNCTION public.protect_work_post_filled_count();

DROP TRIGGER IF EXISTS trg_work_posts_updated_at ON public.work_posts;
CREATE TRIGGER trg_work_posts_updated_at
  BEFORE UPDATE ON public.work_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 6. REQUESTS (7-status lifecycle, explicit worker_id/hirer_id & timestamps)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  worker_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  hirer_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  work_post_id uuid REFERENCES public.work_posts(id) ON DELETE CASCADE,
  worker_listing_id uuid REFERENCES public.worker_listings(id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '',
  requested_start_at timestamptz,
  requested_end_at timestamptz,
  status text NOT NULL DEFAULT 'Request Sent' CHECK (
    status IN (
      'Request Sent',
      'Accepted',
      'Rejected',
      'In Progress',
      'Awaiting Confirmation',
      'Completed',
      'Issue Reported'
    )
  ),
  dispute_reason text,
  started_at timestamptz,
  completion_submitted_at timestamptz,
  completed_at timestamptz,
  issue_reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_requests_distinct_participants CHECK (sender_id <> receiver_id),
  CONSTRAINT chk_requests_exactly_one_target CHECK (
    (work_post_id IS NOT NULL AND worker_listing_id IS NULL) OR
    (work_post_id IS NULL AND worker_listing_id IS NOT NULL)
  ),
  CONSTRAINT chk_requests_time_window CHECK (
    requested_end_at IS NULL OR requested_start_at IS NULL OR requested_end_at > requested_start_at
  )
);

ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS worker_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS hirer_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS work_post_id uuid REFERENCES public.work_posts(id) ON DELETE CASCADE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS worker_listing_id uuid REFERENCES public.worker_listings(id) ON DELETE CASCADE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '';
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS requested_start_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS requested_end_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS dispute_reason text;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS completion_submitted_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS issue_reported_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT timezone('utc', now());
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT timezone('utc', now());

ALTER TABLE public.requests ALTER COLUMN work_post_id DROP NOT NULL;
ALTER TABLE public.requests ALTER COLUMN worker_listing_id DROP NOT NULL;
ALTER TABLE public.requests ALTER COLUMN worker_id DROP NOT NULL;
ALTER TABLE public.requests ALTER COLUMN hirer_id DROP NOT NULL;
ALTER TABLE public.requests ALTER COLUMN requested_start_at DROP NOT NULL;
ALTER TABLE public.requests ALTER COLUMN requested_end_at DROP NOT NULL;
ALTER TABLE public.requests ALTER COLUMN message SET DEFAULT '';

-- Drop any legacy triggers, check constraints, and non-partial unique constraints on requests before normalizing data
DO $$
DECLARE
  trg record;
  con record;
  idx record;
BEGIN
  FOR trg IN
    SELECT t.tgname AS trigger_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND n.nspname = 'public'
      AND c.relname = 'requests'
      AND t.tgname <> 'trg_requests_updated_at'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.requests', trg.trigger_name);
  END LOOP;

  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'requests'
      AND c.contype IN ('c', 'u')
  LOOP
    EXECUTE format('ALTER TABLE public.requests DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;

  FOR idx IN
    SELECT i.relname AS index_name
    FROM pg_index x
    JOIN pg_class t ON t.oid = x.indrelid
    JOIN pg_class i ON i.oid = x.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'requests'
      AND x.indisunique = true
      AND x.indisprimary = false
      AND i.relname NOT IN ('idx_requests_unique_job_target', 'idx_requests_unique_worker_target')
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', idx.index_name);
  END LOOP;

  FOR con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'requests'
      AND c.contype = 'f'
      AND a.attname IN ('work_post_id', 'worker_listing_id')
  LOOP
    EXECUTE format('ALTER TABLE public.requests DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.requests
  ADD CONSTRAINT fk_requests_work_post
  FOREIGN KEY (work_post_id) REFERENCES public.work_posts(id) ON DELETE CASCADE NOT VALID;

ALTER TABLE public.requests
  ADD CONSTRAINT fk_requests_worker_listing
  FOREIGN KEY (worker_listing_id) REFERENCES public.worker_listings(id) ON DELETE CASCADE NOT VALID;

-- Backfill worker_id and hirer_id on existing rows
UPDATE public.requests
SET
  worker_id = CASE WHEN work_post_id IS NOT NULL THEN sender_id ELSE receiver_id END,
  hirer_id = CASE WHEN work_post_id IS NOT NULL THEN receiver_id ELSE sender_id END
WHERE worker_id IS NULL OR hirer_id IS NULL;

-- Sanitize legacy timestamps if end_at <= start_at
UPDATE public.requests
SET requested_end_at = NULL
WHERE requested_end_at IS NOT NULL
  AND requested_start_at IS NOT NULL
  AND requested_end_at <= requested_start_at;

DROP INDEX IF EXISTS public.idx_requests_unique_job_target;
DROP INDEX IF EXISTS public.idx_requests_unique_worker_target;
DROP INDEX IF EXISTS public.idx_requests_schedule_lookup;

-- Normalize any legacy request statuses to the 7 standard statuses
UPDATE public.requests
SET status = CASE
  WHEN lower(trim(status)) IN ('applied', 'pending', 'request sent', 'request_sent', 'sent') THEN 'Request Sent'
  WHEN lower(trim(status)) IN ('accepted', 'approved', 'hired') THEN 'Accepted'
  WHEN lower(trim(status)) IN ('rejected', 'cancelled', 'canceled', 'declined', 'withdrawn') THEN 'Rejected'
  WHEN lower(trim(status)) IN ('in progress', 'in_progress', 'started') THEN 'In Progress'
  WHEN lower(trim(status)) IN ('awaiting confirmation', 'awaiting_confirmation', 'completed — awaiting confirmation', 'completed_awaiting_confirmation') THEN 'Awaiting Confirmation'
  WHEN lower(trim(status)) IN ('completed', 'confirmed', 'done') THEN 'Completed'
  WHEN lower(trim(status)) IN ('issue reported', 'disputed', 'issue_reported') THEN 'Issue Reported'
  ELSE 'Request Sent'
END
WHERE status IS NULL
   OR status NOT IN (
     'Request Sent',
     'Accepted',
     'Rejected',
     'In Progress',
     'Awaiting Confirmation',
     'Completed',
     'Issue Reported'
   );

ALTER TABLE public.requests ALTER COLUMN status SET DEFAULT 'Request Sent';
ALTER TABLE public.requests
  ADD CONSTRAINT chk_requests_status_lifecycle CHECK (
    status IN (
      'Request Sent',
      'Accepted',
      'Rejected',
      'In Progress',
      'Awaiting Confirmation',
      'Completed',
      'Issue Reported'
    )
  );

ALTER TABLE public.requests
  ADD CONSTRAINT chk_requests_distinct_participants CHECK (sender_id <> receiver_id) NOT VALID;

ALTER TABLE public.requests
  ADD CONSTRAINT chk_requests_exactly_one_target CHECK (
    (work_post_id IS NOT NULL AND worker_listing_id IS NULL) OR
    (work_post_id IS NULL AND worker_listing_id IS NOT NULL)
  ) NOT VALID;

ALTER TABLE public.requests
  ADD CONSTRAINT chk_requests_time_window CHECK (
    requested_end_at IS NULL OR requested_start_at IS NULL OR requested_end_at > requested_start_at
  ) NOT VALID;

-- Deduplicate any active duplicate requests before creating partial unique indexes
WITH ranked_jobs AS (
  SELECT id, row_number() OVER (
    PARTITION BY sender_id, work_post_id
    ORDER BY created_at DESC NULLS LAST, id DESC
  ) AS rn
  FROM public.requests
  WHERE work_post_id IS NOT NULL
    AND status IN ('Request Sent', 'Accepted', 'In Progress', 'Awaiting Confirmation')
)
UPDATE public.requests r
SET status = 'Rejected'
FROM ranked_jobs rj
WHERE r.id = rj.id AND rj.rn > 1;

WITH ranked_workers AS (
  SELECT id, row_number() OVER (
    PARTITION BY sender_id, worker_listing_id
    ORDER BY created_at DESC NULLS LAST, id DESC
  ) AS rn
  FROM public.requests
  WHERE worker_listing_id IS NOT NULL
    AND status IN ('Request Sent', 'Accepted', 'In Progress', 'Awaiting Confirmation')
)
UPDATE public.requests r
SET status = 'Rejected'
FROM ranked_workers rw
WHERE r.id = rw.id AND rw.rn > 1;

-- Prevent duplicate active requests for the same target
CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_unique_job_target
  ON public.requests (sender_id, work_post_id)
  WHERE work_post_id IS NOT NULL AND status IN ('Request Sent', 'Accepted', 'In Progress', 'Awaiting Confirmation');

CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_unique_worker_target
  ON public.requests (sender_id, worker_listing_id)
  WHERE worker_listing_id IS NOT NULL AND status IN ('Request Sent', 'Accepted', 'In Progress', 'Awaiting Confirmation');

CREATE INDEX IF NOT EXISTS idx_requests_participants
  ON public.requests (sender_id, receiver_id, status);

CREATE INDEX IF NOT EXISTS idx_requests_roles
  ON public.requests (worker_id, hirer_id, status);

CREATE INDEX IF NOT EXISTS idx_requests_schedule_lookup
  ON public.requests (status, requested_start_at, requested_end_at)
  WHERE status IN ('Accepted', 'In Progress', 'Awaiting Confirmation');

ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "work_posts_select_visible" ON public.work_posts;
CREATE POLICY "work_posts_select_visible"
  ON public.work_posts FOR SELECT
  TO authenticated
  USING (
    (lower(trim(COALESCE(status, ''))) IN ('open', 'active') AND filled_count < workers_required)
    OR auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.work_post_id = work_posts.id
        AND (r.sender_id = auth.uid() OR r.receiver_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "work_posts_insert_own" ON public.work_posts;
CREATE POLICY "work_posts_insert_own"
  ON public.work_posts FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND filled_count = 0);

DROP POLICY IF EXISTS "work_posts_update_own" ON public.work_posts;
CREATE POLICY "work_posts_update_own"
  ON public.work_posts FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "work_posts_delete_own" ON public.work_posts;
CREATE POLICY "work_posts_delete_own"
  ON public.work_posts FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "requests_select_participants" ON public.requests;
CREATE POLICY "requests_select_participants"
  ON public.requests FOR SELECT
  TO authenticated
  USING (
    auth.uid() = sender_id
    OR auth.uid() = receiver_id
    OR auth.uid() = worker_id
    OR auth.uid() = hirer_id
  );

DROP TRIGGER IF EXISTS trg_requests_updated_at ON public.requests;
CREATE TRIGGER trg_requests_updated_at
  BEFORE UPDATE ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. NOTIFICATIONS (persistent across all 7 lifecycle events)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid REFERENCES public.requests(id) ON DELETE CASCADE,
  notification_type text NOT NULL CHECK (
    notification_type IN (
      'request_received',
      'request_accepted',
      'request_rejected',
      'work_started',
      'work_completed_submitted',
      'completion_confirmed',
      'issue_reported'
    )
  ),
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.requests(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS notification_type text NOT NULL DEFAULT 'request_received';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT 'Notification';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT false;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT timezone('utc', now());

DO $$
DECLARE
  trg record;
  con record;
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    FOR trg IN
      SELECT t.tgname AS trigger_name
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE NOT t.tgisinternal
        AND n.nspname = 'public'
        AND c.relname = 'notifications'
    LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.notifications', trg.trigger_name);
    END LOOP;
  END IF;

  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'notifications'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%notification_type%'
        OR c.conname = 'chk_notifications_type'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;

  FOR con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'notifications'
      AND c.contype = 'f'
      AND a.attname = 'request_id'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.notifications
  ADD CONSTRAINT fk_notifications_request
  FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE NOT VALID;

UPDATE public.notifications
SET notification_type = CASE
  WHEN notification_type IN ('application_received', 'hire_request_received', 'request_received') THEN 'request_received'
  WHEN notification_type = 'request_accepted' THEN 'request_accepted'
  WHEN notification_type IN ('assignment_cancelled', 'request_rejected') THEN 'request_rejected'
  WHEN notification_type = 'work_started' THEN 'work_started'
  WHEN notification_type IN ('completion_submitted', 'work_completed_submitted') THEN 'work_completed_submitted'
  WHEN notification_type = 'completion_confirmed' THEN 'completion_confirmed'
  WHEN notification_type IN ('work_disputed', 'issue_reported') THEN 'issue_reported'
  ELSE 'request_received'
END
WHERE notification_type IS NULL
   OR notification_type NOT IN (
     'request_received',
     'request_accepted',
     'request_rejected',
     'work_started',
     'work_completed_submitted',
     'completion_confirmed',
     'issue_reported'
   );

ALTER TABLE public.notifications
  ADD CONSTRAINT chk_notifications_type CHECK (
    notification_type IN (
      'request_received',
      'request_accepted',
      'request_rejected',
      'work_started',
      'work_completed_submitted',
      'completion_confirmed',
      'issue_reported'
    )
  );

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.protect_notification_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.request_id IS DISTINCT FROM OLD.request_id
     OR NEW.notification_type IS DISTINCT FROM OLD.notification_type
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message THEN
    RAISE EXCEPTION 'Only is_read may be updated on notifications';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_protect_fields ON public.notifications;
CREATE TRIGGER trg_notifications_protect_fields
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.protect_notification_fields();

-- ============================================================================
-- 8. AUTH SIGN-UP TRIGGER (automatically provision profiles + public_profiles)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_display_name text;
  v_phone text;
BEGIN
  v_display_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Local User'
  );
  IF char_length(v_display_name) < 2 THEN
    v_display_name := 'Local User';
  END IF;
  v_phone := COALESCE(trim(NEW.raw_user_meta_data ->> 'phone'), '');

  INSERT INTO public.profiles (id, phone, email)
  VALUES (NEW.id, v_phone, COALESCE(NEW.email, ''))
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.public_profiles (user_id, display_name)
  VALUES (NEW.id, v_display_name)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 9. SECURE ATOMIC WORKFLOW & CONTACT RPCs
-- ============================================================================

-- Drop any legacy overloads or mismatched return/parameter signatures before recreating
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'create_work_request',
        'accept_work_request',
        'transition_request_status',
        'get_request_contact_details',
        'get_owner_contact_details',
        'get_listing_contact_phones'
      )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', fn.sig);
  END LOOP;
END;
$$;

-- 9A. Create a work request (Request Sent)
CREATE OR REPLACE FUNCTION public.create_work_request(
  p_work_post_id uuid DEFAULT NULL,
  p_worker_listing_id uuid DEFAULT NULL,
  p_message text DEFAULT '',
  p_requested_start_at timestamptz DEFAULT NULL,
  p_requested_end_at timestamptz DEFAULT NULL
)
RETURNS public.requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_receiver_id uuid;
  v_worker_id uuid;
  v_hirer_id uuid;
  v_req public.requests;
  v_job public.work_posts;
  v_listing public.worker_listings;
  v_sender_name text;
  v_notif_title text;
  v_notif_msg text;
  v_start timestamptz := p_requested_start_at;
  v_end timestamptz := p_requested_end_at;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED: You must be signed in.';
  END IF;

  IF (p_work_post_id IS NULL AND p_worker_listing_id IS NULL)
     OR (p_work_post_id IS NOT NULL AND p_worker_listing_id IS NOT NULL) THEN
    RAISE EXCEPTION 'INVALID_TARGET: Specify either a work post or a worker profile.';
  END IF;

  IF v_end IS NOT NULL AND v_start IS NOT NULL AND v_end <= v_start THEN
    RAISE EXCEPTION 'INVALID_SCHEDULE: End time must be after start time.';
  END IF;

  SELECT display_name INTO v_sender_name
  FROM public.public_profiles
  WHERE user_id = v_uid
  LIMIT 1;
  v_sender_name := COALESCE(v_sender_name, 'A LOCAL JOB user');

  IF p_work_post_id IS NOT NULL THEN
    SELECT * INTO v_job
    FROM public.work_posts
    WHERE id = p_work_post_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Work post does not exist.';
    END IF;
    IF v_job.user_id = v_uid THEN
      RAISE EXCEPTION 'SELF_REQUEST: You cannot send a work request to your own post.';
    END IF;
    IF lower(trim(COALESCE(v_job.status, ''))) NOT IN ('open', 'active') OR COALESCE(v_job.filled_count, 0) >= COALESCE(v_job.workers_required, 1) THEN
      RAISE EXCEPTION 'NO_VACANCY: This work post is no longer accepting requests.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.sender_id = v_uid
        AND r.work_post_id = p_work_post_id
        AND lower(trim(COALESCE(r.status, ''))) IN (
          'request sent', 'applied', 'pending', 'sent', 'request_sent',
          'accepted', 'in progress', 'in_progress', 'awaiting confirmation', 'awaiting_confirmation'
        )
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_REQUEST: You already have an active request for this work post.';
    END IF;

    v_receiver_id := v_job.user_id;
    v_worker_id := v_uid;
    v_hirer_id := v_job.user_id;
    v_start := COALESCE(v_start, v_job.start_at);
    IF v_end IS NULL AND v_job.end_at IS NOT NULL AND (v_start IS NULL OR v_job.end_at > v_start) THEN
      v_end := v_job.end_at;
    END IF;
    v_notif_title := 'Work Request Received';
    v_notif_msg := v_sender_name || ' sent a work request for "' || v_job.title || '".';
  ELSE
    SELECT * INTO v_listing
    FROM public.worker_listings
    WHERE id = p_worker_listing_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Worker profile does not exist.';
    END IF;
    IF v_listing.user_id = v_uid THEN
      RAISE EXCEPTION 'SELF_REQUEST: You cannot send a work request to yourself.';
    END IF;
    IF lower(trim(COALESCE(v_listing.status, ''))) <> 'active' OR v_listing.accepting_requests = false THEN
      RAISE EXCEPTION 'LISTING_UNAVAILABLE: This worker profile is not accepting requests.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.sender_id = v_uid
        AND r.worker_listing_id = p_worker_listing_id
        AND lower(trim(COALESCE(r.status, ''))) IN (
          'request sent', 'applied', 'pending', 'sent', 'request_sent',
          'accepted', 'in progress', 'in_progress', 'awaiting confirmation', 'awaiting_confirmation'
        )
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_REQUEST: You already have an active request for this worker profile.';
    END IF;

    v_receiver_id := v_listing.user_id;
    v_worker_id := v_listing.user_id;
    v_hirer_id := v_uid;
    v_notif_title := 'Work Request Received';
    v_notif_msg := v_sender_name || ' sent a work request for your ' || v_listing.trade_category || ' profile (' || v_listing.occupation_title || ').';
  END IF;

  INSERT INTO public.requests (
    sender_id,
    receiver_id,
    worker_id,
    hirer_id,
    work_post_id,
    worker_listing_id,
    message,
    requested_start_at,
    requested_end_at,
    status
  )
  VALUES (
    v_uid,
    v_receiver_id,
    v_worker_id,
    v_hirer_id,
    p_work_post_id,
    p_worker_listing_id,
    COALESCE(trim(p_message), ''),
    v_start,
    v_end,
    'Request Sent'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.notifications (
    user_id,
    request_id,
    notification_type,
    title,
    message
  )
  VALUES (
    v_receiver_id,
    v_req.id,
    'request_received',
    v_notif_title,
    v_notif_msg
  );

  RETURN v_req;
END;
$$;

-- 9B. Atomic request acceptance (Request Sent -> Accepted)
CREATE OR REPLACE FUNCTION public.accept_work_request(
  p_request_id uuid
)
RETURNS public.requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.requests;
  v_job public.work_posts;
  v_worker_id uuid;
  v_new_start timestamptz;
  v_new_end timestamptz;
  v_conflict_count integer := 0;
  v_actor_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED: You must be signed in.';
  END IF;

  SELECT * INTO v_req
  FROM public.requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Request does not exist.';
  END IF;
  IF v_req.receiver_id <> v_uid THEN
    RAISE EXCEPTION 'FORBIDDEN: Only the request recipient can accept it.';
  END IF;
  IF lower(trim(COALESCE(v_req.status, ''))) NOT IN ('request sent', 'applied', 'pending', 'sent') THEN
    RAISE EXCEPTION 'INVALID_STATE: Only requests with "Request Sent" status can be accepted (current status: %).', v_req.status;
  END IF;

  IF v_req.work_post_id IS NOT NULL THEN
    v_worker_id := COALESCE(v_req.worker_id, v_req.sender_id);
  ELSE
    v_worker_id := COALESCE(v_req.worker_id, v_req.receiver_id);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('localjob_worker_' || v_worker_id::text));
  PERFORM set_config('localjob.internal_rpc', 'true', true);

  IF v_req.work_post_id IS NOT NULL THEN
    SELECT * INTO v_job
    FROM public.work_posts
    WHERE id = v_req.work_post_id
    FOR UPDATE;

    IF NOT FOUND OR lower(trim(COALESCE(v_job.status, ''))) NOT IN ('open', 'active') OR COALESCE(v_job.filled_count, 0) >= COALESCE(v_job.workers_required, 1) THEN
      RAISE EXCEPTION 'NO_VACANCY: All worker vacancies for this job are already filled.';
    END IF;

    v_new_start := COALESCE(v_req.requested_start_at, v_job.start_at);
    v_new_end := COALESCE(v_req.requested_end_at, v_job.end_at);

    UPDATE public.work_posts
    SET
      filled_count = filled_count + 1,
      status = CASE WHEN filled_count + 1 >= workers_required THEN 'Filled' ELSE status END
    WHERE id = v_job.id;
  ELSE
    v_new_start := v_req.requested_start_at;
    v_new_end := v_req.requested_end_at;
  END IF;

  IF v_new_start IS NOT NULL AND v_new_end IS NOT NULL THEN
    SELECT COUNT(*) INTO v_conflict_count
    FROM public.requests r
    LEFT JOIN public.work_posts wp ON wp.id = r.work_post_id
    WHERE r.id <> v_req.id
      AND r.status IN ('Accepted', 'In Progress', 'Awaiting Confirmation')
      AND (
        (r.work_post_id IS NOT NULL AND r.sender_id = v_worker_id)
        OR
        (r.worker_listing_id IS NOT NULL AND r.receiver_id = v_worker_id)
      )
      AND COALESCE(r.requested_start_at, wp.start_at) IS NOT NULL
      AND COALESCE(r.requested_end_at, wp.end_at) IS NOT NULL
      AND COALESCE(r.requested_start_at, wp.start_at) < v_new_end
      AND COALESCE(r.requested_end_at, wp.end_at) > v_new_start;

    IF v_conflict_count > 0 THEN
      RAISE EXCEPTION 'BOOKING_CONFLICT: Worker already has an overlapping accepted assignment during this time slot.';
    END IF;
  END IF;

  UPDATE public.requests
  SET
    status = 'Accepted',
    requested_start_at = COALESCE(requested_start_at, v_new_start),
    requested_end_at = COALESCE(requested_end_at, v_new_end)
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  SELECT display_name INTO v_actor_name
  FROM public.public_profiles
  WHERE user_id = v_uid
  LIMIT 1;

  INSERT INTO public.notifications (
    user_id,
    request_id,
    notification_type,
    title,
    message
  )
  VALUES (
    v_req.sender_id,
    v_req.id,
    'request_accepted',
    'Request Accepted',
    COALESCE(v_actor_name, 'Participant') || ' accepted your work request. The assignment is now in Active Work.'
  );

  RETURN v_req;
END;
$$;

-- 9C. Atomic 7-status lifecycle transitions (Rejected, In Progress, Awaiting Confirmation, Completed, Issue Reported)
CREATE OR REPLACE FUNCTION public.transition_request_status(
  p_request_id uuid,
  p_next_status text,
  p_dispute_reason text DEFAULT NULL
)
RETURNS public.requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.requests;
  v_worker_id uuid;
  v_hirer_id uuid;
  v_other_id uuid;
  v_actor_name text;
  v_notif_type text;
  v_notif_title text;
  v_notif_msg text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED: You must be signed in.';
  END IF;

  SELECT * INTO v_req
  FROM public.requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Request does not exist.';
  END IF;
  IF v_req.sender_id <> v_uid AND v_req.receiver_id <> v_uid THEN
    RAISE EXCEPTION 'FORBIDDEN: Only request participants may update this request.';
  END IF;

  IF v_req.work_post_id IS NOT NULL THEN
    v_worker_id := COALESCE(v_req.worker_id, v_req.sender_id);
    v_hirer_id := COALESCE(v_req.hirer_id, v_req.receiver_id);
  ELSE
    v_worker_id := COALESCE(v_req.worker_id, v_req.receiver_id);
    v_hirer_id := COALESCE(v_req.hirer_id, v_req.sender_id);
  END IF;

  v_other_id := CASE WHEN v_uid = v_req.sender_id THEN v_req.receiver_id ELSE v_req.sender_id END;

  SELECT display_name INTO v_actor_name
  FROM public.public_profiles
  WHERE user_id = v_uid
  LIMIT 1;
  v_actor_name := COALESCE(v_actor_name, 'Participant');

  PERFORM set_config('localjob.internal_rpc', 'true', true);

  IF p_next_status = 'Rejected' THEN
    IF v_uid <> v_req.receiver_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the recipient can reject a request.';
    END IF;
    IF lower(trim(COALESCE(v_req.status, ''))) NOT IN ('request sent', 'applied', 'pending', 'sent') THEN
      RAISE EXCEPTION 'INVALID_STATE: Only requests with "Request Sent" status can be rejected.';
    END IF;
    v_notif_type := 'request_rejected';
    v_notif_title := 'Request Rejected';
    v_notif_msg := v_actor_name || ' declined your work request.';

  ELSIF p_next_status = 'In Progress' THEN
    IF v_uid <> v_worker_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the assigned worker can start the work.';
    END IF;
    IF v_req.status <> 'Accepted' THEN
      RAISE EXCEPTION 'INVALID_STATE: Work can only start from Accepted status.';
    END IF;
    v_notif_type := 'work_started';
    v_notif_title := 'Work Started';
    v_notif_msg := v_actor_name || ' started work on the assignment.';

  ELSIF p_next_status = 'Awaiting Confirmation' THEN
    IF v_uid <> v_worker_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the assigned worker can mark work as completed.';
    END IF;
    IF v_req.status <> 'In Progress' THEN
      RAISE EXCEPTION 'INVALID_STATE: Work must be In Progress before marking as completed.';
    END IF;
    v_notif_type := 'work_completed_submitted';
    v_notif_title := 'Work Awaiting Confirmation';
    v_notif_msg := v_actor_name || ' marked the work as completed. Please review and confirm completion.';

  ELSIF p_next_status = 'Completed' THEN
    IF v_uid <> v_hirer_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the hirer can confirm completed work.';
    END IF;
    IF v_req.status NOT IN ('Awaiting Confirmation', 'Issue Reported') THEN
      RAISE EXCEPTION 'INVALID_STATE: Completion can only be confirmed when work is Awaiting Confirmation or resolving an Issue Reported.';
    END IF;
    UPDATE public.public_profiles
    SET verified_completed_count = verified_completed_count + 1
    WHERE user_id = v_worker_id;
    v_notif_type := 'completion_confirmed';
    v_notif_title := 'Work Completed';
    v_notif_msg := v_actor_name || ' confirmed completion of your work.';

  ELSIF p_next_status = 'Issue Reported' THEN
    IF v_uid <> v_hirer_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the hirer can report an issue.';
    END IF;
    IF v_req.status NOT IN ('In Progress', 'Awaiting Confirmation') THEN
      RAISE EXCEPTION 'INVALID_STATE: Issues can only be reported while work is In Progress or Awaiting Confirmation.';
    END IF;
    IF p_dispute_reason IS NULL OR char_length(trim(p_dispute_reason)) < 5 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Please provide a brief description of the issue (at least 5 characters).';
    END IF;
    v_notif_type := 'issue_reported';
    v_notif_title := 'Issue Reported';
    v_notif_msg := v_actor_name || ' reported an issue on the work assignment.';

  ELSE
    RAISE EXCEPTION 'INVALID_STATE: Unsupported target status %', p_next_status;
  END IF;

  UPDATE public.requests
  SET
    status = p_next_status,
    dispute_reason = CASE
      WHEN p_next_status = 'Issue Reported' THEN trim(p_dispute_reason)
      ELSE dispute_reason
    END,
    started_at = CASE
      WHEN p_next_status = 'In Progress' THEN COALESCE(started_at, timezone('utc', now()))
      ELSE started_at
    END,
    completion_submitted_at = CASE
      WHEN p_next_status = 'Awaiting Confirmation' THEN timezone('utc', now())
      ELSE completion_submitted_at
    END,
    completed_at = CASE
      WHEN p_next_status = 'Completed' THEN timezone('utc', now())
      ELSE completed_at
    END,
    issue_reported_at = CASE
      WHEN p_next_status = 'Issue Reported' THEN timezone('utc', now())
      ELSE issue_reported_at
    END
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  INSERT INTO public.notifications (
    user_id,
    request_id,
    notification_type,
    title,
    message
  )
  VALUES (
    v_other_id,
    v_req.id,
    v_notif_type,
    v_notif_title,
    v_notif_msg
  );

  RETURN v_req;
END;
$$;

-- 9D. Live participant contact lookup for requests (always reads latest profiles.phone)
CREATE OR REPLACE FUNCTION public.get_request_contact_details(
  p_request_id uuid
)
RETURNS TABLE (
  participant_user_id uuid,
  display_name text,
  phone text,
  email text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.requests;
  v_other_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED: You must be signed in.';
  END IF;

  SELECT * INTO v_req
  FROM public.requests
  WHERE id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Request not found.';
  END IF;

  IF v_req.sender_id <> v_uid AND v_req.receiver_id <> v_uid THEN
    RAISE EXCEPTION 'FORBIDDEN: You are not a participant of this request.';
  END IF;

  IF lower(trim(COALESCE(v_req.status, ''))) IN ('rejected', 'cancelled', 'canceled', 'declined') THEN
    RAISE EXCEPTION 'CONTACT_LOCKED: Contact details are unavailable for rejected requests.';
  END IF;

  v_other_id := CASE WHEN v_req.sender_id = v_uid THEN v_req.receiver_id ELSE v_req.sender_id END;

  RETURN QUERY
  SELECT
    u.id AS participant_user_id,
    COALESCE(NULLIF(trim(pp.display_name), ''), NULLIF(trim(u.raw_user_meta_data ->> 'display_name'), ''), 'LOCAL JOB User') AS display_name,
    COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.raw_user_meta_data ->> 'phone'), ''), '') AS phone,
    COALESCE(NULLIF(trim(p.email), ''), u.email, '') AS email
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  LEFT JOIN public.public_profiles pp ON pp.user_id = u.id
  WHERE u.id = v_other_id;
END;
$$;

-- 9E. Live listing owner contact lookup (dynamically associates latest profiles.phone with work posts & worker profiles)
CREATE OR REPLACE FUNCTION public.get_owner_contact_details(
  p_work_post_id uuid DEFAULT NULL,
  p_worker_listing_id uuid DEFAULT NULL
)
RETURNS TABLE (
  participant_user_id uuid,
  display_name text,
  phone text,
  email text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_owner_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED: You must be signed in.';
  END IF;

  IF (p_work_post_id IS NULL AND p_worker_listing_id IS NULL)
     OR (p_work_post_id IS NOT NULL AND p_worker_listing_id IS NOT NULL) THEN
    RAISE EXCEPTION 'INVALID_TARGET: Specify either a work post or a worker listing.';
  END IF;

  IF p_work_post_id IS NOT NULL THEN
    SELECT wp.user_id INTO v_owner_id
    FROM public.work_posts wp
    WHERE wp.id = p_work_post_id;
  ELSE
    SELECT wl.user_id INTO v_owner_id
    FROM public.worker_listings wl
    WHERE wl.id = p_worker_listing_id;
  END IF;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Listing not found.';
  END IF;

  RETURN QUERY
  SELECT
    u.id AS participant_user_id,
    COALESCE(NULLIF(trim(pp.display_name), ''), NULLIF(trim(u.raw_user_meta_data ->> 'display_name'), ''), 'LOCAL JOB User') AS display_name,
    COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.raw_user_meta_data ->> 'phone'), ''), '') AS phone,
    COALESCE(NULLIF(trim(p.email), ''), u.email, '') AS email
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  LEFT JOIN public.public_profiles pp ON pp.user_id = u.id
  WHERE u.id = v_owner_id;
END;
$$;

-- 9F. Batch listing contact phone lookup for Find Work & Find Workers cards
CREATE OR REPLACE FUNCTION public.get_listing_contact_phones(
  p_user_ids uuid[]
)
RETURNS TABLE (
  user_id uuid,
  phone text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED: You must be signed in.';
  END IF;

  IF p_user_ids IS NULL OR cardinality(p_user_ids) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT
    u.id AS user_id,
    COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.raw_user_meta_data ->> 'phone'), ''), '') AS phone
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = ANY(p_user_ids)
    AND (
      EXISTS (
        SELECT 1 FROM public.work_posts wp
        WHERE wp.user_id = u.id AND lower(trim(COALESCE(wp.status, ''))) IN ('open', 'active')
      )
      OR EXISTS (
        SELECT 1 FROM public.worker_listings wl
        WHERE wl.user_id = u.id AND lower(trim(COALESCE(wl.status, ''))) = 'active' AND wl.accepting_requests = true
      )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_work_request(uuid, uuid, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_work_request(uuid, uuid, text, timestamptz, timestamptz) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_work_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_work_request(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.transition_request_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_request_status(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_request_contact_details(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_request_contact_details(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_owner_contact_details(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_owner_contact_details(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_listing_contact_phones(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_listing_contact_phones(uuid[]) TO authenticated;

-- ============================================================================
-- 10. SUPABASE STORAGE BUCKET & RLS POLICIES (localjob-images)
-- ============================================================================

DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES (
    'localjob-images',
    'localjob-images',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
  )
  ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

  DROP POLICY IF EXISTS "localjob_images_public_read" ON storage.objects;
  CREATE POLICY "localjob_images_public_read"
    ON storage.objects FOR SELECT
    TO public
    USING (bucket_id = 'localjob-images');

  DROP POLICY IF EXISTS "localjob_images_auth_insert_own_folder" ON storage.objects;
  CREATE POLICY "localjob_images_auth_insert_own_folder"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'localjob-images'
      AND (storage.foldername(name))[1] = auth.uid()::text
    );

  DROP POLICY IF EXISTS "localjob_images_auth_update_own_folder" ON storage.objects;
  CREATE POLICY "localjob_images_auth_update_own_folder"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'localjob-images'
      AND (storage.foldername(name))[1] = auth.uid()::text
    )
    WITH CHECK (
      bucket_id = 'localjob-images'
      AND (storage.foldername(name))[1] = auth.uid()::text
    );

  DROP POLICY IF EXISTS "localjob_images_auth_delete_own_folder" ON storage.objects;
  CREATE POLICY "localjob_images_auth_delete_own_folder"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'localjob-images'
      AND (storage.foldername(name))[1] = auth.uid()::text
    );
EXCEPTION
  WHEN insufficient_privilege OR undefined_table THEN
    RAISE NOTICE 'Skipping storage.objects policy setup due to privilege restrictions: %', SQLERRM;
END;
$$;

-- ============================================================================
-- 11. LEGACY COLUMN COMPATIBILITY, EXPLICIT GRANTS, BACKFILL & SCHEMA RELOAD
-- ============================================================================

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.is_nullable = 'NO'
      AND c.column_default IS NULL
      AND c.is_generated = 'NEVER'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_class tbl ON tbl.oid = con.conrelid
        JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
        JOIN pg_attribute att ON att.attrelid = tbl.oid AND att.attnum = ANY(con.conkey)
        WHERE ns.nspname = 'public'
          AND tbl.relname = c.table_name
          AND att.attname = c.column_name
          AND con.contype = 'p'
      )
      AND (
        (c.table_name = 'profiles' AND c.column_name NOT IN ('id', 'phone', 'email', 'created_at', 'updated_at'))
        OR
        (c.table_name = 'public_profiles' AND c.column_name NOT IN ('user_id', 'display_name', 'city', 'locality', 'public_bio', 'verified_completed_count', 'updated_at'))
        OR
        (c.table_name = 'worker_listings' AND c.column_name NOT IN ('id', 'user_id', 'trade_category', 'normalized_trade', 'occupation_title', 'skills', 'experience_years', 'description', 'service_city', 'service_area', 'service_radius_km', 'availability_mode', 'accepting_requests', 'available_from', 'cover_image_path', 'status', 'created_at', 'updated_at'))
        OR
        (c.table_name = 'work_posts' AND c.column_name NOT IN ('id', 'user_id', 'title', 'description', 'trade_category', 'normalized_trade', 'required_skills', 'location', 'city', 'area', 'duration', 'workers_required', 'filled_count', 'schedule_type', 'start_at', 'end_at', 'cover_image_path', 'status', 'created_at', 'updated_at'))
        OR
        (c.table_name = 'requests' AND c.column_name NOT IN ('id', 'sender_id', 'receiver_id', 'worker_id', 'hirer_id', 'work_post_id', 'worker_listing_id', 'message', 'requested_start_at', 'requested_end_at', 'status', 'created_at', 'updated_at'))
        OR
        (c.table_name = 'notifications' AND c.column_name NOT IN ('id', 'user_id', 'request_id', 'notification_type', 'title', 'message', 'is_read', 'created_at'))
      )
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL', rec.table_name, rec.column_name);
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE 'Skipping DROP NOT NULL on %.%: %', rec.table_name, rec.column_name, SQLERRM;
    END;
  END LOOP;
END;
$$;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles', 'public_profiles', 'worker_listings', 'work_posts', 'requests', 'notifications')
      AND policyname NOT IN (
        'profiles_select_own', 'profiles_insert_own', 'profiles_update_own',
        'public_profiles_select_authenticated', 'public_profiles_insert_own', 'public_profiles_update_own',
        'worker_listings_select_visible', 'worker_listings_insert_own', 'worker_listings_update_own', 'worker_listings_delete_own',
        'work_posts_select_visible', 'work_posts_insert_own', 'work_posts_update_own', 'work_posts_delete_own',
        'requests_select_participants',
        'notifications_select_own', 'notifications_update_own'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END;
$$;

DO $$
DECLARE
  trg record;
BEGIN
  FOR trg IN
    SELECT n.nspname AS schema_name, c.relname AS table_name, t.tgname AS trigger_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND n.nspname = 'public'
      AND c.relname IN ('profiles', 'public_profiles', 'worker_listings', 'work_posts', 'requests', 'notifications')
      AND t.tgname NOT IN (
        'trg_profiles_updated_at',
        'trg_public_profiles_sync_legacy_id',
        'trg_public_profiles_protect_metrics',
        'trg_public_profiles_updated_at',
        'trg_worker_listings_updated_at',
        'trg_work_posts_protect_filled',
        'trg_work_posts_updated_at',
        'trg_requests_updated_at',
        'trg_notifications_protect_fields'
      )
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I.%I', trg.trigger_name, trg.schema_name, trg.table_name);
  END LOOP;
END;
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

REVOKE ALL ON TABLE
  public.profiles,
  public.public_profiles,
  public.worker_listings,
  public.work_posts,
  public.requests,
  public.notifications
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.public_profiles,
  public.worker_listings,
  public.work_posts,
  public.requests,
  public.notifications
TO authenticated;

GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;

INSERT INTO public.profiles (id, phone, email)
SELECT
  u.id,
  COALESCE(trim(u.raw_user_meta_data ->> 'phone'), ''),
  COALESCE(u.email, '')
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.public_profiles (user_id, display_name)
SELECT
  u.id,
  CASE
    WHEN char_length(
      COALESCE(
        NULLIF(trim(u.raw_user_meta_data ->> 'display_name'), ''),
        NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
        'Local User'
      )
    ) >= 2
    THEN COALESCE(
      NULLIF(trim(u.raw_user_meta_data ->> 'display_name'), ''),
      NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
      'Local User'
    )
    ELSE 'Local User'
  END
FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
