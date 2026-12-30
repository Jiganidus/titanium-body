import * as db from './db.js?v=32';
import { icon, ICON_CHOICES } from './icons.js?v=32';
import { dayKey, parseDay, addDays, personalStreak, teamStreak, nextRecipeId, pickWorkoutId, restDaysOfPlan, formFor, expandRecipe, expandBlocks, totalSecs, fmt, DAY_NAMES, FORMS } from './logic.js?v=32';
import { Player } from './player.js?v=32';
import * as voice from './voice.js?v=32';

const FDB = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
const $app = document.getElementById('app');
const S = {
  profile: null, builds: [], recipes: [], lib: [], libMap: new Map(), custom: [], mine: [], groups: [], starter: null,
  route: 'home', draft: null, dirty: false, peers: new Map(), peerDone: [],
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ACCENTS = [['orange', 'Orange', '#ff6a1a'], ['red', 'Red', '#eb2d3a'], ['blue', 'Blue', '#2d6eff'], ['cyan', 'Cyan', '#00c8de'], ['purple', 'Purple', '#9652ff']];
let curAccent = (() => { try { return localStorage.getItem('tb_accent'); } catch { return null; } })() || 'orange';
function accent() { return curAccent; }
function applyAccent(k = accent()) {
  curAccent = k;
  if (k === 'orange') delete document.documentElement.dataset.accent; else document.documentElement.dataset.accent = k;
  try { localStorage.setItem('tb_accent', k); } catch { }
  const hex = (ACCENTS.find(a => a[0] === k) || ACCENTS[0])[2];
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#0d0e10');
  return hex;
}
applyAccent();
const localDay = ts => ts ? dayKey(new Date(ts)) : '2000-01-01';
const clone = o => JSON.parse(JSON.stringify(o));
const mins = s => s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`;

// ================================================================ helpers
function toast(msg, ms = 2600) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function exInfo(id) {
  if (!id) return null;
  if (id.startsWith('cx:')) { const c = S.custom.find(x => x.id === id.slice(3)); return c ? { id, n: c.name, img: c.image_url ? [c.image_url] : [], c: 'mine' } : null; }
  return S.libMap.get(id) || null;
}
function imgUrl(p) { return !p ? '' : /^(https?:|data:|img\/)/.test(p) ? p : FDB + p; }
function exImgs(id) { const e = exInfo(id); return e ? e.img.map(imgUrl) : []; }
function avatarInner(sex, count, alt = '') { return `<div class="beam"></div><img src="${avatarSrc(sex, count)}" alt="${alt}"><div class="aura" data-f="${formFor(count).index}"><i></i></div>`; }
function avatarSrc(sex, count) { return `img/avatar/${sex === 'f' ? 'f' : 'm'}${formFor(count).index}.png`; }
const myDone = () => S.mine.filter(c => c.user_id === db.me());
const doneDaysOf = (cs, uid) => new Set(cs.filter(c => c.user_id === uid).map(c => c.day));
function myStreak() {
  return personalStreak(doneDaysOf(S.mine, db.me()), S.profile?.rest_days || [], new Date(), localDay(S.profile?.created_at));
}
function activeBuild() { return S.builds.find(b => b.id === S.profile?.active_build) || S.builds[0] || null; }
function recipe(id) { return S.recipes.find(r => r.id === id) || null; }
function todaysRecipe(b = activeBuild()) {
  if (!b) return null;
  const pick = S.profile?.settings?.pick;
  if (pick && pick.day === dayKey() && pick.build === b.id && recipe(pick.recipe)) return recipe(pick.recipe);
  const mine = myDone(), today = dayKey();
  const when = mine.some(c => c.day === today) ? addDays(new Date(), 1) : new Date();   // done today: show what's next
  const id = pickWorkoutId(b, b.recipe_ids.filter(id => recipe(id)), mine, when);
  return id ? recipe(id) : null;
}
function stepName(s) { return s.name || exInfo(s.ex)?.n || (s.t === 'rest' ? 'Rest' : 'Exercise'); }
async function saveProfile(patch) { S.profile = await db.saveProfile({ ...S.profile, ...patch }); }
async function go(route) {
  if (S.dirty && route !== S.route && !(await confirmBox('Leave without saving this workout?', 'Leave'))) return;
  if (route !== S.route && !(route === 'workout' && S.route === 'summary')) { S.dirty = false; S.draft = null; }
  S.route = route; location.hash = route; render(); window.scrollTo(0, 0);
}
function confirmBox(msg, ok = 'OK', danger = false) {
  return new Promise(res => {
    const bg = document.createElement('div'); bg.className = 'sheet-bg confirm-bg';
    bg.innerHTML = `<div class="sheet" style="border-radius:18px;margin:0 12px 24px;border-bottom:1px solid var(--line2)"><p style="margin:4px 2px 14px;font-size:16px">${esc(msg)}</p>
      <div class="row"><button class="btn grow" data-r="0">Cancel</button><button class="btn grow ${danger ? 'danger' : 'primary'}" data-r="1">${esc(ok)}</button></div></div>`;
    bg.style.zIndex = 80;
    bg.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b || e.target === bg) { e.stopPropagation(); bg.remove(); res(b?.dataset.r === '1'); } });
    document.body.appendChild(bg);
  });
}
function sheet(html, onMount) {
  closeSheet();
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
  bg.addEventListener('click', e => { if (e.target === bg) closeSheet(); });
  document.body.appendChild(bg);
  bg.querySelector('.sheet').addEventListener('click', handleClick);
  onMount?.(bg.querySelector('.sheet'));
  return bg.querySelector('.sheet');
}
function closeSheet() { document.querySelectorAll('.sheet-bg:not(.confirm-bg)').forEach(e => e.remove()); }
function topbar(title, right = '') {
  return `<div class="topbar"><button class="iconbtn" data-act="go" data-arg="home" aria-label="Back">${icon('back', 24)}</button><h2>${esc(title)}</h2><div style="width:42px">${right}</div></div>`;
}

// ================================================================ data loading
async function loadStatic() {
  const [lib, starter] = await Promise.all([fetch('data/library.json?v=32').then(r => r.json()), fetch('data/starter.json?v=32').then(r => r.json())]);
  S.lib = lib; S.libMap = new Map(lib.map(e => [e.id, e])); S.starter = starter;
}
async function loadMine() {
  const [p, builds, recipes, custom, groups] = await Promise.all([db.getProfile(), db.myBuilds(), db.myRecipes(), db.customExercises(), db.myGroups()]);
  S.profile = p; S.builds = builds; S.recipes = recipes; S.custom = custom; S.groups = groups;
  const peerIds = [...new Set(groups.flatMap(g => g.members.map(m => m.user_id)))].filter(id => id !== db.me());
  const since = dayKey(addDays(new Date(), -400));
  S.mine = await db.completions([db.me(), ...peerIds], since);
  const profs = await db.getProfiles(peerIds);
  S.peers = new Map(profs.map(p => [p.id, p]));
  voice.setVoiceSettings(S.profile?.settings?.voice);
  const nvId = voice.voiceSettings().natural;   // warm up the natural voice quietly if it's already on the phone
  if (nvId && voice.naturalSupported()) setTimeout(() => voice.naturalDownloaded(nvId).then(d => d && voice.loadNatural(nvId, VERSION).catch(() => { })), 2500);
  if (S.profile?.settings?.accent) applyAccent(S.profile.settings.accent);
}

// ================================================================ starter import
async function importStarterRecipe(sr, isPublic = false) {
  return db.saveRecipe({ name: sr.name, descr: sr.desc || '', mode: sr.mode, steps: sr.steps, uniform: sr.uniform || {}, loops: sr.loops || 1,
    source_id: sr.id, is_public: isPublic });
}
async function importStarterBuild(key) {
  const sb = S.starter.builds.find(b => b.key === key);
  const ids = [];
  for (const rid of sb.recipes) {
    const sr = S.starter.recipes.find(r => r.id === rid);
    const existing = S.recipes.find(r => r.source_id === rid && r.owner === db.me());
    const r = existing || await importStarterRecipe(sr);
    if (!existing) S.recipes.push(r);
    ids.push(r.id);
  }
  const b = await db.saveBuild({ name: sb.name, icon: sb.icon, recipe_ids: ids, rest_days: sb.rest_days, target_kg: null });
  S.builds.push(b);
  return b;
}

// ================================================================ render
const SKINS = ['Silver', 'Brushed silver', 'Brushed titanium', 'Satin titanium', 'Polished titanium', 'Mirror titanium'];
const FORM_NAMES = { m: ['Ready', 'Arms crossed', 'Guard up', 'Fists drawn', 'Powering up', 'Full power'],
  f: ['Mountain', 'Goddess', 'Warrior II', 'Tree', 'Hand-to-toe', 'Handstand'] };
/** Pokémon-style evolution: old and new forms flash as glowing silhouettes, faster and faster, then the new one is revealed. */
function playEvolution(sex, from, to) {
  return new Promise(done => {
    sex = sex === 'f' ? 'f' : 'm';
    document.getElementById('evolve')?.remove();
    const el = document.createElement('div'); el.id = 'evolve';
    const name = FORM_NAMES[sex][to];
    el.innerHTML = `<div class="ev-rays"></div><div class="ev-sparks">${'<i></i>'.repeat(18)}</div>
      <p class="ev-msg" id="ev-msg">What? Your avatar is evolving!</p>
      <div class="ev-stage" id="ev-stage">
        <img class="ev-old" src="img/avatar/cut/${sex}${from}.webp" alt="">
        <img class="ev-sil a" src="img/avatar/sil/${sex}${from}.png" alt="">
        <img class="ev-sil b" src="img/avatar/sil/${sex}${to}.png" alt="">
        <div class="ev-new avatar-stage"><img src="img/avatar/cut/${sex}${to}.webp" alt=""><div class="aura" data-f="${to}"><i></i></div></div>
        <div class="ev-flash"></div>
      </div>
      <div class="ev-end"><p class="ev-title">Congratulations!</p><p class="ev-sub">Your avatar evolved into <b>${esc(name)}</b>.</p>
        <p class="ev-sub small">Your buttons are now <b>${SKINS[to]}</b>.</p><button class="btn primary block mt" data-ev="ok">Continue</button></div>`;
    document.body.appendChild(el);
    const T = [];   // timers, so Continue can end it early
    const at = (ms, fn) => T.push(setTimeout(fn, ms));
    const show = c => { el.dataset.phase = c; };
    show('intro');
    at(1400, () => { show('glow'); navigator.vibrate?.(30); });
    // flicker: start slow, speed up
    let t = 2400, gap = 520, which = 0;
    while (gap > 45) { const w = which; at(t, () => { el.dataset.sil = w ? 'b' : 'a'; }); t += gap; gap *= 0.84; which ^= 1; }
    for (let k = 0; k < 10; k++) { const w = which; at(t, () => { el.dataset.sil = w ? 'b' : 'a'; }); t += 45; which ^= 1; }
    at(t, () => { el.dataset.sil = 'b'; show('flash'); navigator.vibrate?.([60, 40, 120]); });
    at(t + 650, () => { show('reveal'); document.getElementById('ev-msg').textContent = ''; });
    at(t + 1500, () => show('end'));
    el.addEventListener('click', e => {
      if (!e.target.closest('[data-ev=ok]')) return;
      T.forEach(clearTimeout); el.classList.add('out'); setTimeout(() => { el.remove(); done(); }, 300);
    });
  });
}
function applySkin() { document.documentElement.dataset.skin = S.profile ? formFor(myDone().length).index : 0; }
function render() {
  applySkin();
  if (!db.me() || !S.profile) return renderOnboarding();
  const r = S.route.split('/')[0];
  const fn = { home: renderHome, workout: renderWorkout, stats: renderStats, groups: renderGroups, prefs: renderSettings, browse: renderBrowse, summary: renderSummary, member: renderMember, done: renderCompletion }[r] || renderHome;
  fn();
}

// ---------------------------------------------------------------- onboarding
let onb = { sex: 'm', starter: 'ripped' };
function renderOnboarding() {
  const join = sessionStorage.getItem('tb_join');
  const opts = [['ripped', 'Get Ripped', 'Calisthenics A/B/C supersets · 6 days', 'dumbbell'],
    ['happy', 'Daily Happy Body', '15-minute morning routine · every day', 'sun'],
    ['back', "I'm Back", 'Postpartum glutes, arms and surf fitness', 'wave'],
    ['', 'Start empty', 'Build your own from scratch', 'plus']];
  $app.innerHTML = `<div class="screen frame">
    <div class="brand mt2" style="font-size:34px">TITANIUM BODY<span class="dot">.</span></div>
    <p class="muted" style="text-align:center;margin:6px 0 4px">Your pocket coach. Pick a goal, press start, don't break the chain.</p>
    <div class="avatar-stage" style="max-width:190px">${avatarInner(onb.sex, 0)}</div>
    ${join ? `<div class="card mb small">${icon('users', 18)} You've been invited to a group. You'll join it as soon as you're set up.</div>` : ''}
    <div class="field"><label>Your name</label><input id="onb-name" maxlength="40" placeholder="e.g. John" autocomplete="given-name"></div>
    <div class="field"><label>Sex</label><div class="seg"><button data-act="onb-sex" data-arg="m" class="${onb.sex === 'm' ? 'on' : ''}">Male</button><button data-act="onb-sex" data-arg="f" class="${onb.sex === 'f' ? 'on' : ''}">Female</button></div></div>
    <div class="field"><label>Choose your first Build</label><div class="col">
      ${opts.map(([k, n, d, ic]) => `<button class="onb-card ${onb.starter === k ? 'on' : ''}" data-act="onb-starter" data-arg="${k}"><span class="ico">${icon(ic, 24)}</span><span><b>${n}</b><br><span class="small muted">${d}</span></span></button>`).join('')}
    </div></div>
    <button class="btn primary block mt2" data-act="forge">Forge my body</button>
    ${db.MODE === 'local' ? '<p class="tiny dim" style="text-align:center">Test mode: data stays on this device.</p>' : ''}
  </div>`;
}

// ---------------------------------------------------------------- home
function renderHome() {
  const b = activeBuild(), r = todaysRecipe(b), done = myDone(), count = done.length, f = formFor(count);
  const doneToday = done.some(c => c.day === dayKey());
  const isRest = (S.profile.rest_days || []).includes(new Date().getDay());
  $app.innerHTML = `<div class="screen frame">
    <div class="home-head"><span style="width:42px"></span><div class="brand">TITANIUM BODY<span class="dot">.</span></div><button class="iconbtn" data-act="go" data-arg="prefs" aria-label="Settings">${icon('gear', 26)}</button></div>
    <div class="avatar-stage">${avatarInner(S.profile.sex, count, 'Your avatar')}</div>
    <div class="who">
      <div class="name">${esc(S.profile.name)}</div>
      <div class="muted">${S.profile.sex === 'f' ? 'Female' : 'Male'} · Level ${count} · ${SKINS[f.index]}</div>
      <div class="badge-o mt">${icon('flame', 18)} ${myStreak()}-day streak</div>
    </div>
    <div class="pickboxes">
      <button class="pickbox" data-act="pick-build"><span class="tag">Build</span><span class="ellipsis">${esc(b?.name || 'Create a build')}</span>${icon('down', 16)}</button>
      <button class="pickbox" data-act="pick-recipe"><span class="tag steel">Workout</span><span class="ellipsis">${esc(r?.name || (b ? 'Add a workout' : '—'))}</span>${icon('down', 16)}</button>
    </div>
    ${doneToday ? `<div class="done-today">${icon('check', 16)} Done today${r ? ` · up next: ${esc(r.name)}` : ''}</div>` : isRest ? `<div class="done-today">${icon('moon', 16)} Rest day. Train if you like, it still counts.</div>` : ''}
    <div class="dock">
      <button class="side" data-act="go" data-arg="stats"><span class="knob">${icon('chart', 24)}</span>Stats</button>
      <button class="start" data-act="start" aria-label="Start workout"><span class="in">${icon('dumbbells', 50)}GO</span></button>
      <button class="side" data-act="go" data-arg="workout"><span class="knob">${icon('sliders', 24)}</span>Workout</button>
    </div>
  </div>`;
}

function pickBuildSheet() {
  const b = activeBuild();
  sheet(`<h3 class="mb">Your builds</h3><div class="list">
    ${S.builds.map(x => `<button class="item" style="width:100%" data-act="set-build" data-arg="${x.id}">${icon(x.icon, 22)}<span class="grow ellipsis" style="text-align:left">${esc(x.name)}<br><span class="small muted">${x.recipe_ids.length} workout${x.recipe_ids.length === 1 ? '' : 's'}${x.recipe_ids.length > 1 ? ` · ${PLAN_LABEL[x.plan || 'order']}` : ''}</span></span>${x.id === b?.id ? icon('check', 20, 'orange') : ''}</button>`).join('')}
  </div>
  <div class="row mt"><button class="btn grow" data-act="build-new">${icon('plus', 18)} New build</button>${b ? `<button class="btn grow" data-act="build-edit" data-arg="${b.id}">${icon('edit', 18)} Edit ${esc(b.name)}</button>` : ''}</div>
  <button class="btn block mt" data-act="build-templates">${icon('copy', 18)} Add a starter build</button>`);
}
function pickRecipeSheet() {
  const b = activeBuild(); if (!b) return pickBuildSheet();
  const cur = todaysRecipe(b);
  const inB = b.recipe_ids.map(recipe).filter(Boolean);
  const others = S.recipes.filter(r => !b.recipe_ids.includes(r.id));
  const row = r => `<button class="item" style="width:100%" data-act="set-recipe" data-arg="${r.id}"><span class="grow ellipsis" style="text-align:left">${esc(r.name)}<br><span class="small muted">${mins(totalSecs(r))}</span></span>${r.id === cur?.id ? icon('check', 20, 'orange') : ''}</button>`;
  sheet(`<h3>Today's workout</h3><p class="small muted" style="margin:4px 0 8px">${esc(b.name)}: ${b.recipe_ids.length > 1 ? PLAN_HELP[b.plan || 'order'] : 'The same workout every day.'} Pick another just for today.</p>
    <div class="list">${inB.map(row).join('') || '<div class="empty">No workouts in this build yet.</div>'}</div>
    ${others.length ? `<h3 class="mt2 mb">Other workouts</h3><div class="list">${others.map(row).join('')}</div>` : ''}
    <button class="btn block mt" data-act="go-close" data-arg="workout">${icon('sliders', 18)} Edit workouts</button>`);
}

// ---------------------------------------------------------------- build editor
let bdraft = null;
function buildSheet(b) {
  bdraft = b ? clone(b) : { name: '', icon: 'dumbbell', recipe_ids: [], rest_days: [], target_kg: null, plan: 'order', day_plan: {} };
  bdraft.plan = bdraft.plan || 'order'; bdraft.day_plan = { ...(bdraft.day_plan || {}) };
  drawBuildSheet();
}
function drawBuildSheet() {
  const d = bdraft;
  const avail = S.recipes.filter(r => !d.recipe_ids.includes(r.id));
  sheet(`<h3 class="mb">${d.id ? 'Edit build' : 'New build'}</h3>
    <div class="field"><label>Goal name</label><input id="b-name" maxlength="40" value="${esc(d.name)}" placeholder="e.g. Get Ripped"></div>
    <div class="field"><label>Start button icon</label><div class="row wrap">${ICON_CHOICES.map(i => `<button class="chip ${d.icon === i ? 'on' : ''}" data-act="b-icon" data-arg="${i}">${icon(i, 20)}</button>`).join('')}</div></div>
    <div class="field"><label>Workouts in this build</label>
      ${d.recipe_ids.map((id, i) => `<div class="step rest"><span class="num">${i + 1}</span><span class="grow ellipsis">${esc(recipe(id)?.name || '(deleted)')}</span>
        <span class="mv"><button data-act="b-up" data-arg="${i}">${icon('up', 16)}</button><button data-act="b-down" data-arg="${i}">${icon('down', 16)}</button></span>
        <button data-act="b-rm" data-arg="${i}" aria-label="Remove">${icon('x', 18)}</button></div>`).join('') || '<div class="small muted">No workouts yet.</div>'}
      ${avail.length ? `<select id="b-add" class="mt"><option value="">+ Add a workout…</option>${avail.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>` : '<p class="small muted mt">Make workouts on the Workout screen, then add them here.</p>'}
      <p class="tiny dim">One workout = you do it every day.</p></div>
    ${d.recipe_ids.length > 1 ? `<div class="field"><label>How each day's workout is chosen</label>
      <div class="seg" style="grid-template-columns:1fr 1fr 1fr">${['order', 'shuffle', 'days'].map(m => `<button class="${d.plan === m ? 'on' : ''}" data-act="b-plan" data-arg="${m}">${PLAN_LABEL[m]}</button>`).join('')}</div>
      <p class="tiny dim">${PLAN_HELP[d.plan]}</p></div>` : ''}
    ${d.plan === 'days' && d.recipe_ids.length > 1 ? `<div class="field"><label>Your week (Rest never breaks your streak)</label>
      ${[1, 2, 3, 4, 5, 6, 0].map(n => `<div class="row" style="gap:10px;margin-top:6px"><b style="width:42px">${DAY_NAMES[n]}</b><select class="grow" data-dayplan="${n}"><option value="">Rest</option>${d.recipe_ids.map(id => `<option value="${id}" ${d.day_plan[n] === id ? 'selected' : ''}>${esc(recipe(id)?.name || '(deleted)')}</option>`).join('')}</select></div>`).join('')}</div>`
    : `<div class="field"><label>Rest days (they never break your streak)</label><div class="days">${[1, 2, 3, 4, 5, 6, 0].map(n => `<button class="${d.rest_days.includes(n) ? 'on' : ''}" data-act="b-day" data-arg="${n}">${DAY_NAMES[n]}</button>`).join('')}</div></div>`}
    <div class="field"><label>Target weight (kg, optional)</label><input id="b-kg" type="number" inputmode="decimal" step="0.1" value="${d.target_kg ?? ''}" placeholder="e.g. 77"></div>
    <button class="btn primary block mt2" data-act="b-save">Save build</button>
    ${d.id ? `<button class="btn danger block mt" data-act="b-del">${icon('trash', 18)} Delete build</button>` : ''}`, el => {
    el.querySelector('#b-add')?.addEventListener('change', e => { if (e.target.value) { readBuildForm(); bdraft.recipe_ids.push(e.target.value); drawBuildSheet(); } });
  });
}
function readBuildForm() {
  const n = document.getElementById('b-name'), k = document.getElementById('b-kg');
  if (n) bdraft.name = n.value.trim();
  if (k) bdraft.target_kg = k.value === '' ? null : Math.round(parseFloat(k.value) * 10) / 10;
  document.querySelectorAll('[data-dayplan]').forEach(sel => { if (sel.value) bdraft.day_plan[sel.dataset.dayplan] = sel.value; else delete bdraft.day_plan[sel.dataset.dayplan]; });
}
const PLAN_LABEL = { order: 'In order', shuffle: 'Shuffle', days: 'Set days' };
const PLAN_HELP = {
  order: 'One after another, starting again after the last.',
  shuffle: 'A random one each day, never the same twice in a row.',
  days: 'You pick which workout goes on which weekday.',
};

// ---------------------------------------------------------------- workout (workout editor)
function ensureDraft() {
  if (S.draft) return;
  const r = todaysRecipe() || S.recipes[0];
  S.draft = r ? clone(r) : newRecipe();
}
function newRecipe() { return { name: 'New workout', descr: '', mode: 'custom', steps: [], uniform: { secs: 30, count: 8, rest: 10, name: '', ex: null, cmd_start: '', cmd_end: '' }, loops: 1, is_public: true }; }
/** Re-draw the editor without the page jumping: the step at `anchor` (or the top-most visible one) stays put on screen. */
function renderWorkout(anchor) {
  const old = document.getElementById('steps'), y0 = window.scrollY;
  let ai = null, top = null;
  if (old) {
    const sws = [...old.querySelectorAll('.sw')];
    const a = anchor != null ? sws.find(e => +e.dataset.i === +anchor) : sws.find(e => e.getBoundingClientRect().bottom > 60);
    if (a) { ai = +a.dataset.i; top = a.getBoundingClientRect().top; }
  }
  drawWorkout();
  if (old) {
    window.scrollTo(0, y0);
    const n = ai != null && document.querySelector(`#steps .sw[data-i="${ai}"]`);
    if (n) window.scrollBy(0, n.getBoundingClientRect().top - top);
  }
}
function drawWorkout() {
  if (!S.sel) S.sel = new Set();
  ensureDraft();
  const d = S.draft, b = activeBuild();
  d.uniform = { secs: 30, count: 8, rest: 10, name: '', ex: null, cmd_start: '', cmd_end: '', ...(d.uniform || {}) };
  const owned = !d.id || d.owner === db.me() || !d.owner;
  const u = d.uniform;
  $app.innerHTML = `<div class="screen">
    ${topbar('Workout', `<button class="iconbtn" data-act="go" data-arg="browse" aria-label="Browse workouts">${icon('search', 22)}</button>`)}
    <div class="row"><select id="w-build" class="grow">${S.builds.map(x => `<option value="${x.id}" ${x.id === b?.id ? 'selected' : ''}>Build: ${esc(x.name)}</option>`).join('')}<option value="__new">+ New build…</option></select>
      ${b ? `<button class="btn" data-act="build-edit" data-arg="${b.id}" aria-label="Edit build">${icon('edit', 18)}</button>` : ''}</div>
    <div class="row mt"><select id="w-recipe" class="grow">
      ${d.id ? '' : '<option value="" selected>New workout (not saved)</option>'}
      ${S.recipes.map(r => `<option value="${r.id}" ${r.id === d.id ? 'selected' : ''}>Workout: ${esc(r.name)}${b?.recipe_ids.includes(r.id) ? '' : ' (not in build)'}</option>`).join('')}
      <option value="__new">+ New workout…</option></select></div>
    <div class="field mt"><label>Workout name</label><input id="w-name" maxlength="60" value="${esc(d.name)}"></div>
    <div class="seg mt"><button class="${d.mode === 'uniform' ? 'on' : ''}" data-act="w-mode" data-arg="uniform">Uniform</button><button class="${d.mode !== 'uniform' ? 'on' : ''}" data-act="w-mode" data-arg="custom">Custom</button></div>
    ${d.mode === 'uniform' ? `
      <div class="card mt">
        <button class="step ex" style="width:100%;margin:0" data-act="u-pick">${thumb(u.ex)}<span class="grow"><b>${esc(u.name || exInfo(u.ex)?.n || 'Choose an exercise (optional)')}</b><br><span class="small muted">Tap to change</span></span>${icon('chev', 18)}</button>
        <div class="row mt"><div class="field grow"><label>Interval timer (sec)</label><input id="u-secs" type="number" inputmode="numeric" min="1" value="${u.secs}"></div>
          <div class="field grow" style="margin-top:0"><label>Interval amount</label><input id="u-count" type="number" inputmode="numeric" min="1" value="${u.count}"></div></div>
        <div class="field"><label>Rest between intervals (sec, 0 = none)</label><input id="u-rest" type="number" inputmode="numeric" min="0" value="${u.rest}"></div>
        ${cueBlock('u', 'start', { ...u, t: 'ex' })}
        ${cueBlock('u', 'end', { ...u, t: 'ex' })}
      </div>` : `
      <div id="steps" class="${S.selMode ? 'selecting' : ''}">${d.steps.map((s, i) => stepWrap(d.steps, s, i)).join('') || '<div class="empty card mt">No exercises yet. Add one to begin.</div>'}</div>
      ${S.selMode ? `<div class="selbar"><span class="selcount"><b>${S.sel.size}</b>picked</span><button class="btn" data-act="sel-dup" ${S.sel.size ? '' : 'disabled'}>${icon('copy', 16)} Duplicate</button><button class="btn primary" data-act="sel-loop" ${S.sel.size ? '' : 'disabled'}>${icon('repeat', 16)} Loop</button><button class="btn" data-act="sel-toggle" aria-label="Done">${icon('x', 17)}</button></div>`
        : d.steps.length > 1 ? '<p class="tiny dim" style="margin:6px 2px 0">Drag the dots to reorder. Hold a step to pick steps to duplicate or loop. Tap + between steps to add one there.</p>' : ''}
      <div class="row mt"><button class="btn ghost-o grow" data-act="add-ex" data-arg="end">${icon('plus', 18)} Add exercise</button><button class="btn grow" data-act="add-rest" data-arg="end">${icon('plus', 18)} Add rest</button></div>`}
    <div class="item mt" style="border-top:1px solid var(--line)"><span class="grow"><b>Loop</b><br><span class="small muted">Repeat the whole workout</span></span><b style="margin-right:8px">×${d.loops}</b>
      <span class="stepper"><button data-act="loop" data-arg="-1">${icon('minus', 18)}</button><button data-act="loop" data-arg="1">${icon('plus', 18)}</button></span></div>
    <button class="item" style="width:100%;border-top:1px solid var(--line)" data-act="voice-sheet">${icon('mic', 20)}<span class="grow" style="text-align:left"><b>Voice commands</b></span><span class="muted small">Record your own</span>${icon('chev', 18)}</button>
    <p class="small muted" id="w-sum" style="margin:6px 0 0">${expandRecipe(d).length} steps · ${fmt(totalSecs(d))} total${b && d.id && !b.recipe_ids.includes(d.id) ? ` · not in ${esc(b.name)} yet` : ''}</p>
    ${owned ? `<button class="btn primary block mt" data-act="w-save">Save workout</button>` : `<button class="btn primary block mt" data-act="w-copy">Add to my workouts</button>`}
    <div class="row mt">
      ${d.id ? `<button class="btn grow" data-act="w-share">${icon('share', 18)} Share with friends</button>` : ''}
      ${d.id && owned ? `<button class="btn danger" data-act="w-del" aria-label="Delete workout">${icon('trash', 18)}</button>` : ''}
    </div>
    ${b && d.id && !b.recipe_ids.includes(d.id) ? `<button class="btn block mt" data-act="w-addbuild">${icon('plus', 18)} Add to ${esc(b.name)}</button>` : ''}
  </div>`;
  bindWorkoutInputs();
  enableStepDrag();
}
function thumb(exId) {
  const im = exImgs(exId)[0];
  return `<span class="thumb">${im ? `<img src="${esc(im)}" loading="lazy" alt="">` : icon('image', 20)}</span>`;
}
function stepWrap(all, s, i) {
  const prev = all[i - 1], next = all[i + 1], inBlk = !!s.blk;
  const first = inBlk && prev?.blk !== s.blk, last = inBlk && next?.blk !== s.blk;
  const head = first ? `<div class="blkhead"><span>${icon('repeat', 15)} Loop these</span><span class="grow"></span>
      <span class="stepper sm"><button data-act="blk-n" data-arg="${s.blk}:-1" aria-label="Fewer">${icon('minus', 15)}</button><b>×${s.blkN || 2}</b><button data-act="blk-n" data-arg="${s.blk}:1" aria-label="More">${icon('plus', 15)}</button></span>
      <button class="btn sm" data-act="blk-un" data-arg="${s.blk}">Ungroup</button></div>` : '';
  const sel = S.selMode ? `<button class="tick ${S.sel.has(i) ? 'on' : ''}" data-act="step" data-arg="${i}" aria-label="Select">${S.sel.has(i) ? icon('check', 14) : ''}</button>` : '';
  const gap = i < all.length - 1 && !S.selMode ? `<button class="ins" data-act="ins" data-arg="${i + 1}" aria-label="Add a step here"><i></i><span>${icon('plus', 14)}</span><i></i></button>` : (i < all.length - 1 ? '<div class="gap8"></div>' : '');
  return `<div class="sw${inBlk ? ' inblk' : ''}${first ? ' blkfirst' : ''}${last ? ' blklast' : ''}${S.selMode && S.sel.has(i) ? ' picked' : ''}" data-i="${i}">${head}<div class="row" style="gap:8px;position:relative">${sel}<div class="grow" style="min-width:0">${stepRow(s, i)}</div>${S.selMode ? `<button class="delx" data-act="step-del" data-arg="${i}" aria-label="Delete this step">${icon('x', 13)}</button>` : ''}</div>${last && i < all.length - 1 ? '<div class="blkfoot"></div>' : ''}${gap}</div>`;
}
/** Keep loop blocks tidy: one unbroken run per block id; a block left with no steps disappears. */
function tidyBlocks(steps) {
  const seen = new Set();
  for (let i = 0; i < steps.length;) {
    const b = steps[i].blk; if (!b) { i++; continue; }
    let j = i; while (j < steps.length && steps[j].blk === b) j++;
    if (seen.has(b)) { const nb = newBlk(); for (let k = i; k < j; k++) steps[k].blk = nb; seen.add(nb); } else seen.add(b);
    i = j;
  }
}
const newBlk = () => 'b' + Math.random().toString(36).slice(2, 8);
/** A step put at position i joins the block it lands inside (both neighbours in the same block). */
function joinBlockAt(steps, i) {
  const st = steps[i], a = steps[i - 1], b = steps[i + 1];
  if (a?.blk && a.blk === b?.blk) { st.blk = a.blk; st.blkN = a.blkN; } else if (st.blk && a?.blk !== st.blk && b?.blk !== st.blk) { delete st.blk; delete st.blkN; }
  tidyBlocks(steps);
}
function stepRow(s, i) {
  if (s.t === 'rest') return `<div class="step rest"><span class="num">${i + 1}</span><button class="grow row" data-act="step" data-arg="${i}">${icon('rest', 22)}<span>Rest · ${fmt(s.secs)}</span></button>
    <span class="grip" aria-label="Drag to move">${GRIP}</span></div>`;
  return `<div class="step ex"><span class="num">${i + 1}</span>${thumb(s.ex)}<button class="grow" data-act="step" data-arg="${i}"><b class="ellipsis" style="display:block">${esc(stepName(s))}</b><span class="small muted">${fmt(s.secs)}${s.cmd_start ? ` · “${esc(s.cmd_start.slice(0, 26))}${s.cmd_start.length > 26 ? '…' : ''}”` : ''}${s.audio_start ? ' · ' + icon('mic', 13) : ''}</span></button>
    <span class="grip" aria-label="Drag to move">${GRIP}</span></div>`;
}
const GRIP = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><g fill="currentColor"><circle cx="6.5" cy="4" r="1.5"/><circle cx="11.5" cy="4" r="1.5"/><circle cx="6.5" cy="9" r="1.5"/><circle cx="11.5" cy="9" r="1.5"/><circle cx="6.5" cy="14" r="1.5"/><circle cx="11.5" cy="14" r="1.5"/></g></svg>';

let dragOff = null;
// ---- drag to reorder: hold a step (or grab the dots straight away), move it, let go
function enableStepDrag() {
  const list = document.getElementById('steps');
  if (!list || S.draft.steps.length < 2 || S.selMode) return;
  let timer = null, drag = null, start = null, blockClick = false;
  const wraps = () => [...list.querySelectorAll('.sw')];
  function cancelWait() { clearTimeout(timer); timer = null; }
  function begin(sw, y) {
    const all = wraps(), from = all.indexOf(sw);
    const sy = window.scrollY;   // positions are kept in page terms, so the page can scroll mid-drag
    drag = { sw, from, to: from, y0: y + sy, y, all, h: sw.getBoundingClientRect().height,
      mids: all.map(w => { const r = w.getBoundingClientRect(); return r.top + sy + r.height / 2; }) };
    list.classList.add('dragging'); sw.classList.add('lifted');
    navigator.vibrate?.(15);
    autoScroll();
  }
  /** While dragging near the top or bottom of the screen, scroll the page (faster the closer you are). */
  function autoScroll() {
    if (!drag) return;
    const edge = 110, y = drag.y, vh = window.innerHeight;
    const v = y < edge ? -Math.ceil(16 * (1 - y / edge)) : y > vh - edge ? Math.ceil(16 * (1 - (vh - y) / edge)) : 0;
    if (v) { const before = window.scrollY; window.scrollBy(0, v); if (window.scrollY !== before) move(y); }
    requestAnimationFrame(autoScroll);
  }
  function move(y) {
    if (!drag) return;
    drag.y = y;
    const dy = y + window.scrollY - drag.y0, { all, from, h, mids } = drag;
    drag.sw.style.transform = `translateY(${dy}px)`;
    const centre = mids[from] + dy;
    let to = from;
    while (to < all.length - 1 && centre > mids[to + 1]) to++;
    while (to > 0 && centre < mids[to - 1]) to--;
    drag.to = to;
    all.forEach((w, k) => {
      if (k === from) return;
      const shift = from < to && k > from && k <= to ? -h : to < from && k >= to && k < from ? h : 0;
      w.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }
  function end() {
    cancelWait();
    if (!drag) return;
    const { from, to } = drag; drag = null;
    list.classList.remove('dragging');
    blockClick = true; setTimeout(() => { blockClick = false; }, 350);
    if (to !== from) { const a = S.draft.steps; a.splice(to, 0, a.splice(from, 1)[0]); joinBlockAt(a, to); S.dirty = true; }
    renderWorkout();
  }
  function down(target, x, y) {
    const sw = target.closest('.sw'); if (!sw || target.closest('.ins')) return;
    start = { x, y };
    cancelWait();
    if (target.closest('.grip')) { begin(sw, y); return; }   // straight away: phones hold back timers while a finger is down
    timer = setTimeout(() => {   // held still: start picking steps, with this one ticked
      timer = null; blockClick = true; setTimeout(() => { blockClick = false; }, 600);
      navigator.vibrate?.(15);
      S.selMode = true; S.sel = new Set([+sw.dataset.i]); renderWorkout(+sw.dataset.i);
    }, 450);
  }
  function maybeCancel(x, y) {   // moved before the hold finished: they're scrolling
    if (timer && start && Math.hypot(x - start.x, y - start.y) > 8) cancelWait();
  }
  // touch
  list.addEventListener('touchstart', e => { if (e.touches.length === 1) down(e.target, e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  list.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (drag) { e.preventDefault(); move(t.clientY); } else maybeCancel(t.clientX, t.clientY);
  }, { passive: false });
  list.addEventListener('touchend', end); list.addEventListener('touchcancel', end);
  // mouse
  list.addEventListener('mousedown', e => { if (e.button === 0) down(e.target, e.clientX, e.clientY); });
  const mm = e => { if (drag) move(e.clientY); else maybeCancel(e.clientX, e.clientY); };
  const mu = () => { if (timer || drag) end(); };
  dragOff?.(); window.addEventListener('mousemove', mm); window.addEventListener('mouseup', mu);
  dragOff = () => { window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); };
  // a drag must not also open the step, and a long press must not open the phone's menu
  list.addEventListener('click', e => { if (blockClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  list.addEventListener('contextmenu', e => e.preventDefault());
}
function defaultSpeech(s, which = 'start') {
  if (which === 'end') return '';
  if (s.t === 'rest') return 'Rest.';
  const e = exInfo(s.ex), name = stepName(s);
  return e?.how && voice.voiceSettings().tips === true ? `${name}. ${e.how}` : `${name}.`;
}
function cueSays(s, which) {
  if (s['audio_' + which]) return 'Plays your recording';
  const txt = s['cmd_' + which];
  if (txt) return `Says: “${txt}”`;
  const d = defaultSpeech(s, which);
  return d ? `Says (default): “${d}”` : 'Says nothing';
}
function cueBlock(scope, which, s) {
  const kind = s.t === 'rest' ? 'rest' : 'ex';
  const snd = s['snd_' + which] || voice.DEFAULT_SFX[kind][which];
  const title = which === 'start' ? (kind === 'rest' ? 'When the rest starts' : 'When it starts') : (kind === 'rest' ? 'When the rest ends' : 'When it ends');
  const ph = which === 'start' ? (kind === 'rest' ? 'Blank = “Rest.”' : 'Blank = name + how to do it') : 'Blank = say nothing';
  return `<div class="cue mt"><div class="row between"><b>${title}</b><button class="chip" data-act="cue-play" data-arg="${scope}:${which}">${icon('speaker', 15)} Hear it</button></div>
    <div class="field" style="margin-top:8px"><label>Sound effect</label><select id="${scope}-snd-${which}">${voice.SFX.filter(([k]) => k !== 'breath' || (kind === 'rest' && which === 'start')).map(([k, n]) => `<option value="${k}" ${k === snd ? 'selected' : ''}>${n}${k === voice.DEFAULT_SFX[kind][which] ? ' (default)' : ''}</option>`).join('')}</select></div>
    <div class="field"><label>Voice: type your own words (optional)</label><div class="row"><input class="grow" id="${scope}-cmd-${which}" value="${esc(s['cmd_' + which] || '')}" placeholder="${esc(ph)}">${recBtns(scope, which, s['audio_' + which])}</div>
    <div class="tiny muted" id="${scope}-says-${which}" style="margin-top:5px">${esc(cueSays(s, which))}</div></div></div>`;
}
function bindCue(root, scope, obj, onChange) {
  for (const which of ['start', 'end']) {
    root.querySelector(`#${scope}-snd-${which}`)?.addEventListener('change', e => { obj['snd_' + which] = e.target.value; onChange?.(); });
    root.querySelector(`#${scope}-cmd-${which}`)?.addEventListener('input', e => {
      obj['cmd_' + which] = e.target.value; onChange?.();
      const h = root.querySelector(`#${scope}-says-${which}`); if (h) h.textContent = cueSays(obj, which);
    });
  }
}
function playCue(s, which) {
  voice.unlockAudio();
  setTimeout(() => {
    const kind = s.t === 'rest' ? 'rest' : 'ex';
    voice.sfx(s['snd_' + which] || voice.DEFAULT_SFX[kind][which], true);
    const txt = s['cmd_' + which] || defaultSpeech(s, which);
    setTimeout(() => voice.say(txt, s['audio_' + which]), 380);
  }, 80);
}
function recBtns(scope, which, audio) {
  if (!voice.canRecord()) return '';
  return `${audio ? `<button class="btn" data-act="clip-play" data-arg="${esc(audio)}" aria-label="Play recording">${icon('speaker', 18)}</button><button class="btn" data-act="clip-del" data-arg="${scope}:${which}" aria-label="Delete recording">${icon('trash', 18)}</button>` : ''}
    <button class="btn ${audio ? '' : 'ghost-o'}" data-act="rec" data-arg="${scope}:${which}" aria-label="Record">${icon('mic', 18)}</button>`;
}
function bindWorkoutInputs() {
  const d = S.draft;
  const sum = () => { const el = document.getElementById('w-sum'); if (el) el.textContent = `${expandRecipe(d).length} steps · ${fmt(totalSecs(d))} total`; };
  const on = (id, f) => document.getElementById(id)?.addEventListener('input', e => { f(e.target.value); S.dirty = true; sum(); });
  on('w-name', v => d.name = v);
  on('u-secs', v => d.uniform.secs = Math.max(1, parseInt(v) || 0));
  on('u-count', v => d.uniform.count = Math.max(1, parseInt(v) || 0));
  on('u-rest', v => d.uniform.rest = Math.max(0, parseInt(v) || 0));
  bindCue(document, 'u', d.uniform, () => { S.dirty = true; });
  document.getElementById('w-build')?.addEventListener('change', async e => {
    if (e.target.value === '__new') { e.target.value = activeBuild()?.id || ''; return buildSheet(null); }
    await saveProfile({ active_build: e.target.value, rest_days: S.builds.find(x => x.id === e.target.value)?.rest_days || [] });
    renderWorkout();
  });
  document.getElementById('w-recipe')?.addEventListener('change', async e => {
    const v = e.target.value;
    if (S.dirty && !(await confirmBox('Discard unsaved changes?', 'Discard', true))) { e.target.value = d.id || ''; return; }
    S.dirty = false;
    S.draft = v === '__new' ? newRecipe() : clone(recipe(v));
    renderWorkout();
  });
}

// ---------------------------------------------------------------- step sheet
let sdraft = null, sidx = -1;
function stepSheet(i, fresh) {
  sidx = i; sdraft = fresh ? fresh : clone(S.draft.steps[i]);
  drawStepSheet();
}
function drawStepSheet() {
  const s = sdraft, imgs = exImgs(s.ex);
  sheet(`<h3 class="mb">${sidx < 0 ? 'Add' : 'Edit'} ${s.t === 'rest' ? 'rest' : 'exercise'}</h3>
    ${s.t === 'ex' ? `<button class="step ex" style="width:100%;margin:0" data-act="s-pick">${thumb(s.ex)}<span class="grow"><b>${esc(exInfo(s.ex)?.n || 'Choose from the library')}</b><br><span class="small muted">${imgs.length ? 'Tap to change picture' : '1,000+ exercises'}</span></span>${icon('chev', 18)}</button>
    <div class="field mt"><label>Name shown and spoken</label><input id="s-name" maxlength="50" value="${esc(s.name || '')}" placeholder="${esc(exInfo(s.ex)?.n || 'e.g. Pull-ups')}"></div>` : ''}
    <div class="field"><label>Timer (seconds)</label><input id="s-secs" type="number" inputmode="numeric" min="1" value="${s.secs}">
      <div class="row wrap mt" style="margin-top:8px">${[10, 15, 20, 30, 45, 60, 90, 120].map(n => `<button class="chip ${+s.secs === n ? 'on' : ''}" data-act="s-secs" data-arg="${n}">${n < 60 ? n + 's' : n / 60 + 'm'}</button>`).join('')}</div></div>
    ${cueBlock('s', 'start', s)}
    ${cueBlock('s', 'end', s)}
    <p class="tiny dim" style="margin:8px 2px 0">Every exercise and rest also gets 5-4-3-2-1 beeps at the end${s.secs >= 14 ? ' and a “Next up …” call' : ''}. Change these in Settings.</p>
    <button class="btn primary block mt2" data-act="s-save">${sidx < 0 ? 'Add step' : 'Save step'}</button>
    ${sidx >= 0 ? `<div class="row mt"><button class="btn grow" data-act="s-dup">${icon('copy', 18)} Duplicate</button><button class="btn danger grow" data-act="s-del">${icon('trash', 18)} Delete</button></div>` : ''}`, el => {
    const on = (id, f) => el.querySelector('#' + id)?.addEventListener('input', e => f(e.target.value));
    on('s-name', v => { s.name = v; const h = el.querySelector('#s-says-start'); if (h) h.textContent = cueSays(s, 'start'); });
    on('s-secs', v => s.secs = Math.max(1, parseInt(v) || 0));
    bindCue(el, 's', s);
  });
}

// ---------------------------------------------------------------- library picker
let pick = { q: '', cat: 'all', n: 40, cb: null, sel: null };
const CATS = [['all', 'All'], ['calisthenics', 'Calisthenics'], ['yoga', 'Yoga'], ['stretching', 'Stretch'], ['ferriss', 'Tim Ferriss'], ['titanium', 'Titanium'], ['body only', 'Bodyweight'], ['dumbbell', 'Dumbbell'], ['bands', 'Bands'], ['mine', 'Mine']];
const CAT_KEYS = ['titanium', 'calisthenics', 'yoga', 'stretching', 'ferriss'];
const CAT_NAME = { calisthenics: 'Calisthenics', yoga: 'Yoga', ferriss: 'Tim Ferriss', titanium: 'Titanium drawing' };
function libraryPicker(sel, cb) { pick = { q: '', cat: 'all', n: 40, cb, sel }; drawPicker(); }
function pickerResults() {
  const q = pick.q.toLowerCase().trim();
  let pool = pick.cat === 'mine' ? S.custom.map(c => exInfo('cx:' + c.id)).filter(Boolean)
    : [...S.custom.map(c => exInfo('cx:' + c.id)).filter(Boolean), ...S.lib];
  if (CAT_KEYS.includes(pick.cat)) pool = pool.filter(e => e.c === pick.cat);
  else if (!['all', 'mine'].includes(pick.cat)) pool = pool.filter(e => e.eq === pick.cat);
  if (q) {
    const words = q.split(/\s+/);
    pool = pool.filter(e => { const h = `${e.n} ${e.m || ''}`.toLowerCase(); return words.every(w => h.includes(w)); });
    const score = e => { const n = e.n.toLowerCase(); return (n.startsWith(q) ? 0 : new RegExp('\\b' + words[0].replace(/[^a-z0-9]/g, '')).test(n) ? 1 : 2) + (e.c === 'titanium' || e.c === 'mine' ? -0.5 : e.id.startsWith('tb:') ? -0.4 : 0) + (e.eq === 'body only' ? -0.2 : 0) + n.length / 1000; };
    pool = [...pool].sort((a, b) => score(a) - score(b));
  }
  return pool;
}
function drawPicker() {
  const res = pickerResults();
  const el = document.querySelector('.sheet.picker-sheet');
  const grid = res.slice(0, pick.n).map(e => `<button class="libitem ${e.id === pick.sel ? 'on' : ''}" data-act="lib-pick" data-arg="${esc(e.id)}"><div class="ph">${e.img[0] ? `<img src="${esc(imgUrl(e.img[0]))}" loading="lazy" alt="">` : icon('image', 28)}</div><div class="nm">${esc(e.n)}<small>${esc(CAT_NAME[e.c] ? (e.c === 'titanium' ? CAT_NAME[e.c] : `${CAT_NAME[e.c]}${e.eq && e.eq !== 'body only' ? ' · ' + e.eq : ''}`) : e.eq || '')}</small></div></button>`).join('');
  const body = `<div class="libgrid">${grid}</div>${res.length > pick.n ? `<button class="btn block mt" data-act="lib-more">Show more (${res.length - pick.n})</button>` : ''}${!res.length ? '<div class="empty">Nothing found. Add your own below.</div>' : ''}`;
  if (el) { el.querySelector('#lib-body').innerHTML = body; el.querySelectorAll('[data-act=lib-cat]').forEach(b => b.classList.toggle('on', b.dataset.arg === pick.cat)); return; }
  const sh = sheet(`<div class="row"><h3 class="grow">Exercise library</h3><button class="iconbtn" data-act="sheet-close">${icon('x', 22)}</button></div>
    <input id="lib-q" class="mt" placeholder="Search 1,000+ exercises…" autocomplete="off">
    <div class="row wrap mt" style="margin-top:8px">${CATS.map(([k, n]) => `<button class="chip ${pick.cat === k ? 'on' : ''}" data-act="lib-cat" data-arg="${k}">${n}</button>`).join('')}</div>
    <div id="lib-body">${body}</div>
    <div class="card mt2"><b>Add your own exercise</b><p class="small muted" style="margin:4px 0 8px">Give it a name and a photo (optional). Anyone can use it.</p>
      <input id="cx-name" maxlength="60" placeholder="Exercise name"><input id="cx-photo" type="file" accept="image/*" class="mt">
      <button class="btn block mt" data-act="cx-add">${icon('plus', 18)} Add to library</button></div>`, s => {
    s.classList.add('picker-sheet');
    s.querySelector('#lib-q').addEventListener('input', e => { pick.q = e.target.value; pick.n = 40; drawPicker(); });
  });
  return sh;
}
async function shrinkImage(file, max = 900) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
}

// ---------------------------------------------------------------- recording
let rec = null;
async function toggleRecord(btn, scope, which) {
  if (rec) {
    const r = rec; rec = null;
    btn.innerHTML = icon('mic', 18);
    try {
      const { blob, ext } = await r.stop();
      if (blob.size < 800) return toast('That recording was too short.');
      toast('Saving recording…');
      const url = await db.uploadMedia(blob, ext);
      setAudio(scope, which, url); S.dirty = true; toast('Recording saved. Save the workout to keep it.');
    } catch (e) { toast('Could not save the recording: ' + e.message); }
    return;
  }
  try {
    rec = await voice.startRecording();
    btn.innerHTML = icon('stop', 18); btn.classList.add('primary');
    toast('Recording… tap again to stop.', 8000);
  } catch (e) { rec = null; toast('Microphone not available: ' + e.message); }
}
function setAudio(scope, which, url) {
  const key = 'audio_' + which;
  if (scope === 's') { sdraft[key] = url; drawStepSheet(); }
  else if (scope === 'u') { S.draft.uniform[key] = url; renderWorkout(); }
  else if (scope.startsWith('v')) { S.draft.steps[+scope.slice(1)][key] = url; voiceSheet(); }
}
function voiceSheet() {
  const d = S.draft;
  const rows = d.mode === 'uniform' ? [['u', 'Every interval', d.uniform]] : d.steps.map((s, i) => [`v${i}`, `${i + 1}. ${stepName(s)}`, s]).filter(x => x[2].t === 'ex');
  sheet(`<div class="row"><h3 class="grow">Voice commands</h3><button class="iconbtn" data-act="sheet-close">${icon('x', 22)}</button></div>
    <p class="small muted">Record your own voice for the start of each exercise. Where there's no recording, your phone's voice reads your words, or the exercise name and how to do it if you left it blank. Tap a step's ▶ to hear it.</p>
    ${!voice.canRecord() ? '<div class="card">Recording isn\'t supported in this browser.</div>' : ''}
    <div class="list mt">${rows.map(([sc, label, s]) => `<div class="item"><span class="grow ellipsis">${esc(label)}<br><span class="small muted">${esc(cueSays(sc === 'u' ? { ...s, t: 'ex' } : s, 'start'))}</span></span><button class="btn" data-act="cue-play" data-arg="${sc}:start" aria-label="Hear it">${icon('speaker', 18)}</button>${recBtns(sc, 'start', s.audio_start)}</div>`).join('') || '<div class="empty">Add exercises first.</div>'}</div>
    <button class="btn primary block mt2" data-act="w-save-close">Save workout</button>`);
}

// ---------------------------------------------------------------- browse
let browse = { tab: 'starter', q: '', rows: [] };
async function renderBrowse() {
  const rows = browse.tab === 'starter' ? S.starter.recipes.filter(r => r.name.toLowerCase().includes(browse.q.toLowerCase())) : browse.rows;
  $app.innerHTML = `<div class="screen">${topbar('Workouts')}
    <div class="seg"><button class="${browse.tab === 'starter' ? 'on' : ''}" data-act="br-tab" data-arg="starter">Starter</button><button class="${browse.tab === 'all' ? 'on' : ''}" data-act="br-tab" data-arg="all">Everyone's</button></div>
    <input id="br-q" class="mt" placeholder="Search workouts…" value="${esc(browse.q)}">
    <div class="list mt" id="br-list">${rows.map(r => `<button class="item" style="width:100%" data-act="br-open" data-arg="${r.id}"><span class="grow ellipsis" style="text-align:left"><b>${esc(r.name)}</b><br><span class="small muted">${mins(totalSecs(r))} · ${expandRecipe(r).filter(s => s.t === 'ex').length} sets${r.owner ? ` · by ${esc(S.peers.get(r.owner)?.name || r.owner_name || 'someone')}` : ''}</span></span>${icon('chev', 18)}</button>`).join('') || `<div class="empty">${browse.tab === 'all' ? 'No shared workouts found yet.' : 'Nothing matches.'}</div>`}</div>
  </div>`;
  const q = document.getElementById('br-q');
  q.addEventListener('change', async e => { browse.q = e.target.value; if (browse.tab === 'all') await loadBrowse(); renderBrowse(); });
}
async function loadBrowse() {
  browse.rows = await db.publicRecipes(browse.q);
  const owners = [...new Set(browse.rows.map(r => r.owner))].filter(id => !S.peers.has(id));
  (await db.getProfiles(owners)).forEach(p => S.peers.set(p.id, p));
}
function recipePreview(r) {
  const steps = expandRecipe({ ...r, loops: 1 });
  sheet(`<div class="row"><h3 class="grow">${esc(r.name)}</h3><button class="iconbtn" data-act="sheet-close">${icon('x', 22)}</button></div>
    <p class="small muted">${esc(r.desc || r.descr || '')}</p><p class="small"><b>${fmt(totalSecs(r))}</b> total${r.loops > 1 ? ` · loops ×${r.loops}` : ''}</p>
    <div>${steps.slice(0, 40).map((s, i) => stepRow(s, i).replace(/data-act="(step|mv)"/g, 'data-act="noop"')).join('')}${steps.length > 40 ? `<p class="small muted">…and ${steps.length - 40} more</p>` : ''}</div>
    <button class="btn primary block mt2" data-act="br-copy" data-arg="${r.id}">Add to my workouts</button>
    ${activeBuild() ? `<button class="btn block mt" data-act="br-copy-build" data-arg="${r.id}">${icon('plus', 18)} Add to ${esc(activeBuild().name)}</button>` : ''}`);
}
async function copyRecipe(id, addToBuild) {
  const src = S.starter.recipes.find(r => r.id === id) || browse.rows.find(r => r.id === id) || S.shared?.find(r => r.id === id);
  if (!src) return toast('Workout not found.');
  const nr = await db.saveRecipe({ name: src.name, descr: src.desc || src.descr || '', mode: src.mode, steps: src.steps, uniform: src.uniform || {}, loops: src.loops || 1, source_id: src.id, is_public: false });
  S.recipes.unshift(nr);
  const b = activeBuild();
  if (addToBuild && b) { b.recipe_ids.push(nr.id); Object.assign(b, await db.saveBuild(b)); }
  closeSheet(); toast(addToBuild && b ? `Added to ${b.name}.` : 'Added to your workouts.');
  S.draft = clone(nr); S.dirty = false; go('workout');
}

// ---------------------------------------------------------------- workout summary (after saving)
function renderSummary() {
  const d = S.draft;
  if (!d || !d.id) return go('workout');
  const base = d.mode === 'uniform' ? expandRecipe({ ...d, loops: 1 }) : d.steps.filter(s => +s.secs > 0);
  const loops = Math.max(1, +d.loops || 1);
  const total = totalSecs(d);
  const work = expandRecipe(d).filter(s => s.t === 'ex').reduce((a, s) => a + +s.secs, 0);
  const b = activeBuild();
  $app.innerHTML = `<div class="screen">
    <div class="topbar"><span style="width:42px"></span><h2>Saved</h2><span style="width:42px"></span></div>
    <div class="plate"><div class="head" style="font-size:24px">${esc(d.name)}</div>
      <div class="row between small" style="margin-top:6px"><span>Total <b>${fmtLong(total)}</b></span><span>Work <b>${fmtLong(work)}</b></span><span>Rest <b>${fmtLong(total - work)}</b></span></div></div>
    <div class="card mt"><div class="card-h"><span class="grow">${loops > 1 ? `One round · repeat ×${loops}` : 'Steps'}</span><span>${base.length}</span></div>
      <div class="list">${base.map((s, i) => {
        const row = `<div class="item sumrow ${s.t}${s.blk ? ' inblk' : ''}"><span class="num dim">${i + 1}</span><span class="grow ellipsis">${s.t === 'rest' ? '<span class="muted">Rest</span>' : esc(stepName(s))}</span><b>${fmt(s.secs)}</b></div>`;
        if (!s.blk || base[i - 1]?.blk === s.blk) return row;
        const blk = base.filter(x => x.blk === s.blk), n = Math.max(1, +s.blkN || 1);
        return `<div class="item sumloop"><span class="orange">${icon('repeat', 15)}</span><span class="grow">Loop ×${n} · ${blk.length} step${blk.length === 1 ? '' : 's'}</span><b>${fmtLong(blk.reduce((t, x) => t + +x.secs, 0) * n)}</b></div>` + row;
      }).join('')}</div>
      ${loops > 1 ? `<div class="row between mt small"><span class="muted">One round</span><b>${fmtLong(expandBlocks(base).reduce((a, s) => a + +s.secs, 0))}</b></div><div class="row between small"><span class="muted">× ${loops} rounds${expandRecipe(d).length < base.length * loops ? ' (last rest dropped)' : ''}</span><b>${fmtLong(total)}</b></div>` : ''}
      <div class="row between mt" style="border-top:1px solid var(--line);padding-top:10px"><b>Total workout</b><b class="orange" style="font-size:18px">${fmtLong(total)}</b></div></div>
    ${b && !b.recipe_ids.includes(d.id) ? `<button class="btn block mt" data-act="w-addbuild-sum">${icon('plus', 18)} Add to ${esc(b.name)}</button>` : ''}
    <div class="col mt2">
      <button class="btn block" data-act="sum-edit">${icon('edit', 18)} Edit</button>
      <button class="btn ghost-o block" data-act="w-share">${icon('share', 18)} Share with friends</button>
      <button class="btn primary block" data-act="sum-home">${icon('back', 18)} Home</button>
    </div>
  </div>`;
}
function fmtLong(secs) {
  secs = Math.round(secs); const m = Math.floor(secs / 60), s = secs % 60;
  return m ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}

// ---------------------------------------------------------------- stats
function renderStats() {
  const done = myDone(), b = activeBuild();
  const rest = S.profile.rest_days || [];
  const today = new Date(), mon = addDays(today, -((today.getDay() + 6) % 7));
  const days = doneDaysOf(S.mine, db.me());
  const week = [...Array(7)].map((_, i) => {
    const d = addDays(mon, i), k = dayKey(d);
    const born = localDay(S.profile.created_at);
    const mark = days.has(k) ? icon('check', 22) : k < born ? '·' : rest.includes(d.getDay()) ? `<span style="color:var(--mid)">${icon('moon', 18)}<br><span class="tiny">rest</span></span>` : k > dayKey() ? '·' : k === dayKey() ? '' : `<span style="color:var(--dim)">${icon('x', 16)}</span>`;
    return `<div class="d">${DAY_NAMES[d.getDay()].slice(0, 2)}<b>${mark}</b></div>`;
  }).join('');
  const sum = (arr, key) => { const m = new Map(); arr.forEach(c => m.set(c[key] || '—', (m.get(c[key] || '—') || 0) + c.seconds)); return [...m].sort((a, b) => b[1] - a[1]); };
  const byBuild = sum(done, 'build_name'), byRecipe = sum(done, 'recipe_name').slice(0, 6);
  const maxB = Math.max(1, ...byBuild.map(x => x[1])), maxR = Math.max(1, ...byRecipe.map(x => x[1]));
  const totalMin = Math.round(done.reduce((a, c) => a + c.seconds, 0) / 60);
  $app.innerHTML = `<div class="screen">${topbar('Stats')}
    <div class="plate">
      <div class="row">${icon('flame', 46, 'orange')}<div><div class="head" style="font-size:40px;line-height:1">${myStreak()} day${myStreak() === 1 ? '' : 's'}</div><div class="muted">current streak</div></div></div>
      <div class="week">${week}</div>
      <div class="row between small" style="margin-top:8px"><span><b>${done.length}</b> workouts</span><span><b>${totalMin}</b> minutes</span><span>Level <b>${done.length}</b></span></div>
    </div>
    <div class="card mt"><div class="card-h"><span class="grow">Calendar</span></div><div id="cal-${db.me()}">${calendarHTML(db.me())}</div></div>
    <div class="card mt"><div class="card-h"><span class="grow">History</span></div><div id="hist-${db.me()}">${historyHTML(db.me())}</div></div>
    <div class="card mt"><div class="card-h"><span class="grow">Weigh-ins${b ? ' · ' + esc(b.name) : ''}</span><button data-act="weigh" aria-label="Add weigh-in">${icon('plus', 20)}</button></div><div id="weigh-body"><div class="spin"></div></div></div>
    <div class="card mt"><div class="card-h">Minutes trained</div>
      ${byBuild.length ? byBuild.map(([n, s]) => `<div class="mt" style="margin-top:8px"><div class="row between small"><span>${esc(n)}</span><b>${Math.round(s / 60)} min</b></div><div class="bar thin"><i style="width:${s / maxB * 100}%"></i></div></div>`).join('') : '<div class="empty">Finish a workout to see it here.</div>'}
      ${byRecipe.length ? `<div class="small muted mt2">By workout</div>${byRecipe.map(([n, s]) => `<div style="margin-top:8px"><div class="row between small"><span>${esc(n)}</span><b>${Math.round(s / 60)} min</b></div><div class="bar thin steel"><i style="width:${s / maxR * 100}%"></i></div></div>`).join('')}` : ''}
    </div>
    <div class="card mt"><div class="card-h"><span class="grow">Team streaks</span></div>${teamRows()}
      <button class="btn block mt" data-act="go" data-arg="groups">${icon('users', 18)} ${S.groups.length ? 'Groups & invites' : 'Start or join a group'}</button></div>
  </div>`;
  loadWeighins();
  loadWeighDays(db.me());
}
function groupStreak(g) {
  const members = g.members.map(m => {
    const p = m.user_id === db.me() ? S.profile : S.peers.get(m.user_id);
    return { days: doneDaysOf(S.mine, m.user_id), rest: p?.rest_days || [], since: localDay(m.joined_at) };
  });
  return teamStreak(members, new Date(), localDay(g.created_at));
}
function teamRows() {
  if (!S.groups.length) return '<div class="empty">No groups yet. Train with friends: everyone has to finish a workout (or be on a rest day) for the team streak to grow.</div>';
  const best = Math.max(...S.groups.map(groupStreak));
  return `<div class="list">${S.groups.map(g => { const n = groupStreak(g); return `<div class="item"><span class="grow"><b>${esc(g.name)}</b></span><span class="row" style="gap:0">${g.members.slice(0, 5).map(m => miniAv(m.user_id)).join('')}</span><b style="margin-left:10px">${n} day${n === 1 ? '' : 's'}</b>${n === best && n > 0 && S.groups.length > 1 ? icon('trophy', 18, 'orange') : ''}</div>`; }).join('')}</div>`;
}
function miniAv(uid) {
  const p = uid === db.me() ? S.profile : S.peers.get(uid);
  const n = S.mine.filter(c => c.user_id === uid).length;
  return `<span class="mini-av" title="${esc(p?.name || '')}"><img src="${avatarSrc(p?.sex, n)}" alt=""></span>`;
}
async function loadWeighins() {
  const el = document.getElementById('weigh-body'); const b = activeBuild();
  if (!el) return;
  if (!b) { el.innerHTML = '<div class="empty">Create a build first.</div>'; return; }
  const ws = await db.weighins(b.id);
  if (!document.body.contains(el)) return;
  if (!ws.length) { el.innerHTML = `<div class="empty">No weigh-ins yet.${b.target_kg ? ` Target ${b.target_kg} kg.` : ''}<br><button class="btn ghost-o mt" data-act="weigh">${icon('scale', 18)} Add your first</button></div>`; return; }
  el.innerHTML = weighChart(ws, b.target_kg) + `<div class="row between small mt"><span>Start <b>${ws[0].kg} kg</b></span><span>Now <b>${ws[ws.length - 1].kg} kg</b></span><span>${b.target_kg ? `Target <b>${b.target_kg} kg</b>` : '<button class="orange" data-act="build-edit" data-arg="' + b.id + '">Set target</button>'}</span></div>
    <details class="mt small"><summary class="muted">All weigh-ins</summary><div class="list">${[...ws].reverse().map(w => `<div class="item"><span class="grow">${w.day}</span><b>${w.kg} kg</b><button data-act="weigh-del" data-arg="${w.id}" aria-label="Delete">${icon('trash', 16)}</button></div>`).join('')}</div></details>`;
}
function weighChart(ws, target) {
  const W = 320, H = 140, pad = 26;
  const vals = ws.map(w => +w.kg).concat(target ? [+target] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 2) { lo -= 1; hi += 1; }
  const x = i => ws.length === 1 ? W / 2 : pad + i * (W - pad * 2) / (ws.length - 1);
  const y = v => H - 18 - (v - lo) / (hi - lo) * (H - 40);
  const pts = ws.map((w, i) => `${x(i)},${y(+w.kg)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${target ? `<line x1="8" x2="${W - 8}" y1="${y(+target)}" y2="${y(+target)}" style="stroke:var(--orange2)" stroke-dasharray="5 5" stroke-width="1.2"/><text x="${W - 8}" y="${y(+target) - 5}" style="fill:var(--orange2)" font-size="11" text-anchor="end">Target ${target} kg</text>` : ''}
    <polyline points="${pts}" fill="none" style="stroke:var(--orange)" stroke-width="2.5" stroke-linejoin="round"/>
    ${ws.map((w, i) => `<circle cx="${x(i)}" cy="${y(+w.kg)}" r="3.5" style="fill:${i === ws.length - 1 ? 'var(--orange)' : '#c3c8ce'}"/>`).join('')}
  </svg>`;
}

// ---------------------------------------------------------------- calendar & history (yours or a group member's)
const calState = {};
const weighDays = {};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function profOf(uid) { return uid === db.me() ? S.profile : S.peers.get(uid); }
function doneOf(uid) { return S.mine.filter(c => c.user_id === uid).sort((a, b) => (a.day !== b.day ? (a.day < b.day ? 1 : -1) : (a.finished_at < b.finished_at ? 1 : -1))); }
function cs(uid) { return calState[uid] ||= { month: dayKey().slice(0, 7), sel: null, n: 15 }; }
function calendarHTML(uid) {
  const st = cs(uid), p = profOf(uid), rest = p?.rest_days || [];
  const [y, m] = st.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1, 12), days = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7, born = localDay(p?.created_at), today = dayKey();
  const byDay = new Map(); doneOf(uid).forEach(c => byDay.set(c.day, [...(byDay.get(c.day) || []), c]));
  const wd = weighDays[uid] || new Map();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const k = `${st.month}-${String(d).padStart(2, '0')}`, dow = new Date(y, m - 1, d, 12).getDay();
    const done = byDay.has(k), isRest = rest.includes(dow), past = k < today, before = k < born;
    const cls = ['cd', done ? 'done' : '', !done && isRest && !before && k <= today ? 'rest' : '', !done && past && !isRest && !before ? 'miss' : '', k === today ? 'today' : '', k === st.sel ? 'sel' : '', k > today || before ? 'off' : ''].join(' ');
    const mark = done ? icon('check', 14) : !before && k <= today && isRest ? icon('moon', 12) : '';
    cells += `<button class="${cls}" data-act="cal-day" data-arg="${uid}|${k}"><span class="dn">${d}</span><span class="mk">${mark}</span>${wd.has(k) ? '<i class="wdot"></i>' : ''}</button>`;
  }
  const monthCount = [...byDay.keys()].filter(k => k.startsWith(st.month)).length;
  let detail = '';
  if (st.sel) {
    const list = byDay.get(st.sel) || [];
    const dd = parseDay(st.sel);
    detail = `<div class="calsel"><b>${DAY_NAMES[dd.getDay()]} ${dd.getDate()} ${MONTHS[dd.getMonth()].slice(0, 3)}</b>
      ${list.map(c => `<button class="row between small comprow" data-act="open-comp" data-arg="${c.id}"><span>${timeOf(c.finished_at)} · ${esc(c.recipe_name || 'Workout')}</span><span><b>${fmtLong(c.seconds)}</b> ${icon('chev', 14)}</span></button>`).join('') || `<div class="small muted">${(rest.includes(dd.getDay())) ? 'Rest day.' : 'No workout.'}</div>`}
      ${wd.has(st.sel) ? `<div class="small muted">Weigh-in: <b>${wd.get(st.sel)} kg</b></div>` : ''}</div>`;
  }
  const canPrev = st.month > (born || '2000-01').slice(0, 7);
  return `<div class="row between"><button class="iconbtn" data-act="cal-prev" data-arg="${uid}" ${canPrev ? '' : 'disabled style="opacity:.3"'} aria-label="Previous month">${icon('back', 20)}</button>
      <div style="text-align:center"><b>${MONTHS[m - 1]} ${y}</b><div class="tiny muted">${monthCount} workout day${monthCount === 1 ? '' : 's'}</div></div>
      <button class="iconbtn" data-act="cal-next" data-arg="${uid}" ${st.month < dayKey().slice(0, 7) ? '' : 'disabled style="opacity:.3"'} aria-label="Next month">${icon('chev', 20)}</button></div>
    <div class="calgrid">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<span class="hd">${d}</span>`).join('')}${cells}</div>
    <div class="row wrap tiny muted" style="gap:12px;margin-top:8px"><span class="row" style="gap:4px"><i class="lg done"></i>trained</span><span class="row" style="gap:4px">${icon('moon', 12)}rest</span><span class="row" style="gap:4px"><i class="lg miss"></i>missed</span><span class="row" style="gap:4px"><i class="wdot" style="position:static"></i>weigh-in</span></div>
    ${detail}`;
}
// ---------------------------------------------------------------- one finished workout, in full
function compGroups(steps) {
  const m = new Map();
  steps.forEach((x, i) => {
    if (x.t !== 'ex') return;
    const key = x.ex || x.n;
    const g = m.get(key) || { key, n: x.n, ex: x.ex, sets: 0, secs: 0, skipped: 0, idx: [] };
    g.idx.push(i);
    if (x.k) g.skipped++; else { g.sets++; g.secs += x.s; }
    m.set(key, g);
  });
  return [...m.values()];
}
/** Reps for one exercise: the sets added up if any set has reps, otherwise a total typed straight in. */
function groupReps(g, d) {
  const sr = d.sreps || {}, got = g.idx.filter(i => sr[i] != null);
  if (got.length) return { n: got.reduce((a, i) => a + (+sr[i] || 0), 0), fromSets: true };
  const t = (d.reps || {})[g.key];
  return { n: t == null ? null : +t, fromSets: false };
}
function compTotalReps(d) { return compGroups(d.steps).reduce((a, g) => a + (groupReps(g, d).n || 0), 0); }
function repsCell(g, d) {
  const r = groupReps(g, d);
  return r.fromSets
    ? `<b class="reps-ro" data-gtot="${esc(g.key)}">${r.n}</b>`
    : `<input class="reps" type="number" inputmode="numeric" min="0" max="9999" placeholder="—" value="${r.n ?? ''}" data-rep="${esc(g.key)}" aria-label="Total reps for ${esc(g.n)}">`;
}
function renderCompletion() {
  const c = S.mine.find(x => x.id === S.comp);
  if (!c) return go('stats');
  const mine = c.user_id === db.me(), who = profOf(c.user_id);
  const d = c.detail?.steps?.length ? c.detail : null;
  const all = S.mine.filter(x => x.user_id === c.user_id).sort((a, b) => (a.finished_at < b.finished_at ? -1 : 1));
  const level = all.findIndex(x => x.id === c.id) + 1;
  const dd = parseDay(c.day);
  const when = `${DAY_NAMES[dd.getDay()]} ${dd.getDate()} ${MONTHS[dd.getMonth()].slice(0, 3)} ${dd.getFullYear()} · ${timeOf(c.finished_at)}`;
  let body = '';
  if (d) {
    const ex = d.steps.filter(x => x.t === 'ex' && !x.k), rest = d.steps.filter(x => x.t === 'rest' && !x.k);
    const work = ex.reduce((a, x) => a + x.s, 0), restS = rest.reduce((a, x) => a + x.s, 0);
    const groups = compGroups(d.steps), sr = d.sreps || {};
    const totalReps = compTotalReps(d);
    const gOf = new Map(); groups.forEach(g => g.idx.forEach(i => gOf.set(i, g)));
    const skippedRests = d.steps.filter(x => x.t === 'rest' && x.k).length;
    const tile = (v, l) => `<div class="ctile"><b>${v}</b><span>${l}</span></div>`;
    body = `<div class="ctiles">
        ${tile(fmtLong(d.elapsed || c.seconds), 'time taken')}
        <div class="ctile"><b id="c-total">${totalReps || '—'}</b><span>total reps</span></div>
        ${tile(groups.length, `exercise${groups.length === 1 ? '' : 's'}`)}
        ${tile(ex.length, `set${ex.length === 1 ? '' : 's'}`)}
        ${tile(fmtLong(work), 'working')}
        ${tile(fmtLong(restS), 'resting')}
      </div>
      <p class="small muted mt">${d.rounds > 1 ? `${d.rounds} rounds · ` : ''}${d.paused ? `paused ${fmtLong(d.paused)} · ` : ''}${skippedRests ? `${skippedRests} rest${skippedRests === 1 ? '' : 's'} skipped · ` : ''}Level ${level} after this one</p>
      <div class="card mt"><div class="card-h"><span class="grow">Exercises</span>${mine ? '<span class="tiny" style="color:#4a4d55;font-weight:700">REPS</span>' : ''}</div>
        ${groups.map(g => `<div class="step ex" style="margin-top:6px">${thumb(g.ex)}<span class="grow"><b>${esc(g.n)}</b><br><span class="small muted">${g.sets} set${g.sets === 1 ? '' : 's'} · ${fmtLong(g.secs)}${g.skipped ? ` · ${g.skipped} skipped` : ''}</span></span>
          <span class="gtot">${mine ? repsCell(g, d) : `<b class="reps-ro">${groupReps(g, d).n ?? ''}</b>`}</span></div>`).join('')}
        ${mine ? '<p class="tiny dim mt">Type the reps for each set under Step by step and the totals add themselves up. Or type a total here if you didn\'t count each set.</p>' : ''}
      </div>
      ${mine || d.note ? `<div class="card mt"><div class="card-h"><span class="grow">Notes</span></div>${mine ? `<textarea id="c-note" rows="3" maxlength="1000" placeholder="How did it feel? Anything to remember next time…">${esc(d.note || '')}</textarea>` : `<p class="small" style="white-space:pre-wrap">${esc(d.note)}</p>`}</div>` : ''}
      <div class="card mt"><div class="card-h"><span class="grow">Step by step</span><span class="tiny" style="color:#4a4d55;font-weight:700;width:${mine ? 112 : 74}px;text-align:right">TIME${' '}&nbsp; REPS</span></div>
        ${d.steps.map((x, i) => {
          const g = gOf.get(i), rest = x.t === 'rest';
          const later = g ? g.idx.filter(k => k > i && !d.steps[k].k) : [];
          const copy = mine && g && sr[i] != null && later.length && later.some(k => sr[k] == null)
            ? `<button class="copydn" data-act="rep-copy" data-arg="${i}" aria-label="Copy ${sr[i]} into the rest of the ${esc(x.n)} sets">${icon('down', 13)}</button>` : '';
          const cell = rest || x.k ? '<span class="repgap"></span>'
            : mine ? `<input class="reps sm" type="number" inputmode="numeric" enterkeyhint="next" min="0" max="9999" placeholder="—" value="${sr[i] ?? ''}" data-srep="${i}" aria-label="Reps for set ${i + 1}">`
            : `<b class="reps-ro repgap">${sr[i] ?? ''}</b>`;
          return `<div class="row between small hrow" style="${rest ? 'opacity:.6' : ''}"><span class="ellipsis grow">${i + 1}. ${esc(x.n)}${x.r ? ` <span class="tiny dim">round ${x.r}</span>` : ''}${x.k ? ' <span class="tiny orange">skipped</span>' : ''}</span>${copy}<b>${fmt(x.s)}</b>${cell}</div>`;
        }).join('')}
      </div>`;
  } else {
    const r = recipe(c.recipe_id);
    body = `<div class="ctiles"><div class="ctile"><b>${fmtLong(c.seconds)}</b><span>time</span></div><div class="ctile"><b>${level}</b><span>level after</span></div></div>
      <p class="small muted mt">The exercise-by-exercise breakdown is saved for workouts finished from 19 Dec 2026 onwards.</p>
      ${r ? `<div class="card mt"><div class="card-h"><span class="grow">What's in ${esc(r.name)} now</span></div>
        ${compGroups(expandRecipe(r).map(st => ({ t: st.t === 'rest' ? 'rest' : 'ex', n: stepName(st), s: +st.secs, ex: st.ex }))).map(g => `<div class="step ex" style="margin-top:6px">${thumb(g.ex)}<span class="grow"><b>${esc(g.n)}</b><br><span class="small muted">${g.sets} set${g.sets === 1 ? '' : 's'} · ${fmtLong(g.secs)}</span></span></div>`).join('')}
        <p class="tiny dim mt">This is the workout as it is today; it may have changed since.</p></div>` : ''}`;
  }
  $app.innerHTML = `<div class="screen">
    <div class="topbar"><button class="iconbtn" data-act="comp-back" aria-label="Back">${icon('back', 24)}</button><h2>Workout</h2><div style="width:42px"></div></div>
    <div class="plate"><div class="head" style="font-size:26px;line-height:1.1">${esc(c.recipe_name || 'Workout')}</div>
      <div class="muted small" style="margin-top:4px">${mine ? '' : `${esc(who?.name || '')} · `}${c.build_name ? `${esc(c.build_name)} · ` : ''}${when}</div></div>
    ${body}</div>`;
  const cn = document.getElementById('c-note');
  if (cn) cn.addEventListener('change', () => { const v = cn.value.trim(); c.detail = { ...c.detail }; if (v) c.detail.note = v; else delete c.detail.note; persistReps(c); });
  $app.querySelectorAll('input[data-rep], input[data-srep]').forEach(inp => {
    inp.addEventListener('change', () => saveReps(c, inp));
    inp.addEventListener('keydown', e => {   // Enter / Next jumps to the next set's box
      if (e.key !== 'Enter') return; e.preventDefault();
      const all = [...$app.querySelectorAll('input[data-srep]')], k = all.indexOf(inp);
      (all[k + 1] || inp).focus(); if (!all[k + 1]) inp.blur();
    });
  });
}
const repNum = v => { v = String(v ?? '').trim(); if (v === '') return null; const n = Math.round(+v); return Number.isFinite(n) ? Math.max(0, Math.min(9999, n)) : null; };
/** Save one box. The screen is patched in place (not redrawn) so the keyboard stays up while moving between sets. */
async function saveReps(c, inp) {
  const n = repNum(inp.value);
  const detail = { ...c.detail, reps: { ...(c.detail.reps || {}) }, sreps: { ...(c.detail.sreps || {}) } };
  const bag = inp.dataset.srep != null ? detail.sreps : detail.reps, key = inp.dataset.srep ?? inp.dataset.rep;
  if (n === null) delete bag[key]; else bag[key] = n;
  c.detail = detail; patchReps(c);
  await persistReps(c);
}
async function persistReps(c) {
  clearTimeout(c._repT);
  c._repT = setTimeout(async () => {   // a few boxes typed quickly = one save
    try { const saved = await db.updateCompletion(c.id, { detail: c.detail }); if (saved?.detail) c.detail = saved.detail; toast('Saved.', 1200); }
    catch (e) { toast('Could not save: ' + e.message); }
  }, 500);
}
function patchReps(c) {
  const d = c.detail, groups = compGroups(d.steps);
  const t = document.getElementById('c-total'); if (t) t.textContent = compTotalReps(d) || '—';
  groups.forEach(g => {
    const cell = [...$app.querySelectorAll('.gtot')].find(e => (e.querySelector('[data-rep]')?.dataset.rep ?? e.querySelector('[data-gtot]')?.dataset.gtot) === g.key);
    if (cell && document.activeElement?.dataset?.rep !== g.key) cell.innerHTML = repsCell(g, d);
  });
  $app.querySelectorAll('.gtot input[data-rep]').forEach(inp => inp.addEventListener('change', () => saveReps(c, inp)));
  // show or hide the copy-down arrows
  $app.querySelectorAll('input[data-srep]').forEach(inp => {
    const i = +inp.dataset.srep, row = inp.closest('.hrow'), g = groups.find(x => x.idx.includes(i));
    const sr = d.sreps || {}, later = g.idx.filter(k => k > i && !d.steps[k].k);
    const want = sr[i] != null && later.length && later.some(k => sr[k] == null);
    const has = row.querySelector('.copydn');
    if (want && !has) row.querySelector('b').insertAdjacentHTML('beforebegin', `<button class="copydn" data-act="rep-copy" data-arg="${i}" aria-label="Copy into the rest of the sets">${icon('down', 13)}</button>`);
    if (!want && has) has.remove();
  });
}
function timeOf(ts) { const d = new Date(ts); return d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }); }
function historyHTML(uid) {
  const st = cs(uid), all = doneOf(uid);
  if (!all.length) return '<div class="empty">No workouts yet.</div>';
  let last = '';
  const rows = all.slice(0, st.n).map(c => {
    const d = parseDay(c.day), head = c.day !== last ? `<div class="tiny muted hday">${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() : ''}</div>` : '';
    last = c.day;
    return `${head}<button class="row between hrow comprow" data-act="open-comp" data-arg="${c.id}"><span class="ellipsis">${esc(c.recipe_name || 'Workout')}</span><span><b>${fmtLong(c.seconds)}</b> ${icon('chev', 14)}</span></button>`;
  }).join('');
  return rows + (all.length > st.n ? `<button class="btn block mt" data-act="hist-more" data-arg="${uid}">Show more (${all.length - st.n})</button>` : '');
}
function redrawCal(uid) {
  const c = document.getElementById('cal-' + uid); if (c) c.innerHTML = calendarHTML(uid);
  const h = document.getElementById('hist-' + uid); if (h) h.innerHTML = historyHTML(uid);
}
async function loadWeighDays(uid) {
  try {
    const ws = await db.weighinsOf(uid);
    weighDays[uid] = new Map(ws.map(w => [w.day, w.kg]));
    redrawCal(uid);
    return ws;
  } catch { return []; }
}
function renderMember() {
  const uid = S.member;
  const p = uid && profOf(uid);
  if (!p) return go('groups');
  const done = doneOf(uid), n = done.length, f = formFor(n);
  const st = personalStreak(new Set(done.map(c => c.day)), p.rest_days || [], new Date(), localDay(p.created_at));
  const mins = Math.round(done.reduce((a, c) => a + c.seconds, 0) / 60);
  $app.innerHTML = `<div class="screen">
    <div class="topbar"><button class="iconbtn" data-act="go" data-arg="groups" aria-label="Back">${icon('back', 24)}</button><h2>${esc(p.name)}</h2><div style="width:42px"></div></div>
    <div class="row" style="align-items:center">
      <div class="avatar-stage" style="width:140px;margin:0">${avatarInner(p.sex, n)}</div>
      <div class="grow"><div class="muted">${p.sex === 'f' ? 'Female' : 'Male'} · Level ${n}</div>
        <div class="badge-o mt">${icon('flame', 16)} ${st}-day streak</div>
        <div class="small muted mt">${n} workouts · ${mins} minutes</div>
        <div class="bar thin mt"><i style="width:${Math.round(f.progress * 100)}%"></i></div>
        <div class="tiny muted" style="margin-top:4px">${f.next === undefined ? 'Final form' : `Next form in ${f.toGo}`}</div></div>
    </div>
    <div class="card mt"><div class="card-h">Calendar</div><div id="cal-${uid}">${calendarHTML(uid)}</div></div>
    <div class="card mt"><div class="card-h">History</div><div id="hist-${uid}">${historyHTML(uid)}</div></div>
    <div class="card mt"><div class="card-h">Weigh-ins</div><div id="mw-body"><div class="spin"></div></div></div>
  </div>`;
  (async () => {
    const [ws, builds] = await Promise.all([loadWeighDays(uid), db.buildsOf(uid).catch(() => [])]);
    const el = document.getElementById('mw-body'); if (!el) return;
    const b = builds.find(x => x.id === p.active_build) || builds[0];
    if (!ws.length) { el.innerHTML = `<div class="empty">No weigh-ins yet.${b?.target_kg ? ` Target ${b.target_kg} kg.` : ''}</div>`; return; }
    el.innerHTML = weighChart(ws, b?.target_kg) + `<div class="row between small mt"><span>Start <b>${ws[0].kg} kg</b></span><span>Now <b>${ws[ws.length - 1].kg} kg</b></span><span>${b?.target_kg ? `Target <b>${b.target_kg} kg</b>` : ''}</span></div>
      ${b ? `<div class="tiny muted mt">Build: ${esc(b.name)}</div>` : ''}
      <details class="mt small"><summary class="muted">All weigh-ins</summary><div class="list">${[...ws].reverse().map(w => `<div class="item"><span class="grow">${w.day}</span><b>${w.kg} kg</b></div>`).join('')}</div></details>`;
  })();
}

// ---------------------------------------------------------------- groups
function renderGroups() {
  $app.innerHTML = `<div class="screen">${topbar('Groups')}
    ${S.groups.map(g => {
      const n = groupStreak(g);
      return `<div class="card mt"><div class="card-h"><span class="grow">${esc(g.name)}</span>${icon('flame', 18)} ${n}</div>
        <div class="list">${g.members.map(m => {
          const p = m.user_id === db.me() ? S.profile : S.peers.get(m.user_id);
          const cs = S.mine.filter(c => c.user_id === m.user_id);
          const st = personalStreak(new Set(cs.map(c => c.day)), p?.rest_days || [], new Date(), localDay(p?.created_at));
          const today = cs.some(c => c.day === dayKey()) ? icon('check', 18, 'orange') : (p?.rest_days || []).includes(new Date().getDay()) ? icon('moon', 16) : '<span class="tiny dim">not yet</span>';
          return `<button class="item" style="width:100%;text-align:left" data-act="member" data-arg="${m.user_id}">${miniAv(m.user_id)}<span class="grow ellipsis">${esc(p?.name || 'Member')}${m.user_id === db.me() ? ' (you)' : ''}<br><span class="small muted">Level ${cs.length} · ${st}-day streak</span></span>${today}${icon('chev', 16)}</button>`;
        }).join('')}</div>
        <div class="row mt"><div class="grow"><div class="tiny muted">Invite code</div><div class="code">${esc(g.code)}</div></div>
          <button class="btn ghost-o" data-act="g-share" data-arg="${g.id}">${icon('share', 18)} Invite</button></div>
        <button class="btn danger block mt" data-act="g-leave" data-arg="${g.id}">Leave group</button></div>`;
    }).join('') || '<div class="empty">You are not in any groups yet.</div>'}
    <div class="card mt2"><b>Start a group</b><div class="row mt"><input id="g-name" class="grow" maxlength="40" placeholder="e.g. Boys"><button class="btn primary" data-act="g-create">Create</button></div></div>
    <div class="card mt"><b>Join with a code</b><div class="row mt"><input id="g-code" class="grow" maxlength="8" placeholder="ABC123" style="text-transform:uppercase"><button class="btn" data-act="g-join">Join</button></div></div>
    <p class="small muted mt">Team streak: a day counts when every member finishes any of their workouts, or is on one of their rest days.</p>
  </div>`;
}

// ---------------------------------------------------------------- settings
let offNatural = null;
async function drawNaturalStatus() {
  const el = document.getElementById('nv-status'); if (!el) return;
  const id = voice.voiceSettings().natural;
  if (!id) { el.innerHTML = '<p class="tiny muted" style="margin:0">Pick a natural voice above for a much more human-sounding coach.</p>'; return; }
  if (!voice.naturalSupported()) { el.innerHTML = '<p class="tiny orange" style="margin:0">This browser can\'t run the natural voice, so the phone\'s voice is used.</p>'; return; }
  const st = voice.naturalState();
  if (st.id === id && st.state === 'loading') {
    const pct = Math.round(st.progress * 100);
    el.innerHTML = `<div class="bar"><i style="width:${pct}%"></i></div><p class="tiny muted" style="margin:4px 0 0">${pct < 100 ? `Downloading the voice… ${pct}%` : 'Starting the voice…'} Keep this screen open.</p>`; return;
  }
  if (st.id === id && st.state === 'ready') { el.innerHTML = `<div class="row between"><span class="small">${icon('check', 16)} Ready on this phone</span><button class="btn" data-act="st-nv-test">${icon('speaker', 16)} Hear it</button></div>`; return; }
  if (st.id === id && st.state === 'failed') { el.innerHTML = `<p class="tiny orange" style="margin:0 0 6px">Couldn't get the voice (${esc(st.error)}).</p><button class="btn block" data-act="st-nv-get">Try again</button>`; return; }
  const have = await voice.naturalDownloaded(id);
  el.innerHTML = have ? `<button class="btn block" data-act="st-nv-get">${icon('speaker', 16)} Start the voice</button>`
    : `<button class="btn primary block" data-act="st-nv-get">Download this voice (about 65 MB, once)</button>`;
}
function renderSettings() {
  const vs = voice.voiceSettings(), vlist = voice.voices();
  $app.innerHTML = `<div class="screen">${topbar('Settings')}
    <div class="card"><div class="card-h">Profile</div>
      <div class="field"><label>Name</label><input id="st-name" maxlength="40" value="${esc(S.profile.name)}"></div>
      <div class="field"><label>Sex</label><div class="seg"><button data-act="st-sex" data-arg="m" class="${S.profile.sex === 'm' ? 'on' : ''}">Male</button><button data-act="st-sex" data-arg="f" class="${S.profile.sex === 'f' ? 'on' : ''}">Female</button></div></div>
      <button class="btn block mt" data-act="st-save">Save profile</button>
      ${formFor(myDone().length).index > 0 ? `<button class="btn block mt" data-act="evolve-replay">${icon('flame', 17)} Replay my last evolution</button>` : ''}</div>
    <div class="card mt"><div class="card-h">Colour</div>
      <div class="swatches">${ACCENTS.map(([k, n, hex]) => `<button class="swatch ${accent() === k ? 'on' : ''}" data-act="st-accent" data-arg="${k}"><i style="background:${hex};color:${hex}"></i>${n}</button>`).join('')}</div>
      <p class="tiny muted" style="margin:8px 2px 0">Changes buttons, highlights, the timer ring and the calendar.</p></div>
    <div class="card mt"><div class="card-h">Workout screen</div>
      <div class="layouts">
        <button data-act="st-layout" data-arg="1" class="${playerLayout() === 1 ? 'on' : ''}">${icon('image', 22)}<b>1 · Picture</b><span>Big exercise picture</span></button>
        <button data-act="st-layout" data-arg="2" class="${playerLayout() === 2 ? 'on' : ''}">${icon('chart', 22)}<b>2 · Stats</b><span>Times, historical stats, log reps &amp; notes</span></button>
      </div></div>
    <div class="card mt"><div class="card-h">Voice & sounds</div>
      ${toggleRow('tts', 'Read commands out loud', vs.tts)}
      ${toggleRow('recorded', 'Play my recordings when there are some', vs.recorded)}
      ${toggleRow('beeps', 'Sound effects and count-in beeps', vs.beeps)}
      ${toggleRow('nextUp', 'Say “Next up …” before each step changes', vs.nextUp !== false)}
      ${toggleRow('tips', 'Read out how to do each exercise (otherwise just its name)', vs.tips === true)}
      <div class="field mt"><label>Count-in beeps at the end of each step</label><div class="seg"><button data-act="st-count" data-arg="5" class="${+vs.countIn !== 3 ? 'on' : ''}">From 5</button><button data-act="st-count" data-arg="3" class="${+vs.countIn === 3 ? 'on' : ''}">From 3</button></div></div>
      <div class="field mt"><label>Coach's voice</label><select id="st-natural"><option value="">Phone's built-in voice</option>${voice.NATURAL_VOICES.map(v => `<option value="${v.id}" ${vs.natural === v.id ? 'selected' : ''}>${esc(v.name)} (natural)</option>`).join('')}</select>
        <div id="nv-status" class="mt"></div></div>
      <div class="field mt"><label>${vs.natural ? 'Backup voice (used if the natural voice is not ready)' : "Reading voice (your phone's built-in voices)"}</label><select id="st-voice"><option value="">Automatic (most natural voice${vlist[0] ? `: ${esc(vlist[0].name)}` : ''})</option>${vlist.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === vs.voice || v.name === vs.voice ? 'selected' : ''}>${esc(v.name)} · ${esc(v.lang)}${v.localService ? '' : ' (online)'}</option>`).join('')}</select>
      <div class="tiny muted" style="margin-top:5px">${vlist.length} English voice${vlist.length === 1 ? '' : 's'} on this phone. Picking one plays a sample.</div></div>
      <div class="field"><label>Speed · <span id="st-rate-v">${(+vs.rate).toFixed(1)}×</span></label><input id="st-rate" type="range" min="0.6" max="1.6" step="0.1" value="${vs.rate}" style="padding:0"></div>
      <p class="tiny muted" style="margin:6px 2px 0">The natural voices are free, open-source voices that run on your phone. Each one downloads once (about 65 MB, best on Wi-Fi) and then works offline, in any browser.</p>
      <button class="btn block mt" data-act="st-test">${icon('speaker', 18)} Test voice</button></div>
    <div class="card mt"><div class="card-h">Install on your phone</div>
      <p class="small" style="margin:0"><b>iPhone:</b> open this page in Safari → tap the Share button → <b>Add to Home Screen</b>.<br><b>Android:</b> open in Chrome → tap ⋮ → <b>Install app</b> (or Add to Home screen).</p>
      <p class="small muted">During a workout the screen stays on. If you lock the phone or switch apps, the timer catches up when you come back, but the voice pauses.</p></div>
    <div class="card mt"><div class="card-h">Account</div>
      <p class="small" style="margin:0">Your account lives in this app on this phone. Deleting the app or clearing Safari's website data signs you out for good, so keep it installed.</p>
      ${db.MODE === 'local' ? '<p class="small orange">Test mode: data is stored only on this device.</p><button class="btn danger block mt" data-act="st-reset">Reset test data</button>' : ''}</div>
    <p class="tiny dim" style="text-align:center;margin-top:18px">Titanium Body · exercise photos from free-exercise-db (public domain)</p>
  </div>`;
  document.getElementById('st-rate').addEventListener('input', e => { document.getElementById('st-rate-v').textContent = (+e.target.value).toFixed(1) + '×'; saveVoice({ rate: +e.target.value }); });
  drawNaturalStatus();
  offNatural?.(); offNatural = voice.onNaturalChange(() => drawNaturalStatus());
  document.getElementById('st-natural').addEventListener('change', async e => {
    const id = e.target.value; saveVoice({ natural: id });
    if (id && await voice.naturalDownloaded(id)) voice.loadNatural(id, VERSION).catch(() => { });
    renderSettings();
  });
  document.getElementById('st-voice').addEventListener('change', e => { saveVoice({ voice: e.target.value }); voice.unlockAudio(); setTimeout(() => voice.speak('Pull-ups. Next up, dips.'), 150); });
}
function toggleRow(key, label, on) { return `<button class="item" style="width:100%" data-act="st-toggle" data-arg="${key}"><span class="grow" style="text-align:left">${label}</span><span class="chip ${on ? 'on' : ''}">${on ? 'On' : 'Off'}</span></button>`; }
let voiceTimer = null;
function saveVoice(patch) {
  voice.setVoiceSettings(patch);
  clearTimeout(voiceTimer);
  voiceTimer = setTimeout(() => saveProfile({ settings: { ...(S.profile.settings || {}), voice: voice.voiceSettings() } }).catch(() => { }), 500);
}

// ================================================================ player
let P = null, run = null;
const VERSION = '32';   // keep in step with the ?v= numbers
async function startWorkout(r = todaysRecipe()) {
  if (!r) { toast('Pick or create a workout first.'); return go('workout'); }
  const steps = expandRecipe(r);
  if (!steps.length) { toast('This workout has no exercises yet.'); S.draft = clone(r); return go('workout'); }
  voice.unlockAudio();
  const b = activeBuild();
  run = { recipe: r, build: b, steps, total: steps.reduce((a, s) => a + +s.secs, 0), before: myDone().length, live: { sreps: {}, note: '' } };
  const el = document.createElement('div'); el.className = 'player'; el.id = 'player';
  document.body.appendChild(el);
  el.addEventListener('click', handleClick);
  P = new Player(steps, { onUpdate: drawPlayer, onFinish: finishWorkout, nameOf: stepName, speechOf: s => s.cmd_start || defaultSpeech(s) });
  const vs = voice.voiceSettings();
  if (vs.tts && vs.natural && voice.naturalSupported()) {
    // natural voice: make the first lines before the countdown, the rest in the background while you train
    el.innerHTML = `<div class="inner" style="justify-content:center;text-align:center"><div class="countdown" style="font-size:40px">${icon('speaker', 54)}</div><p class="muted">Getting your coach's voice ready…</p><button class="btn mt" data-act="p-novoice">Start without it</button></div>`;
    const p = P, all = p.lines();
    const ready = voice.loadNatural(vs.natural, VERSION).then(() => voice.prepareLines(all.slice(0, 8)));
    await Promise.race([ready.catch(() => { }), new Promise(r => setTimeout(r, 15000)), new Promise(r => { voiceSkip = r; })]);
    voiceSkip = null;
    if (P !== p) return;   // closed meanwhile
    voice.prepareLines(all);
  }
  P.start();
}
let voiceSkip = null;
let lastKey = '', flip = 0, flipT = 0;
function drawPlayer(p) {
  const el = document.getElementById('player'); if (!el) return;
  if (p.phase === 'countdown') {
    const n = p.count > 0 ? p.count : 'GO';
    if (lastKey !== 'c' + n) { lastKey = 'c' + n; el.innerHTML = `<div class="inner"><div class="row between"><span class="muted">${esc(run.recipe.name)}</span><button class="btn" data-act="p-skip">Skip</button></div><div class="countdown">${n}</div><p class="muted" style="text-align:center">${esc(stepName(p.steps[0]))} first</p></div>`; }
    return;
  }
  if (p.phase === 'done') return;
  const s = p.step, key = `s${p.i}:${p.paused}`;
  if (playerLayout() === 2) return drawPlayer2(p, s, key);
  const imgs = s.t === 'ex' ? exImgs(s.ex) : [];
  if (key !== lastKey) {
    lastKey = key; flip = 0; flipT = performance.now();
    const exIdx = p.steps.slice(0, p.i + 1).filter(x => x.t === 'ex').length, exTotal = p.steps.filter(x => x.t === 'ex').length;
    const nx = p.next;
    el.innerHTML = `<div class="inner">
      <div class="row between"><div><b>${esc(run.recipe.name)}</b><div class="small muted">Step ${p.i + 1} of ${p.steps.length}${s.rounds > 1 ? ` · Round ${s.round} of ${s.rounds}` : ''}${s.label ? ' · ' + esc(s.label) : ''}</div></div>
        <button class="btn" data-act="p-quit">${icon('x', 18)} Quit</button></div>
      <div class="pic mt ${s.t === 'rest' ? 'rest' : ''}"><div class="img" style="position:relative">${imgs.length ? `<img id="p-img" src="${esc(imgs[0])}" alt="">` : s.t === 'rest' ? `<div style="text-align:center">${icon('rest', 70)}<div class="head" style="font-size:20px;margin-top:6px">Breathe</div></div>` : icon('dumbbell', 80)}
        ${p.paused ? '<div class="paused-veil">PAUSED</div>' : ''}</div>
        <div class="lbl">${esc(s.t === 'rest' ? 'Rest' : stepName(s))}</div></div>
      <div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="#2a2e34" stroke-width="7"/><circle cx="50" cy="50" r="44" fill="none" stroke="#8d939b" stroke-width="1" /><circle id="p-arc" cx="50" cy="50" r="44" fill="none" style="stroke:${s.t === 'rest' ? '#c3c8ce' : 'var(--orange)'}" stroke-width="7" stroke-linecap="round" stroke-dasharray="276.5" stroke-dashoffset="0"/></svg>
        <div class="t"><b id="p-time">${fmt(p.remaining())}</b><span>REMAINING</span></div></div>
      ${s.cmd_start && s.t === 'ex' ? `<p class="small muted" style="text-align:center;margin:0 0 8px">${icon('speaker', 14)} ${esc(s.cmd_start)}</p>` : ''}
      <div class="upnext">${icon('rest', 20)}<span class="grow ellipsis">${nx ? `Up next: ${esc(nx.t === 'rest' ? 'Rest' : stepName(nx))} · ${fmt(nx.secs)}` : 'Last one. Finish strong!'}</span><span class="small">${exIdx}/${exTotal}</span></div>
      <div class="controls"><button class="knob" data-act="p-back" aria-label="Back">${icon('prev', 22)}</button>
        <button class="big" data-act="p-pause" aria-label="${p.paused ? 'Resume' : 'Pause'}">${icon(p.paused ? 'play' : 'pause', 34)}</button>
        <button class="knob" data-act="p-skip" aria-label="Skip">${icon('next', 22)}</button></div>
      ${p.skippedExercise ? '<p class="small orange" style="text-align:center">You skipped an exercise, so this workout won\'t count towards your streak.</p>' : ''}
    </div>`;
  }
  const t = document.getElementById('p-time'); if (t) t.textContent = fmt(Math.ceil(p.remaining()));
  const a = document.getElementById('p-arc'); if (a) a.setAttribute('stroke-dashoffset', String(276.5 * (1 - p.remaining() / s.secs)));
  if (imgs.length > 1 && !p.paused && performance.now() - flipT > 1100) {
    flipT = performance.now(); flip ^= 1; const im = document.getElementById('p-img'); if (im) im.src = imgs[flip];
  }
}
async function finishWorkout(p) {
  const el = document.getElementById('player');
  const counted = !p.skippedExercise;
  let saved = null, err = null;
  if (counted) {
    try {
      saved = await db.addCompletion({ build_id: run.build?.id || null, build_name: run.build?.name || '', recipe_id: run.recipe.id || null,
        recipe_name: run.recipe.name, day: dayKey(), seconds: run.total, detail: runDetail(p) });
      S.mine.push(saved);
      if (S.profile.settings?.pick) await saveProfile({ settings: { ...S.profile.settings, pick: null } });
    } catch (e) { err = e.message; }
  }
  const after = myDone().length, fBefore = formFor(run.before).index, fAfter = formFor(after).index;
  lastKey = '';
  if (counted && !err && fAfter > fBefore) setTimeout(() => playEvolution(S.profile.sex, fBefore, fAfter), 700);
  el.innerHTML = `<div class="inner finish">
    <div class="brand">TITANIUM BODY<span class="dot">.</span></div>
    <div class="big mt2">${counted && !err ? 'DONE!' : 'FINISHED'}</div>
    <p class="muted">${esc(run.recipe.name)} · ${fmt(run.total)}</p>
    ${fAfter > fBefore ? `<div class="card mt"><b class="orange">New form unlocked!</b><div class="small muted">Your buttons are now ${SKINS[fAfter]}.</div><div class="avatar-stage" style="max-width:220px">${avatarInner(S.profile.sex, after)}</div></div>` : ''}
    ${counted && !err ? `<div class="badge-o mt2">${icon('flame', 18)} ${myStreak()}-day streak</div><p class="muted">Level ${after}${formFor(after).toGo ? ` · next form in ${formFor(after).toGo}` : ''}</p>`
      : err ? `<p class="orange">Couldn't save this workout (${esc(err)}). Check your connection and tap Save again.</p><button class="btn primary" data-act="p-retry">Save again</button>`
      : '<p class="orange">An exercise was skipped, so today doesn\'t count. Run it again to keep your streak.</p>'}
    ${saved ? `<button class="btn block mt2" data-act="p-detail" data-arg="${saved.id}">${icon('chart', 18)} See details &amp; log reps</button>` : ''}
    <button class="btn primary block mt" data-act="p-close">Back to home</button></div>`;
}
function playerLayout() { return +(S.profile?.settings?.layout) === 2 ? 2 : 1; }
const stepKeyOf = st => st.ex || stepName(st);
const sameEx = (st, x) => x.t === 'ex' && (st.ex ? x.ex === st.ex : x.n === stepName(st));
const shortDay = d => new Date(d + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
/** Which set of its exercise step i is (1-based), and how many sets of it the workout has. */
function setOf(steps, i) {
  const st = steps[i], all = steps.map((x, k) => (x.t !== 'rest' && stepKeyOf(x) === stepKeyOf(st) ? k : -1)).filter(k => k >= 0);
  return { set: all.indexOf(i) + 1, of: all.length };
}
/** Historical stats for step i: the last 3 finished runs of THIS workout that had this exercise.
 *  Set k is matched to the k-th time the exercise appears in that run, so warm-ups in other workouts never mix in. */
function historyFor(steps, i, recipeId = run?.recipe?.id) {
  const st = steps[i]; if (!st || st.t === 'rest' || !recipeId) return { rows: [], note: null };
  const { set } = setOf(steps, i);
  const past = S.mine.filter(c => c.recipe_id === recipeId && c.detail?.steps && c.id !== S.currentRunId)
    .sort((a, b) => (b.finished_at || b.day || '').localeCompare(a.finished_at || a.day || ''));
  const rows = []; let note = null;
  for (const c of past) {
    const d = c.detail, idx = d.steps.map((x, k) => (sameEx(st, x) ? k : -1)).filter(k => k >= 0);
    if (!idx.length) continue;
    const k = idx[set - 1], sr = d.sreps || {};
    const g = compGroups(d.steps).find(x => x.idx.includes(idx[0]));
    rows.push({ day: c.day, set: k != null && sr[k] != null ? +sr[k] : null, total: g ? groupReps(g, d).n : null });
    if (note == null && d.note) note = { day: c.day, text: d.note };
    if (rows.length === 3) break;
  }
  return { rows, note };
}
/** Last finished run of this workout, lined up with today's exercises: one row per exercise step. */
function lastRunRows(steps, recipeId = run?.recipe?.id) {
  const last = S.mine.filter(c => c.recipe_id === recipeId && c.detail?.steps)
    .sort((a, b) => (b.finished_at || b.day || '').localeCompare(a.finished_at || a.day || ''))[0];
  if (!last) return { last: null, rows: [] };
  const d = last.detail, sr = d.sreps || {}, rows = []; let n = 0;
  steps.forEach((st, i) => {
    if (st.t === 'rest') return; n++;
    const { set, of } = setOf(steps, i);
    const idx = d.steps.map((x, k) => (sameEx(st, x) ? k : -1)).filter(k => k >= 0), k = idx[set - 1];
    rows.push({ i, n, name: stepName(st), set, of, last: k != null && sr[k] != null ? +sr[k] : null });
  });
  return { last, rows };
}
const rowLabel = r => `${r.n} · ${esc(r.name)}${r.of > 1 ? ` <span class="dim">set ${r.set}</span>` : ''}`;
function rollCard(steps, from, label) {
  const { last, rows } = lastRunRows(steps);
  if (!last) return `<div class="histcard"><span class="hlabel">Last time</span><p class="small muted" style="margin:4px 0 0">First time doing this workout. Nothing to compare yet.</p></div>`;
  return `<div class="histcard roll"><div class="row between"><span class="hlabel">Last time · ${shortDay(last.day)}</span><span class="tiny muted">${esc(label || 'reps')}</span></div>
    <div class="roller" id="roller">${rows.map(r => `<div class="rrow ${r.i === from ? 'now' : ''}" data-ri="${r.i}"><span class="ellipsis">${rowLabel(r)}</span><b>${r.last ?? '—'}</b></div>`).join('')}</div>
    <button class="zoombtn" data-act="p-full" aria-label="Show the whole workout">${icon('expand', 16)}</button></div>`;
}
function histCard(steps, i, label) {
  const st = steps[i]; if (!st) return '';
  const { set, of } = setOf(steps, i), h = historyFor(steps, i), multi = of > 1;
  const body = !h.rows.length ? '<p class="small muted" style="margin:4px 0 0">First time doing this one in this workout.</p>'
    : `<table class="hist"><tr><th></th>${multi ? `<th>Set ${set}</th>` : ''}<th>Total</th></tr>${h.rows.map(r => `<tr><td>${shortDay(r.day)}</td>${multi ? `<td>${r.set ?? ''}</td>` : ''}<td>${r.total ?? ''}</td></tr>`).join('')}</table>`;
  return `<div class="histcard"><div class="row between"><span class="hlabel">Historical stats</span><span class="tiny muted">${esc(label)}</span></div>${body}
    ${h.note ? `<p class="small muted" style="margin:6px 0 0">${icon('edit', 13)} ${shortDay(h.note.day)}: ${esc(h.note.text)}</p>` : ''}</div>`;
}
/** Layout 2: no picture; big name and set, workout times, historical stats, live reps + notes. */
function drawPlayer2(p, s, key) {
  const el = document.getElementById('player');
  const steps = p.steps, isRest = s.t === 'rest';
  // during a rest, look ahead to the next exercise; reps box is for the set just done
  let ahead = p.i; if (isRest) { ahead = steps.findIndex((x, k) => k > p.i && x.t !== 'rest'); }
  let logIdx = p.i; if (isRest) { logIdx = -1; for (let k = p.i - 1; k >= 0; k--) if (steps[k].t !== 'rest') { logIdx = k; break; } }
  if (key !== lastKey) {
    lastKey = key;
    const fo = document.activeElement?.id === 'p2-reps' ? document.activeElement : null, foI = fo?.dataset.i;
    const head = isRest ? `<div class="p2sub">Rest</div><div class="p2name">Breathe</div>`
      : (() => { const so = setOf(steps, p.i), exIdx = steps.slice(0, p.i + 1).filter(x => x.t !== 'rest').length, exTotal = steps.filter(x => x.t !== 'rest').length;
          return `<div class="p2sub">${so.of > 1 ? `Set ${so.set} of ${so.of}` : `Exercise ${exIdx} of ${exTotal}`}</div><div class="p2name">${esc(stepName(s))}</div>`; })();
    const nx = p.next;
    const logSt = steps[logIdx], logSo = logIdx >= 0 ? setOf(steps, logIdx) : null;
    el.innerHTML = `<div class="inner p2">
      <div class="row between"><span class="small muted ellipsis">${esc(run.recipe.name)} · Step ${p.i + 1} of ${steps.length}</span>
        <button class="btn" data-act="p-quit">${icon('x', 18)} Quit</button></div>
      <div class="p2head">${head}${p.paused ? '<div class="small orange">PAUSED</div>' : ''}</div>
      <div class="p2times"><div><b id="p2-so">0:00</b><span>time so far</span></div><div><b id="p2-left">0:00</b><span>time left</span></div></div>
      ${ahead >= 0 ? rollCard(steps, ahead, isRest ? `Up next: ${stepName(steps[ahead])}` : 'reps') : ''}
      <div class="ring sm"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="#2a2e34" stroke-width="7"/><circle id="p-arc" cx="50" cy="50" r="44" fill="none" style="stroke:${isRest ? '#c3c8ce' : 'var(--orange)'}" stroke-width="7" stroke-linecap="round" stroke-dasharray="276.5" stroke-dashoffset="0"/></svg>
        <div class="t"><b id="p-time">${fmt(p.remaining())}</b><span>REMAINING</span></div></div>
      ${logSt ? `<div class="p2log"><label for="p2-reps" class="p2loglbl">${isRest ? `Reps · ${esc(stepName(logSt))}${logSo.of > 1 ? ` set ${logSo.set}` : ''}` : 'Reps this set'}</label>
        <input id="p2-reps" class="reps" type="number" inputmode="numeric" min="0" max="9999" placeholder="—" value="${run.live.sreps[logIdx] ?? ''}" data-i="${logIdx}">
        <button class="btn sm" data-act="p-note">${icon('edit', 15)} ${run.live.note ? 'Edit note' : 'Note'}</button></div>` : ''}
      <div class="upnext">${icon('rest', 20)}<span class="grow ellipsis">${nx ? `Up next: ${esc(nx.t === 'rest' ? 'Rest' : stepName(nx))} · ${fmt(nx.secs)}` : 'Last one. Finish strong!'}</span></div>
      <div class="controls"><button class="knob" data-act="p-back" aria-label="Back">${icon('prev', 22)}</button>
        <button class="big" data-act="p-pause" aria-label="${p.paused ? 'Resume' : 'Pause'}">${icon(p.paused ? 'play' : 'pause', 34)}</button>
        <button class="knob" data-act="p-skip" aria-label="Skip">${icon('next', 22)}</button></div>
      ${p.skippedExercise ? '<p class="small orange" style="text-align:center">You skipped an exercise, so this workout won\'t count towards your streak.</p>' : ''}
    </div>`;
    const inp = document.getElementById('p2-reps');
    if (inp) inp.addEventListener('input', () => { const n = repNum(inp.value); if (n == null) delete run.live.sreps[inp.dataset.i]; else run.live.sreps[inp.dataset.i] = n; });
    const rl = document.getElementById('roller'), cur = rl?.querySelector('.rrow.now');
    if (cur) rl.scrollTop = cur.offsetTop;   // the roller starts at the exercise you're on
    if (inp && foI != null && inp.dataset.i === foI) { inp.focus({ preventScroll: true }); const v = inp.value; inp.value = ''; inp.value = v; }   // still the same set (exercise -> its rest): keep typing, cursor at the end
  }
  const before = steps.slice(0, p.i).reduce((a, x) => a + +x.secs, 0);
  const so = Math.max(0, Math.min(run.total, before + (+s.secs - p.remaining())));
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('p-time', fmt(Math.ceil(p.remaining()))); set('p2-so', fmt(Math.floor(so))); set('p2-left', fmt(Math.ceil(run.total - so)));
  const a = document.getElementById('p-arc'); if (a) a.setAttribute('stroke-dashoffset', String(276.5 * (1 - p.remaining() / s.secs)));
}
/** What gets saved with a finished workout: every exercise and rest as it was done, plus timings. */
function runDetail(p) {
  const skipped = p?.skipped || new Set();
  const steps = run.steps.map((st, i) => {
    const o = { t: st.t === 'rest' ? 'rest' : 'ex', n: st.t === 'rest' ? 'Rest' : stepName(st), s: +st.secs || 0 };
    if (st.ex) o.ex = st.ex;
    if (st.rounds > 1) o.r = st.round;
    if (skipped.has(i)) o.k = 1;
    return o;
  });
  const wall = p?.startedWall ? Math.round((Date.now() - p.startedWall) / 1000) : run.total;
  return { v: 1, started_at: p?.startedWall ? new Date(p.startedWall).toISOString() : null, elapsed: wall,
    paused: Math.round((p?.pausedMs || 0) / 1000), rounds: run.steps[0]?.rounds || 1, steps, reps: {},
    sreps: { ...(run.live?.sreps || {}) }, ...(run.live?.note?.trim() ? { note: run.live.note.trim() } : {}) };
}
function closePlayer() { P?.stop(); P = null; run = null; lastKey = ''; document.getElementById('player')?.remove(); render(); }

// ================================================================ actions
const A = {
  noop() { },
  go(arg) { closeSheet(); go(arg); },
  'go-close'(arg) { closeSheet(); go(arg); },
  'sheet-close'() { closeSheet(); },
  'onb-sex'(arg) { const n = document.getElementById('onb-name')?.value; onb.sex = arg; renderOnboarding(); document.getElementById('onb-name').value = n || ''; },
  'onb-starter'(arg) { const n = document.getElementById('onb-name')?.value; onb.starter = arg; renderOnboarding(); document.getElementById('onb-name').value = n || ''; },
  async forge(_, btn) {
    const name = document.getElementById('onb-name').value.trim();
    if (!name) { toast('Enter your name first.'); return document.getElementById('onb-name').focus(); }
    btn.disabled = true; btn.textContent = 'Forging…';
    try {
      await db.signUp(name, onb.sex);
      await loadMine();
      if (onb.starter) {
        const b = await importStarterBuild(onb.starter);
        await saveProfile({ active_build: b.id, rest_days: b.rest_days });
      }
      await handlePendingJoin(true);
      S.route = 'home'; render();
      toast(`Welcome, ${name}. Press START when you're ready.`);
    } catch (e) { btn.disabled = false; btn.textContent = 'Forge my body'; toast('Something went wrong: ' + e.message, 5000); }
  },
  'pick-build'() { pickBuildSheet(); },
  'pick-recipe'() { pickRecipeSheet(); },
  async 'set-build'(id) {
    const b = S.builds.find(x => x.id === id);
    await saveProfile({ active_build: id, rest_days: b.rest_days || [] }); closeSheet(); render();
  },
  async 'set-recipe'(id) {
    await saveProfile({ settings: { ...(S.profile.settings || {}), pick: { day: dayKey(), build: activeBuild()?.id, recipe: id } } });
    closeSheet(); render();
  },
  'build-new'() { buildSheet(null); },
  'build-edit'(id) { buildSheet(S.builds.find(b => b.id === id)); },
  'build-templates'() {
    sheet(`<h3 class="mb">Starter builds</h3><div class="col">${S.starter.builds.map(b => `<button class="onb-card" data-act="tpl-add" data-arg="${b.key}"><span class="ico">${icon(b.icon, 24)}</span><span><b>${esc(b.name)}</b><br><span class="small muted">${esc(b.desc)}</span></span></button>`).join('')}</div>`);
  },
  async 'tpl-add'(key, btn) {
    btn.disabled = true;
    const b = await importStarterBuild(key);
    await saveProfile({ active_build: b.id, rest_days: b.rest_days });
    closeSheet(); render(); toast(`${b.name} added.`);
  },
  'b-icon'(arg) { readBuildForm(); bdraft.icon = arg; drawBuildSheet(); },
  'b-day'(arg) { readBuildForm(); const n = +arg; bdraft.rest_days = bdraft.rest_days.includes(n) ? bdraft.rest_days.filter(x => x !== n) : [...bdraft.rest_days, n]; drawBuildSheet(); },
  'b-up'(i) { readBuildForm(); i = +i; if (i > 0) { const a = bdraft.recipe_ids; [a[i - 1], a[i]] = [a[i], a[i - 1]]; } drawBuildSheet(); },
  'b-down'(i) { readBuildForm(); i = +i; const a = bdraft.recipe_ids; if (i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]]; drawBuildSheet(); },
  'b-rm'(i) {
    readBuildForm(); const [gone] = bdraft.recipe_ids.splice(+i, 1);
    for (const n in bdraft.day_plan) if (bdraft.day_plan[n] === gone) delete bdraft.day_plan[n];
    drawBuildSheet();
  },
  'b-plan'(m) {
    readBuildForm(); bdraft.plan = m;
    if (m === 'days' && !Object.keys(bdraft.day_plan).length) {   // start from the current rest days, filling workouts in order
      let i = 0; for (const n of [1, 2, 3, 4, 5, 6, 0]) if (!bdraft.rest_days.includes(n)) bdraft.day_plan[n] = bdraft.recipe_ids[i++ % bdraft.recipe_ids.length];
    }
    drawBuildSheet();
  },
  async 'b-save'(_, btn) {
    readBuildForm();
    if (!bdraft.name) return toast('Give your build a name.');
    if (bdraft.recipe_ids.length < 2) bdraft.plan = 'order';
    if (bdraft.plan === 'days') {
      for (const n in bdraft.day_plan) if (!bdraft.recipe_ids.includes(bdraft.day_plan[n])) delete bdraft.day_plan[n];
      if (!Object.keys(bdraft.day_plan).length) return toast('Put a workout on at least one day.');
      bdraft.rest_days = restDaysOfPlan(bdraft.day_plan);
    }
    btn.disabled = true;
    try {
      const saved = await db.saveBuild(bdraft);
      const i = S.builds.findIndex(b => b.id === saved.id);
      if (i >= 0) S.builds[i] = saved; else S.builds.push(saved);
      if (!S.profile.active_build || S.profile.active_build === saved.id || i < 0) await saveProfile({ active_build: saved.id, rest_days: saved.rest_days });
      closeSheet(); render(); toast('Build saved.');
    } catch (e) { btn.disabled = false; toast('Could not save: ' + e.message); }
  },
  async 'b-del'() {
    if (!(await confirmBox(`Delete the build "${bdraft.name}"? Your workouts and history stay.`, 'Delete', true))) return;
    await db.deleteBuild(bdraft.id); S.builds = S.builds.filter(b => b.id !== bdraft.id);
    if (S.profile.active_build === bdraft.id) await saveProfile({ active_build: S.builds[0]?.id || null, rest_days: S.builds[0]?.rest_days || [] });
    closeSheet(); render();
  },
  'w-mode'(arg) { S.draft.mode = arg; S.dirty = true; renderWorkout(); },
  loop(arg) { S.draft.loops = Math.min(50, Math.max(1, (S.draft.loops || 1) + +arg)); S.dirty = true; renderWorkout(); },
  ins(pos) {
    S.insAt = +pos;
    sheet(`<h3 class="mb">Add here</h3><div class="row"><button class="btn ghost-o grow" data-act="add-ex">${icon('plus', 18)} Exercise</button><button class="btn grow" data-act="add-rest">${icon('plus', 18)} Rest</button></div>`);
  },
  'add-ex'(at) { if (at === 'end') S.insAt = null; stepSheet(-1, { t: 'ex', ex: null, name: '', secs: 45, cmd_start: '', cmd_end: '' }); libraryPicker(null, id => { sdraft.ex = id; drawStepSheet(); }); },
  'add-rest'(at) {
    if (at === 'end') S.insAt = null;
    const r = { t: 'rest', ex: null, name: 'Rest', secs: 30, cmd_start: '', cmd_end: '' };
    if (S.insAt != null) { S.draft.steps.splice(S.insAt, 0, r); joinBlockAt(S.draft.steps, S.insAt); S.insAt = null; closeSheet(); } else S.draft.steps.push(r);
    S.dirty = true; renderWorkout();
  },
  step(i) {
    if (!S.selMode) return stepSheet(+i);
    i = +i; S.sel.has(i) ? S.sel.delete(i) : S.sel.add(i); renderWorkout(i);
  },
  'step-del'(i) {
    i = +i; const a = S.draft.steps; if (!a[i]) return;
    const gone = a.splice(i, 1)[0]; tidyBlocks(a);
    S.sel = new Set([...S.sel].filter(k => k !== i).map(k => k > i ? k - 1 : k));
    if (!a.length) S.selMode = false;
    S.dirty = true; renderWorkout(Math.min(i, a.length - 1));
    toast(`Deleted ${gone.t === 'rest' ? 'rest' : stepName(gone)}.`);
  },
  'sel-toggle'() { const f = Math.min(...S.sel); S.selMode = !S.selMode; S.sel = new Set(); renderWorkout(isFinite(f) ? f : null); },
  'sel-dup'() {
    const a = S.draft.steps, idx = [...S.sel].sort((x, y) => x - y); if (!idx.length) return;
    const whole = new Set([...new Set(idx.map(i => a[i].blk).filter(Boolean))].filter(b => a.every((st, k) => st.blk !== b || S.sel.has(k))));
    const remap = {}; whole.forEach(b => { remap[b] = newBlk(); });
    const copies = idx.map(i => { const c = clone(a[i]); if (c.blk && remap[c.blk]) c.blk = remap[c.blk]; else { delete c.blk; delete c.blkN; } return c; });
    let at = idx[idx.length - 1] + 1; while (at < a.length && a[at].blk && a[at].blk === a[at - 1].blk && whole.has(a[at].blk)) at++;
    a.splice(at, 0, ...copies); tidyBlocks(a);
    S.selMode = false; S.sel = new Set(); S.dirty = true; renderWorkout(idx[0]); toast(`Duplicated ${copies.length} step${copies.length === 1 ? '' : 's'}.`);
  },
  'sel-loop'() {
    const a = S.draft.steps, idx = [...S.sel].sort((x, y) => x - y); if (!idx.length) return;
    if (idx[idx.length - 1] - idx[0] !== idx.length - 1) return toast('Pick steps that are next to each other.');
    const b = newBlk(); idx.forEach(i => { a[i].blk = b; a[i].blkN = 2; }); tidyBlocks(a);
    S.selMode = false; S.sel = new Set(); S.dirty = true; renderWorkout(idx[0]); toast('Looped ×2. Use − / + to change it.');
  },
  'blk-n'(arg) {
    const [b, d] = arg.split(':'), a = S.draft.steps, n = Math.max(2, Math.min(20, (+(a.find(x => x.blk === b)?.blkN) || 2) + +d));
    a.forEach(x => { if (x.blk === b) x.blkN = n; }); S.dirty = true; renderWorkout(a.findIndex(x => x.blk === b));
  },
  'blk-un'(b) { const f = S.draft.steps.findIndex(x => x.blk === b); S.draft.steps.forEach(x => { if (x.blk === b) { delete x.blk; delete x.blkN; } }); S.dirty = true; renderWorkout(f); },
  mv(arg) { const [i, d] = arg.split(':').map(Number), a = S.draft.steps, j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; S.dirty = true; renderWorkout(); },
  's-pick'() { libraryPicker(sdraft.ex, id => { sdraft.ex = id; drawStepSheet(); }); },
  'u-pick'() { libraryPicker(S.draft.uniform.ex, id => { S.draft.uniform.ex = id; S.dirty = true; closeSheet(); renderWorkout(); }); },
  's-secs'(n) { sdraft.secs = +n; drawStepSheet(); },
  's-save'() {
    if (sdraft.t === 'ex' && !sdraft.ex && !(sdraft.name || '').trim()) return toast('Choose an exercise or type a name.');
    if (!(+sdraft.secs > 0)) return toast('Set a timer above 0 seconds.');
    if (sidx < 0) { if (S.insAt != null) { S.draft.steps.splice(S.insAt, 0, sdraft); joinBlockAt(S.draft.steps, S.insAt); } else S.draft.steps.push(sdraft); S.insAt = null; }
    else S.draft.steps[sidx] = sdraft;
    S.dirty = true; closeSheet(); renderWorkout();
  },
  's-dup'() { S.draft.steps.splice(sidx + 1, 0, clone(sdraft)); S.dirty = true; closeSheet(); renderWorkout(); },
  's-del'() { S.draft.steps.splice(sidx, 1); S.dirty = true; closeSheet(); renderWorkout(); },
  'lib-cat'(arg) { pick.cat = arg; pick.n = 40; drawPicker(); },
  'lib-more'() { pick.n += 60; drawPicker(); },
  'lib-pick'(id) {
    const cb = pick.cb; closeSheet();
    if (cb === null) return;
    // the step sheet was replaced by the picker: reopen it, then apply
    cb(id);
  },
  async 'cx-add'(_, btn) {
    const name = document.getElementById('cx-name').value.trim(); const f = document.getElementById('cx-photo').files[0];
    if (!name) return toast('Give the exercise a name.');
    btn.disabled = true; btn.textContent = 'Adding…';
    try {
      let url = null;
      if (f) url = await db.uploadMedia(await shrinkImage(f), 'jpg');
      const row = await db.addExercise(name, url); S.custom.unshift(row);
      const cb = pick.cb; closeSheet(); cb?.('cx:' + row.id);
    } catch (e) { btn.disabled = false; btn.textContent = 'Add to library'; toast('Could not add: ' + e.message); }
  },
  rec(arg, btn) { const [sc, w] = arg.split(':'); toggleRecord(btn, sc, w); },
  'clip-play'(url) { voice.unlockAudio(); voice.preloadClip(url); new Audio(url).play().catch(() => toast('Could not play the recording.')); },
  'clip-del'(arg) { const [sc, w] = arg.split(':'); setAudio(sc, w, null); S.dirty = true; },
  'voice-sheet'() { voiceSheet(); },
  'cue-play'(arg) {
    const [sc, w] = arg.split(':');
    const obj = sc === 's' ? sdraft : sc === 'u' ? { ...S.draft.uniform, t: 'ex' } : S.draft.steps[+sc.slice(1)];
    if (obj) playCue(obj, w);
  },
  's-play'(i) { playCue(S.draft.steps[+i], 'start'); },
  'sum-edit'() { go('workout'); },
  member(uid) { S.member = uid; if (uid === db.me()) return go('stats'); S.route = 'member'; location.hash = 'member'; renderMember(); window.scrollTo(0, 0); },
  'cal-prev'(uid) { const st = cs(uid), [y, m] = st.month.split('-').map(Number), d = new Date(y, m - 2, 1, 12); st.month = dayKey(d).slice(0, 7); st.sel = null; redrawCal(uid); },
  'cal-next'(uid) { const st = cs(uid), [y, m] = st.month.split('-').map(Number), d = new Date(y, m, 1, 12); st.month = dayKey(d).slice(0, 7); st.sel = null; redrawCal(uid); },
  'cal-day'(arg) { const [uid, k] = arg.split('|'); const st = cs(uid); st.sel = st.sel === k ? null : k; redrawCal(uid); },
  'hist-more'(uid) { cs(uid).n += 30; redrawCal(uid); },
  'sum-home'() { go('home'); },
  async 'w-save'(_, btn) { if (await saveDraft(btn)) { S.route = 'summary'; location.hash = 'summary'; renderSummary(); window.scrollTo(0, 0); } },
  async 'w-save-close'(_, btn) { if (await saveDraft(btn)) closeSheet(); },
  async 'w-copy'() { await copyRecipe(S.draft.id, false); },
  async 'w-del'() {
    if (!(await confirmBox(`Delete "${S.draft.name}"? This can't be undone.`, 'Delete', true))) return;
    await db.deleteRecipe(S.draft.id);
    S.recipes = S.recipes.filter(r => r.id !== S.draft.id);
    for (const b of S.builds.filter(b => b.recipe_ids.includes(S.draft.id))) { b.recipe_ids = b.recipe_ids.filter(x => x !== S.draft.id); await db.saveBuild(b); }
    S.draft = null; S.dirty = false; renderWorkout(); toast('Workout deleted.');
  },
  async 'w-addbuild-sum'() { const b = activeBuild(); b.recipe_ids.push(S.draft.id); Object.assign(b, await db.saveBuild(b)); renderSummary(); toast(`Added to ${b.name}.`); },
  async 'w-addbuild'() { const b = activeBuild(); b.recipe_ids.push(S.draft.id); Object.assign(b, await db.saveBuild(b)); renderWorkout(); toast(`Added to ${b.name}.`); },
  async 'w-share'() {
    if (S.dirty && !(await saveDraft())) return;
    const r = recipe(S.draft.id);
    if (!r.is_public) { Object.assign(r, await db.saveRecipe({ ...r, is_public: true })); }
    const url = `${location.origin}${location.pathname}?recipe=${r.id}`;
    shareLink(`Try my "${r.name}" workout on Titanium Body`, url);
  },
  async 'br-tab'(arg) { browse.tab = arg; if (arg === 'all') { $app.querySelector('#br-list') && ($app.querySelector('#br-list').innerHTML = '<div class="spin"></div>'); await loadBrowse(); } renderBrowse(); },
  'br-open'(id) { recipePreview(S.starter.recipes.find(r => r.id === id) || browse.rows.find(r => r.id === id) || S.shared?.find(r => r.id === id)); },
  async 'br-copy'(id, btn) { btn.disabled = true; await copyRecipe(id, false); },
  async 'br-copy-build'(id, btn) { btn.disabled = true; await copyRecipe(id, true); },
  weigh() {
    const b = activeBuild(); if (!b) return toast('Create a build first.');
    sheet(`<h3 class="mb">Weigh-in · ${esc(b.name)}</h3><div class="field"><label>Weight today (kg)</label><input id="wk" type="number" inputmode="decimal" step="0.1" placeholder="e.g. 74.2"></div>
      <button class="btn primary block mt" data-act="weigh-save">Save</button>`, el => el.querySelector('#wk').focus());
  },
  async 'weigh-save'(_, btn) {
    const kg = parseFloat(document.getElementById('wk').value);
    if (!(kg >= 20 && kg <= 400)) return toast('Enter a weight in kg, like 74.2');
    btn.disabled = true;
    try { await db.addWeighin({ build_id: activeBuild().id, kg: Math.round(kg * 10) / 10, day: dayKey() }); closeSheet(); loadWeighins(); loadWeighDays(db.me()); toast('Weigh-in saved.'); }
    catch (e) { btn.disabled = false; toast('Could not save: ' + e.message); }
  },
  async 'weigh-del'(id) { if (!(await confirmBox('Delete this weigh-in?', 'Delete', true))) return; await db.deleteWeighin(id); loadWeighins(); },
  async 'g-create'(_, btn) {
    const n = document.getElementById('g-name').value.trim(); if (!n) return toast('Name your group.');
    btn.disabled = true;
    try { await db.createGroup(n); await loadMine(); renderGroups(); toast('Group created. Send the invite to your friends.'); }
    catch (e) { btn.disabled = false; toast('Could not create: ' + e.message); }
  },
  async 'g-join'(_, btn) {
    const c = document.getElementById('g-code').value.trim(); if (!c) return toast('Enter the invite code.');
    btn.disabled = true;
    try { const g = await db.joinGroup(c); await loadMine(); renderGroups(); toast(`You joined ${g.name}.`); }
    catch (e) { btn.disabled = false; toast(e.message); }
  },
  async 'g-leave'(id) {
    const g = S.groups.find(x => x.id === id);
    if (!(await confirmBox(`Leave ${g.name}?`, 'Leave', true))) return;
    await db.leaveGroup(id); await loadMine(); renderGroups();
  },
  'g-share'(id) {
    const g = S.groups.find(x => x.id === id);
    shareLink(`Join my "${g.name}" group on Titanium Body. Code: ${g.code}`, `${location.origin}${location.pathname}?join=${g.code}`);
  },
  'st-sex'(arg) { S.profile.sex = arg; renderSettings(); },
  async 'st-save'() { const n = document.getElementById('st-name').value.trim(); if (!n) return toast('Enter a name.'); await saveProfile({ name: n, sex: S.profile.sex }); toast('Profile saved.'); },
  'st-toggle'(key) { saveVoice({ [key]: !voice.voiceSettings()[key] }); renderSettings(); },
  async 'st-accent'(k) { applyAccent(k); renderSettings(); await saveProfile({ settings: { ...(S.profile.settings || {}), accent: k } }).catch(() => { }); },
  'st-count'(n) { saveVoice({ countIn: +n }); renderSettings(); },
  'st-test'() { voice.unlockAudio(); setTimeout(() => { voice.sfx('beep', true); setTimeout(() => voice.speak(voice.voiceSettings().tips === true ? 'Pull-ups. Grab the bar with your palms facing forward. Next up, dips.' : 'Pull-ups. Next up, dips.'), 380); }, 120); },
  async 'st-reset'() { if (!(await confirmBox('Delete all test data on this device?', 'Delete', true))) return; localStorage.clear(); location.reload(); },
  start() { startWorkout(); },
  'p-pause'() { P?.togglePause(); },
  'p-back'() { P?.back(); },
  async 'p-skip'() {
    if (P?.phase === 'run' && P.step.t === 'ex' && !P.skippedExercise && !(await confirmBox('Skip this exercise? Today won\'t count towards your streak.', 'Skip'))) return;
    P?.skip();
  },
  async 'p-quit'() { if (await confirmBox('Quit this workout? It won\'t count.', 'Quit', true)) closePlayer(); },
  async 'p-retry'() { await finishWorkout(P || { skippedExercise: false }); },
  'p-close'() { closePlayer(); },
  'p-novoice'() { voiceSkip?.(); },
  'st-nv-get'() { voice.unlockAudio(); voice.loadNatural(voice.voiceSettings().natural, VERSION).then(() => voice.speak("Hi, I'm your coach. Let's get to work.")).catch(() => { }); drawNaturalStatus(); },
  'p-full'() {   // whole last run next to today's, does not pause
    const steps = run.steps, { last, rows } = lastRunRows(steps); if (!last) return;
    const now = P?.step?.t === 'rest' ? steps.findIndex((x, k) => k > P.i && x.t !== 'rest') : P?.i;
    const today = run.live.sreps, tl = rows.reduce((a, r) => a + (r.last || 0), 0), tt = rows.reduce((a, r) => a + (+today[r.i] || 0), 0);
    const ov = document.createElement('div'); ov.className = 'sheet-bg'; ov.style.zIndex = '130';
    ov.innerHTML = `<div class="sheet full"><div class="row between"><b style="font-size:16px">Last time · ${shortDay(last.day)}</b><button class="btn sm" data-ev="x" aria-label="Close">${icon('x', 16)}</button></div>
      <table class="hist fulltab"><tr><th>Exercise</th><th>Last</th><th>Today</th></tr>
      ${rows.map(r => `<tr class="${r.i === now ? 'now' : ''}"><td>${rowLabel(r)}${r.i === now ? ' <span class="tiny orange">now</span>' : ''}</td><td>${r.last ?? '—'}</td><td>${today[r.i] ?? ''}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${tl}</td><td>${tt || ''}</td></tr></table>
      ${last.detail.note ? `<p class="small muted mt">${icon('edit', 13)} ${esc(last.detail.note)}</p>` : ''}</div>`;
    document.body.appendChild(ov);
    ov.querySelector('tr.now')?.scrollIntoView({ block: 'center' });
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-ev=x]')) ov.remove(); });
  },
  'p-note'() {
    const wasPaused = P && !P.paused && P.phase !== 'countdown'; if (wasPaused) P.togglePause();
    const ov = document.createElement('div'); ov.className = 'sheet-bg'; ov.style.zIndex = '130';
    ov.innerHTML = `<div class="sheet"><div class="card-h">Note for this workout</div>
      <textarea id="p2-note" rows="5" maxlength="1000" placeholder="How did it feel? Anything to remember next time…">${esc(run.live.note)}</textarea>
      <button class="btn primary block mt" data-ev="done">Done</button></div>`;
    document.body.appendChild(ov);
    const ta = ov.querySelector('textarea'); ta.focus();
    const close = () => { run.live.note = ta.value; ov.remove(); lastKey = ''; if (wasPaused) P.togglePause(); else drawPlayer(P); };
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-ev=done]')) close(); });
  },
  'st-layout'(n) { saveProfile({ settings: { ...(S.profile.settings || {}), layout: +n } }).then(renderSettings).catch(e => toast(e.message)); },
  'evolve-replay'() { const f = formFor(myDone().length).index; if (f > 0) playEvolution(S.profile.sex, f - 1, f); },
  'st-nv-test'() { voice.unlockAudio(); voice.speak('Next up, push-ups. Thirty seconds. Keep your body in one straight line.'); },
  'p-detail'(id) { closePlayer(); A['open-comp'](id); },
  'rep-copy'(i) {
    const c = S.mine.find(x => x.id === S.comp); if (!c) return;
    i = +i; const d = c.detail, sr = { ...(d.sreps || {}) }, v = sr[i];
    const g = compGroups(d.steps).find(x => x.idx.includes(i)); if (!g || v == null) return;
    let n = 0; g.idx.forEach(k => { if (k > i && !d.steps[k].k && sr[k] == null) { sr[k] = v; n++; } });
    c.detail = { ...d, sreps: sr };
    $app.querySelectorAll('input[data-srep]').forEach(inp => { const k = +inp.dataset.srep; if (sr[k] != null) inp.value = sr[k]; });
    patchReps(c); persistReps(c); toast(`Filled ${n} more set${n === 1 ? '' : 's'} with ${v}.`, 1500);
  },
  'open-comp'(id) { S.compBack = S.route === 'done' ? (S.compBack || 'stats') : (S.route || 'stats'); S.comp = id; S.route = 'done'; location.hash = 'done'; renderCompletion(); window.scrollTo(0, 0); },
  'comp-back'() { go(S.compBack || 'stats'); },
};
async function saveDraft(btn) {
  const d = S.draft;
  if (!d.name.trim()) { toast('Give the workout a name.'); return false; }
  if (d.mode !== 'uniform' && !d.steps.length) { toast('Add at least one step.'); return false; }
  if (btn) btn.disabled = true;
  try {
    const saved = await db.saveRecipe({ id: d.id, name: d.name.trim(), descr: d.descr || '', mode: d.mode, steps: d.steps, uniform: d.uniform, loops: d.loops,
      source_id: d.source_id || null, is_public: d.is_public !== false });
    const i = S.recipes.findIndex(r => r.id === saved.id);
    if (i >= 0) S.recipes[i] = saved; else S.recipes.unshift(saved);
    const isNew = !d.id;
    S.draft = clone(saved); S.dirty = false;
    const b = activeBuild();
    if (isNew && b && !b.recipe_ids.length) { b.recipe_ids.push(saved.id); Object.assign(b, await db.saveBuild(b)); }
    renderWorkout(); toast('Workout saved.');
    return true;
  } catch (e) { if (btn) btn.disabled = false; toast('Could not save: ' + e.message); return false; }
}
async function shareLink(text, url) {
  try { if (navigator.share) { await navigator.share({ title: 'Titanium Body', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Link copied. Paste it to your friends.'); }
  catch { sheet(`<h3 class="mb">Copy this link</h3><input readonly value="${esc(url)}" onfocus="this.select()"><p class="small muted">Press and hold to copy, then send it to your friends.</p>`); }
}
async function handleClick(e) {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const fn = A[t.dataset.act]; if (!fn) return;
  e.preventDefault(); e.stopPropagation();
  try { await fn(t.dataset.arg, t); } catch (err) { console.error(err); toast('Error: ' + err.message, 5000); }
}
$app.addEventListener('click', handleClick);

// ================================================================ deep links
async function handlePendingJoin(auto) {
  const code = sessionStorage.getItem('tb_join'); if (!code) return;
  sessionStorage.removeItem('tb_join');
  try {
    if (!auto && !(await confirmBox(`Join the group with code ${code}?`, 'Join'))) return;
    const g = await db.joinGroup(code); await loadMine(); toast(`You joined ${g.name}.`);
  } catch (e) { toast('Could not join: ' + e.message); }
}
async function handleSharedRecipe() {
  const id = sessionStorage.getItem('tb_recipe'); if (!id) return;
  sessionStorage.removeItem('tb_recipe');
  const r = S.starter.recipes.find(x => x.id === id) || (await db.getRecipes([id]))[0];
  if (!r) return toast('That shared workout is no longer available.');
  if (r.owner === db.me()) { S.draft = clone(r); return go('workout'); }
  S.shared = [r]; recipePreview(r);
}

// ================================================================ boot
(async function boot() {
  const qs = new URLSearchParams(location.search);
  if (qs.get('join')) sessionStorage.setItem('tb_join', qs.get('join'));
  if (qs.get('recipe')) sessionStorage.setItem('tb_recipe', qs.get('recipe'));
  if (qs.toString()) history.replaceState(null, '', location.pathname + location.hash);
  $app.innerHTML = '<div class="screen"><div class="brand mt2">TITANIUM BODY<span class="dot">.</span></div><div class="spin"></div></div>';
  try {
    await Promise.all([loadStatic(), db.init()]);
    if (db.me()) await loadMine();
    S.route = (location.hash || '#home').slice(1);
    render();
    if (db.me() && S.profile) { await handlePendingJoin(false); await handleSharedRecipe(); if (S.route === 'home') render(); }
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="screen"><div class="brand mt2">TITANIUM BODY</div><div class="card mt2">Couldn't load: ${esc(e.message)}<br><button class="btn mt" onclick="location.reload()">Try again</button></div></div>`;
  }
  window.addEventListener('hashchange', () => { const r = location.hash.slice(1) || 'home'; if (r !== S.route) { const keep = (r === 'workout' && S.route === 'summary'); S.route = r; if (!keep) { S.draft = null; S.dirty = false; } closeSheet(); render(); } });
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { if (S.route === 'prefs') renderSettings(); };
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
})();

window.__tb = { S, db, A, playEvolution, historyFor, setOf, get run() { return run; }, get P() { return P; } };
