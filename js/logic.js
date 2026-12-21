// Pure logic: dates, streaks, rotation, avatar forms, recipe expansion. No DOM, no network.

export const FORMS = [0, 5, 15, 30, 60, 100];
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function dayKey(d = new Date()) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
export function parseDay(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

/** Personal streak: days with a finished workout, counted back from today.
 *  Planned rest days (weekday numbers, 0 = Sunday) neither add nor break.
 *  Today only counts once done; an unfinished today never breaks the streak. */
export function personalStreak(doneDays, restDays = [], today = new Date(), startKey = '2000-01-01') {
  const done = doneDays instanceof Set ? doneDays : new Set(doneDays);
  let n = 0, d = new Date(today);
  if (!done.has(dayKey(d))) d = addDays(d, -1);
  for (let guard = 0; guard < 4000 && dayKey(d) >= startKey; guard++, d = addDays(d, -1)) {
    if (done.has(dayKey(d))) n++;
    else if (!restDays.includes(d.getDay())) break;
  }
  return n;
}

/** Team streak: a day counts when every member finished a workout or was on a planned rest day,
 *  and at least one member actually trained. Members are only required from the day after they joined
 *  (on the joining day itself they count only if they trained).
 *  members: [{ days: Set|Array, rest: [int], since: 'YYYY-MM-DD' }] */
export function teamStreak(members, today = new Date(), startKey = '2000-01-01') {
  const ms = members.map(m => ({ ...m, days: m.days instanceof Set ? m.days : new Set(m.days) }));
  if (!ms.length) return 0;
  const judge = d => {
    const k = dayKey(d);
    const active = ms.filter(m => !m.since || m.since < k || (m.since === k && m.days.has(k)));
    if (!active.length) return 'stop';
    let any = false;
    for (const m of active) {
      if (m.days.has(k)) any = true;
      else if (!m.rest.includes(d.getDay())) return 'fail';
    }
    return any ? 'count' : 'skip';
  };
  let n = 0, d = new Date(today);
  const t = judge(d);
  if (t === 'count') n++;
  d = addDays(d, -1);
  for (let guard = 0; guard < 4000 && dayKey(d) >= startKey; guard++, d = addDays(d, -1)) {
    const r = judge(d);
    if (r === 'count') n++;
    else if (r === 'fail' || r === 'stop') break;
  }
  return n;
}

/** Which recipe of a build is up next: the one after the most recently finished one. */
export function nextRecipeId(recipeIds, completions) {
  if (!recipeIds || !recipeIds.length) return null;
  if (recipeIds.length === 1) return recipeIds[0];
  const last = [...completions].sort((a, b) => (a.finished_at < b.finished_at ? 1 : -1))
    .find(c => recipeIds.includes(c.recipe_id));
  if (!last) return recipeIds[0];
  return recipeIds[(recipeIds.indexOf(last.recipe_id) + 1) % recipeIds.length];
}

/** Small stable hash, so a shuffled pick stays the same all day. */
function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Which workout of a build to do on a date.
 *  plan 'order'   = the one after the most recently finished one (the date is ignored);
 *  plan 'shuffle' = a random one, fixed for the day, never the same as the last one finished before that day;
 *  plan 'days'    = the one set for that weekday; on a rest day, the next planned one.
 *  ids = the build's workouts that still exist. */
export function pickWorkoutId(build, ids, completions, date = new Date()) {
  if (!ids || !ids.length) return null;
  const plan = build?.plan || 'order';
  if (plan === 'days') {
    const dp = build.day_plan || {};
    for (let k = 0; k < 7; k++) { const id = dp[addDays(date, k).getDay()]; if (id && ids.includes(id)) return id; }
    return ids[0];
  }
  if (plan === 'shuffle') {
    if (ids.length === 1) return ids[0];
    const key = dayKey(date);
    const last = [...completions].filter(c => c.day < key && ids.includes(c.recipe_id))
      .sort((a, b) => (a.finished_at < b.finished_at ? 1 : -1))[0];
    const pool = ids.filter(id => id !== last?.recipe_id);
    return pool[hash(`${build.id || ''}|${key}`) % pool.length];
  }
  return nextRecipeId(ids, completions);
}

/** Rest days for a build planned by weekday = the weekdays with no workout. */
export function restDaysOfPlan(dayPlan = {}) { return [0, 1, 2, 3, 4, 5, 6].filter(n => !dayPlan[n]); }

export function formFor(count) {
  let i = 0;
  while (i + 1 < FORMS.length && count >= FORMS[i + 1]) i++;
  const next = FORMS[i + 1];
  return { index: i, next, toGo: next === undefined ? 0 : next - count,
           progress: next === undefined ? 1 : (count - FORMS[i]) / (next - FORMS[i]) };
}

/** Turn a recipe into the flat list of steps the player runs. */
/** Steps that share a `blk` id and sit next to each other form a loop block, repeated `blkN` times. */
export function expandBlocks(steps) {
  const out = [];
  for (let i = 0; i < steps.length;) {
    const s = steps[i];
    if (!s.blk) { out.push({ ...s }); i++; continue; }
    let j = i; while (j < steps.length && steps[j].blk === s.blk) j++;
    const n = Math.max(1, +s.blkN || 1), block = steps.slice(i, j);
    for (let k = 1; k <= n; k++) block.forEach(b => out.push({ ...b, label: n > 1 ? `Set ${k} of ${n}` : b.label }));
    i = j;
  }
  return out.map(({ blk, blkN, ...rest }) => rest);
}
export function expandRecipe(r) {
  let base;
  if (r.mode === 'uniform') {
    const u = r.uniform || {};
    base = [];
    const count = Math.max(1, +u.count || 1);
    for (let i = 0; i < count; i++) {
      base.push({ t: 'ex', ex: u.ex || null, name: u.name || (u.ex ? '' : 'Interval'), secs: Math.max(1, +u.secs || 30),
                  cmd_start: u.cmd_start || '', cmd_end: u.cmd_end || '', audio_start: u.audio_start, audio_end: u.audio_end,
                  snd_start: u.snd_start, snd_end: u.snd_end, label: `Interval ${i + 1} of ${count}` });
      if (+u.rest > 0) base.push({ t: 'rest', name: 'Rest', secs: +u.rest, cmd_start: '', cmd_end: '' });
    }
  } else base = expandBlocks(r.steps || []);
  const loops = Math.max(1, +r.loops || 1);
  const out = [];
  for (let l = 0; l < loops; l++) base.forEach(s => out.push({ ...s, round: l + 1, rounds: loops }));
  while (out.length && out[out.length - 1].t === 'rest') out.pop();
  return out.filter(s => +s.secs > 0);
}

export function totalSecs(r) { return expandRecipe(r).reduce((a, s) => a + +s.secs, 0); }
export function fmt(secs) {
  secs = Math.max(0, Math.round(secs));
  const m = Math.floor(secs / 60), s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
