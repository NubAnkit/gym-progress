const path = require('node:path');
const express = require('express');
const { client, MUSCLE_GROUPS, init } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Room for a motivation photo upload (resized on the phone to well under this).
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

function parseExercise(row) {
  return {
    id: Number(row.id),
    name: row.name,
    muscle_groups: row.muscle_groups.split(',').filter(Boolean),
  };
}

function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sunday
  const diff = (day === 0 ? -6 : 1) - day; // Monday as start of week
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return d;
}

async function run(sql, args = []) {
  return client.execute({ sql, args });
}

// ---- Users ----

// Who's using the app comes from the X-User-Id header. There's no login: it's
// a profile picker for a couple of friends. Known ids are cached in memory.
const knownUserIds = new Set();

app.use('/api', async (req, res, next) => {
  if (req.path === '/users' || req.path === '/muscle-groups') return next();
  const id = Number(req.get('X-User-Id'));
  if (!id) return res.status(400).json({ error: 'Pick who is using the app first.' });
  if (!knownUserIds.has(id)) {
    const r = await run('SELECT id FROM users WHERE id = ?', [id]);
    if (r.rows.length === 0) return res.status(400).json({ error: 'Unknown user. Pick who is using the app again.' });
    knownUserIds.add(id);
  }
  req.userId = id;
  next();
});

app.get('/api/users', async (req, res) => {
  const result = await run('SELECT id, name, photo IS NOT NULL AS has_photo FROM users ORDER BY id');
  res.json(result.rows.map((r) => ({ id: Number(r.id), name: r.name, has_photo: !!r.has_photo })));
});

// The current person's motivation photo (start card and personal-best pop-up).
app.get('/api/me/photo', async (req, res) => {
  const r = await run('SELECT photo FROM users WHERE id = ?', [req.userId]);
  res.json({ photo: r.rows[0]?.photo || null });
});

const PHOTO_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_LENGTH = 700 * 1024;

app.put('/api/me/photo', async (req, res) => {
  const photo = req.body?.photo;
  if (typeof photo !== 'string' || !PHOTO_PATTERN.test(photo)) {
    return res.status(400).json({ error: 'photo must be a JPEG, PNG or WebP image' });
  }
  if (photo.length > MAX_PHOTO_LENGTH) return res.status(413).json({ error: 'photo is too large' });
  await run('UPDATE users SET photo = ? WHERE id = ?', [photo, req.userId]);
  res.status(204).end();
});

app.delete('/api/me/photo', async (req, res) => {
  await run('UPDATE users SET photo = NULL WHERE id = ?', [req.userId]);
  res.status(204).end();
});

app.post('/api/users', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'name is required' });
  try {
    const result = await run('INSERT INTO users (name, created_at) VALUES (?, ?)', [name, new Date().toISOString()]);
    res.status(201).json({ id: Number(result.lastInsertRowid), name });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) return res.status(409).json({ error: 'that name is already taken' });
    throw err;
  }
});

// The workout, preset or plan only if it belongs to the current user.
async function ownedRow(table, id, userId) {
  const r = await run(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, [id, userId]);
  return r.rows[0] || null;
}

// ---- Exercises ----

app.get('/api/exercises', async (req, res) => {
  const result = await run('SELECT * FROM exercises ORDER BY name');
  res.json(result.rows.map(parseExercise));
});

app.post('/api/exercises', async (req, res) => {
  const { name, muscle_groups } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  if (!Array.isArray(muscle_groups) || muscle_groups.length === 0) {
    return res.status(400).json({ error: 'muscle_groups is required' });
  }
  const invalid = muscle_groups.filter((g) => !MUSCLE_GROUPS.includes(g));
  if (invalid.length > 0) {
    return res.status(400).json({ error: `invalid muscle groups: ${invalid.join(', ')}` });
  }
  try {
    const result = await run('INSERT INTO exercises (name, muscle_groups) VALUES (?, ?)', [
      name.trim(),
      muscle_groups.join(','),
    ]);
    const rowRes = await run('SELECT * FROM exercises WHERE id = ?', [result.lastInsertRowid]);
    res.status(201).json(parseExercise(rowRes.rows[0]));
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'an exercise with that name already exists' });
    }
    throw err;
  }
});

app.delete('/api/exercises/:id', async (req, res) => {
  const id = Number(req.params.id);
  const setsRes = await run('SELECT COUNT(*) AS c FROM sets WHERE exercise_id = ?', [id]);
  if (Number(setsRes.rows[0].c) > 0) {
    return res.status(409).json({ error: 'exercise has logged sets and cannot be deleted' });
  }
  await run('DELETE FROM preset_exercises WHERE exercise_id = ?', [id]);
  const result = await run('DELETE FROM exercises WHERE id = ?', [id]);
  if (result.rowsAffected === 0) return res.status(404).json({ error: 'exercise not found' });
  res.status(204).end();
});

app.get('/api/exercises/:id/swap-candidates', async (req, res) => {
  const exerciseId = Number(req.params.id);
  const sourceRes = await run('SELECT * FROM exercises WHERE id = ?', [exerciseId]);
  if (sourceRes.rows.length === 0) return res.status(404).json({ error: 'exercise not found' });
  const source = parseExercise(sourceRes.rows[0]);
  const primaryGroup = source.muscle_groups[0] || null;

  const weekStartIso = weekStartFromQuery(req);
  const doneRes = await run(
    `SELECT DISTINCT s.exercise_id FROM sets s
     JOIN workouts w ON w.id = s.workout_id
     WHERE w.date >= ? AND w.user_id = ?`,
    [weekStartIso, req.userId]
  );
  const doneThisWeek = new Set(doneRes.rows.map((r) => Number(r.exercise_id)));

  const allRes = await run('SELECT * FROM exercises WHERE id != ? ORDER BY name', [exerciseId]);
  const candidates = allRes.rows.map(parseExercise).map((ex) => ({
    ...ex,
    same_group: primaryGroup ? ex.muscle_groups.includes(primaryGroup) : false,
    done_this_week: doneThisWeek.has(ex.id),
  }));

  const rank = (c) => (c.same_group ? 0 : 2) + (c.done_this_week ? 1 : 0);
  candidates.sort((a, b) => rank(a) - rank(b));

  res.json({
    source_exercise_id: exerciseId,
    source_muscle_group: primaryGroup,
    candidates,
  });
});

app.get('/api/exercises/:id/history', async (req, res) => {
  const exerciseId = Number(req.params.id);
  const result = await run(
    `SELECT w.id AS workout_id, w.date AS date, s.weight AS weight, s.reps AS reps, s.id AS set_id
     FROM sets s
     JOIN workouts w ON w.id = s.workout_id
     WHERE s.exercise_id = ? AND w.user_id = ?
     ORDER BY w.date ASC, s.id ASC`,
    [exerciseId, req.userId]
  );

  const byWorkout = new Map();
  for (const row of result.rows) {
    const workoutId = Number(row.workout_id);
    if (!byWorkout.has(workoutId)) {
      byWorkout.set(workoutId, { workout_id: workoutId, date: row.date, sets: [], note: null });
    }
    byWorkout.get(workoutId).sets.push({ id: Number(row.set_id), weight: row.weight, reps: row.reps });
  }

  // Notes are keyed by workout, so only this user's workouts (already in byWorkout) match.
  const notesRes = await run('SELECT workout_id, note FROM exercise_notes WHERE exercise_id = ?', [exerciseId]);
  for (const row of notesRes.rows) {
    const entry = byWorkout.get(Number(row.workout_id));
    if (entry) entry.note = row.note;
  }

  res.json(Array.from(byWorkout.values()));
});

// ---- Workouts ----

app.get('/api/workouts', async (req, res) => {
  const result = await run(
    `SELECT w.id, w.date, w.gym, w.is_active, w.label,
            COUNT(s.id) AS set_count,
            COUNT(DISTINCT s.exercise_id) AS exercise_count
     FROM workouts w
     LEFT JOIN sets s ON s.workout_id = w.id
     WHERE w.user_id = ?
     GROUP BY w.id
     ORDER BY w.date DESC, w.id DESC`,
    [req.userId]
  );
  res.json(
    result.rows.map((r) => ({
      id: Number(r.id),
      date: r.date,
      gym: r.gym,
      is_active: !!r.is_active,
      label: r.label ?? null,
      set_count: Number(r.set_count),
      exercise_count: Number(r.exercise_count),
    }))
  );
});

app.get('/api/workouts/active', async (req, res) => {
  const result = await run('SELECT * FROM workouts WHERE is_active = 1 AND user_id = ? ORDER BY id DESC LIMIT 1', [
    req.userId,
  ]);
  if (result.rows.length === 0) return res.json(null);
  res.json(await getWorkoutDetail(Number(result.rows[0].id), req.userId));
});

async function getWorkoutDetail(id, userId) {
  const workout = await ownedRow('workouts', id, userId);
  if (!workout) return null;

  const setsRes = await run(
    `SELECT s.id, s.exercise_id, e.name AS exercise_name, s.weight, s.reps, s.created_at
     FROM sets s
     JOIN exercises e ON e.id = s.exercise_id
     WHERE s.workout_id = ?
     ORDER BY s.id ASC`,
    [id]
  );

  const notesRes = await run('SELECT exercise_id, note FROM exercise_notes WHERE workout_id = ?', [id]);
  const notes = {};
  for (const row of notesRes.rows) notes[Number(row.exercise_id)] = row.note;

  return {
    id: Number(workout.id),
    date: workout.date,
    gym: workout.gym,
    is_active: !!workout.is_active,
    preset_id: workout.preset_id === null ? null : Number(workout.preset_id),
    label: workout.label ?? null,
    sets: setsRes.rows.map((s) => ({
      id: Number(s.id),
      exercise_id: Number(s.exercise_id),
      exercise_name: s.exercise_name,
      weight: s.weight,
      reps: s.reps,
      created_at: s.created_at,
    })),
    notes,
  };
}

app.get('/api/workouts/:id', async (req, res) => {
  const detail = await getWorkoutDetail(Number(req.params.id), req.userId);
  if (!detail) return res.status(404).json({ error: 'workout not found' });
  res.json(detail);
});

// A plan day can only be one of the user's own presets.
async function ownPresetIdOrNull(presetId, userId) {
  if (!presetId) return null;
  return (await ownedRow('presets', Number(presetId), userId)) ? Number(presetId) : null;
}

app.post('/api/workouts', async (req, res) => {
  const { gym, date: backdate, preset_id, label } = req.body || {};
  const presetId = await ownPresetIdOrNull(preset_id, req.userId);
  const labelText = typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : null;

  // Backdated workouts, including gym visits logged without sets, are saved finished.
  if (backdate) {
    const parsed = new Date(backdate);
    if (Number.isNaN(parsed.getTime())) return res.status(400).json({ error: 'invalid date' });
    const result = await run(
      'INSERT INTO workouts (date, gym, is_active, preset_id, user_id, label) VALUES (?, ?, 0, ?, ?, ?)',
      [parsed.toISOString(), gym || null, presetId, req.userId, labelText]
    );
    return res.status(201).json(await getWorkoutDetail(Number(result.lastInsertRowid), req.userId));
  }

  // Only this user's in-progress workout ends; the other person's keeps going.
  await run('UPDATE workouts SET is_active = 0 WHERE is_active = 1 AND user_id = ?', [req.userId]);
  const date = new Date().toISOString();
  const result = await run('INSERT INTO workouts (date, gym, is_active, preset_id, user_id) VALUES (?, ?, 1, ?, ?)', [
    date,
    gym || null,
    presetId,
    req.userId,
  ]);
  res.status(201).json(await getWorkoutDetail(Number(result.lastInsertRowid), req.userId));
});

app.put('/api/workouts/:id/preset', async (req, res) => {
  const id = Number(req.params.id);
  const presetId = await ownPresetIdOrNull((req.body || {}).preset_id, req.userId);
  const result = await run('UPDATE workouts SET preset_id = ? WHERE id = ? AND user_id = ?', [presetId, id, req.userId]);
  if (result.rowsAffected === 0) return res.status(404).json({ error: 'workout not found' });
  res.json(await getWorkoutDetail(id, req.userId));
});

app.post('/api/workouts/:id/finish', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await ownedRow('workouts', id, req.userId))) return res.status(404).json({ error: 'workout not found' });
  await run('UPDATE workouts SET is_active = 0 WHERE id = ?', [id]);
  res.json(await getWorkoutDetail(id, req.userId));
});

app.delete('/api/workouts/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await ownedRow('workouts', id, req.userId))) return res.status(404).json({ error: 'workout not found' });
  await run('DELETE FROM sets WHERE workout_id = ?', [id]);
  await run('DELETE FROM exercise_notes WHERE workout_id = ?', [id]);
  await run('DELETE FROM workouts WHERE id = ?', [id]);
  res.status(204).end();
});

app.put('/api/workouts/:id/notes', async (req, res) => {
  const workoutId = Number(req.params.id);
  const { exercise_id, note } = req.body || {};
  const exerciseId = Number(exercise_id);

  if (!(await ownedRow('workouts', workoutId, req.userId))) {
    return res.status(404).json({ error: 'workout not found' });
  }

  const trimmed = typeof note === 'string' ? note.trim() : '';
  if (!trimmed) {
    await run('DELETE FROM exercise_notes WHERE workout_id = ? AND exercise_id = ?', [workoutId, exerciseId]);
    return res.json({ workout_id: workoutId, exercise_id: exerciseId, note: null });
  }

  await run(
    `INSERT INTO exercise_notes (workout_id, exercise_id, note, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(workout_id, exercise_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
    [workoutId, exerciseId, trimmed, new Date().toISOString()]
  );
  res.json({ workout_id: workoutId, exercise_id: exerciseId, note: trimmed });
});

app.post('/api/workouts/:id/sets', async (req, res) => {
  const workoutId = Number(req.params.id);
  if (!(await ownedRow('workouts', workoutId, req.userId))) {
    return res.status(404).json({ error: 'workout not found' });
  }

  const { exercise_id, weight, reps } = req.body || {};
  const exerciseRes = await run('SELECT * FROM exercises WHERE id = ?', [Number(exercise_id)]);
  if (exerciseRes.rows.length === 0) return res.status(400).json({ error: 'invalid exercise_id' });
  const exercise = exerciseRes.rows[0];
  if (reps === undefined || reps === null || Number.isNaN(Number(reps))) {
    return res.status(400).json({ error: 'reps is required' });
  }
  if (weight === undefined || weight === null || weight === '' || Number.isNaN(Number(weight))) {
    return res.status(400).json({ error: 'weight is required' });
  }

  const createdAt = new Date().toISOString();
  const weightValue = Number(weight);
  const result = await run(
    'INSERT INTO sets (workout_id, exercise_id, weight, reps, created_at) VALUES (?, ?, ?, ?, ?)',
    [workoutId, Number(exercise.id), weightValue, Number(reps), createdAt]
  );

  const setRes = await run(
    `SELECT s.id, s.exercise_id, e.name AS exercise_name, s.weight, s.reps, s.created_at
     FROM sets s JOIN exercises e ON e.id = s.exercise_id WHERE s.id = ?`,
    [result.lastInsertRowid]
  );
  const s = setRes.rows[0];
  res.status(201).json({
    id: Number(s.id),
    exercise_id: Number(s.exercise_id),
    exercise_name: s.exercise_name,
    weight: s.weight,
    reps: s.reps,
    created_at: s.created_at,
  });
});

// Sets belong to whoever owns their workout.
const OWN_SET = 'id = ? AND workout_id IN (SELECT id FROM workouts WHERE user_id = ?)';

app.put('/api/sets/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { weight, reps } = req.body || {};
  if (reps === undefined || reps === null || Number.isNaN(Number(reps))) {
    return res.status(400).json({ error: 'reps is required' });
  }
  if (weight === undefined || weight === null || weight === '' || Number.isNaN(Number(weight))) {
    return res.status(400).json({ error: 'weight is required' });
  }
  const weightValue = Number(weight);
  const result = await run(`UPDATE sets SET weight = ?, reps = ? WHERE ${OWN_SET}`, [
    weightValue,
    Number(reps),
    id,
    req.userId,
  ]);
  if (result.rowsAffected === 0) return res.status(404).json({ error: 'set not found' });
  res.status(204).end();
});

app.delete('/api/sets/:id', async (req, res) => {
  const id = Number(req.params.id);
  const result = await run(`DELETE FROM sets WHERE ${OWN_SET}`, [id, req.userId]);
  if (result.rowsAffected === 0) return res.status(404).json({ error: 'set not found' });
  res.status(204).end();
});

// ---- Coverage ----

app.get('/api/coverage', async (req, res) => {
  const weekStartIso = weekStartFromQuery(req);

  const result = await run(
    `SELECT e.muscle_groups AS muscle_groups
     FROM sets s
     JOIN workouts w ON w.id = s.workout_id
     JOIN exercises e ON e.id = s.exercise_id
     WHERE w.date >= ? AND w.user_id = ?`,
    [weekStartIso, req.userId]
  );

  const counts = Object.fromEntries(MUSCLE_GROUPS.map((g) => [g, 0]));
  for (const row of result.rows) {
    for (const group of row.muscle_groups.split(',')) {
      if (counts[group] !== undefined) counts[group] += 1;
    }
  }

  res.json({
    week_start: weekStartIso,
    groups: MUSCLE_GROUPS.map((name) => ({
      name,
      sets: counts[name],
      covered: counts[name] > 0,
    })),
  });
});

app.get('/api/muscle-groups', (req, res) => {
  res.json(MUSCLE_GROUPS);
});

// ---- Presets ----

async function getPreset(id, userId) {
  const preset = await ownedRow('presets', id, userId);
  if (!preset) return null;
  const exRes = await run(
    `SELECT pe.exercise_id, e.name AS exercise_name
     FROM preset_exercises pe
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.preset_id = ?
     ORDER BY pe.position ASC`,
    [id]
  );
  const planLinkRes = await run('SELECT plan_id FROM plan_presets WHERE preset_id = ? LIMIT 1', [id]);
  const planId = planLinkRes.rows.length > 0 ? Number(planLinkRes.rows[0].plan_id) : null;
  return {
    id: Number(preset.id),
    name: preset.name,
    plan_id: planId,
    exercises: exRes.rows.map((r) => ({ id: Number(r.exercise_id), name: r.exercise_name })),
  };
}

app.get('/api/presets', async (req, res) => {
  const result = await run('SELECT id FROM presets WHERE user_id = ? ORDER BY position ASC, id ASC', [req.userId]);
  const presets = await Promise.all(result.rows.map((r) => getPreset(Number(r.id), req.userId)));
  res.json(presets);
});

app.post('/api/presets', async (req, res) => {
  const { name, exercise_ids } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  if (!Array.isArray(exercise_ids) || exercise_ids.length === 0) {
    return res.status(400).json({ error: 'exercise_ids is required' });
  }
  const maxPosRes = await run('SELECT COALESCE(MAX(position), -1) AS m FROM presets WHERE user_id = ?', [req.userId]);
  const nextPosition = Number(maxPosRes.rows[0].m) + 1;
  const result = await run('INSERT INTO presets (name, created_at, position, user_id) VALUES (?, ?, ?, ?)', [
    name.trim(),
    new Date().toISOString(),
    nextPosition,
    req.userId,
  ]);
  const presetId = Number(result.lastInsertRowid);
  await client.batch(
    exercise_ids.map((exerciseId, i) => ({
      sql: 'INSERT INTO preset_exercises (preset_id, exercise_id, position) VALUES (?, ?, ?)',
      args: [presetId, Number(exerciseId), i],
    })),
    'write'
  );
  res.status(201).json(await getPreset(presetId, req.userId));
});

app.put('/api/presets/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await ownedRow('presets', id, req.userId))) return res.status(404).json({ error: 'preset not found' });

  const { name, exercise_ids } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  if (!Array.isArray(exercise_ids) || exercise_ids.length === 0) {
    return res.status(400).json({ error: 'exercise_ids is required' });
  }

  await run('UPDATE presets SET name = ? WHERE id = ?', [name.trim(), id]);
  await run('DELETE FROM preset_exercises WHERE preset_id = ?', [id]);
  await client.batch(
    exercise_ids.map((exerciseId, i) => ({
      sql: 'INSERT INTO preset_exercises (preset_id, exercise_id, position) VALUES (?, ?, ?)',
      args: [id, Number(exerciseId), i],
    })),
    'write'
  );
  res.json(await getPreset(id, req.userId));
});

app.delete('/api/presets/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await ownedRow('presets', id, req.userId))) return res.status(404).json({ error: 'preset not found' });
  await run('DELETE FROM preset_exercises WHERE preset_id = ?', [id]);
  await run('DELETE FROM plan_presets WHERE preset_id = ?', [id]);
  await run('DELETE FROM presets WHERE id = ?', [id]);
  res.status(204).end();
});

// ---- Workout Plans ----

async function getPlanPresets(planId) {
  const result = await run(
    `SELECT p.id, p.name
     FROM plan_presets pp
     JOIN presets p ON p.id = pp.preset_id
     WHERE pp.plan_id = ?
     ORDER BY pp.position ASC`,
    [planId]
  );
  return result.rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

async function getPlanSubstitutions(planId, weekStartIso) {
  const result = await run(
    `SELECT ps.from_exercise_id, fe.name AS from_name, ps.to_exercise_id, te.name AS to_name
     FROM plan_substitutions ps
     JOIN exercises fe ON fe.id = ps.from_exercise_id
     JOIN exercises te ON te.id = ps.to_exercise_id
     WHERE ps.plan_id = ? AND ps.week_start = ?
     ORDER BY ps.id`,
    [planId, weekStartIso]
  );
  return result.rows.map((r) => ({
    from_exercise_id: Number(r.from_exercise_id),
    from_name: r.from_name,
    to_exercise_id: Number(r.to_exercise_id),
    to_name: r.to_name,
  }));
}

// The client sends its local Monday 12am as week_start so the plan week
// resets on the user's clock, not the server's (Render runs in UTC).
function weekStartFromQuery(req) {
  const parsed = req.query.week_start ? new Date(req.query.week_start) : null;
  if (parsed && !Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return startOfWeek(new Date()).toISOString();
}

// Next day = the day after the most recent workout this week that used one
// of the plan's days. No plan day logged this week -> start at the first day.
// Plan days done this week (a workout on that day with at least one set, or a logged gym visit), and
// the next day: the first day after the most recent one that isn't done yet.
// If every day is done, it just moves on to the day after the most recent one.
async function getPlanWeekProgress(presets, weekStartIso) {
  if (presets.length === 0) return { nextPresetId: null, donePresetIds: [] };
  const ids = presets.map((p) => p.id);
  const placeholders = ids.map(() => '?').join(',');
  const res = await run(
    `SELECT w.preset_id FROM workouts w
     WHERE w.preset_id IN (${placeholders}) AND w.date >= ?
       AND (w.label IS NOT NULL OR EXISTS (SELECT 1 FROM sets s WHERE s.workout_id = w.id))
     ORDER BY w.date DESC, w.id DESC`,
    [...ids, weekStartIso]
  );
  const done = new Set(res.rows.map((r) => Number(r.preset_id)));
  const donePresetIds = ids.filter((id) => done.has(id));
  if (res.rows.length === 0) return { nextPresetId: ids[0], donePresetIds };
  const lastIdx = ids.indexOf(Number(res.rows[0].preset_id));
  for (let step = 1; step <= ids.length; step++) {
    const id = ids[(lastIdx + step) % ids.length];
    if (!done.has(id)) return { nextPresetId: id, donePresetIds };
  }
  return { nextPresetId: ids[(lastIdx + 1) % ids.length], donePresetIds };
}

async function getPlan(id, userId, weekStartIso = startOfWeek(new Date()).toISOString()) {
  const plan = await ownedRow('plans', id, userId);
  if (!plan) return null;
  const [presets, substitutions] = await Promise.all([
    getPlanPresets(id),
    getPlanSubstitutions(id, weekStartIso),
  ]);
  const { nextPresetId, donePresetIds } = await getPlanWeekProgress(presets, weekStartIso);
  return {
    id: Number(plan.id),
    name: plan.name,
    presets,
    substitutions,
    next_preset_id: nextPresetId,
    done_preset_ids: donePresetIds,
  };
}

app.get('/api/plans', async (req, res) => {
  const weekStartIso = weekStartFromQuery(req);
  const result = await run('SELECT id FROM plans WHERE user_id = ? ORDER BY name', [req.userId]);
  const plans = await Promise.all(result.rows.map((r) => getPlan(Number(r.id), req.userId, weekStartIso)));
  res.json(plans);
});

app.get('/api/plans/:id/overview', async (req, res) => {
  const id = Number(req.params.id);
  const weekStartIso = weekStartFromQuery(req);
  const plan = await getPlan(id, req.userId, weekStartIso);
  if (!plan) return res.status(404).json({ error: 'plan not found' });

  // Ticks are per day: an exercise only counts for the plan day whose
  // workout it was logged in, not every day that happens to include it.
  // A one-day plan is done every session, so it only ticks off what's been
  // logged in the workout in progress.
  const oneDayPlan = plan.presets.length === 1;
  const doneRes = await run(
    `SELECT DISTINCT w.preset_id, s.exercise_id FROM sets s
     JOIN workouts w ON w.id = s.workout_id
     WHERE w.date >= ? AND w.preset_id IS NOT NULL AND w.user_id = ?${oneDayPlan ? ' AND w.is_active = 1' : ''}`,
    [weekStartIso, req.userId]
  );
  const doneThisWeek = new Set(doneRes.rows.map((r) => `${Number(r.preset_id)}:${Number(r.exercise_id)}`));

  const days = [];
  for (const preset of plan.presets) {
    const full = await getPreset(preset.id, req.userId);
    const exercises = full.exercises.map((ex) => {
      const sub = plan.substitutions.find((s) => s.from_exercise_id === ex.id);
      const effectiveId = sub ? sub.to_exercise_id : ex.id;
      return {
        id: effectiveId,
        name: sub ? sub.to_name : ex.name,
        original_name: sub ? ex.name : null,
        done_this_week: doneThisWeek.has(`${preset.id}:${effectiveId}`),
      };
    });
    days.push({ id: preset.id, name: preset.name, exercises });
  }

  res.json({
    id: plan.id,
    name: plan.name,
    week_start: weekStartIso,
    days,
    substitutions: plan.substitutions,
  });
});

// Keeps only the presets that belong to the user, in the order given.
async function ownPresetIds(presetIds, userId) {
  const ids = presetIds.map(Number).filter(Boolean);
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const r = await run(`SELECT id FROM presets WHERE user_id = ? AND id IN (${placeholders})`, [userId, ...ids]);
  const owned = new Set(r.rows.map((row) => Number(row.id)));
  return ids.filter((id) => owned.has(id));
}

app.post('/api/plans', async (req, res) => {
  const { name, preset_ids } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  const presetIds = Array.isArray(preset_ids) ? await ownPresetIds(preset_ids, req.userId) : [];
  if (presetIds.length === 0) {
    return res.status(400).json({ error: 'preset_ids is required' });
  }
  const result = await run('INSERT INTO plans (name, created_at, user_id) VALUES (?, ?, ?)', [
    name.trim(),
    new Date().toISOString(),
    req.userId,
  ]);
  const planId = Number(result.lastInsertRowid);
  await client.batch(
    presetIds.map((presetId, i) => ({
      sql: 'INSERT INTO plan_presets (plan_id, preset_id, position) VALUES (?, ?, ?)',
      args: [planId, presetId, i],
    })),
    'write'
  );
  res.status(201).json(await getPlan(planId, req.userId));
});

app.put('/api/plans/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await ownedRow('plans', id, req.userId))) return res.status(404).json({ error: 'plan not found' });

  const { name, preset_ids } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  const presetIds = Array.isArray(preset_ids) ? await ownPresetIds(preset_ids, req.userId) : [];
  if (presetIds.length === 0) {
    return res.status(400).json({ error: 'preset_ids is required' });
  }

  await run('UPDATE plans SET name = ? WHERE id = ?', [name.trim(), id]);
  await run('DELETE FROM plan_presets WHERE plan_id = ?', [id]);
  await client.batch(
    presetIds.map((presetId, i) => ({
      sql: 'INSERT INTO plan_presets (plan_id, preset_id, position) VALUES (?, ?, ?)',
      args: [id, presetId, i],
    })),
    'write'
  );
  res.json(await getPlan(id, req.userId));
});

app.delete('/api/plans/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await ownedRow('plans', id, req.userId))) return res.status(404).json({ error: 'plan not found' });
  await run('DELETE FROM plan_presets WHERE plan_id = ?', [id]);
  await run('DELETE FROM plan_substitutions WHERE plan_id = ?', [id]);
  await run('DELETE FROM plans WHERE id = ?', [id]);
  res.status(204).end();
});

async function getPlanExerciseIds(planId) {
  const result = await run(
    `SELECT DISTINCT pe.exercise_id FROM plan_presets pp
     JOIN preset_exercises pe ON pe.preset_id = pp.preset_id
     WHERE pp.plan_id = ?`,
    [planId]
  );
  return new Set(result.rows.map((r) => Number(r.exercise_id)));
}

async function upsertSubstitution(planId, weekStartIso, fromId, toId) {
  await run(
    `INSERT INTO plan_substitutions (plan_id, week_start, from_exercise_id, to_exercise_id, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(plan_id, week_start, from_exercise_id) DO UPDATE SET
       to_exercise_id = excluded.to_exercise_id,
       created_at = excluded.created_at`,
    [planId, weekStartIso, fromId, toId, new Date().toISOString()]
  );
}

// Deletes the swap fromId -> toId only if it still points at toId.
async function deleteSubstitution(planId, weekStartIso, fromId, toId) {
  await run(
    'DELETE FROM plan_substitutions WHERE plan_id = ? AND week_start = ? AND from_exercise_id = ? AND to_exercise_id = ?',
    [planId, weekStartIso, fromId, toId]
  );
}

app.post('/api/plans/:id/substitutions', async (req, res) => {
  const planId = Number(req.params.id);
  if (!(await ownedRow('plans', planId, req.userId))) return res.status(404).json({ error: 'plan not found' });

  const { from_exercise_id, to_exercise_id } = req.body || {};
  if (!from_exercise_id || !to_exercise_id) {
    return res.status(400).json({ error: 'from_exercise_id and to_exercise_id are required' });
  }

  const weekStartIso = weekStartFromQuery(req);
  const fromId = Number(from_exercise_id);
  const toId = Number(to_exercise_id);
  const subs = await getPlanSubstitutions(planId, weekStartIso);

  // Changing an existing swap: drop the old swap's reverse half first.
  const previous = subs.find((s) => s.from_exercise_id === fromId);
  if (previous && previous.to_exercise_id !== toId) {
    await deleteSubstitution(planId, weekStartIso, previous.to_exercise_id, fromId);
  }
  await upsertSubstitution(planId, weekStartIso, fromId, toId);

  // Two-way swap: if the new exercise is already on another day of this plan
  // (and isn't swapped out itself), that day gets the original exercise back.
  const planExerciseIds = await getPlanExerciseIds(planId);
  const toAlreadySwapped = subs.find((s) => s.from_exercise_id === toId && s.to_exercise_id !== fromId);
  if (toId !== fromId && planExerciseIds.has(toId) && !toAlreadySwapped) {
    await upsertSubstitution(planId, weekStartIso, toId, fromId);
  }
  res.status(201).json(await getPlan(planId, req.userId, weekStartIso));
});

app.delete('/api/plans/:id/substitutions/:fromExerciseId', async (req, res) => {
  const planId = Number(req.params.id);
  const fromExerciseId = Number(req.params.fromExerciseId);
  if (!(await ownedRow('plans', planId, req.userId))) return res.status(404).json({ error: 'plan not found' });
  const weekStartIso = weekStartFromQuery(req);
  const subs = await getPlanSubstitutions(planId, weekStartIso);
  const existing = subs.find((s) => s.from_exercise_id === fromExerciseId);
  await run('DELETE FROM plan_substitutions WHERE plan_id = ? AND week_start = ? AND from_exercise_id = ?', [
    planId,
    weekStartIso,
    fromExerciseId,
  ]);
  // Undo the other half of a two-way swap too.
  if (existing) await deleteSubstitution(planId, weekStartIso, existing.to_exercise_id, fromExerciseId);
  res.status(201).json(await getPlan(planId, req.userId, weekStartIso));
});

init()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`gymprogress server running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database', err);
    process.exit(1);
  });
