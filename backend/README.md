# Queen Arit Circle – Game Centre backend

Independent Node/Express + **PostgreSQL** service. It owns every piece of Game Centre
data: challenges, questions, attempts, scoring, leaderboards, history, admin operations and
audit log. **It ships with no data**: no challenges, no players. Nothing is generated
automatically; an admin must create and publish every challenge.

Requires Node 20+ and PostgreSQL 13+ (tested on PostgreSQL 16). Designed for Render (API) + Neon (database);
see `../DEPLOY.md` for the step-by-step hosting guide. The original project had no backend, database or
login system, so `gc_users` is the only user store; map it onto your main membership table later via
`gc_users.external_id`.

## Database
`database/schema.sql` creates structure only (zero rows). `database/triggers.sql` is an optional
database-level copy of the "exactly 5 questions" publish rule (the API enforces it either way).

```bash
cd backend
cp .env.example .env          # set DATABASE_URL and a long JWT_SECRET
npm install
npm run db:migrate            # applies schema.sql (+ triggers.sql); does nothing if the tables already exist
npm run create-admin -- you@example.com "Your Name" 'a-strong-password'
npm start                     # http://localhost:4000
```
Instead of `db:migrate` you can run `psql "$DATABASE_URL" -f database/schema.sql` or paste the file into
Neon's SQL Editor.

The API is a long-running Node process, so it needs a host that runs Node (Render, Railway, Fly, a VPS …).
Point the frontend at it with `VITE_QAC_API_URL`.

## Environment
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | `postgresql://user:password@host/database?sslmode=require` (Neon: pooled string for the API, direct string for migrations) |
| `DB_SSL` | `true` to force TLS when the URL has no `sslmode` |
| `JWT_SECRET` | ≥ 16 chars; signs login tokens |
| `PORT` | default 4000 (Render sets it for you) |
| `CORS_ORIGINS` | comma-separated frontend origins, no trailing slash |
| `ADMIN_REGISTRATION_TOKEN` | Secret invitation code (24+ chars) that lets someone create an **administrator** account from the hidden admin page. Empty/unset = admin sign-up closed (endpoint returns 404). Set it only while onboarding admins |
| `ALLOW_REGISTRATION` | `false` to close public sign-up |
| `TRUST_PROXY` | `1` behind a reverse proxy (correct client IPs for rate limits) |
| `MIN_PLAUSIBLE_MS` | attempts faster than this are marked invalid |
| `GAME_TIMEZONE` | IANA zone that defines "today" for the Game of the Day (e.g. `Africa/Lagos`). Default `UTC` |

## Game of the Day states

`GET /api/game/overview` returns `today.state`, derived from the real lifecycle (never from hiding the game):

- `live`: a published game is open and playable.
- `upcoming`: a published game exists for today and has not opened (preview + countdown).
- `completed`: today's game has closed. It stays visible all day with its title, run window, winner, player count and final leaderboard preview. `summary.finalized` is true only when no attempt is still inside its time allowance.
- `none`: no published game exists for today (the only time the empty state shows). Drafts are never returned.

"Today" is the calendar day in `GAME_TIMEZONE`.

## Rules enforced server-side
- Only `published` challenges inside `starts_at..closes_at` are visible or playable; drafts are admin-only.
- Publishing requires exactly 5 questions, each with ≥2 options and exactly 1 correct (API, plus optional trigger).
- Published windows may not overlap (serialised with a transaction-scoped advisory lock); one challenge per date.
- Timing uses the database clock (UTC); durations are computed server-side; attempts past the time limit (+3s grace) are timed out.
- One open attempt per user per challenge (partial unique index); attempt limits enforced; option order shuffled per attempt.
- Correct answers of missed questions stay hidden until the challenge closes.
- Ranking: perfect score only, then fastest time, then earliest submission (`gc_leaderboard` view).
- Admin routes require a DB-verified admin role on every request; changes are written to `gc_audit_log`.
- Admin accounts can be created only (a) with `npm run create-admin`, or (b) via `POST /api/auth/admin/register` when the server has `ADMIN_REGISTRATION_TOKEN` set and the request carries it as `inviteCode`. Public `POST /api/auth/register` always creates `member`s and ignores any `role` field. `POST /api/auth/admin/login` rejects non-admin accounts with the same error as a wrong password. Both are rate limited per IP and admin registration is audited (`admin.register`).

## API
Auth: `POST /api/auth/register|login`, `POST /api/auth/admin/register|login`, `GET|PATCH /api/auth/me`
Game: `GET /api/game/overview|today|challenges|history`, `GET /api/game/challenges/:id/leaderboard|result`,
`POST /api/game/challenges/:id/attempts`, `GET /api/game/challenges/:id/attempts/active`, `POST /api/game/attempts/:id/answers`
Admin: `GET|POST /api/admin/challenges`, `GET|PUT|DELETE /api/admin/challenges/:id`,
`POST /api/admin/challenges/:id/publish|unpublish|close`, `GET /api/admin/challenges/:id/results`, `GET /api/admin/audit`
Health: `GET /api/health`

## API
Auth: `POST /api/auth/register|login`, `POST /api/auth/admin/register|login`, `GET|PATCH /api/auth/me`
Game: `GET /api/game/overview|today|challenges|history`, `GET /api/game/challenges/:id/leaderboard|result`,
`POST /api/game/challenges/:id/attempts`, `GET /api/game/challenges/:id/attempts/active`, `POST /api/game/attempts/:id/answers`
Admin: `GET|POST /api/admin/challenges`, `GET|PUT|DELETE /api/admin/challenges/:id`,
`POST /api/admin/challenges/:id/publish|unpublish|close`, `GET /api/admin/challenges/:id/results`, `GET /api/admin/audit`
Health: `GET /api/live` (no database; used by Render's health check), `GET /api/health` (checks the database)

## Tests
`TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/scratch_db npm test` runs 11 integration tests against a
real PostgreSQL database. **It drops and recreates the `gc_*` tables there**, so use a scratch database, never your real one.

## Limitations
- Tested on PostgreSQL 16 only, against a local server. It has not been run against Neon or Render themselves.
- The rate limiter is in-memory (per instance); use a shared store or gateway limits if you scale horizontally.
- A challenge can only be deleted while it is a draft with no attempts.


## Bulk question import

Admins can upload one document with many questions (Admin → **Import questions**). The server extracts the questions,
the admin reviews and edits them, and on approval they are spread over consecutive **draft** days of at most 5 questions.

- Endpoints (all admin-only, under `/api/admin/imports`): `GET /config`, `POST /parse?name=<file>` (raw file body, processed
  in memory and never stored), `POST /plan` (dry run: validation flags + day plan), `POST /commit` (one transaction;
  idempotent on the client-generated `importId`).
- Formats: PDF (text-based), DOCX (including Word/Google-Docs list numbering), CSV/TSV, TXT/Markdown. File type is detected from
  the content, not the extension. Scanned PDFs are refused (no OCR). Google Docs links cannot be read: download as DOCX or PDF.
- Limits mirror the existing editor (question 8-300, option <=120, 2-5 options, explanation <=240). Nothing is truncated:
  over-long text is flagged for the admin to edit. A missing or ambiguous correct answer is never guessed.
- A day needs exactly 5 questions to be published (unchanged). A final day with fewer is created as a draft and cannot be
  published until it is completed in the Challenges tab.
- Database: one new table, `gc_question_imports` (`database/migrations/001_question_imports.sql`; `npm run db:migrate`
  applies it to existing databases and is safe to re-run).
- Env (optional): `IMPORT_MAX_FILE_BYTES` (5 MB), `IMPORT_MAX_QUESTIONS` (500), `IMPORT_MAX_PDF_PAGES` (200),
  `IMPORT_PARSE_PER_MINUTE` / `IMPORT_COMMIT_PER_MINUTE` (20).
