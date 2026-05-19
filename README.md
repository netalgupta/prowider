# Prowider — Mini Lead Distribution System

A production-grade full-stack lead generation and distribution platform.

---

## Live Demo

> Add your Railway/Render URL here after deployment.

---

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Framework | Next.js 14 (App Router) | Full-stack SSR + API routes in one repo |
| Database | PostgreSQL | ACID transactions, advisory locks, row-level locking |
| ORM | Prisma | Type-safe queries, DB schema management |
| Validation | Zod | Runtime input validation with TypeScript inference |
| Real-time | Polling + SSE | Polling is the guaranteed path; SSE delivers instant updates on persistent servers |

---

## Local Setup

### Prerequisites

- Node.js 18+
- PostgreSQL 14+ running locally (or a hosted DB from Neon, Supabase, Railway)

### 1. Clone & install

```bash
git clone https://github.com/YOUR_USERNAME/prowider.git
cd prowider
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your database URL
```

`.env`:
```
DATABASE_URL="postgresql://postgres:password@localhost:5432/prowider"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

### 3. Set up database

```bash
# Push schema to DB (creates all tables + constraints)
npx prisma db push

# Seed: inserts 3 services, 8 providers, 3 allocation state rows
npx prisma db seed
```

Or in one command:
```bash
npm run db:setup
```

### 4. Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Deployment (Railway — Recommended)

> **Why Railway, not Vercel?**
> Vercel runs serverless functions. Each HTTP request runs in an isolated process.
> The SSE broadcaster uses in-process memory. On Vercel, `/api/leads` and `/api/sse`
> would be in different process instances — SSE pushes would never reach clients.
> Railway runs a persistent Node.js server where all requests share one process.
> The dashboard also polls every 3 seconds as a guaranteed fallback on any platform.

### Steps

1. Push to GitHub
2. Create a new Railway project → "Deploy from GitHub"
3. Add a PostgreSQL service in Railway
4. Set environment variables:
   - `DATABASE_URL` → copy from Railway PostgreSQL service
   - `NEXT_PUBLIC_APP_URL` → your Railway deployment URL
5. After first deploy, open the Railway shell and run:
   ```bash
   npx prisma db push
   npx prisma db seed
   ```

The `railway.toml` in the repo configures build and start commands automatically.

### Alternative: Render

A `render.yaml` is included. Connect your GitHub repo in Render's dashboard.
Set `DATABASE_URL` and `NEXT_PUBLIC_APP_URL` in Render's environment variables.

---

## Routes

| Route | Description |
|---|---|
| `/` | Home — system overview and allocation rules |
| `/request-service` | Customer lead submission form |
| `/dashboard` | Real-time provider dashboard |
| `/test-tools` | Internal testing panel (webhook simulation, stress test) |
| `POST /api/leads` | Create a lead + trigger allocation |
| `GET /api/providers` | All providers with full assignment history |
| `GET /api/services` | Available services (for dropdown) |
| `GET /api/sse` | SSE event stream for real-time enhancement |
| `POST /api/webhook` | Idempotent quota-reset webhook |
| `POST /api/test/bulk-leads` | Generate 10 concurrent leads (stress test) |

---

## Architecture

### 1. Allocation Algorithm

Each new lead is assigned to exactly **3 providers**.

**Step 1 — Mandatory providers** (spec-defined, always assigned first if quota > 0):

| Service | Mandatory |
|---|---|
| Service 1 | Provider 1 |
| Service 2 | Provider 5 |
| Service 3 | Provider 1 AND Provider 4 |

**Step 2 — Fill remaining slots from pool via round-robin:**

| Service | Pool | Pool slots needed |
|---|---|---|
| Service 1 | [2, 3, 4] | 2 |
| Service 2 | [6, 7, 8] | 2 |
| Service 3 | [2, 3, 5, 6, 7, 8] | 1 |

**Round-robin pointer:**

One `allocation_states` row per service stores a `pool_index` integer. Each allocation reads the pointer, selects eligible providers starting there (skipping quota-exhausted ones), then advances the pointer past the last selected provider. Stored in DB — survives server restarts.

The `roundRobinPick` function is pure: all state is passed in, making it isolated and unit-testable.

**Walkthrough (Service 1, pool = [2, 3, 4]):**
```
Lead 1: pointer=0 → picks P2, P3 → pointer=2
Lead 2: pointer=2 → picks P4, P2 → pointer=1  (wraps)
Lead 3: pointer=1 → picks P3, P4 → pointer=0
Lead 4: pointer=0 → picks P2, P3 → ...        (perfectly rotated)
```

---

### 2. Concurrency

The biggest correctness challenge: two requests for the same service arriving simultaneously. Without protection, both could read `pointer=0` and both pick the same providers.

**Solution: three-layer locking inside a single PostgreSQL transaction.**

```
BEGIN (REPEATABLE READ isolation)
  pg_advisory_xact_lock(serviceId)        ← serializes same-service allocations
  SELECT ... FOR UPDATE on allocation_states row
  SELECT ... FOR UPDATE on provider rows (sorted by ID ascending — no deadlock)
  ── read quotas ──
  ── run roundRobinPick (pure function) ──
  INSERT lead_assignments
  UPDATE providers (decrement quota, increment leadsReceived)
  UPDATE allocation_states (advance pointer)
COMMIT
```

- **Advisory lock:** `pg_advisory_xact_lock(serviceId)` blocks until the lock is free, then auto-releases on commit/rollback. Concurrent Service 1 and Service 2 allocations don't block each other.
- **FOR UPDATE in ID order:** Prevents deadlocks when multiple services share pool providers.
- **REPEATABLE READ:** Prevents phantom reads within the transaction.
- **One atomic commit:** Partial state (assignment without pointer advance, or quota decrement without assignment) is impossible.

---

### 3. Webhook Idempotency

**Strategy: atomic insert on idempotency key.**

```
POST /api/webhook { idempotencyKey: "k", action: "reset_quota" }

First call:
  INSERT INTO webhook_events (id="k", action="reset_quota")  → succeeds
  → execute quota reset
  → return { idempotent: false }

Second+ call (same "k"):
  INSERT INTO webhook_events (id="k", action="reset_quota")  → P2002 unique violation
  → skip action entirely
  → return { idempotent: true }
```

There is no check-then-act gap. The uniqueness check and insert are the same database operation — immune to concurrent duplicate calls.

---

### 4. Duplicate Lead Prevention

`@@unique([phone, serviceId])` on the `leads` table.

- Same phone + same service → `P2002` from PostgreSQL → `409 Conflict` from API
- Works even under simultaneous duplicate submissions (DB constraint is atomic)
- Frontend validation is supplementary — the database is the authority

---

### 5. Real-Time Dashboard

**Dual-path design:**

```
Browser
  ├─ Polling every 3s to GET /api/providers   ← always works, guaranteed
  └─ SSE connection to GET /api/sse           ← enhancement on persistent servers
       │
       └─ On lead_assigned event:
            → immediate fetchProviders() instead of waiting for next poll tick
```

The dashboard detects new lead IDs on each fetch, plays entry animations on newly arrived leads, and flashes the affected provider cards.

If SSE drops (serverless, proxy timeout, network blip), the polling loop continues uninterrupted. The UI shows whether it's running in SSE or polling mode.

---

### 6. Database Schema

```
services              providers              leads
────────              ─────────              ─────
id PK                 id PK                  id PK
name UNIQUE           name UNIQUE            name
                      monthly_quota          phone
                      leads_received         city
                                             service_id FK
                                             description
                                             created_at
                                             UNIQUE(phone, service_id)

lead_assignments              allocation_states      webhook_events
────────────────              ─────────────────      ──────────────
id PK                         id PK                  id PK  ← idempotency key
lead_id FK                    service_id FK UNIQUE    action
provider_id FK                pool_index              processed_at
assigned_at                   updated_at              metadata
UNIQUE(lead_id, provider_id)
```

---

## Test Coverage (Manual)

| Scenario | Expected | How handled |
|---|---|---|
| Same phone + same service | 409 Conflict | `@@unique([phone, serviceId])` at DB level |
| Same phone + different service | 201 Created | Allowed by design |
| 10 simultaneous leads | All succeed, correct allocation | Advisory lock + FOR UPDATE serialization |
| Webhook called 10x same key | Quota resets once | Atomic insert idempotency |
| Dashboard open while lead submitted | Updates within 3s (polling) or instantly (SSE) | Dual-path real-time |
| Provider quota hits 0 | Skipped in allocation | Quota check inside locked transaction |
| Server restart | Pointer and quotas preserved | All state in DB |
| Mandatory provider at quota | Skipped, extra slot filled from pool | Allocation engine handles gracefully |

---

## Project Structure

```
prowider/
├── railway.toml               # Railway deployment config
├── render.yaml                # Render alternative deployment
├── prisma/
│   ├── schema.prisma          # Full DB schema with all constraints
│   └── seed.ts                # Inserts services, providers, allocation states
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── leads/route.ts           # POST — create lead + allocate
│   │   │   ├── providers/route.ts       # GET — all providers with assignments
│   │   │   ├── services/route.ts        # GET — available services
│   │   │   ├── sse/route.ts             # GET — SSE event stream
│   │   │   ├── webhook/route.ts         # POST — idempotent quota reset
│   │   │   └── test/bulk-leads/route.ts # POST — 10 concurrent leads
│   │   ├── dashboard/page.tsx           # Real-time provider dashboard
│   │   ├── request-service/page.tsx     # Customer enquiry form
│   │   ├── test-tools/page.tsx          # Webhook + stress test UI
│   │   ├── layout.tsx
│   │   ├── page.tsx                     # Home
│   │   └── globals.css
│   ├── lib/
│   │   ├── allocation.ts    # Round-robin engine + locking strategy
│   │   ├── leads.ts         # Lead creation service
│   │   ├── prisma.ts        # Singleton Prisma client
│   │   ├── sse.ts           # In-process SSE broadcaster
│   │   └── validation.ts    # Zod schemas
│   └── types/index.ts       # Shared TypeScript interfaces
├── tsconfig.json
└── tsconfig.seed.json        # CommonJS config for ts-node seed execution
```
