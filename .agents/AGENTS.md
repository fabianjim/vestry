# Vestry — Agent Guide

Vestry is a portfolio journal for casual, reflective investors. It connects portfolio history (prices, holdings, transactions, P/L) with the reasoning behind decisions (journal entries, tags, observations). It favors calm reflection over trading speed. It is not a brokerage, trading platform, real-time feed or source of investment advice; never add language or behavior that implies those.

## Working rules

- Explore the affected code, callers and tests before changing anything. When this guide and the code disagree, trust the code. Report the discrepancy and fix this guide if the fact was stale. Never redefine intended behavior to match a bug.
- Routine, reversible work inside the requested objective needs no extra approval. Briefly state the plan (what, where, why, how verified) before editing. Ask first for scope expansion, unresolved product decisions, destructive data changes, spending, publishing or deployment.
- Make the smallest change that solves the task, using existing patterns and dependencies. Do not silently fix unrelated problems; report them.
- Do not edit `README.md` unless asked.
- Paid AI calls and evaluations (hindsight's `--paid` evals, a real briefing) need explicit approval for each run. Offline and mocked checks do not.
- Update this file only when you learn something significant for future agents. Keep it concise and free of contradictions. Do not log task history here.

## Layout and commands

- `apps/web`: React 19, TypeScript, Vite, Tailwind v4, React Query, Recharts, D3. Deployed on Vercel.
- `services/api`: Spring Boot 3.5, Java 17, root package `me.vestry`, layered `controller → service → repository`. Deployed to AWS Elastic Beanstalk, PostgreSQL on Supabase.
- Run from the root: `make dev`, `make test`, `make build`; or `docker compose up --build` (needs `.env` from `.env.example`). Backend: `./mvnw` in `services/api` (never a global `mvn`). Frontend: `npm test -- --run`, `npm run build`, `npm run lint` in `apps/web`.
- `make dev` needs `services/api/src/main/resources/application-dev.properties` (template: `services/api/application.properties.example`). `make dev-ai` serves a mocked briefing from Vite and makes no AI calls.
- Tests: JUnit 5, Mockito, H2 (backend) and Vitest (frontend). Add a regression test for bug fixes. Add only tests that protect a distinct behavior; avoid bloat.

## Invariants (high-risk; verify carefully when touched)

**Deployment**
- The browser calls relative `/api/*`, which Vercel rewrites to EB over HTTPS at `api.vestry.me` (`apps/web/vercel.json`). Keep every API route under `/api`.
- Production is the EB environment `vestry-api-env`: Docker platform, single t4g.small (arm64), running `deploy/docker-compose.yml` (Caddy, vestry, hindsight's API and worker). Caddy terminates TLS for `api.vestry.me` and renews its Let's Encrypt certificate itself; plain http redirects to https.
- `aws.yml` runs after `Build and Test` passes on main: `deploy/push-image.sh` builds and pushes the arm64 image, then `deploy/deploy.sh` deploys the newest `vestry-api` and `hindsight` images from ECR, pinned by digest. Hindsight's CI runs the same scripts, so a push to either repo deploys both.
- EB writes its environment properties to `.env`. Vestry reads all of them; hindsight's services get only their `HINDSIGHT_*` values. `HINDSIGHT_DAILY_BUDGET_MICROS=0` turns AI off without a deploy.
- Keep `credentials: 'include'` and SSE `withCredentials`.
- `services/api/src/main/resources/db/core_read.sql` defines `core_read.journal_entries`, hindsight's only way to read vestry data. Its columns are a contract with hindsight. Postgres won't alter the type of a column a view uses, so a manual type change needs `drop view core_read.journal_entries` first; startup recreates it. Dropping it also drops the `hindsight` login's grant, so rerun hindsight's `scripts/runtime_role.sql` as `postgres` afterwards.
- The EB application `portfolio-monitor-api`, the environment's hostname `portfolio-monitor-api-env.eba-2mfreswk…` (which `api.vestry.me` is a CNAME to) and the `RDS_*` env vars are intentionally legacy. Do not rename them; that is an infrastructure migration.

**Auth**
- Custom session auth (BCrypt, servlet session). Everything except `/api/auth/**` requires login. CSRF is disabled.
- Treat changes to auth, cookies, CORS or proxying as security changes.

**Prices**
- Prices are hourly by design: intraday fetches on the hour 10:00–16:00 and an EOD fetch at 16:30, weekdays, `America/New_York`, skipping market holidays.
- SSE (`/api/events`) only signals "fetch completed, refresh". Do not add real-time prices or WebSockets.
- `TrackedStock` is a global ticker registry. `holderCount` drives scheduled fetching, and a ticker is removed at zero. Watchlist items are not price tracked.

**Portfolio math**
- The transaction ledger, not current holdings, is the source of past ownership.
- P/L uses average cost per ticker, processed chronologically.
- History uses INTRADAY and INITIAL observations (not EOD), bucketed to the minute. A point is emitted only when every held ticker has a price.
- `PortfolioServiceHistoryTest`, `PortfolioServiceTransactionTest` and `PortfolioServicePnLTest` encode these rules. Don't simplify the algorithm without proving partial sells, full sells, re-buys and missing prices.

**Demo mode**
- Visitors get an in-memory copy of the demo account. It is instance-local, has a 30-minute sliding idle timeout, is limited to three trades, and may use negative transaction IDs.
- Visitor changes must never persist to the template account. Review `LoginController`, `DemoSessionResolver`, `DemoSessionStore` and `DemoSessionService` together.

**AI briefings**
- Hindsight writes and stores the daily dashboard briefing (contract: `~/ves/briefing-integration.md`). `BriefingFactsService` captures the portfolio facts on the request thread; `DashboardDigestService` posts them on `briefingExecutor` and maps hindsight's latest briefing and today's attempt to the digest status.
- Hindsight allows one attempt per user per New York day and owns the budget, so `LIMITED` only appears once after a refused POST. The demo's briefing is scheduled (weekdays from 10:00 New York, retried through the hour); demo visitors only read it.

**Hindsight (AI service)**
- `HindsightClient` never throws; a blank `HINDSIGHT_URL` or `HINDSIGHT_SERVICE_TOKEN` turns it off. Page reads (`insights`, `latestBriefing`) use a 2 s timeout and a circuit breaker. Reflect with AI (`reflectionAid`) runs on a click, so it waits up to 45 s and skips the breaker.
- `ReflectionAidService` computes the facts hindsight sees (latest price, shares from the ledger, trades since) and picks the later entries; hindsight enforces the daily limits. Demo visitors only read the template account's saved aids (`reflectDemo`, mapped through `DemoSession.templateEntryIds`) and never cause a model call; `DemoScheduler` refreshes them nightly within hindsight's daily limit.
- The Insights page pairs Hindsight's backed behavior reports (`InsightsScheduler` runs morning-after checks at 04:00 New York for users with prior-day changes, and `DemoScheduler` skips unchanged demo runs) with deterministic per-entry results by type and tag from `InsightStatsService` (`/api/insights/stats`). With Hindsight off or unreachable, deterministic entry patterns still render.

## Frontend conventions

- Use `services/api.ts` for requests, `services/queries.ts` for query keys/options, and `services/queryUpdates.ts` for invalidation. `Login.tsx` and `Portfolio.tsx` still call `fetch` directly; don't copy that.
- Put reusable computation in `utils/` and stateful logic in `hooks/`, so chart transformations stay testable.
- The landing page tells one story from static fixtures in `components/landing/landingStory.ts`; every section reads from it, and the landing page never calls authenticated APIs.
- Design: dark-native and restrained.
  - Mostly achromatic with one cool-blue accent. Green and red are reserved for financial or status meaning.
  - Use the tokens in `src/index.css`, not hex values in components.
  - Font is Authentic Sans with weights `60/90/130/150` (body `90`; emphasize with `font-130`/`font-150`, not `font-bold`).
  - Motion should clarify state, never create urgency.
  - For dropdowns, reuse `GlassSelect` or the existing glass styling in `SectorBreakdown.tsx`/`TransactionHistory.tsx`.
- Do not add another charting library alongside Recharts and D3.
- Mobile (responsive web only, no PWA):
  - Below `md` the shell swaps sidebars for a top bar and bottom tab bar, and the document scrolls; from `md` up, `Layout` scrolls an inner pane. The Dashboard sidebar renders inline below `lg`.
  - Tailwind v4 `hover:` never fires on touch, so pair hover-only reveals with `pointer-coarse:`. Use `useMediaQuery` only when the rendered tree must differ.
  - Touch gestures are deliberate: one finger scrolls the page over the relationship graph (two fingers pan and zoom) and over the journal calendar (taps and sideways drags select).
  - `npm run test:e2e` (Playwright, `apps/web/e2e`) checks overflow at phone, tablet and desktop widths and the phone gestures. Workspace pages sign in to the demo account through the local API and skip without it.

## Agent skills

These conventions are written for the optional [mattpocock/skills](https://github.com/mattpocock/skills) plugin (slash commands like `/triage`), but apply to any agent working in this repo.

### Issue tracker

Issues live as local markdown files in `/Users/fabian/ves/vestry/.scratch/` (gitignored, so private; always use this absolute path, including from worktrees). See `.agents/docs/issue-tracker.md`.

### Triage labels

Default triage states, written as a `Status:` line in each issue file: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `.agents/docs/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root, created only when needed. See `.agents/docs/domain.md`.
