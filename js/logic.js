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

export function formFor(count) {
  let i = 0;
  while (i + 1 < FORMS.length && count >= FORMS[i + 1]) i++;
  const next = FORMS[i + 1];
  return { index: i, next, toGo: next === undefined ? 0 : next - count,
           progress: next === undefined ? 1 : (count - FORMS[i]) / (next - FORMS[i]) };
}

/** Turn a recipe into the flat list of steps the player runs. */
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
  } else base = (r.steps || []).map(s => ({ ...s }));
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
