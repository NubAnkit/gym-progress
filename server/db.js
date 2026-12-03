const path = require('node:path');
const { createClient } = require('@libsql/client');

const client = process.env.TURSO_DATABASE_URL
  ? createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    })
  : createClient({ url: `file:${path.join(__dirname, 'gymprogress.db')}` });

const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps',
  'Quads', 'Hamstrings', 'Calves', 'Abductors', 'Adductors',
];

const DEFAULT_EXERCISES = [
  ['Bench Press', ['Chest']],
  ['Pec Fly', ['Chest']],
  ['Pull-Up', ['Back']],
  ['Lat Pulldown', ['Back']],
  ['DB Shoulder Press', ['Shoulders']],
  ['Lateral Raise', ['Shoulders']],
  ['Shrugs', ['Shoulders']],
  ['DB Curl', ['Biceps']],
  ['Tricep Pulldown', ['Triceps']],
  ['Squat', ['Quads', 'Hamstrings']],
  ['Leg Press', ['Quads', 'Hamstrings']],
  ['Leg Extension', ['Quads']],
  ['Calf Raise', ['Calves']],
  ['Leg Abductor', ['Abductors']],
  ['Leg Adductor', ['Adductors']],
];

async function init() {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      muscle_groups TEXT NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS workouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      gym TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    )
  `);
  const workoutCols = await client.execute('PRAGMA table_info(workouts)');
  if (!workoutCols.rows.some((c) => c.name === 'preset_id')) {
    await client.execute('ALTER TABLE workouts ADD COLUMN preset_id INTEGER');
  }
  // A gym visit logged without sets (e.g. "Personal trainer") has a label.
  if (!workoutCols.rows.some((c) => c.name === 'label')) {
    await client.execute('ALTER TABLE workouts ADD COLUMN label TEXT');
  }
  await client.execute(`
    CREATE TABLE IF NOT EXISTS sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workout_id INTEGER NOT NULL REFERENCES workouts(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      weight REAL,
      reps INTEGER,
      created_at TEXT NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS exercise_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workout_id INTEGER NOT NULL REFERENCES workouts(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      note TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(workout_id, exercise_id)
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0
    )
  `);
  const presetCols = await client.execute('PRAGMA table_info(presets)');
  if (!presetCols.rows.some((c) => c.name === 'position')) {
    await client.execute('ALTER TABLE presets ADD COLUMN position INTEGER NOT NULL DEFAULT 0');
    await client.execute('UPDATE presets SET position = id');
  }
  await client.execute(`
    CREATE TABLE IF NOT EXISTS preset_exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      preset_id INTEGER NOT NULL REFERENCES presets(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      position INTEGER NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS plan_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL REFERENCES plans(id),
      preset_id INTEGER NOT NULL REFERENCES presets(id),
      position INTEGER NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS plan_substitutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL REFERENCES plans(id),
      week_start TEXT NOT NULL,
      from_exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      to_exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      created_at TEXT NOT NULL,
      UNIQUE(plan_id, week_start, from_exercise_id)
    )
  `);

  // People using the app. Workouts, presets and plans belong to one person;
  // exercises are shared. Existing rows from before this table belong to the
  // first person (Ankit), so no data changes owner or is lost.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )
  `);
  const now = new Date().toISOString();
  await client.execute({ sql: 'INSERT OR IGNORE INTO users (name, created_at) VALUES (?, ?)', args: ['Ankit', now] });
  await client.execute({ sql: 'INSERT OR IGNORE INTO users (name, created_at) VALUES (?, ?)', args: ['Garrett', now] });
  const ownerRes = await client.execute({ sql: 'SELECT id FROM users WHERE name = ?', args: ['Ankit'] });
  const defaultUserId = Number(ownerRes.rows[0].id);
  for (const table of ['workouts', 'presets', 'plans']) {
    const cols = await client.execute(`PRAGMA table_info(${table})`);
    if (!cols.rows.some((c) => c.name === 'user_id')) {
      await client.execute(`ALTER TABLE ${table} ADD COLUMN user_id INTEGER REFERENCES users(id)`);
    }
    await client.execute({ sql: `UPDATE ${table} SET user_id = ? WHERE user_id IS NULL`, args: [defaultUserId] });
  }
  // Optional motivation photo per person, stored as a small JPEG data URL.
  const userCols = await client.execute('PRAGMA table_info(users)');
  if (!userCols.rows.some((c) => c.name === 'photo')) {
    await client.execute('ALTER TABLE users ADD COLUMN photo TEXT');
  }

  const countRes = await client.execute('SELECT COUNT(*) AS c FROM exercises');
  const count = Number(countRes.rows[0].c);
  if (count === 0) {
    await client.batch(
      DEFAULT_EXERCISES.map(([name, groups]) => ({
        sql: 'INSERT INTO exercises (name, muscle_groups) VALUES (?, ?)',
        args: [name, groups.join(',')],
      })),
      'write'
    );
  }
}

module.exports = { client, MUSCLE_GROUPS, init };
