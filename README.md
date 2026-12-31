# Flasho Operations

Standalone, private home-services operations console built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Lucide Icons**, **Supabase PostgreSQL**, and **Supabase Auth**.

- **No integration** with the main Flasho customer app.
- **No public signup**, no customer portal, no worker logins.
- **Single authorized admin** enforced by both Next.js middleware/API guards and PostgreSQL Row Level Security (RLS).
- **Currency & Timezone:** INR stored strictly as integer **paise** (`BIGINT`); timestamps displayed in `Asia/Kolkata` (IST).
- **GST:** Disabled by default unless explicitly enabled in Settings.

---

## Core Operational Flow

Call / WhatsApp customer → **Record Order** → **Assign available worker** (with skill filter & overlap warning) → **Start & Complete job** → **Generate numbered invoice** → **Record manual customer payment** (partial/full, Cash/UPI/Bank/Other) → **Commission & worker payable calculated** → **Record worker settlement** allocated to completed orders.

---

## 1. Local Setup

### Prerequisites
- Node.js 20+
- A Supabase project (free tier works well for single-admin ops)

### Install & Configure
```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local`:
```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
ADMIN_EMAIL=your-admin-email@example.com
TZ=Asia/Kolkata
```

> Never commit `.env.local` or secret keys.

---

## 2. Database Migrations & Strict RLS

Apply the SQL migrations in order using the **Supabase SQL Editor** (or Supabase CLI `supabase db push`):

1. `supabase/migrations/0001_initial_schema.sql`
   - All business tables using `BIGINT` integer paise.
   - Historical snapshots on `orders` and `invoices` so editing service prices/commissions never alters past records.
   - Atomic `SECURITY DEFINER` RPC functions:
     - `allocate_order_number()`
     - `generate_order_invoice(p_order_id, p_lines, p_notes)` — unique sequential invoice numbering
     - `record_customer_payment(...)` — idempotency key + overpayment guard
     - `reverse_customer_payment(...)` — auditable reversal entries (no silent deletion)
     - `record_worker_settlement(...)` — validates completed status, ownership, and remaining payable per order
2. `supabase/migrations/0002_rls_policies.sql`
   - Enables and forces RLS on **every** table.
   - Revokes all table/RPC privileges from `anon` and `PUBLIC`.
   - Restricts all reads/writes to `authenticated` users who exist in `public.admin_users`.
3. *(Optional, dev/local only)* `supabase/migrations/0003_seed_dev.sql`
   - Sample categories, services, workers, and customers for isolated testing. **Do not run on production.**

### Create the Single Authorized Admin User
1. In **Supabase Dashboard → Authentication → Providers → Email**, disable **Confirm email** only if you prefer instant local testing, and **disable public signups** under **Authentication → Settings → Enable Sign Ups (OFF)**.
2. In **Authentication → Users → Add User**, create your single admin account (email + strong password).
3. Copy the created user's UUID and insert it into `public.admin_users`:
   ```sql
   INSERT INTO public.admin_users (user_id, email, role)
   VALUES ('<PASTE_AUTH_USER_UUID>', 'your-admin-email@example.com', 'admin');
   ```

---

## 3. Running & Verifying

```bash
npm run dev         # Start local dev server at http://localhost:3000
npm run typecheck   # TypeScript strict check
npm run lint        # ESLint
npm test            # Vitest unit tests (money, commission, IST overlap, phone dedupe, CSV safety, Zod)
npm run build       # Production build
```

---

## 4. Backup & CSV Export

- Use **Reports → Export CSV** to download order-by-order reconciliation sheets (invoice #, billed, collected, customer due, commission, worker entitlement, settled, pending).
- For full database backups, use Supabase's built-in database backups or `pg_dump` against your Supabase Postgres connection string on a schedule.

---

## 5. Inexpensive Deployment

Recommended low-cost / free-tier stack (only deploy after explicit approval):
- **Database & Auth:** Supabase Free tier (or Pro if automated daily backups are needed later).
- **Web App Hosting:** Vercel Hobby/Pro or any Node.js host supporting Next.js App Router.
- Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `ADMIN_EMAIL`, and `TZ=Asia/Kolkata` as environment variables in your host.
- Do **not** deploy until you have verified migrations, RLS policies, and the single admin login.
