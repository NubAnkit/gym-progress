# Ankit's Gym

(Repo name: `gymprogress`.) A simple gym workout tracker: log workouts and
sets, see weekly muscle-group coverage, and track exercise progression over
time. Works as a normal web page in Safari (desktop or iPhone).

## Live app

**https://gymprogress-eo0w.onrender.com** — open it in Safari on your phone
or laptop, from anywhere. No local network or laptop required; it runs on
Render's servers.

## Stack

- Backend: Node.js + Express.
- Database: [Turso](https://turso.tech) (hosted SQLite over the network, via
  `@libsql/client`), so the data isn't tied to whatever host runs the app.
  Falls back to a local SQLite file (via Node's built-in `node:sqlite`-style
  `file:` URL) when `TURSO_DATABASE_URL` isn't set, for local dev.
- Frontend: plain HTML/CSS/JS, no build step, mobile-first layout.
- Hosting: [Render](https://render.com) free web service, built from the
  repo's `Dockerfile` via `render.yaml`. The free plan spins the server down
  after ~15 min idle; the first request after a gap takes ~30-60s to wake it
  back up, after which it's instant until it idles out again.

## Running it locally

```bash
cd server
npm install   # first time only
npm start
```

Then open http://localhost:3000 in your browser. Without a `TURSO_DATABASE_URL`
env var set, this uses a local `server/gymprogress.db` file instead of Turso.

## Deploying

Push to `main` — Render is connected to this repo and redeploys automatically
on push (see `render.yaml` for the service config). `TURSO_DATABASE_URL` and
`TURSO_AUTH_TOKEN` are set as secret env vars in the Render dashboard, not in
the repo.

## What's implemented

**People:** on first open the app asks "Who's lifting?" (Ankit or Garrett) and
remembers the choice on that device. Each person has their own workouts,
presets, plans and progress; the exercise list is shared. The header shows
whose gym it is, and the person icon at the top right changes person. There's no password, so anyone
with the link can pick either name.

The app has four tabs: Today, History, Progress, and Settings.

**Today**
- Start a workout with a plan day already selected. The card shows which day
  is next in the chosen plan, and you can pick a different day before starting.
  Days already done this week are shaded green with a ✓, and the card updates
  as soon as you finish a workout.
- Log sets (weight + reps, reps slider 1–12, starts at 5) against an exercise while a
  workout is active. The last time you did the exercise is shown above the form.
  Starting a workout or switching the plan day selects that day's next exercise
  you haven't logged yet. Picking a different exercise fills in Weight with your
  latest weight for it today, or else the first weight from last time.
- Swap an exercise with the ⇄ Swap button next to it. The picker ranks exercises from the
  same muscle group that you haven't done this week first, then everything else.
- Add a custom exercise with one or more muscle groups (the + button next to Swap).
- The graph button next to Swap opens the Progress chart for the selected exercise.
- A swapped-in exercise turns done in Today's Plan once you log it, like any
  other plan exercise.
- Today's Plan card lists the active preset's exercises. A swap made on one
  plan day carries over to the other days in that plan that share the exercise,
  for the rest of the week. If the replacement is already on another day of the
  plan, the swap is two-way: that day gets the original exercise instead
  (e.g. Seated Leg Curl ⇄ Leg Press). When the selected exercise is a plan swap, a ↺
  button appears next to Swap to go back to the original (both halves of a
  two-way swap are undone).
- The log under the form shows the most recently logged exercise first, with
  each exercise's latest set at the top.
- Per-exercise notes for next time.
- Finish the workout.
- **Log a gym visit without sets** (under Start Workout): pick a date, say what
  you did (e.g. "Personal trainer"), and optionally count it as a plan day so
  the rotation moves on. Visits show on the History calendar in their own color.
- For multi-day plans, the start card shows the weekly tally, e.g. "Next up: Day 3 ·
  2 of 3 days done this week".

**History**
- This Week's Coverage card at the top: a weekly muscle-group checklist that
  resets at the weekly reset (Monday 12am by default). It collapses to a single line showing
  how many groups you've hit (e.g. "4 of 10"), and remembers if it's open.
- Week calendar showing This week plus the Last workout week (the most recent
  earlier week that had a workout, with a note like "2 weeks ago"). ‹ Earlier / Later › jump between weeks with
  workouts. Weeks start on Sunday, and days with a workout are highlighted.
  Days with only a gym visit use a different color, so you can tell they weren't plan workouts.
- Tap a day to see each workout's sets and notes.
- Edit mode, per day: change which plan day a workout or visit counts as, delete a whole workout, tap a set to change its weight
  or reps, remove a set, add a forgotten set, and edit notes.

**Progress**
- Pick an exercise to see a chart of weight vs reps. Each dot is one workout's
  best set (the heaviest weight, then the most reps at that weight).
  Tap a dot to see its date. The most recent workout is highlighted.

**Settings**

Contains Plans, Presets, and Preferences, in that order. The + New Plan and
+ New Preset buttons sit next to their section headings, and their forms open
above the list.

*Plans* (each card has eye / pencil / × buttons for View, Edit, Delete)
- A named, ordered group of presets (e.g. a 3-day split). The next day is the
  first day after your most recent plan workout this week that you haven't done
  yet (a day counts as done once it has a logged set). The cycle restarts at
  the weekly reset.
- The eye button (👁, crossed out while open) opens the plan overview inside the plan's card: each day with an
  "N of M" progress count and its exercises (swaps shown as "for <original>"),
  ticking each exercise once it's logged in a workout for that day this week.
  A plan with only one day (the same workout every session) never shows that
  day as done, and its overview only ticks what's logged in the current workout.
  This week's swaps are listed on the card itself.

*Presets* (each card has pencil / × buttons for Edit, Delete)
- Named exercise lists, one per training day (e.g. "Day 1"). Reorder exercises
  inside a preset. Tapping a plan day highlights its preset.

*Preferences*
- Filter the Log a Set dropdown to the selected preset's exercises.
- Theme: Dark (default), Light (cream, yellow, and denim palette based on the
  Juno artwork), or Green (dark with emerald accents). Dark uses blue and
  black accents.
- Motivation photo: upload a photo (per person, resized on the phone). It
  shows on the start card with "Let's go, <name>!" and in a pop-up whenever a
  set beats your previous best for that exercise (heavier weight, or more reps
  at the same top weight; the first time you log an exercise doesn't count).
  People without a photo don't get the pop-up.
- Weekly reset: pick the day and time (default Monday 12:00 AM, local time)
  when plans start back at Day 1, swaps clear, and Coverage starts over. Shows
  when the next reset is.

## Not yet implemented (see the original concept doc)

Gym equipment profiles, machine settings memory, fatigue-aware
recommendations, equipment-aware substitutions, floor-grouping, and the
"what should I do next?" AI recommendation engine are all later-phase ideas
and aren't built yet.
