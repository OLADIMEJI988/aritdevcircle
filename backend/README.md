# Queen Arit Circle – Game Centre backend

Independent Node/Express + **MariaDB / MySQL** service. It owns every piece of Game Centre
data: challenges, questions, attempts, scoring, leaderboards, history, admin operations and
audit log. **It ships with no data**: no challenges, no players. Nothing is generated
automatically; an admin must create and publish every challenge.

Requires Node 20+ and MariaDB 10.4+ (tested on 10.11) or MySQL 8.0.16+.
The original project had no backend, database or login system, so `gc_users` is the only
user store; map it onto your main membership table later via `gc_users.external_id`.

## Database: import the SQL
1. Create an empty database (utf8mb4) in phpMyAdmin or your host panel, and a user for it.
2. phpMyAdmin → select the database → **Import** → choose `database/schema.sql`. Structure only, zero rows.
3. Optional hardening: then import `database/triggers.sql` (a database-level copy of the "exactly 5 questions" publish rule).
   Skip it if your host refuses triggers; the API enforces the same rule.

Command line alternative: `npm run db:migrate` applies both files to the database in `DATABASE_URL`
(it does nothing if the tables already exist).

## Run the API
```bash
cd backend
cp .env.example .env     # set DATABASE_URL (mysql://user:pass@host:3306/db) and a long JWT_SECRET
npm install
npm run create-admin -- you@example.com "Your Name" 'a-strong-password'
npm start                # http://localhost:4000
```
The API is a long-running Node process, so it needs a host that runs Node (a Node app on cPanel,
a VPS, Render, Railway, Fly …). A plain PHP-only shared host cannot run it. Point the frontend at
it with `VITE_QAC_API_URL`.

## Environment
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | `mysql://user:password@host:3306/database` |
| `DB_SSL` | `true` if your database host requires TLS |
| `JWT_SECRET` | ≥ 16 chars; signs login tokens |
| `PORT` | default 4000 |
| `CORS_ORIGINS` | comma-separated frontend origins |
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
- Published windows may not overlap (serialised with a named DB lock); one challenge per date.
- Timing uses the database clock (UTC); durations are computed server-side; attempts past the time limit (+3s grace) are timed out.
- One open attempt per user per challenge (unique key on a generated column); attempt limits enforced; option order shuffled per attempt.
- Correct answers of missed questions stay hidden until the challenge closes.
- Ranking: perfect score only, then fastest time, then earliest submission (`gc_leaderboard` view).
- Admin routes require a DB-verified admin role on every request; changes are written to `gc_audit_log`.

## API
Auth: `POST /api/auth/register|login`, `GET|PATCH /api/auth/me`
Game: `GET /api/game/overview|today|challenges|history`, `GET /api/game/challenges/:id/leaderboard|result`,
`POST /api/game/challenges/:id/attempts`, `GET /api/game/challenges/:id/attempts/active`, `POST /api/game/attempts/:id/answers`
Admin: `GET|POST /api/admin/challenges`, `GET|PUT|DELETE /api/admin/challenges/:id`,
`POST /api/admin/challenges/:id/publish|unpublish|close`, `GET /api/admin/challenges/:id/results`, `GET /api/admin/audit`
Health: `GET /api/health`

## Tests
`TEST_DATABASE_URL=mysql://user:pass@host:3306/scratch_db npm test` runs integration tests against a real
database. **It drops and recreates the `gc_*` tables there**, so use a scratch database.

## Limitations
- Tested on MariaDB 10.11 only; MySQL 8 and older MariaDB are expected to work but were not run.
- The rate limiter is in-memory (per instance); use a shared store or gateway limits if you scale horizontally.
- A challenge can only be deleted while it is a draft with no attempts.
