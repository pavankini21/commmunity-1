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
-- 2. PRIVATE PROFILES (owner-only access)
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
-- 3. PUBLIC PROFILES (safe public card data, no phone or email)
-- ============================================================================

-- If an earlier setup created public_profiles as a view or materialized view, replace it with a dedicated RLS-protected table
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

ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS avatar_path text;
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS locality text NOT NULL DEFAULT '';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS public_bio text NOT NULL DEFAULT '';
ALTER TABLE public.public_profiles ADD COLUMN IF NOT EXISTS verified_completed_count integer NOT NULL DEFAULT 0;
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
-- 4. WORKER LISTINGS (multiple trades per account, strict INR per-worker rate)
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
  expected_amount_per_worker numeric(12,2) NOT NULL CHECK (expected_amount_per_worker > 0),
  currency_code text NOT NULL DEFAULT 'INR' CHECK (currency_code = 'INR'),
  payment_unit text NOT NULL CHECK (payment_unit IN ('per_hour', 'per_day', 'per_job', 'per_month')),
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

-- Prevent duplicate ACTIVE listings for the same normalized trade under one account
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
    (status = 'Active' AND accepting_requests = true)
    OR auth.uid() = user_id
  );

DROP POLICY IF EXISTS "worker_listings_insert_own" ON public.worker_listings;
CREATE POLICY "worker_listings_insert_own"
  ON public.worker_listings FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND currency_code = 'INR');

DROP POLICY IF EXISTS "worker_listings_update_own" ON public.worker_listings;
CREATE POLICY "worker_listings_update_own"
  ON public.worker_listings FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND currency_code = 'INR');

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
-- 5. WORK POSTS (job posts with strict per-worker INR rates & vacancy checks)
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
  payment_amount_per_worker numeric(12,2) NOT NULL CHECK (payment_amount_per_worker > 0),
  currency_code text NOT NULL DEFAULT 'INR' CHECK (currency_code = 'INR'),
  payment_unit text NOT NULL CHECK (payment_unit IN ('per_hour', 'per_day', 'per_job', 'per_month')),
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

-- Upgrade columns safely if work_posts already existed from an earlier prototype
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS trade_category text NOT NULL DEFAULT 'General Handyman';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS required_skills text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS payment_amount_per_worker numeric(12,2) NOT NULL DEFAULT 500;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'INR';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS payment_unit text NOT NULL DEFAULT 'per_day';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS workers_required integer NOT NULL DEFAULT 1;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS filled_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS schedule_type text NOT NULL DEFAULT 'flexible';
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS start_at timestamptz;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS end_at timestamptz;
ALTER TABLE public.work_posts ADD COLUMN IF NOT EXISTS cover_image_path text;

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

-- Protect filled_count from direct client tampering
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
-- 6. REQUESTS (applications & hiring requests)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  work_post_id uuid REFERENCES public.work_posts(id) ON DELETE CASCADE,
  worker_listing_id uuid REFERENCES public.worker_listings(id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '',
  requested_start_at timestamptz,
  requested_end_at timestamptz,
  status text NOT NULL DEFAULT 'Pending' CHECK (
    status IN (
      'Pending',
      'Accepted',
      'Rejected',
      'Cancelled',
      'In Progress',
      'Completed — Awaiting Confirmation',
      'Confirmed',
      'Disputed'
    )
  ),
  dispute_reason text,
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

ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS work_post_id uuid REFERENCES public.work_posts(id) ON DELETE CASCADE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS worker_listing_id uuid REFERENCES public.worker_listings(id) ON DELETE CASCADE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '';
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS requested_start_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS requested_end_at timestamptz;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS dispute_reason text;

-- Prevent duplicate active/pending applications or hire requests for the same target
CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_unique_job_target
  ON public.requests (sender_id, work_post_id)
  WHERE work_post_id IS NOT NULL AND status IN ('Pending', 'Accepted', 'In Progress', 'Completed — Awaiting Confirmation');

CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_unique_worker_target
  ON public.requests (sender_id, worker_listing_id)
  WHERE worker_listing_id IS NOT NULL AND status IN ('Pending', 'Accepted', 'In Progress', 'Completed — Awaiting Confirmation');

CREATE INDEX IF NOT EXISTS idx_requests_participants
  ON public.requests (sender_id, receiver_id, status);

CREATE INDEX IF NOT EXISTS idx_requests_schedule_lookup
  ON public.requests (status, requested_start_at, requested_end_at)
  WHERE status IN ('Accepted', 'In Progress', 'Completed — Awaiting Confirmation');

ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;

-- Add work_posts SELECT policy now that public.requests exists
DROP POLICY IF EXISTS "work_posts_select_visible" ON public.work_posts;
CREATE POLICY "work_posts_select_visible"
  ON public.work_posts FOR SELECT
  TO authenticated
  USING (
    (status = 'Open' AND filled_count < workers_required)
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
  WITH CHECK (auth.uid() = user_id AND filled_count = 0 AND currency_code = 'INR');

DROP POLICY IF EXISTS "work_posts_update_own" ON public.work_posts;
CREATE POLICY "work_posts_update_own"
  ON public.work_posts FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND currency_code = 'INR');

DROP POLICY IF EXISTS "work_posts_delete_own" ON public.work_posts;
CREATE POLICY "work_posts_delete_own"
  ON public.work_posts FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "requests_select_participants" ON public.requests;
CREATE POLICY "requests_select_participants"
  ON public.requests FOR SELECT
  TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

-- Force all mutations through validated SECURITY DEFINER RPCs so participants cannot forge status or bypass locks
DROP TRIGGER IF EXISTS trg_requests_updated_at ON public.requests;
CREATE TRIGGER trg_requests_updated_at
  BEFORE UPDATE ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. NOTIFICATIONS (owner-only read and mark-as-read)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid REFERENCES public.requests(id) ON DELETE CASCADE,
  notification_type text NOT NULL CHECK (
    notification_type IN (
      'application_received',
      'hire_request_received',
      'request_accepted',
      'request_rejected',
      'assignment_cancelled',
      'work_started',
      'completion_submitted',
      'completion_confirmed',
      'work_disputed'
    )
  ),
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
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
-- 9. SECURE ATOMIC WORKFLOW RPCs (Availability, Vacancies, Notifications, Privacy)
-- ============================================================================

-- 9A. Create an application or hiring request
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
  v_req public.requests;
  v_job public.work_posts;
  v_listing public.worker_listings;
  v_sender_name text;
  v_notif_type text;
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
    RAISE EXCEPTION 'INVALID_TARGET: Specify either a job post or a worker listing.';
  END IF;

  IF v_end IS NOT NULL AND v_start IS NOT NULL AND v_end <= v_start THEN
    RAISE EXCEPTION 'INVALID_SCHEDULE: End time must be after start time.';
  END IF;

  SELECT display_name INTO v_sender_name
  FROM public.public_profiles
  WHERE user_id = v_uid;
  v_sender_name := COALESCE(v_sender_name, 'A LOCAL JOB user');

  IF p_work_post_id IS NOT NULL THEN
    SELECT * INTO v_job
    FROM public.work_posts
    WHERE id = p_work_post_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Job post does not exist.';
    END IF;
    IF v_job.user_id = v_uid THEN
      RAISE EXCEPTION 'SELF_REQUEST: You cannot apply to your own job post.';
    END IF;
    IF v_job.status <> 'Open' OR v_job.filled_count >= v_job.workers_required THEN
      RAISE EXCEPTION 'NO_VACANCY: This job post is no longer accepting applications.';
    END IF;

    v_receiver_id := v_job.user_id;
    v_start := COALESCE(v_start, v_job.start_at);
    v_end := COALESCE(v_end, v_job.end_at);
    v_notif_type := 'application_received';
    v_notif_title := 'New Job Application';
    v_notif_msg := v_sender_name || ' applied for "' || v_job.title || '".';
  ELSE
    SELECT * INTO v_listing
    FROM public.worker_listings
    WHERE id = p_worker_listing_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Worker listing does not exist.';
    END IF;
    IF v_listing.user_id = v_uid THEN
      RAISE EXCEPTION 'SELF_REQUEST: You cannot send a hiring request to yourself.';
    END IF;
    IF v_listing.status <> 'Active' OR v_listing.accepting_requests = false THEN
      RAISE EXCEPTION 'LISTING_UNAVAILABLE: This worker listing is not accepting requests.';
    END IF;

    v_receiver_id := v_listing.user_id;
    v_notif_type := 'hire_request_received';
    v_notif_title := 'New Hiring Request';
    v_notif_msg := v_sender_name || ' requested your ' || v_listing.trade_category || ' listing (' || v_listing.occupation_title || ').';
  END IF;

  INSERT INTO public.requests (
    sender_id,
    receiver_id,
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
    p_work_post_id,
    p_worker_listing_id,
    COALESCE(trim(p_message), ''),
    v_start,
    v_end,
    'Pending'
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
    v_notif_type,
    v_notif_title,
    v_notif_msg
  );

  RETURN v_req;
END;
$$;

-- 9B. Atomic request acceptance (checks vacancies + cross-trade worker double booking)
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
  IF v_req.status <> 'Pending' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only pending requests can be accepted (current status: %).', v_req.status;
  END IF;

  -- Determine the actual human worker UUID across all their trades
  IF v_req.work_post_id IS NOT NULL THEN
    v_worker_id := v_req.sender_id;
  ELSE
    v_worker_id := v_req.receiver_id;
  END IF;

  -- Serialize concurrent bookings for the same human worker across all trades
  PERFORM pg_advisory_xact_lock(hashtext('localjob_worker_' || v_worker_id::text));

  PERFORM set_config('localjob.internal_rpc', 'true', true);

  IF v_req.work_post_id IS NOT NULL THEN
    SELECT * INTO v_job
    FROM public.work_posts
    WHERE id = v_req.work_post_id
    FOR UPDATE;

    IF NOT FOUND OR v_job.status <> 'Open' OR v_job.filled_count >= v_job.workers_required THEN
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

  -- Cross-trade double-booking overlap check when schedule window is present
  IF v_new_start IS NOT NULL AND v_new_end IS NOT NULL THEN
    SELECT COUNT(*) INTO v_conflict_count
    FROM public.requests r
    LEFT JOIN public.work_posts wp ON wp.id = r.work_post_id
    WHERE r.id <> v_req.id
      AND r.status IN ('Accepted', 'In Progress', 'Completed — Awaiting Confirmation')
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
  WHERE user_id = v_uid;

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
    COALESCE(v_actor_name, 'Participant') || ' accepted your request. Contact details are now unlocked.'
  );

  RETURN v_req;
END;
$$;

-- 9C. Atomic status transitions (reject, cancel, start, complete, confirm, dispute)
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
    v_worker_id := v_req.sender_id;
    v_hirer_id := v_req.receiver_id;
  ELSE
    v_worker_id := v_req.receiver_id;
    v_hirer_id := v_req.sender_id;
  END IF;

  v_other_id := CASE WHEN v_uid = v_req.sender_id THEN v_req.receiver_id ELSE v_req.sender_id END;

  SELECT display_name INTO v_actor_name
  FROM public.public_profiles
  WHERE user_id = v_uid;
  v_actor_name := COALESCE(v_actor_name, 'Participant');

  PERFORM set_config('localjob.internal_rpc', 'true', true);

  IF p_next_status = 'Rejected' THEN
    IF v_uid <> v_req.receiver_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the recipient can reject a request.';
    END IF;
    IF v_req.status <> 'Pending' THEN
      RAISE EXCEPTION 'INVALID_STATE: Only pending requests can be rejected.';
    END IF;
    v_notif_type := 'request_rejected';
    v_notif_title := 'Request Declined';
    v_notif_msg := v_actor_name || ' declined your request.';

  ELSIF p_next_status = 'Cancelled' THEN
    IF v_req.status = 'Pending' AND v_uid <> v_req.sender_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the sender can cancel a pending request.';
    END IF;
    IF v_req.status NOT IN ('Pending', 'Accepted') THEN
      RAISE EXCEPTION 'INVALID_STATE: Only pending or accepted requests can be cancelled.';
    END IF;
    IF v_req.status = 'Accepted' AND v_req.work_post_id IS NOT NULL THEN
      UPDATE public.work_posts
      SET
        filled_count = GREATEST(0, filled_count - 1),
        status = CASE WHEN status = 'Filled' THEN 'Open' ELSE status END
      WHERE id = v_req.work_post_id;
    END IF;
    v_notif_type := 'assignment_cancelled';
    v_notif_title := 'Assignment Cancelled';
    v_notif_msg := v_actor_name || ' cancelled the work assignment.';

  ELSIF p_next_status = 'In Progress' THEN
    IF v_req.status <> 'Accepted' THEN
      RAISE EXCEPTION 'INVALID_STATE: Work can only start from Accepted status.';
    END IF;
    v_notif_type := 'work_started';
    v_notif_title := 'Work Started';
    v_notif_msg := v_actor_name || ' marked the assignment as In Progress.';

  ELSIF p_next_status = 'Completed — Awaiting Confirmation' THEN
    IF v_uid <> v_worker_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the assigned worker can mark work as completed.';
    END IF;
    IF v_req.status <> 'In Progress' THEN
      RAISE EXCEPTION 'INVALID_STATE: Work must be In Progress before marking completed.';
    END IF;
    v_notif_type := 'completion_submitted';
    v_notif_title := 'Completion Submitted';
    v_notif_msg := v_actor_name || ' marked the work completed. Please review and confirm.';

  ELSIF p_next_status = 'Confirmed' THEN
    IF v_uid <> v_hirer_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the hirer can confirm completed work.';
    END IF;
    IF v_req.status <> 'Completed — Awaiting Confirmation' THEN
      RAISE EXCEPTION 'INVALID_STATE: Completion can only be confirmed after worker submits completion.';
    END IF;
    UPDATE public.public_profiles
    SET verified_completed_count = verified_completed_count + 1
    WHERE user_id = v_worker_id;
    v_notif_type := 'completion_confirmed';
    v_notif_title := 'Work Completion Confirmed';
    v_notif_msg := v_actor_name || ' confirmed completion of your work.';

  ELSIF p_next_status = 'Disputed' THEN
    IF v_uid <> v_hirer_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the hirer can report a completion issue.';
    END IF;
    IF v_req.status NOT IN ('In Progress', 'Completed — Awaiting Confirmation') THEN
      RAISE EXCEPTION 'INVALID_STATE: Issues can only be reported during or upon completion of work.';
    END IF;
    IF p_dispute_reason IS NULL OR char_length(trim(p_dispute_reason)) < 5 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Please provide a brief description of the issue (at least 5 characters).';
    END IF;
    v_notif_type := 'work_disputed';
    v_notif_title := 'Issue Reported';
    v_notif_msg := v_actor_name || ' reported an issue on the work assignment.';

  ELSE
    RAISE EXCEPTION 'INVALID_STATE: Unsupported target status %', p_next_status;
  END IF;

  UPDATE public.requests
  SET
    status = p_next_status,
    dispute_reason = CASE WHEN p_next_status = 'Disputed' THEN trim(p_dispute_reason) ELSE dispute_reason END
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

-- 9D. Secure contact reveal ONLY after acceptance and ONLY to request participants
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

  IF v_req.status NOT IN ('Accepted', 'In Progress', 'Completed — Awaiting Confirmation', 'Confirmed', 'Disputed') THEN
    RAISE EXCEPTION 'CONTACT_LOCKED: Contact details are revealed only after a request is accepted.';
  END IF;

  v_other_id := CASE WHEN v_req.sender_id = v_uid THEN v_req.receiver_id ELSE v_req.sender_id END;

  RETURN QUERY
  SELECT
    pp.user_id,
    pp.display_name,
    p.phone,
    p.email
  FROM public.public_profiles pp
  JOIN public.profiles p ON p.id = pp.user_id
  WHERE pp.user_id = v_other_id;
END;
$$;

-- Restrict RPC execute grants to authenticated users
REVOKE ALL ON FUNCTION public.create_work_request(uuid, uuid, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_work_request(uuid, uuid, text, timestamptz, timestamptz) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_work_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_work_request(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.transition_request_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_request_status(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_request_contact_details(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_request_contact_details(uuid) TO authenticated;

-- ============================================================================
-- 10. SUPABASE STORAGE BUCKET & RLS POLICIES (localjob-images)
-- ============================================================================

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

-- ============================================================================
-- 11. LEGACY COLUMN COMPATIBILITY, EXPLICIT GRANTS, BACKFILL & SCHEMA RELOAD
-- ============================================================================

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND is_nullable = 'NO'
      AND column_default IS NULL
      AND (
        (table_name = 'profiles' AND column_name NOT IN ('id', 'phone', 'email', 'created_at', 'updated_at'))
        OR
        (table_name = 'public_profiles' AND column_name NOT IN ('user_id', 'display_name', 'city', 'locality', 'public_bio', 'verified_completed_count', 'updated_at'))
        OR
        (table_name = 'work_posts' AND column_name NOT IN ('id', 'user_id', 'title', 'description', 'trade_category', 'required_skills', 'location', 'city', 'area', 'payment_amount_per_worker', 'currency_code', 'payment_unit', 'duration', 'workers_required', 'filled_count', 'schedule_type', 'start_at', 'end_at', 'status', 'created_at', 'updated_at'))
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL', rec.table_name, rec.column_name);
  END LOOP;
END;
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.public_profiles,
  public.worker_listings,
  public.work_posts,
  public.requests,
  public.notifications
TO authenticated;

GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Backfill base profile rows for users who registered before running this migration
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
