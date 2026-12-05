# LOCAL JOB — Find Work. Find People.

Hyper-local employment platform connecting skilled local workers (electricians, plumbers, carpenters, painters, cleaners, construction helpers, technicians) directly with homeowners, contractors, and businesses—with zero middleman commissions and transparent per-worker Indian Rupee (`₹`) rates.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide React
- **Backend / BaaS**: Supabase (Auth, PostgreSQL with Row Level Security, Atomic PostgreSQL RPCs, Storage)
- **Languages**: English, Kannada (`ಕನ್ನಡ`), Hindi (`हिन्दी`)
- **Deployment**: GitHub + Netlify SPA (`netlify.toml` and `public/_redirects`)

## Key Implemented Safeguards

- **Single Account, Dual Capabilities**: One authenticated Supabase account (`auth.uid()`) can own multiple trade worker listings, post job requirements, apply for work, and hire workers without switching accounts.
- **Strict Per-Worker INR Payment System**: All worker listings and job posts specify payment **per worker** in Indian Rupees (`INR` / `₹`) across `Per Hour`, `Per Day`, `Per Job`, and `Per Month`. Job posts automatically compute `estimated_total = payment_amount_per_worker × workers_required` and require explicit rate confirmation before posting.
- **Atomic Vacancy & Cross-Trade Double-Booking Prevention**: `accept_work_request` uses PostgreSQL row and advisory locks (`pg_advisory_xact_lock`) to enforce remaining job vacancies and prevent overlapping time-slot bookings across *all* trades belonging to the same worker.
- **Contact Privacy**: Private phone numbers and emails are stored in owner-only `profiles` and revealed only through `get_request_contact_details` after a request is accepted, strictly to the two participants.
- **Image Uploads**: Profile avatars and worker listing photos upload directly to the `localjob-images` Supabase Storage bucket under `<user_id>/<unique_filename>` (JPEG, PNG, WebP up to 5 MB).

---

## Setup & Deployment Guide

### 1. Install Dependencies

```bash
npm install
```

### 2. Create a Supabase Project

1. Sign in at [supabase.com](https://supabase.com) and create a new project.
2. Open **Project Settings → API** and copy:
   - **Project URL** (`VITE_SUPABASE_URL`)
   - **anon / public key** (`VITE_SUPABASE_ANON_KEY`) — never expose the `service_role` key in frontend code or `.env`.

### 3. Run the SQL Migration & Configure Storage

1. Open the **SQL Editor** in your Supabase dashboard.
2. Copy the entire contents of `supabase/migrations/001_localjob_schema.sql` and run it.
3. This single migration creates:
   - Tables (`profiles`, `public_profiles`, `worker_listings`, `work_posts`, `requests`, `notifications`)
   - Constraints, unique active-trade index, search indexes, and triggers
   - Row Level Security policies on every table
   - Atomic RPC functions (`create_work_request`, `accept_work_request`, `transition_request_status`, `get_request_contact_details`)
   - The `localjob-images` public Storage bucket (5 MB limit, JPEG/PNG/WebP) and folder-scoped Storage RLS policies
4. (Optional) In **Database → Replication**, enable Realtime on `public.notifications` if you want instant push updates while a tab stays open.

### 4. Configure Environment Variables

Copy `.env.example` to `.env` locally (do **not** commit `.env` to GitHub):

```bash
cp .env.example .env
```

Fill in your values:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

### 5. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000`.

### 6. Verify Typecheck, Tests & Production Build

```bash
npm run typecheck
npm run lint
npx --yes tsx --test src/utils/*.test.ts
npm run build
```

### 7. Deploy to Netlify

1. Push this repository to GitHub (make sure `.env` is ignored via `.gitignore`).
2. In Netlify, choose **Add new site → Import an existing project** and connect your GitHub repository.
3. Netlify reads `netlify.toml` automatically:
   - **Build command**: `npm run build`
   - **Publish directory**: `dist`
4. Add environment variables in **Site configuration → Environment variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Deploy the site.
6. **Important Supabase Auth URL Configuration**:
   - In Supabase Dashboard → **Authentication → URL Configuration**:
     - Set **Site URL** to your live Netlify URL (e.g. `https://your-site.netlify.app`).
     - Add `https://your-site.netlify.app/**` and `http://localhost:3000/**` to **Redirect URLs** so email confirmation and password reset links redirect cleanly.
