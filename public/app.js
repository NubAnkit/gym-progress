(() => {
  const SETTINGS_KEY = 'gymprogress_settings';
  // Which person is using the app on this device (see the Users section).
  const USER_KEY = 'gymprogress_user';
  // resetDay: 0 = Sunday … 6 = Saturday; resetHour: 0–23, local time.
  const DEFAULT_SETTINGS = { filterByPreset: false, theme: 'dark', coverageOpen: false, resetDay: 1, resetHour: 0 };
  // Each theme's colors live in style.css under :root[data-theme="…"]; `color`
  // is the browser chrome color (iOS status bar) and matches its --bg.
  const THEMES = {
    dark: { label: 'Dark', color: '#111318' },
    light: { label: 'Light', color: '#e9effa' },
    green: { label: 'Green', color: '#0d1411' },
  };
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        const settings = { ...DEFAULT_SETTINGS, ...saved };
        // Older versions only had a light mode on/off switch.
        if (!saved.theme && saved.lightMode) settings.theme = 'light';
        delete settings.lightMode;
        return settings;
      }
    } catch (_) {}
    return { ...DEFAULT_SETTINGS };
  }

  function applyTheme() {
    const theme = THEMES[state.settings.theme] ? state.settings.theme : 'dark';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').setAttribute('content', THEMES[theme].color);
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (_) {}
  }

  const state = {
    userName: '',
    photo: null, // motivation photo data URL, if this person set one
    exercises: [],
    muscleGroups: [],
    activeWorkout: null,
    view: 'today',
    presets: [],
    selectedPresetId: '',
    editingPresetId: null,
    presetPickerOrder: [],
    settings: loadSettings(),
    userId: loadUserId(),
    plans: [],
    editingPlanId: null,
    planPickerOrder: [],
    historyWorkouts: [],
    calendarWeekStart: startOfWeekLocal(new Date()),
    selectedDay: null,
    dayEditMode: false,
    startPlanId: '',
    startPresetId: null,
  };

  function loadUserId() {
    try {
      return Number(localStorage.getItem(USER_KEY)) || null;
    } catch (_) {
      return null;
    }
  }

  async function api(path, options) {
    const headers = { 'Content-Type': 'application/json' };
    if (state.userId) headers['X-User-Id'] = String(state.userId);
    const res = await fetch(path, {
      headers,
      ...options,
    });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (body.error) message = body.error;
      } catch (_) {}
      throw new Error(message);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function formatTime(iso) {
    const d = new Date(iso);
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // Line icons for the card action buttons (static markup, no user text).
  const ICONS = {
    eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff:
      '<path d="M17.9 17.9A10 10 0 0 1 12 19c-7 0-11-7-11-7a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.2 3.2"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M1 1l22 22"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    x: '<path d="M18 6L6 18"/><path d="M6 6l12 12"/>',
  };

  function setIconButton(btn, icon, label) {
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  function iconButton(icon, label, variant) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-btn icon-btn-${variant}`;
    setIconButton(btn, icon, label);
    return btn;
  }

  function dayKey(date) {
    const d = typeof date === 'string' ? new Date(date) : date;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function startOfWeekLocal(date) {
    const d = new Date(date);
    const day = d.getDay(); // 0 = Sunday
    const diff = -day; // Sunday as start of week (calendar only)
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + diff);
    return d;
  }

  // Start of the plan week: the most recent weekly reset (Monday 12am local by
  // default, adjustable in Settings). Coverage, plan rotation, and swaps all use it.
  function startOfPlanWeekLocal(date) {
    const now = new Date(date);
    const { resetDay, resetHour } = state.settings;
    const start = new Date(now);
    start.setHours(resetHour, 0, 0, 0);
    start.setDate(start.getDate() - ((now.getDay() - resetDay + 7) % 7));
    if (start > now) start.setDate(start.getDate() - 7);
    return start;
  }

  function formatHour(hour) {
    const d = new Date(2000, 0, 1, hour);
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  function resetLabel() {
    return `${DAY_NAMES[state.settings.resetDay].slice(0, 3)} ${formatHour(state.settings.resetHour)}`;
  }

  function planWeekQuery() {
    return `week_start=${encodeURIComponent(startOfPlanWeekLocal(new Date()).toISOString())}`;
  }

  function groupSetsByExercise(sets) {
    const order = [];
    const map = new Map();
    for (const s of sets) {
      if (!map.has(s.exercise_id)) {
        map.set(s.exercise_id, { exercise_id: s.exercise_id, exercise_name: s.exercise_name, sets: [] });
        order.push(s.exercise_id);
      }
      map.get(s.exercise_id).sets.push(s);
    }
    return order.map((id) => map.get(id));
  }

  function renderSetGroups(groups, { deletable, onDeleted, workoutId, notes } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'view';
    for (const group of groups) {
      const block = document.createElement('div');
      block.className = 'exercise-block';
      const h3 = document.createElement('h3');
      h3.textContent = group.exercise_name;
      block.appendChild(h3);
      // Latest set first, keeping its set number.
      [...group.sets].reverse().forEach((s, i) => {
        const setNumber = group.sets.length - i;
        const row = document.createElement('div');
        row.className = 'set-row';
        const label = document.createElement('span');
        const weightText = s.weight !== null && s.weight !== undefined && s.weight !== '' ? `${s.weight} lb × ` : '';
        label.textContent = `Set ${setNumber}: ${weightText}${s.reps} reps`;
        row.appendChild(label);
        if (deletable) {
          const del = document.createElement('button');
          del.className = 'btn-danger-text btn-remove-x';
          del.textContent = '×';
          del.title = 'Remove set';
          del.setAttribute('aria-label', 'Remove set');
          del.addEventListener('click', async () => {
            await api(`/api/sets/${s.id}`, { method: 'DELETE' });
            if (onDeleted) onDeleted();
          });
          row.appendChild(del);
        }
        block.appendChild(row);
      });

      if (workoutId) {
        const noteInput = document.createElement('input');
        noteInput.type = 'text';
        noteInput.className = 'note-input';
        noteInput.placeholder = 'Note for next time (e.g. weak day, move up weight)';
        noteInput.value = (notes && notes[group.exercise_id]) || '';
        noteInput.addEventListener('blur', async () => {
          await api(`/api/workouts/${workoutId}/notes`, {
            method: 'PUT',
            body: JSON.stringify({ exercise_id: group.exercise_id, note: noteInput.value }),
          });
        });
        block.appendChild(noteInput);
      }

      wrap.appendChild(block);
    }
    return wrap;
  }

  // ---- Exercises ----

  async function loadExercises() {
    state.exercises = await api('/api/exercises');
    state.muscleGroups = await api('/api/muscle-groups');
    populateExerciseSelect(document.getElementById('exercise-select'), { list: getExercisesForLogging() });
    populateExerciseSelect(document.getElementById('progress-exercise-select'), { placeholder: 'Choose an exercise…' });
    populateMuscleGroupCheckboxes();
    populateExercisePicker();
  }

  function getExercisesForLogging() {
    if (state.settings.filterByPreset && state.selectedPresetId) {
      const preset = state.presets.find((p) => String(p.id) === String(state.selectedPresetId));
      if (preset) {
        // Include this week's swapped-in exercises so they can be selected too.
        const ids = new Set(preset.exercises.map((ex) => ex.id));
        for (const ex of getEffectivePresetExercises(preset)) ids.add(ex.id);
        const filtered = state.exercises.filter((ex) => ids.has(ex.id));
        if (filtered.length > 0) return filtered;
      }
    }
    return state.exercises;
  }

  // jumpToPlan: select the first exercise of the plan day that isn't logged yet,
  // used when the day changes so Log a Set starts on the day's next exercise.
  function refreshExerciseSelectFilter({ jumpToPlan = false } = {}) {
    const select = document.getElementById('exercise-select');
    if (!select) return;
    populateExerciseSelect(select, { list: getExercisesForLogging() });
    if (jumpToPlan) selectNextPlanExercise(select);
    renderLastTime(select.value);
  }

  function selectNextPlanExercise(select) {
    const preset = state.presets.find((p) => String(p.id) === String(state.selectedPresetId));
    const inSelect = (id) => [...select.options].some((o) => o.value === String(id));
    const planExercises = getEffectivePresetExercises(preset).filter((ex) => inSelect(ex.id));
    if (planExercises.length === 0) return;
    const logged = new Set((state.activeWorkout ? state.activeWorkout.sets : []).map((s) => s.exercise_id));
    const next = planExercises.find((ex) => !logged.has(ex.id)) || planExercises[0];
    select.value = String(next.id);
  }

  function populateExerciseSelect(select, { placeholder, list } = {}) {
    if (!select) return;
    const prevValue = select.value;
    select.innerHTML = '';
    if (placeholder) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = placeholder;
      select.appendChild(opt);
    }
    const byGroup = new Map();
    for (const ex of list || state.exercises) {
      const primary = ex.muscle_groups[0] || 'Other';
      if (!byGroup.has(primary)) byGroup.set(primary, []);
      byGroup.get(primary).push(ex);
    }
    for (const [group, list] of byGroup) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group;
      for (const ex of list) {
        const opt = document.createElement('option');
        opt.value = ex.id;
        opt.textContent = ex.name;
        optgroup.appendChild(opt);
      }
      select.appendChild(optgroup);
    }
    // Keep the previous pick only if it's still in the list. Setting a value that
    // isn't an option leaves the select blank (selectedIndex -1).
    if (prevValue && [...select.options].some((o) => o.value === prevValue)) select.value = prevValue;
  }

  function populateMuscleGroupCheckboxes() {
    const container = document.getElementById('new-exercise-groups');
    container.innerHTML = '';
    for (const group of state.muscleGroups) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = group;
      label.appendChild(checkbox);
      label.append(group);
      container.appendChild(label);
    }
  }

  function populateExercisePicker() {
    const container = document.getElementById('preset-exercise-picker');
    if (!container) return;
    container.innerHTML = '';
    state.presetPickerOrder = state.presetPickerOrder.filter((id) => state.exercises.some((ex) => ex.id === id));

    for (const ex of state.exercises) {
      const row = document.createElement('div');
      row.className = 'preset-picker-row';

      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = ex.id;
      checkbox.checked = state.presetPickerOrder.includes(ex.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          if (!state.presetPickerOrder.includes(ex.id)) state.presetPickerOrder.push(ex.id);
        } else {
          state.presetPickerOrder = state.presetPickerOrder.filter((id) => id !== ex.id);
        }
        renderPresetOrderList();
      });
      label.appendChild(checkbox);
      label.append(ex.name);
      row.appendChild(label);

      const del = iconButton('x', `Delete ${ex.name} entirely`, 'danger');
      del.classList.add('icon-btn-small');
      del.addEventListener('click', async () => {
        if (!confirm(`Delete "${ex.name}" entirely? This only works if it has no logged sets.`)) return;
        try {
          await api(`/api/exercises/${ex.id}`, { method: 'DELETE' });
          state.presetPickerOrder = state.presetPickerOrder.filter((id) => id !== ex.id);
          await loadExercises();
        } catch (e) {
          alert(e.message);
        }
      });
      row.appendChild(del);

      container.appendChild(row);
    }

    renderPresetOrderList();
  }

  function renderPresetOrderList() {
    const container = document.getElementById('preset-order-list');
    if (!container) return;
    container.innerHTML = '';
    if (state.presetPickerOrder.length === 0) {
      container.innerHTML = '<p class="muted">No exercises selected yet.</p>';
      return;
    }
    state.presetPickerOrder.forEach((exerciseId, index) => {
      const ex = state.exercises.find((e) => e.id === exerciseId);
      if (!ex) return;
      const row = document.createElement('div');
      row.className = 'preset-order-row';

      const label = document.createElement('span');
      label.textContent = `${index + 1}. ${ex.name}`;
      row.appendChild(label);

      const btns = document.createElement('div');
      btns.className = 'preset-reorder-btns';

      const upBtn = document.createElement('button');
      upBtn.className = 'btn-reorder';
      upBtn.type = 'button';
      upBtn.textContent = '↑';
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => {
        const order = state.presetPickerOrder;
        [order[index - 1], order[index]] = [order[index], order[index - 1]];
        renderPresetOrderList();
      });
      btns.appendChild(upBtn);

      const downBtn = document.createElement('button');
      downBtn.className = 'btn-reorder';
      downBtn.type = 'button';
      downBtn.textContent = '↓';
      downBtn.disabled = index === state.presetPickerOrder.length - 1;
      downBtn.addEventListener('click', () => {
        const order = state.presetPickerOrder;
        [order[index], order[index + 1]] = [order[index + 1], order[index]];
        renderPresetOrderList();
      });
      btns.appendChild(downBtn);

      row.appendChild(btns);
      container.appendChild(row);
    });
  }

  async function saveNewExercise() {
    const nameInput = document.getElementById('new-exercise-name');
    const name = nameInput.value.trim();
    const checked = Array.from(document.querySelectorAll('#new-exercise-groups input:checked')).map((c) => c.value);
    if (!name) return alert('Enter an exercise name.');
    if (checked.length === 0) return alert('Select at least one muscle group.');
    const created = await api('/api/exercises', {
      method: 'POST',
      body: JSON.stringify({ name, muscle_groups: checked }),
    });
    nameInput.value = '';
    document.querySelectorAll('#new-exercise-groups input:checked').forEach((c) => (c.checked = false));
    document.getElementById('new-exercise-form').hidden = true;
    await loadExercises();
    const select = document.getElementById('exercise-select');
    if (!Array.from(select.options).some((o) => o.value === String(created.id))) {
      populateExerciseSelect(select, { list: state.exercises });
    }
    select.value = created.id;
    renderLastTime(created.id);
  }

  // ---- Today / active workout ----

  async function refreshToday() {
    state.activeWorkout = await api('/api/workouts/active');
    // After a reload, pick the plan day back up from the active workout so
    // Today's Plan and plan swaps keep working mid-workout.
    if (state.activeWorkout && state.activeWorkout.preset_id && !state.selectedPresetId) {
      state.selectedPresetId = String(state.activeWorkout.preset_id);
      document.getElementById('plan-preset-select').value = state.selectedPresetId;
      refreshExerciseSelectFilter({ jumpToPlan: true });
    }
    renderToday();
  }

  function renderToday() {
    const noWorkoutCard = document.getElementById('today-no-workout');
    const activeCard = document.getElementById('today-active-workout');
    const logWrap = document.getElementById('today-log');
    const addSetCard = document.getElementById('today-add-set-card');

    if (!state.activeWorkout) {
      renderStartMotivation();
      noWorkoutCard.hidden = false;
      activeCard.hidden = true;
      logWrap.hidden = true;
      addSetCard.hidden = true;
      document.getElementById('today-plan-card').hidden = true;
      return;
    }

    noWorkoutCard.hidden = true;
    activeCard.hidden = false;
    logWrap.hidden = false;
    addSetCard.hidden = false;

    document.getElementById('active-workout-date').textContent = `${formatDate(state.activeWorkout.date)} · ${formatTime(state.activeWorkout.date)}`;

    logWrap.innerHTML = '';
    // Most recently logged exercise first so it sits right under the Log a Set form.
    const lastSetId = (group) => group.sets[group.sets.length - 1].id;
    const groups = groupSetsByExercise(state.activeWorkout.sets).sort((a, b) => lastSetId(b) - lastSetId(a));
    if (groups.length > 0) {
      logWrap.appendChild(
        renderSetGroups(groups, {
          deletable: true,
          onDeleted: refreshToday,
          workoutId: state.activeWorkout.id,
          notes: state.activeWorkout.notes,
        })
      );
    }

    renderLastTime(document.getElementById('exercise-select').value);
    renderTodayPlan();
  }

  async function startWorkout() {
    const btn = document.getElementById('start-workout-btn');
    if (btn.disabled) return;
    const presetId = state.startPresetId || null;
    // Block double taps (easy while Render wakes up) from creating two workouts.
    btn.disabled = true;
    try {
      state.activeWorkout = await api('/api/workouts', {
        method: 'POST',
        body: JSON.stringify({ gym: null, preset_id: presetId }),
      });
    } finally {
      btn.disabled = false;
    }
    if (presetId) {
      state.selectedPresetId = String(presetId);
      document.getElementById('plan-preset-select').value = String(presetId);
      refreshExerciseSelectFilter({ jumpToPlan: true });
    }
    renderToday();
    renderCoverage();
  }

  function renderStartPlanPicker() {
    const select = document.getElementById('start-plan-select');
    const prev = state.startPlanId;
    select.innerHTML = '<option value="">No plan</option>';
    for (const plan of state.plans) {
      const opt = document.createElement('option');
      opt.value = plan.id;
      opt.textContent = plan.name;
      select.appendChild(opt);
    }
    if (prev && state.plans.some((p) => String(p.id) === String(prev))) {
      select.value = String(prev);
    } else {
      const defaultPlan = state.plans.find((p) => p.name.toLowerCase() === 'normal') || state.plans[0];
      state.startPlanId = defaultPlan ? String(defaultPlan.id) : '';
      select.value = state.startPlanId;
    }
    renderStartPlanDays();
  }

  function renderStartPlanDays() {
    const chips = document.getElementById('start-plan-days');
    const nextLine = document.getElementById('start-plan-next');
    chips.innerHTML = '';
    nextLine.textContent = '';
    const plan = state.plans.find((p) => String(p.id) === String(state.startPlanId));
    if (!plan) {
      state.startPresetId = null;
      return;
    }
    const next = plan.presets.find((p) => p.id === plan.next_preset_id);
    if (!state.startPresetId || !plan.presets.some((p) => p.id === state.startPresetId)) {
      state.startPresetId = plan.next_preset_id;
    }
    // A one-day plan is repeated every session, so never shade its day as done.
    const done = new Set(plan.presets.length > 1 ? plan.done_preset_ids || [] : []);
    const total = plan.presets.length;
    if (total > 1 && plan.presets.every((p) => done.has(p.id))) {
      nextLine.textContent = `All ${total} days done this week`;
    } else if (next) {
      // Weekly tally for multi-day plans, e.g. "Next up: Day 3 · 2 of 3 days done this week".
      nextLine.textContent = total > 1 ? `Next up: ${next.name} · ${done.size} of ${total} days done this week` : `Next up: ${next.name}`;
    }
    for (const preset of plan.presets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'plan-chip';
      if (done.has(preset.id)) chip.classList.add('completed');
      if (preset.id === state.startPresetId) chip.classList.add('selected');
      chip.textContent = done.has(preset.id) ? `✓ ${preset.name}` : preset.name;
      if (done.has(preset.id)) chip.title = 'Done this week';
      chip.addEventListener('click', () => {
        state.startPresetId = preset.id;
        renderStartPlanDays();
      });
      chips.appendChild(chip);
    }
  }

  // ---- Gym visits ----
  // A visit is a finished workout with a label and no sets: a trainer session,
  // cardio, or a day the plan didn't fit. It can optionally count as a plan day.

  function dateInputValue(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function toggleVisitForm() {
    const form = document.getElementById('visit-form');
    form.hidden = !form.hidden;
    if (form.hidden) return;
    const dateInput = document.getElementById('visit-date');
    dateInput.value = dateInputValue(new Date());
    dateInput.max = dateInput.value;
    document.getElementById('visit-label').value = '';
    const select = document.getElementById('visit-preset');
    select.innerHTML = '<option value="">Not a plan day</option>';
    const plan = state.plans.find((p) => String(p.id) === String(state.startPlanId));
    for (const preset of plan ? plan.presets : []) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      select.appendChild(opt);
    }
  }

  async function saveVisit() {
    const value = document.getElementById('visit-date').value;
    if (!value) {
      alert('Pick a date.');
      return;
    }
    const [y, m, d] = value.split('-').map(Number);
    const label = document.getElementById('visit-label').value.trim() || 'Gym visit';
    const presetId = document.getElementById('visit-preset').value || null;
    await api('/api/workouts', {
      method: 'POST',
      // Local noon, so the visit lands on the picked day in every timezone.
      body: JSON.stringify({ date: new Date(y, m - 1, d, 12).toISOString(), label, preset_id: presetId }),
    });
    document.getElementById('visit-form').hidden = true;
    const toggle = document.getElementById('visit-toggle');
    toggle.textContent = `Logged “${label}” on ${formatDate(new Date(y, m - 1, d, 12).toISOString())} ✓`;
    setTimeout(() => (toggle.textContent = '+ Log a gym visit without sets'), 4000);
    state.startPresetId = null;
    await loadWorkoutPlans();
  }

  async function finishWorkout() {
    if (!state.activeWorkout) return;
    await api(`/api/workouts/${state.activeWorkout.id}/finish`, { method: 'POST' });
    state.activeWorkout = null;
    // Drop the day just finished so the start card moves on to the next one.
    state.startPresetId = null;
    renderToday();
    renderHistory();
    await loadWorkoutPlans();
  }

  async function addSet() {
    if (!state.activeWorkout) return;
    const exerciseId = document.getElementById('exercise-select').value;
    const weight = document.getElementById('weight-input').value;
    const reps = document.getElementById('reps-input').value;
    if (!exerciseId) return alert('Choose an exercise.');
    if (weight === '') return alert('Enter a weight (use 0 for bodyweight).');
    if (!reps) return alert('Enter reps.');
    // Only people with a motivation photo get the personal-best pop-up.
    const previousBest = state.photo ? bestSet(await api(`/api/exercises/${exerciseId}/history`)) : null;
    await api(`/api/workouts/${state.activeWorkout.id}/sets`, {
      method: 'POST',
      body: JSON.stringify({ exercise_id: Number(exerciseId), weight: weight === '' ? null : Number(weight), reps: Number(reps) }),
    });
    document.getElementById('swap-picker-wrap').hidden = true;
    await refreshToday();
    await renderCoverage();
    const newSet = { weight: Number(weight), reps: Number(reps) };
    if (previousBest && beats(newSet, previousBest)) {
      const name = state.exercises.find((e) => String(e.id) === String(exerciseId))?.name || 'This exercise';
      showPersonalBest(name, newSet, previousBest);
    }
  }

  // Best set across every earlier set of an exercise, using the Progress
  // chart's rule: heaviest weight, then most reps at that weight. Null if the
  // exercise has never been logged (a first time isn't a personal best).
  function bestSet(history) {
    let best = null;
    for (const entry of history) {
      for (const s of entry.sets) {
        const set = { weight: Number(s.weight) || 0, reps: Number(s.reps) || 0 };
        if (!best || beats(set, best)) best = set;
      }
    }
    return best;
  }

  function beats(a, b) {
    return a.weight > b.weight || (a.weight === b.weight && a.reps > b.reps);
  }

  function showPersonalBest(exerciseName, set, previous) {
    document.getElementById('pr-photo').src = state.photo;
    document.getElementById('pr-detail').textContent = `${exerciseName} · ${set.weight} lb × ${set.reps}`;
    document.getElementById('pr-previous').textContent = `Previous best: ${previous.weight} lb × ${previous.reps}`;
    document.getElementById('pr-popup').hidden = false;
    document.getElementById('pr-close-btn').focus();
  }

  // When the selected exercise changes, start the Weight box at a sensible
  // number: the latest set of it in this workout, else the first set from last
  // time, else blank. Re-renders for the same exercise (like after Add Set)
  // leave whatever was typed alone.
  function prefillWeight(exerciseId, last) {
    if (String(exerciseId) === String(state.weightPrefilledFor)) return;
    state.weightPrefilledFor = String(exerciseId);
    const today = state.activeWorkout
      ? state.activeWorkout.sets.filter((s) => String(s.exercise_id) === String(exerciseId))
      : [];
    let weight = '';
    if (today.length > 0) weight = today[today.length - 1].weight ?? '';
    else if (last && last.sets.length > 0) weight = last.sets[0].weight ?? '';
    document.getElementById('weight-input').value = weight;
  }

  async function renderLastTime(exerciseId) {
    refreshUndoSwap();
    const container = document.getElementById('last-time-info');
    if (!exerciseId) {
      container.innerHTML = '';
      return;
    }
    const history = await api(`/api/exercises/${exerciseId}/history`);
    const currentWorkoutId = state.activeWorkout ? state.activeWorkout.id : null;
    const past = history.filter((entry) => entry.workout_id !== currentWorkoutId);
    const last = past.length > 0 ? past[past.length - 1] : null;
    prefillWeight(exerciseId, last);
    if (!last) {
      container.innerHTML = '<span class="muted">No previous data for this exercise yet.</span>';
      return;
    }
    const setsText = last.sets.map((s) => `${s.weight ?? '–'}×${s.reps}`).join(', ');
    const noteHtml = last.note ? `<span class="note-flag">📝 ${escapeHtml(last.note)}</span>` : '';
    container.innerHTML = `Last time (${formatDate(last.date)}):<span class="muted">${setsText}</span>${noteHtml}`;
  }

  // ---- Swap exercise ----

  async function openSwapPicker() {
    const wrap = document.getElementById('swap-picker-wrap');
    // Second tap on Swap closes the picker, like + New does for its form.
    if (!wrap.hidden) {
      wrap.hidden = true;
      return;
    }
    const exerciseId = document.getElementById('exercise-select').value;
    if (!exerciseId) return alert('Choose an exercise first.');

    const data = await api(`/api/exercises/${exerciseId}/swap-candidates?${planWeekQuery()}`);
    const label = document.getElementById('swap-picker-label');
    const picker = document.getElementById('swap-picker');
    wrap.dataset.fromExerciseId = exerciseId;

    label.textContent = 'Swap to:';
    picker.innerHTML = '<option value="">Choose a replacement…</option>';

    const freshSame = data.candidates.filter((c) => c.same_group && !c.done_this_week);
    const usedSame = data.candidates.filter((c) => c.same_group && c.done_this_week);
    const other = data.candidates.filter((c) => !c.same_group);
    const group = data.source_muscle_group;

    const addGroup = (optLabel, list) => {
      if (list.length === 0) return;
      const optgroup = document.createElement('optgroup');
      optgroup.label = optLabel;
      for (const c of list) {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name;
        optgroup.appendChild(opt);
      }
      picker.appendChild(optgroup);
    };

    addGroup(group ? `${group} — not done this week` : 'Not done this week', freshSame);
    addGroup(group ? `${group} — already done this week` : 'Already done this week', usedSame);
    addGroup('Other exercises', other);

    wrap.hidden = false;
  }

  async function applySwap(toExerciseId) {
    if (!toExerciseId) return;
    const wrap = document.getElementById('swap-picker-wrap');
    const fromExerciseId = Number(wrap.dataset.fromExerciseId);
    wrap.hidden = true;

    await maybeRecordPlanSubstitution(fromExerciseId, Number(toExerciseId));
    // Rebuild the list after the swap is saved so the preset-only filter
    // includes the new exercise, then select it. Selecting it first left the
    // dropdown blank, so its sets couldn't be logged.
    const select = document.getElementById('exercise-select');
    populateExerciseSelect(select, { list: getExercisesForLogging() });
    if (![...select.options].some((o) => o.value === String(toExerciseId))) {
      const ex = state.exercises.find((e) => e.id === Number(toExerciseId));
      if (ex) {
        const opt = document.createElement('option');
        opt.value = ex.id;
        opt.textContent = ex.name;
        select.appendChild(opt);
      }
    }
    select.value = String(toExerciseId);
    renderLastTime(toExerciseId).catch((e) => alert(e.message));
  }

  async function maybeRecordPlanSubstitution(fromExerciseId, toExerciseId) {
    const preset = state.presets.find((p) => String(p.id) === String(state.selectedPresetId));
    if (!preset || !preset.plan_id) return;

    const effective = getEffectivePresetExercises(preset);
    const match = effective.find((ex) => ex.id === fromExerciseId);
    if (!match) return; // swapped-from exercise isn't part of this plan's preset at all

    const trueFromId = match.original_id ?? match.id;

    if (toExerciseId === trueFromId) {
      // swapping back to the original - clear the standing substitution instead of recording a no-op
      await api(`/api/plans/${preset.plan_id}/substitutions/${trueFromId}?${planWeekQuery()}`, { method: 'DELETE' });
    } else {
      await api(`/api/plans/${preset.plan_id}/substitutions?${planWeekQuery()}`, {
        method: 'POST',
        body: JSON.stringify({ from_exercise_id: trueFromId, to_exercise_id: toExerciseId }),
      });
    }
    await loadWorkoutPlans();
  }

  // ---- Coverage ----

  async function renderCoverage() {
    const data = await api(`/api/coverage?${planWeekQuery()}`);
    const list = document.getElementById('coverage-list');
    list.innerHTML = '';
    for (const group of data.groups) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = group.name;
      const badge = document.createElement('span');
      badge.className = 'coverage-badge' + (group.covered ? ' covered' : '');
      badge.textContent = group.covered ? '✓' : '';
      li.appendChild(label);
      li.appendChild(badge);
      list.appendChild(li);
    }
    document.getElementById('coverage-note').textContent = `Muscle groups trained since ${resetLabel()}.`;
    const covered = data.groups.filter((g) => g.covered).length;
    document.getElementById('coverage-summary').textContent = `${covered} of ${data.groups.length}`;
  }

  function applyCoverageOpen() {
    const open = !!state.settings.coverageOpen;
    document.getElementById('coverage-body').hidden = !open;
    document.getElementById('coverage-toggle').setAttribute('aria-expanded', String(open));
  }

  // ---- History ----

  function buildCalendarWeek(weekStart, weekOffsetFromNow, workoutLabel = null) {
    const wrap = document.createElement('div');
    wrap.className = 'calendar-month';

    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const sameMonth = weekStart.getMonth() === weekEnd.getMonth();
    const startLabel = weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const endLabel = weekEnd.toLocaleDateString(
      undefined,
      sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' }
    );

    const relativeLabel =
      weekOffsetFromNow === 0
        ? 'This week'
        : weekOffsetFromNow === -1
          ? 'Last week'
          : weekOffsetFromNow < -1
            ? `${-weekOffsetFromNow} weeks ago`
            : null;

    const heading = document.createElement('h3');
    if (workoutLabel) {
      // e.g. "Last workout week (Oct 11 – 17)" with "2 weeks ago" as a muted note.
      heading.textContent = `${workoutLabel} (${startLabel} – ${endLabel})`;
      if (relativeLabel) {
        const ago = document.createElement('span');
        ago.className = 'calendar-week-ago';
        ago.textContent = relativeLabel;
        heading.appendChild(ago);
      }
    } else {
      heading.textContent = relativeLabel ? `${relativeLabel} (${startLabel} – ${endLabel})` : `${startLabel} – ${endLabel}`;
    }
    wrap.appendChild(heading);

    const weekdays = document.createElement('div');
    weekdays.className = 'calendar-weekdays';
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach((d) => {
      const span = document.createElement('span');
      span.textContent = d;
      weekdays.appendChild(span);
    });
    wrap.appendChild(weekdays);

    const grid = document.createElement('div');
    grid.className = 'calendar-grid';

    // Gym visits (a label and no sets) get their own color, unless the day
    // also has a regular workout.
    const isVisit = (w) => w.label && w.set_count === 0;
    const workoutDays = new Set(state.historyWorkouts.filter((w) => !isVisit(w)).map((w) => dayKey(w.date)));
    const visitDays = new Set(state.historyWorkouts.filter(isVisit).map((w) => dayKey(w.date)));
    const todayKey = dayKey(new Date());

    for (let i = 0; i < 7; i++) {
      const cellDate = new Date(weekStart);
      cellDate.setDate(cellDate.getDate() + i);
      const key = dayKey(cellDate);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'calendar-day';
      if (workoutDays.has(key)) btn.classList.add('has-workout');
      else if (visitDays.has(key)) btn.classList.add('has-visit');
      if (key === todayKey) btn.classList.add('today');
      if (state.selectedDay === key) btn.classList.add('selected');
      btn.textContent = String(cellDate.getDate());
      btn.addEventListener('click', () => {
        state.selectedDay = state.selectedDay === key ? null : key;
        renderCalendar();
        renderCalendarDayDetail().catch((e) => alert(e.message));
      });
      grid.appendChild(btn);
    }

    wrap.appendChild(grid);
    return wrap;
  }

  // Sunday-start weeks that have at least one workout, oldest first.
  function workoutWeekStarts() {
    const times = new Set(state.historyWorkouts.map((w) => startOfWeekLocal(new Date(w.date)).getTime()));
    return [...times].sort((a, b) => a - b);
  }

  // The most recent week with a workout before `week`, or the week right
  // before it if there are no earlier workouts.
  function priorWorkoutWeek(week) {
    const earlier = workoutWeekStarts().filter((t) => t < week.getTime());
    if (earlier.length > 0) return new Date(earlier[earlier.length - 1]);
    const d = new Date(week);
    d.setDate(d.getDate() - 7);
    return d;
  }

  function isWorkoutWeek(week) {
    return workoutWeekStarts().includes(week.getTime());
  }

  // The next week with a workout after `week`, capped at this week.
  function nextWorkoutWeek(week) {
    const thisWeek = startOfWeekLocal(new Date());
    const later = workoutWeekStarts().find((t) => t > week.getTime() && t < thisWeek.getTime());
    return later ? new Date(later) : thisWeek;
  }

  function weeksFromNow(week) {
    const msPerWeek = 7 * 24 * 60 * 60 * 1000;
    return Math.round((week.getTime() - startOfWeekLocal(new Date()).getTime()) / msPerWeek);
  }

  function renderCalendar() {
    const container = document.getElementById('calendar-months');
    container.innerHTML = '';
    const shownWeek = state.calendarWeekStart;
    const priorWeek = priorWorkoutWeek(shownWeek);
    const atThisWeek = weeksFromNow(shownWeek) === 0;
    const priorLabel = isWorkoutWeek(priorWeek) ? (atThisWeek ? 'Last workout week' : 'Previous workout week') : null;

    container.appendChild(buildCalendarWeek(priorWeek, weeksFromNow(priorWeek), priorLabel));
    container.appendChild(buildCalendarWeek(shownWeek, weeksFromNow(shownWeek)));
  }

  function buildSetEditor(s, onSaved, onCancel) {
    const editor = document.createElement('div');
    editor.className = 'set-editor';

    const weightInput = document.createElement('input');
    weightInput.type = 'number';
    weightInput.inputMode = 'decimal';
    weightInput.placeholder = 'lb';
    weightInput.value = s.weight ?? '';

    const repsInput = document.createElement('input');
    repsInput.type = 'number';
    repsInput.inputMode = 'numeric';
    repsInput.min = '1';
    repsInput.placeholder = 'reps';
    repsInput.value = s.reps;

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-primary btn-small';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', async () => {
      if (weightInput.value === '') return alert('Enter a weight (use 0 for bodyweight).');
      await api(`/api/sets/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ weight: weightInput.value, reps: repsInput.value }),
      });
      onSaved();
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary btn-small';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', onCancel);

    editor.append(weightInput, repsInput, saveBtn, cancelBtn);
    return editor;
  }

  function buildAddForgottenSetForm(workoutId, onChanged) {
    const form = document.createElement('div');
    form.className = 'set-editor add-forgotten-set';

    const select = document.createElement('select');
    populateExerciseSelect(select, { placeholder: 'Exercise' });

    const weightInput = document.createElement('input');
    weightInput.type = 'number';
    weightInput.inputMode = 'decimal';
    weightInput.placeholder = 'lb';

    const repsInput = document.createElement('input');
    repsInput.type = 'number';
    repsInput.inputMode = 'numeric';
    repsInput.min = '1';
    repsInput.placeholder = 'reps';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-primary btn-small';
    addBtn.textContent = 'Add set';
    addBtn.addEventListener('click', async () => {
      if (!select.value || !repsInput.value) return;
      if (weightInput.value === '') return alert('Enter a weight (use 0 for bodyweight).');
      await api(`/api/workouts/${workoutId}/sets`, {
        method: 'POST',
        body: JSON.stringify({
          exercise_id: Number(select.value),
          weight: weightInput.value,
          reps: repsInput.value,
        }),
      });
      onChanged();
    });

    form.append(select, weightInput, repsInput, addBtn);
    return form;
  }

  function renderCompactGroups(groups, { editing, workoutId, notes, onChanged }) {
    const wrap = document.createElement('div');
    wrap.className = 'compact-groups';
    for (const g of groups) {
      const block = document.createElement('div');
      block.className = 'compact-exercise';

      const row = document.createElement('div');
      row.className = 'compact-row';

      const name = document.createElement('div');
      name.className = 'compact-name';
      name.textContent = g.exercise_name;
      row.appendChild(name);

      const chips = document.createElement('div');
      chips.className = 'compact-sets';
      for (const s of g.sets) {
        const chip = document.createElement('span');
        chip.className = 'set-chip';
        chip.textContent = `${s.weight ?? '–'}×${s.reps}`;
        if (editing) {
          chip.classList.add('editable');
          chip.title = 'Edit set';
          chip.addEventListener('click', () => {
            const editor = buildSetEditor(s, onChanged, () => chips.replaceChild(chip, editor));
            chips.replaceChild(editor, chip);
          });
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'chip-remove';
          removeBtn.textContent = '×';
          removeBtn.title = 'Remove set';
          removeBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            await api(`/api/sets/${s.id}`, { method: 'DELETE' });
            onChanged();
          });
          chip.appendChild(removeBtn);
        }
        chips.appendChild(chip);
      }
      row.appendChild(chips);
      block.appendChild(row);

      const existingNote = notes && notes[g.exercise_id];
      if (editing) {
        const noteInput = document.createElement('input');
        noteInput.type = 'text';
        noteInput.className = 'note-input';
        noteInput.placeholder = 'Note for next time (e.g. weak day, move up weight)';
        noteInput.value = existingNote || '';
        noteInput.addEventListener('blur', async () => {
          await api(`/api/workouts/${workoutId}/notes`, {
            method: 'PUT',
            body: JSON.stringify({ exercise_id: g.exercise_id, note: noteInput.value }),
          });
        });
        block.appendChild(noteInput);
      } else if (existingNote) {
        const noteLine = document.createElement('div');
        noteLine.className = 'note-text';
        noteLine.textContent = existingNote;
        block.appendChild(noteLine);
      }

      wrap.appendChild(block);
    }
    return wrap;
  }

  async function renderCalendarDayDetail() {
    const container = document.getElementById('calendar-day-detail');
    container.innerHTML = '';
    if (!state.selectedDay) return;

    const dayWorkouts = state.historyWorkouts.filter((w) => dayKey(w.date) === state.selectedDay);
    const [y, m, d] = state.selectedDay.split('-').map(Number);
    const label = new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });

    const card = document.createElement('div');
    card.className = 'card';
    const h2 = document.createElement('h2');
    h2.textContent = label;
    card.appendChild(h2);

    if (dayWorkouts.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No workout logged this day.';
      card.appendChild(empty);
      container.appendChild(card);
      return;
    }

    container.appendChild(card);

    for (const w of dayWorkouts) {
      const detail = await api(`/api/workouts/${w.id}`);
      const groups = groupSetsByExercise(detail.sets);

      const workoutHeader = document.createElement('div');
      workoutHeader.className = 'row-between';
      const gymLabel = document.createElement('span');
      gymLabel.className = 'muted';
      gymLabel.textContent = w.label ? (w.label === 'Gym visit' ? 'Gym visit' : `Gym visit · ${w.label}`) : formatTime(w.date);
      workoutHeader.appendChild(gymLabel);

      const headerActions = document.createElement('div');
      headerActions.className = 'header-actions';

      const editToggleBtn = document.createElement('button');
      editToggleBtn.className = 'btn-danger-text btn-edit-toggle';
      editToggleBtn.type = 'button';
      editToggleBtn.textContent = state.dayEditMode ? 'Done' : 'Edit';
      editToggleBtn.addEventListener('click', () => {
        state.dayEditMode = !state.dayEditMode;
        renderCalendarDayDetail().catch((e) => alert(e.message));
      });
      headerActions.appendChild(editToggleBtn);

      const deleteWorkoutBtn = document.createElement('button');
      deleteWorkoutBtn.className = 'btn-danger-text';
      deleteWorkoutBtn.type = 'button';
      deleteWorkoutBtn.textContent = 'Delete';
      deleteWorkoutBtn.addEventListener('click', async () => {
        if (!confirm('Delete this entire workout?')) return;
        await api(`/api/workouts/${w.id}`, { method: 'DELETE' });
        await renderHistory();
      });
      headerActions.appendChild(deleteWorkoutBtn);

      workoutHeader.appendChild(headerActions);
      card.appendChild(workoutHeader);

      if (groups.length === 0) {
        if (!w.label) {
          const empty = document.createElement('p');
          empty.className = 'muted';
          empty.textContent = 'No sets logged.';
          card.appendChild(empty);
        }
      } else {
        card.appendChild(
          renderCompactGroups(groups, {
            editing: state.dayEditMode,
            workoutId: w.id,
            notes: detail.notes,
            onChanged: () => renderHistory().catch((e) => alert(e.message)),
          })
        );
      }

      if (state.dayEditMode) {
        card.appendChild(buildPlanDayPicker(w.id, detail.preset_id));
        card.appendChild(buildAddForgottenSetForm(w.id, () => renderHistory().catch((e) => alert(e.message))));
      }
    }
  }

  // Edit mode: change which plan day a workout or gym visit counts as, so a
  // visit logged as "Not a plan day" can still tick off that day later.
  function buildPlanDayPicker(workoutId, presetId) {
    const label = document.createElement('label');
    label.className = 'field plan-day-picker';
    const span = document.createElement('span');
    span.textContent = 'Plan day';
    const select = document.createElement('select');
    select.innerHTML = '<option value="">Not a plan day</option>';
    for (const preset of state.presets) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      select.appendChild(opt);
    }
    select.value = presetId ? String(presetId) : '';
    select.addEventListener('change', async () => {
      try {
        await api(`/api/workouts/${workoutId}/preset`, {
          method: 'PUT',
          body: JSON.stringify({ preset_id: select.value || null }),
        });
        state.startPresetId = null;
        await loadWorkoutPlans();
      } catch (e) {
        alert(e.message);
      }
    });
    label.append(span, select);
    return label;
  }

  async function renderHistory() {
    const workouts = await api('/api/workouts');
    state.historyWorkouts = workouts;
    renderCalendar();
    await renderCalendarDayDetail();
  }

  // ---- Progress ----

  function niceStep(max, minStep) {
    const candidates = [minStep, minStep * 2, 10, 20, 25, 50, 100];
    const target = max / 4;
    return candidates.find((c) => c >= target) ?? candidates[candidates.length - 1];
  }

  function buildProgressChart(history) {
    const points = [];
    history.forEach((entry, i) => {
      const valid = entry.sets.filter((s) => s.reps != null);
      if (valid.length === 0) return;
      const best = valid.reduce((max, s) => {
        const sw = s.weight ?? 0;
        const mw = max.weight ?? 0;
        return sw > mw || (sw === mw && s.reps > max.reps) ? s : max;
      }, valid[0]);
      points.push({ weight: best.weight ?? 0, reps: best.reps, date: entry.date, order: i });
    });

    const W = 320;
    const H = 240;
    const pad = { left: 38, right: 12, top: 12, bottom: 34 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;

    const maxW = Math.max(...points.map((p) => p.weight), 10);
    const xStep = niceStep(maxW, 5);
    const xMax = Math.ceil(maxW / xStep) * xStep;
    const maxR = Math.max(...points.map((p) => p.reps), 5);
    const yStep = niceStep(maxR, 2);
    const yMax = Math.ceil(maxR / yStep) * yStep;

    const x = (w) => pad.left + (w / xMax) * innerW;
    const y = (r) => pad.top + innerH - (r / yMax) * innerH;
    const lastOrder = Math.max(...points.map((p) => p.order), 1);

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'progress-chart');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Weight versus reps for each set');
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;

    const el = (name, attrs, text) => {
      const node = document.createElementNS(svgNS, name);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      if (text !== undefined) node.textContent = text;
      return node;
    };

    for (let r = 0; r <= yMax; r += yStep) {
      svg.appendChild(el('line', { x1: pad.left, x2: W - pad.right, y1: y(r), y2: y(r), class: 'chart-grid' }));
      svg.appendChild(el('text', { x: pad.left - 6, y: y(r) + 4, 'text-anchor': 'end', class: 'chart-tick' }, String(r)));
    }
    for (let w = 0; w <= xMax; w += xStep) {
      svg.appendChild(el('text', { x: x(w), y: H - pad.bottom + 14, 'text-anchor': 'middle', class: 'chart-tick' }, String(w)));
    }
    svg.appendChild(el('text', { x: pad.left + innerW / 2, y: H - 4, 'text-anchor': 'middle', class: 'chart-axis' }, 'Weight (lb)'));
    svg.appendChild(el('text', { x: 12, y: pad.top + innerH / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${pad.top + innerH / 2})`, class: 'chart-axis' }, 'Reps'));

    for (const p of points) {
      const opacity = 0.3 + 0.7 * (p.order / lastOrder);
      const isLatest = p.order === lastOrder;
      const dot = el('circle', {
        cx: x(p.weight),
        cy: y(p.reps),
        r: isLatest ? 6 : 5,
        class: isLatest ? 'chart-dot is-latest' : 'chart-dot',
        opacity,
      });
      const hit = el('circle', { cx: x(p.weight), cy: y(p.reps), r: 14, class: 'chart-hit' });
      const showTip = (e) => {
        e.stopPropagation();
        tip.textContent = `${formatDate(p.date)} · ${p.weight ?? '–'} lb × ${p.reps}`;
        tip.style.left = `${(x(p.weight) / W) * 100}%`;
        tip.style.top = `${(y(p.reps) / H) * 100}%`;
        tip.hidden = false;
      };
      hit.addEventListener('click', showTip);
      dot.addEventListener('click', showTip);
      svg.appendChild(hit);
      svg.appendChild(dot);
    }

    const wrap = document.createElement('div');
    wrap.className = 'chart-wrap';
    wrap.appendChild(svg);
    wrap.appendChild(tip);
    wrap.addEventListener('click', () => (tip.hidden = true));
    return wrap;
  }

  async function renderExerciseProgress(exerciseId) {
    const container = document.getElementById('progress-history');
    container.innerHTML = '';
    if (!exerciseId) return;
    const history = await api(`/api/exercises/${exerciseId}/history`);
    if (history.length === 0) {
      container.innerHTML = '<p class="empty-state">No history for this exercise yet.</p>';
      return;
    }
    const card = document.createElement('div');
    card.className = 'card';
    const heading = document.createElement('h2');
    heading.textContent = 'Weight vs Reps';
    card.appendChild(heading);
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = 'Each dot is one workout\u2019s best set. Lighter dots are older, darker dots are more recent.';
    card.appendChild(note);
    card.appendChild(buildProgressChart(history));
    container.appendChild(card);
  }

  // ---- Presets ----

  async function loadPresets() {
    state.presets = await api('/api/presets');
    populatePresetSelect();
    renderPresetsList();
    renderPlanPresetPicker();
    renderTodayPlan();
  }

  function populatePresetSelect() {
    const select = document.getElementById('plan-preset-select');
    select.innerHTML = '<option value="">No preset</option>';
    for (const preset of state.presets) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      select.appendChild(opt);
    }
    select.value = state.selectedPresetId || '';
  }

  function renderPresetsList() {
    const container = document.getElementById('presets-list');
    container.innerHTML = '';
    if (state.presets.length === 0) {
      container.innerHTML = '<p class="empty-state">No presets yet. Tap + New Preset to create one.</p>';
      return;
    }
    for (const preset of state.presets) {
      const card = document.createElement('div');
      card.className = 'preset-card';
      card.dataset.presetId = preset.id;

      const h3 = document.createElement('h3');
      h3.textContent = preset.name;
      const header = document.createElement('div');
      header.className = 'preset-card-header';
      header.appendChild(h3);
      card.appendChild(header);

      const chips = document.createElement('div');
      chips.className = 'preset-exercise-chips';
      for (const ex of preset.exercises) {
        const span = document.createElement('span');
        span.textContent = ex.name;
        chips.appendChild(span);
      }
      card.appendChild(chips);

      const actions = document.createElement('div');
      actions.className = 'preset-card-actions';

      const editBtn = iconButton('pencil', `Edit ${preset.name}`, 'secondary');
      editBtn.addEventListener('click', () => startEditPreset(preset));
      actions.appendChild(editBtn);

      const delBtn = iconButton('x', `Delete ${preset.name}`, 'danger');
      delBtn.addEventListener('click', async () => {
        if (!confirm(`Delete preset "${preset.name}"?`)) return;
        await api(`/api/presets/${preset.id}`, { method: 'DELETE' });
        if (String(state.selectedPresetId) === String(preset.id)) {
          state.selectedPresetId = '';
        }
        await loadPresets();
      });
      actions.appendChild(delBtn);

      header.appendChild(actions);
      container.appendChild(card);
    }
  }

  // While a form is open its toggle is just "−" (labelled Close for screen readers).
  function setFormToggle(btn, open, closedText) {
    btn.textContent = open ? '−' : closedText;
    if (open) btn.setAttribute('aria-label', 'Close');
    else btn.removeAttribute('aria-label');
  }

  function setPresetFormOpen(open) {
    document.getElementById('preset-form').hidden = !open;
    setFormToggle(document.getElementById('preset-form-toggle'), open, '+ New Preset');
  }

  function setPlanFormOpen(open) {
    document.getElementById('plan-form').hidden = !open;
    setFormToggle(document.getElementById('plan-form-toggle'), open, '+ New Plan');
  }

  function startEditPreset(preset) {
    setPresetFormOpen(true);
    state.editingPresetId = preset.id;
    document.getElementById('preset-form-title').textContent = `Edit "${preset.name}"`;
    document.getElementById('preset-name-input').value = preset.name;
    state.presetPickerOrder = preset.exercises.map((ex) => ex.id);
    populateExercisePicker();
    document.getElementById('cancel-preset-edit-btn').hidden = false;
  }

  function cancelPresetEdit() {
    setPresetFormOpen(false);
    state.editingPresetId = null;
    state.presetPickerOrder = [];
    document.getElementById('preset-form-title').textContent = 'New Preset';
    document.getElementById('preset-name-input').value = '';
    document.getElementById('cancel-preset-edit-btn').hidden = true;
    populateExercisePicker();
  }

  async function savePreset() {
    const name = document.getElementById('preset-name-input').value.trim();
    if (!name) return alert('Enter a preset name.');
    if (state.presetPickerOrder.length === 0) return alert('Select at least one exercise.');

    const body = JSON.stringify({ name, exercise_ids: state.presetPickerOrder });
    if (state.editingPresetId) {
      await api(`/api/presets/${state.editingPresetId}`, { method: 'PUT', body });
    } else {
      await api('/api/presets', { method: 'POST', body });
    }
    cancelPresetEdit();
    await loadPresets();
  }

  function getEffectivePresetExercises(preset) {
    if (!preset) return [];
    const plan = preset.plan_id ? state.plans.find((p) => p.id === preset.plan_id) : null;
    const subs = plan ? plan.substitutions : [];
    return preset.exercises.map((ex) => {
      const sub = subs.find((s) => s.from_exercise_id === ex.id);
      if (!sub) return { id: ex.id, name: ex.name };
      return { id: sub.to_exercise_id, name: sub.to_name, original_id: ex.id, original_name: ex.name };
    });
  }

  function renderTodayPlan() {
    const card = document.getElementById('today-plan-card');
    const list = document.getElementById('plan-exercise-list');

    if (!state.activeWorkout || state.presets.length === 0) {
      card.hidden = true;
      return;
    }
    card.hidden = false;

    const preset = state.presets.find((p) => String(p.id) === String(state.selectedPresetId));
    list.innerHTML = '';
    if (!preset) return;

    const loggedExerciseIds = new Set(state.activeWorkout.sets.map((s) => s.exercise_id));
    for (const ex of getEffectivePresetExercises(preset)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'plan-chip' + (loggedExerciseIds.has(ex.id) ? ' done' : '');
      chip.textContent = ex.original_id ? `${ex.name} ⇄` : ex.name;
      if (ex.original_id) chip.title = `Swapped from ${ex.original_name} this week`;
      chip.addEventListener('click', () => {
        document.getElementById('exercise-select').value = ex.id;
        renderLastTime(ex.id);
        document.getElementById('today-add-set-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      list.appendChild(chip);
    }
    refreshUndoSwap();
  }

  // The selected exercise, if it's swapped in for something in today's plan day.
  function selectedPlanSwap() {
    const preset = state.presets.find((p) => String(p.id) === String(state.selectedPresetId));
    if (!preset || !state.activeWorkout) return null;
    const selected = document.getElementById('exercise-select').value;
    const ex = getEffectivePresetExercises(preset).find((e) => e.original_id && String(e.id) === String(selected));
    return ex ? { preset, ex } : null;
  }

  // ↺ next to Swap only shows when the selected exercise is a plan swap.
  function refreshUndoSwap() {
    const btn = document.getElementById('undo-swap-btn');
    const swap = selectedPlanSwap();
    btn.hidden = !swap;
    if (swap) {
      btn.title = `Go back to ${swap.ex.original_name}`;
      btn.setAttribute('aria-label', `Go back to ${swap.ex.original_name}`);
    }
  }

  async function revertPlanSwap(preset, ex) {
    await api(`/api/plans/${preset.plan_id}/substitutions/${ex.original_id}?${planWeekQuery()}`, { method: 'DELETE' });
    const select = document.getElementById('exercise-select');
    if (String(select.value) === String(ex.id)) {
      select.value = ex.original_id;
      renderLastTime(ex.original_id);
    }
    await loadWorkoutPlans();
  }

  // ---- Plans ----

  async function loadWorkoutPlans() {
    state.plans = await api(`/api/plans?${planWeekQuery()}`);
    renderPlanPresetPicker();
    renderPlansList();
    renderTodayPlan();
    renderStartPlanPicker();
  }

  function renderPlanPresetPicker() {
    const container = document.getElementById('plan-preset-picker');
    if (!container) return;
    container.innerHTML = '';
    state.planPickerOrder = state.planPickerOrder.filter((id) => state.presets.some((p) => p.id === id));

    for (const preset of state.presets) {
      const row = document.createElement('div');
      row.className = 'preset-picker-row';

      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = preset.id;
      checkbox.checked = state.planPickerOrder.includes(preset.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          if (!state.planPickerOrder.includes(preset.id)) state.planPickerOrder.push(preset.id);
        } else {
          state.planPickerOrder = state.planPickerOrder.filter((id) => id !== preset.id);
        }
        renderPlanOrderList();
      });
      label.appendChild(checkbox);
      label.append(preset.name);
      row.appendChild(label);

      container.appendChild(row);
    }

    renderPlanOrderList();
  }

  function renderPlanOrderList() {
    const container = document.getElementById('plan-order-list');
    if (!container) return;
    container.innerHTML = '';
    if (state.planPickerOrder.length === 0) {
      container.innerHTML = '<p class="muted">No presets selected yet.</p>';
      return;
    }
    state.planPickerOrder.forEach((presetId, index) => {
      const preset = state.presets.find((p) => p.id === presetId);
      if (!preset) return;
      const row = document.createElement('div');
      row.className = 'preset-order-row';

      const label = document.createElement('span');
      label.textContent = `${index + 1}. ${preset.name}`;
      row.appendChild(label);

      const btns = document.createElement('div');
      btns.className = 'preset-reorder-btns';

      const upBtn = document.createElement('button');
      upBtn.className = 'btn-reorder';
      upBtn.type = 'button';
      upBtn.textContent = '↑';
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => {
        const order = state.planPickerOrder;
        [order[index - 1], order[index]] = [order[index], order[index - 1]];
        renderPlanOrderList();
      });
      btns.appendChild(upBtn);

      const downBtn = document.createElement('button');
      downBtn.className = 'btn-reorder';
      downBtn.type = 'button';
      downBtn.textContent = '↓';
      downBtn.disabled = index === state.planPickerOrder.length - 1;
      downBtn.addEventListener('click', () => {
        const order = state.planPickerOrder;
        [order[index], order[index + 1]] = [order[index + 1], order[index]];
        renderPlanOrderList();
      });
      btns.appendChild(downBtn);

      row.appendChild(btns);
      container.appendChild(row);
    });
  }

  // "A ⇄ B" for a two-way swap (both directions saved), "A → B" otherwise.
  function formatSwaps(subs) {
    // subs come oldest first, so a pair reads in the direction it was made.
    const shown = [];
    const paired = new Set();
    for (const s of subs) {
      if (paired.has(s.from_exercise_id)) continue;
      const reverse = subs.find((r) => r.from_exercise_id === s.to_exercise_id && r.to_exercise_id === s.from_exercise_id);
      if (reverse) {
        paired.add(s.to_exercise_id);
        shown.push(`${s.from_name} ⇄ ${s.to_name}`);
      } else {
        shown.push(`${s.from_name} → ${s.to_name}`);
      }
    }
    return shown;
  }

  function renderPlansList() {
    const container = document.getElementById('plans-list');
    container.innerHTML = '';
    if (state.plans.length === 0) {
      container.innerHTML = '<p class="empty-state">No plans yet. Tap + New Plan to create one.</p>';
      return;
    }
    for (const plan of state.plans) {
      const card = document.createElement('div');
      card.className = 'preset-card';

      const h3 = document.createElement('h3');
      h3.textContent = plan.name;
      const header = document.createElement('div');
      header.className = 'preset-card-header';
      header.appendChild(h3);
      card.appendChild(header);

      const chips = document.createElement('div');
      chips.className = 'preset-exercise-chips';
      for (const preset of plan.presets) {
        const span = document.createElement('span');
        span.textContent = preset.name;
        span.className = 'plan-day-link';
        span.addEventListener('click', () => highlightPreset(preset.id));
        chips.appendChild(span);
      }
      card.appendChild(chips);

      if (plan.substitutions.length > 0) {
        const swaps = document.createElement('p');
        swaps.className = 'muted plan-card-swaps';
        swaps.textContent = `Swapped this week: ${formatSwaps(plan.substitutions).join(', ')}`;
        card.appendChild(swaps);
      }

      const actions = document.createElement('div');
      actions.className = 'preset-card-actions';

      const viewBtn = iconButton('eye', `View ${plan.name}`, 'primary');
      viewBtn.classList.add('plan-view-btn');
      const overview = document.createElement('div');
      overview.className = 'plan-overview';
      overview.hidden = true;
      viewBtn.addEventListener('click', () => {
        if (!overview.hidden) {
          overview.hidden = true;
          setIconButton(viewBtn, 'eye', `View ${plan.name}`);
          return;
        }
        // View and Edit are exclusive: viewing a plan closes any plan being edited.
        if (state.editingPlanId !== null) cancelPlanEdit();
        setIconButton(viewBtn, 'eyeOff', `Hide ${plan.name}`);
        openPlanOverview(plan.id, overview).catch((e) => alert(e.message));
      });
      actions.appendChild(viewBtn);

      const editBtn = iconButton('pencil', `Edit ${plan.name}`, 'secondary');
      editBtn.addEventListener('click', () => startEditPlan(plan));
      actions.appendChild(editBtn);

      const delBtn = iconButton('x', `Delete ${plan.name}`, 'danger');
      delBtn.addEventListener('click', async () => {
        if (!confirm(`Delete plan "${plan.name}"? Its presets won't be deleted, just ungrouped.`)) return;
        await api(`/api/plans/${plan.id}`, { method: 'DELETE' });
        await loadWorkoutPlans();
      });
      actions.appendChild(delBtn);

      header.appendChild(actions);
      card.appendChild(overview);
      container.appendChild(card);
    }
  }

  function highlightPreset(presetId) {
    const card = document.querySelector(`.preset-card[data-preset-id="${presetId}"]`);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('flash');
    void card.offsetWidth; // restart the animation if it's already playing
    card.classList.add('flash');
  }

  async function openPlanOverview(planId, container) {
    const data = await api(`/api/plans/${planId}/overview?${planWeekQuery()}`);
    container.innerHTML = '';
    container.hidden = false;

    for (const day of data.days) {
      const done = day.exercises.filter((ex) => ex.done_this_week).length;
      const heading = document.createElement('div');
      heading.className = 'overview-day-heading';
      const name = document.createElement('span');
      name.textContent = day.name;
      const progress = document.createElement('span');
      progress.className = 'muted';
      progress.textContent = `${done} of ${day.exercises.length}`;
      heading.append(name, progress);
      container.appendChild(heading);

      const list = document.createElement('ul');
      list.className = 'overview-list';
      for (const ex of day.exercises) {
        const item = document.createElement('li');
        item.className = 'overview-item' + (ex.done_this_week ? ' done' : '');
        const check = document.createElement('span');
        check.className = 'overview-check';
        check.textContent = ex.done_this_week ? '✓' : '';
        const label = document.createElement('span');
        label.className = 'overview-name';
        label.textContent = ex.name;
        item.append(check, label);
        if (ex.original_name) {
          const note = document.createElement('span');
          note.className = 'overview-swap-note';
          note.textContent = `for ${ex.original_name}`;
          item.appendChild(note);
        }
        list.appendChild(item);
      }
      container.appendChild(list);
    }
  }

  function startEditPlan(plan) {
    document.querySelectorAll('.plan-overview').forEach((el) => (el.hidden = true));
    document.querySelectorAll('.plan-view-btn').forEach((btn) => setIconButton(btn, 'eye', btn.title.replace(/^Hide/, 'View')));
    setPlanFormOpen(true);
    state.editingPlanId = plan.id;
    document.getElementById('plan-form-title').textContent = `Edit "${plan.name}"`;
    document.getElementById('plan-name-input').value = plan.name;
    state.planPickerOrder = plan.presets.map((p) => p.id);
    renderPlanPresetPicker();
    document.getElementById('cancel-plan-edit-btn').hidden = false;
  }

  function cancelPlanEdit() {
    setPlanFormOpen(false);
    state.editingPlanId = null;
    state.planPickerOrder = [];
    document.getElementById('plan-form-title').textContent = 'New Plan';
    document.getElementById('plan-name-input').value = '';
    document.getElementById('cancel-plan-edit-btn').hidden = true;
    renderPlanPresetPicker();
  }

  async function saveWorkoutPlan() {
    const name = document.getElementById('plan-name-input').value.trim();
    if (!name) return alert('Enter a plan name.');
    if (state.planPickerOrder.length === 0) return alert('Select at least one preset.');

    const body = JSON.stringify({ name, preset_ids: state.planPickerOrder });
    if (state.editingPlanId) {
      await api(`/api/plans/${state.editingPlanId}`, { method: 'PUT', body });
    } else {
      await api('/api/plans', { method: 'POST', body });
    }
    cancelPlanEdit();
    await loadWorkoutPlans();
  }

  function renderNextReset() {
    const next = startOfPlanWeekLocal(new Date());
    next.setDate(next.getDate() + 7);
    const now = new Date();
    const hours = (next - now) / 3600000;
    const nextDay = new Date(next.getFullYear(), next.getMonth(), next.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((nextDay - today) / 86400000);
    const date = next.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const when = hours < 24 ? `in ${Math.max(1, Math.round(hours))}h` : days === 1 ? 'tomorrow' : `in ${days} days`;
    document.getElementById('next-reset-text').textContent = `Next reset: ${date}, ${formatHour(next.getHours())} · ${when}`;
  }

  function populateResetPickers() {
    const daySelect = document.getElementById('reset-day-select');
    const hourSelect = document.getElementById('reset-hour-select');
    daySelect.innerHTML = '';
    DAY_NAMES.forEach((name, i) => daySelect.add(new Option(name.slice(0, 3), i)));
    hourSelect.innerHTML = '';
    for (let h = 0; h < 24; h++) hourSelect.add(new Option(formatHour(h), h));
    daySelect.value = String(state.settings.resetDay);
    hourSelect.value = String(state.settings.resetHour);
  }

  async function changeWeeklyReset() {
    state.settings.resetDay = Number(document.getElementById('reset-day-select').value);
    state.settings.resetHour = Number(document.getElementById('reset-hour-select').value);
    saveSettings();
    renderNextReset();
    // Everything week-based depends on the boundary, so reload it.
    await loadWorkoutPlans();
    await renderCoverage();
  }

  // ---- View switching ----

  function switchView(view) {
    state.view = view;
    document.querySelectorAll('section.view').forEach((el) => (el.hidden = el.id !== `view-${view}`));
    document.querySelectorAll('.tab-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
    if (view === 'history') {
      renderCoverage();
      renderHistory();
    }
    if (view === 'progress') {
      const select = document.getElementById('progress-exercise-select');
      renderExerciseProgress(select.value);
    }
    if (view === 'presets') {
      renderNextReset();
      loadPresets()
        .then(loadWorkoutPlans)
        .catch((e) => alert(e.message));
    }
  }

  // ---- Users ----

  // Shows "Who's lifting?" until someone is picked on this device. Picking or
  // switching reloads the page so nothing from the other person carries over.
  function showUserPicker(users) {
    document.getElementById('app').hidden = true;
    document.querySelector('.tab-bar').hidden = true;
    document.getElementById('switch-user-btn').hidden = true;
    document.getElementById('app-title').textContent = 'Gym';
    document.title = 'Gym';
    const list = document.getElementById('user-picker-list');
    list.innerHTML = '';
    for (const user of users) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary user-picker-btn';
      btn.textContent = user.name;
      btn.addEventListener('click', () => {
        try {
          localStorage.setItem(USER_KEY, String(user.id));
        } catch (_) {}
        location.reload();
      });
      list.appendChild(btn);
    }
    document.getElementById('user-picker').hidden = false;
  }

  function showCurrentUser(user) {
    state.userName = user.name;
    const title = `${user.name}'s Gym`;
    document.getElementById('app-title').textContent = title;
    document.title = title;
    document.getElementById('switch-user-btn').hidden = false;
  }

  // ---- Motivation photo ----

  async function loadPhoto(user) {
    state.photo = user.has_photo ? (await api('/api/me/photo')).photo : null;
    renderPhotoSetting();
  }

  function renderStartMotivation() {
    const wrap = document.getElementById('start-motivation');
    wrap.hidden = !state.photo;
    document.getElementById('no-workout-text').hidden = !!state.photo;
    if (!state.photo) return;
    document.getElementById('start-photo').src = state.photo;
    document.getElementById('start-cheer').textContent = `Let's go, ${state.userName}!`;
  }

  function renderPhotoSetting() {
    const preview = document.getElementById('photo-preview');
    preview.hidden = !state.photo;
    if (state.photo) preview.src = state.photo;
    document.getElementById('photo-remove-btn').hidden = !state.photo;
    document.getElementById('photo-upload-btn').textContent = state.photo ? 'Change' : 'Upload';
  }

  // Shrink to at most 600px on the long side as a JPEG so it uploads fast and
  // stays small in the database.
  function resizePhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 600 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Couldn't read that image. Try a JPEG or PNG."));
      };
      img.src = url;
    });
  }

  async function uploadPhoto(file) {
    const photo = await resizePhoto(file);
    await api('/api/me/photo', { method: 'PUT', body: JSON.stringify({ photo }) });
    state.photo = photo;
    renderPhotoSetting();
    renderToday();
  }

  async function removePhoto() {
    if (!confirm('Remove your motivation photo?')) return;
    await api('/api/me/photo', { method: 'DELETE' });
    state.photo = null;
    renderPhotoSetting();
    renderToday();
  }

  // ---- Wire up ----

  function init() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('start-workout-btn').addEventListener('click', () => startWorkout().catch((e) => alert(e.message)));
    document.getElementById('visit-toggle').addEventListener('click', toggleVisitForm);
    document.getElementById('visit-save-btn').addEventListener('click', () => saveVisit().catch((e) => alert(e.message)));

    setIconButton(document.getElementById('photo-remove-btn'), 'x', 'Remove photo');
    const photoInput = document.getElementById('photo-input');
    document.getElementById('photo-upload-btn').addEventListener('click', () => photoInput.click());
    photoInput.addEventListener('change', () => {
      const file = photoInput.files[0];
      photoInput.value = '';
      if (file) uploadPhoto(file).catch((e) => alert(e.message));
    });
    document.getElementById('photo-remove-btn').addEventListener('click', () => removePhoto().catch((e) => alert(e.message)));
    const prPopup = document.getElementById('pr-popup');
    document.getElementById('pr-close-btn').addEventListener('click', () => (prPopup.hidden = true));
    prPopup.addEventListener('click', (e) => {
      if (e.target === prPopup) prPopup.hidden = true;
    });
    document.getElementById('finish-workout-btn').addEventListener('click', () => finishWorkout().catch((e) => alert(e.message)));
    document.getElementById('add-set-btn').addEventListener('click', () => addSet().catch((e) => alert(e.message)));

    const repsInput = document.getElementById('reps-input');
    const repsValue = document.getElementById('reps-value');
    repsInput.addEventListener('input', () => {
      repsValue.textContent = repsInput.value;
    });

    document.getElementById('new-exercise-toggle').addEventListener('click', () => {
      const form = document.getElementById('new-exercise-form');
      form.hidden = !form.hidden;
    });
    document.getElementById('save-exercise-btn').addEventListener('click', () => saveNewExercise().catch((e) => alert(e.message)));

    document.getElementById('exercise-select').addEventListener('change', (e) => {
      document.getElementById('swap-picker-wrap').hidden = true;
      renderLastTime(e.target.value).catch((e2) => alert(e2.message));
    });

    document.getElementById('swap-exercise-btn').addEventListener('click', () => openSwapPicker().catch((e) => alert(e.message)));
    // Jump to the Progress chart for the exercise being logged.
    document.getElementById('progress-jump-btn').addEventListener('click', () => {
      const exerciseId = document.getElementById('exercise-select').value;
      if (exerciseId) document.getElementById('progress-exercise-select').value = exerciseId;
      switchView('progress');
    });
    document.getElementById('undo-swap-btn').addEventListener('click', () => {
      const swap = selectedPlanSwap();
      if (swap) revertPlanSwap(swap.preset, swap.ex).catch((e) => alert(e.message));
    });
    document.getElementById('swap-picker').addEventListener('change', (e) => {
      applySwap(e.target.value);
    });

    document.getElementById('progress-exercise-select').addEventListener('change', (e) => {
      renderExerciseProgress(e.target.value).catch((e2) => alert(e2.message));
    });

    document.getElementById('plan-preset-select').addEventListener('change', (e) => {
      state.selectedPresetId = e.target.value;
      renderTodayPlan();
      refreshExerciseSelectFilter({ jumpToPlan: true });
      if (state.activeWorkout) {
        api(`/api/workouts/${state.activeWorkout.id}/preset`, {
          method: 'PUT',
          body: JSON.stringify({ preset_id: e.target.value || null }),
        }).catch((err) => alert(err.message));
      }
    });
    document.getElementById('start-plan-select').addEventListener('change', (e) => {
      state.startPlanId = e.target.value;
      state.startPresetId = null;
      renderStartPlanDays();
    });
    document.getElementById('save-preset-btn').addEventListener('click', () => savePreset().catch((e) => alert(e.message)));
    document.getElementById('cancel-preset-edit-btn').addEventListener('click', cancelPresetEdit);

    applyTheme();
    const themeSelect = document.getElementById('theme-select');
    for (const [value, { label }] of Object.entries(THEMES)) themeSelect.add(new Option(label, value));
    themeSelect.value = THEMES[state.settings.theme] ? state.settings.theme : 'dark';
    themeSelect.addEventListener('change', () => {
      state.settings.theme = themeSelect.value;
      saveSettings();
      applyTheme();
    });

    populateResetPickers();
    for (const id of ['reset-day-select', 'reset-hour-select']) {
      document.getElementById(id).addEventListener('change', () => changeWeeklyReset().catch((e) => alert(e.message)));
    }

    const filterByPresetToggle = document.getElementById('filter-by-preset-toggle');
    filterByPresetToggle.checked = state.settings.filterByPreset;
    filterByPresetToggle.addEventListener('change', () => {
      state.settings.filterByPreset = filterByPresetToggle.checked;
      saveSettings();
      refreshExerciseSelectFilter();
    });

    document.getElementById('preset-form-toggle').addEventListener('click', () => {
      const open = document.getElementById('preset-form').hidden;
      if (!open) cancelPresetEdit();
      setPresetFormOpen(open);
    });
    document.getElementById('plan-form-toggle').addEventListener('click', () => {
      const open = document.getElementById('plan-form').hidden;
      if (!open) cancelPlanEdit();
      setPlanFormOpen(open);
    });
    document.getElementById('save-plan-btn').addEventListener('click', () => saveWorkoutPlan().catch((e) => alert(e.message)));
    document.getElementById('cancel-plan-edit-btn').addEventListener('click', cancelPlanEdit);

    applyCoverageOpen();
    document.getElementById('coverage-toggle').addEventListener('click', () => {
      state.settings.coverageOpen = !state.settings.coverageOpen;
      saveSettings();
      applyCoverageOpen();
    });

    // Earlier / Later page between weeks that have workouts, skipping empty ones.
    document.getElementById('calendar-prev-btn').addEventListener('click', () => {
      state.calendarWeekStart = priorWorkoutWeek(state.calendarWeekStart);
      renderCalendar();
    });
    document.getElementById('calendar-next-btn').addEventListener('click', () => {
      state.calendarWeekStart = nextWorkoutWeek(state.calendarWeekStart);
      renderCalendar();
    });

    document.getElementById('switch-user-btn').addEventListener('click', () => {
      try {
        localStorage.removeItem(USER_KEY);
      } catch (_) {}
      location.reload();
    });

    api('/api/users')
      .then((users) => {
        const user = users.find((u) => u.id === state.userId);
        if (!user) {
          state.userId = null;
          showUserPicker(users);
          return;
        }
        showCurrentUser(user);
        return Promise.all([loadExercises(), loadPresets(), loadPhoto(user)]).then(loadWorkoutPlans).then(refreshToday);
      })
      .catch((e) => alert(e.message));
  }

  document.addEventListener('DOMContentLoaded', init);
})();
