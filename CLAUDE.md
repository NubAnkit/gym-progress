# CLAUDE.md

Context for Claude Code sessions in this repo.

## What this is

**Ankit's Gym** (the repo is named `gymprogress`) is a personal, mobile-first workout tracker. It's mostly used in Safari on an iPhone.
Live at https://gymprogress-eo0w.onrender.com. It has a couple of people (Ankit and his friend Garrett) and no real auth: a "Who's lifting?" picker chooses the person, stored per device.

## Stack and layout

- `server/server.js` is an Express 5 app holding every `/api/*` route. It also serves `public/` as static files.
- `server/db.js` creates the libSQL client and the schema, and seeds default exercises. It also defines `MUSCLE_GROUPS`.
  - If `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are set, it connects to Turso.
  - Otherwise it uses a local `server/gymprogress.db`, which is gitignored.
  - `DB_PATH` in the Dockerfile is unused.
- `public/` is plain HTML, CSS and JS with no build step and no framework.
  - `app.js` is a single IIFE split into `// ---- Section ----` blocks: Exercises, Today, Swap, Coverage, History, Progress, Presets, Plans, View switching, and Wire up.
  - `index.html` holds all the views. A bottom tab bar switches between them by `data-view`.
  - `style.css` defines dark-mode variables on `:root`. Other themes override them in `:root[data-theme="light"]` and `:root[data-theme="green"]`; the `THEMES` list in `app.js` names them and sets the browser chrome color.
- `docs/concept.md` is the original product concept, which includes later-phase ideas.
- Deployment uses `Dockerfile` and `render.yaml`. The service is on Render's free tier and sleeps after about 15 minutes, so the first request after that is slow.

## Running locally

```bash
cd server && npm install && npm start   # http://localhost:3000
```

There are no tests, linter, or build step. To check a change, run the app and use it. Use a narrow, phone-sized viewport for UI changes.

## Deploying

**Pushing to `main` deploys to production automatically.** Render rebuilds the app on every push. The Turso secrets live in the Render dashboard, not in the repo.

## Data model (see `server/db.js`)

- `users`: `name` is unique. Ankit and Garrett are seeded. Rows from before users existed belong to Ankit.
  - `workouts`, `presets` and `plans` have a `user_id`. Sets, notes, preset exercises, plan presets and swaps belong to whoever owns their parent row.
  - Exercises are shared by everyone.
  - `users.photo` is an optional motivation photo: a JPEG data URL, resized to 600px or less in the browser. It's read and written through `/api/me/photo`, because an `<img>` request can't send the `X-User-Id` header. It shows on the start card and in the personal-best pop-up (`bestSet()` and `beats()` in `app.js`), and only for people who have a photo.
  - The client sends the person as an `X-User-Id` header on every request (`api()` in `app.js`). Middleware in `server.js` checks it and sets `req.userId`; `/api/users` and `/api/muscle-groups` don't need it.
  - Every query on those tables must filter by `req.userId`, or check ownership first with `ownedRow()`.
- `exercises`: `name` is unique. `muscle_groups` is a comma-separated string.
- `workouts`:
  - `date` is an ISO string.
  - `is_active` is 1 while the workout is in progress.
  - `preset_id` records which plan day was used.
  - `gym` is optional.
  - `label` marks a gym visit logged without sets (e.g. "Personal trainer"). Visits are saved finished, at local noon on the picked day, and can have a `preset_id` to count as a plan day. The History calendar gives visit-only days the `has-visit` color (`--visit` per theme).
- `sets`: `workout_id`, `exercise_id`, `weight`, `reps`, `created_at`.
- `exercise_notes`: one note per workout and exercise pair.
- `presets` and `preset_exercises`: a preset is one training day, with an ordered list of exercises (`position`).
- `plans` and `plan_presets`: a plan is an ordered list of presets, such as a 3-day split.
- `plan_substitutions`: exercise swaps for a plan, scoped to one `week_start`. A swap on one day applies to the other days in that plan for the rest of the week. If the replacement is already in the plan, the reverse swap is saved too (two-way); undoing or changing a swap removes its reverse half.

Schema changes are made in `init()`. New tables use `CREATE TABLE IF NOT EXISTS`. New columns are added with `ALTER TABLE` after a `PRAGMA table_info` check. The production data in Turso is real, so migrations must be additive and must not lose data.

## Domain rules that are easy to get wrong

- **The plan week starts at the weekly reset**, Monday 12am local time by default. Coverage, plan rotation, plan substitutions and the swap picker all use it.
  - The reset day and hour are a Setting (`resetDay`, `resetHour`). `startOfPlanWeekLocal()` in `app.js` computes the boundary.
  - The client sends it as `?week_start=` (`planWeekQuery()`). Swaps are keyed by `week_start`, so changing the reset mid-week hides that week's swaps.
  - The server reads it with `weekStartFromQuery()`, because the server's timezone is not the user's.
- **The History calendar weeks start on Sunday.** This only affects display, and it's intentional.
- **The next plan day** is the first day after the most recent workout this week that used one of the plan's presets, skipping days already done this week. A day counts as done once a workout for it has at least one set or is a gym visit (`getPlanWeekProgress()` in `server.js`, which also returns `done_preset_ids`). If every day is done, it moves on to the day after the most recent one. The rotation restarts at the weekly reset.
- **One-day plans** (the same workout every session) are treated differently. The start card never shades the day as done, and the plan overview only ticks off what's logged in the workout in progress, not the whole week.
- **The best set on the Progress chart** is the heaviest weight in a workout. Ties go to the set with the most reps at that weight.
- **The reps slider** goes from 1 to 12 and starts at 5.
- **Muscle groups:** Chest, Back, Shoulders, Biceps, Triceps, Quads, Hamstrings, Calves, Abductors, Adductors.

## UI

- **Tabs**, in order: Today, History, Progress, Settings (the tab's `data-view` is still `presets`).
  - History has a collapsible This Week's Coverage card at the top, then the calendar.
  - Settings contains Plans, then Presets, then Preferences.
- **Preferences** are stored in `localStorage` under `gymprogress_settings`. They are the preset-only exercise filter, the theme (`dark`, `light` or `green`; an old `lightMode: true` is read as `light`), whether the Coverage card is open, and the weekly reset day and time.
- **Themes:**
  - Dark mode is the default and uses blue and black accents.
  - Light mode uses a cream, yellow and denim palette based on the Juno artwork.
  - Green is a dark theme with emerald accents. The header logo is inline SVG colored by `--logo-*` variables.
  - Check contrast in every theme.
- **People:** the picked person is in `localStorage` under `gymprogress_user`. The header shows "<Name>'s Gym" and a person icon at the top right that brings the picker back. Picking or switching reloads the page.
- **Logo:** `public/logo.svg` is a dumbbell.

## Working conventions

- Most recent commits are small UI polish changes, one change per commit.
- Commit messages are short, sentence case and imperative. For example: "Move Coverage tab to just left of Customizations".
- Match the existing style:
  - vanilla DOM code with `escapeHtml` for user text
  - the `api()` helper for fetches
  - the `run(sql, args)` helper on the server
  - no new dependencies unless they're really needed
- Keep `README.md` ("What's implemented") up to date when you add features.

## Not built yet (from `docs/concept.md`)

Equipment profiles, machine settings memory, fatigue-aware recommendations, equipment-aware substitutions, grouping exercises by gym floor, and an AI "what should I do next?" engine.

## Open to-dos

- **Remind the user at the start of the session:** set up a free cron-job.org job to keep the Render app awake. Cold starts take 30–110s; warm requests take under 1s.
  - URL: `https://gymprogress-eo0w.onrender.com/api/muscle-groups`. It doesn't touch the database.
  - Schedule: every 10 minutes, only during the hours they use the app, in their time zone. Ask which hours.
  - Ruled out:
    - GitHub Actions: the repo is private, and 10-minute pings need more than the free 2,000 minutes a month.
    - UptimeRobot: its free plan probably can't limit checks to certain hours.
  - Remove this entry once it's set up.
