// Data layer. Uses Supabase when config.js has keys; otherwise a local (this-device-only) store for testing.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js?v=17';

export const MODE = SUPABASE_URL ? 'remote' : 'local';
let sb = null;
let uid = null;

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const now = () => new Date().toISOString();

// ---------------------------------------------------------------- local store
const LKEY = 'tb_local_db_v1';
function lload() {
  try { return JSON.parse(localStorage.getItem(LKEY)) || null; } catch { return null; }
}
let L = lload() || { profiles: [], recipes: [], builds: [], completions: [], weighins: [], groups: [], members: [], exercises: [], media: {} };
function lsave() { try { localStorage.setItem(LKEY, JSON.stringify(L)); } catch (e) { console.warn('local save failed', e); } }

function check(res) {
  if (res.error) throw new Error(res.error.message || String(res.error));
  return res.data;
}

// ---------------------------------------------------------------- auth
export async function init() {
  if (MODE === 'local') {
    uid = localStorage.getItem('tb_local_uid');
    return uid;
  }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  uid = data.session?.user?.id || null;
  return uid;
}
export const me = () => uid;

export async function signUp(name, sex) {
  if (MODE === 'local') {
    uid = uuid(); localStorage.setItem('tb_local_uid', uid);
  } else if (!uid) {
    // reuse an existing session on this site (e.g. Party Quest shares the same sign-in); otherwise create one
    const { data, error } = await sb.auth.signInAnonymously();
    if (error) throw new Error(error.message);
    uid = data.user.id;
  }
  await saveProfile({ id: uid, name, sex, rest_days: [], settings: {} });
  return uid;
}

export async function signOut() {
  if (MODE === 'local') { localStorage.removeItem('tb_local_uid'); uid = null; return; }
  await sb.auth.signOut(); uid = null;
}

// ---------------------------------------------------------------- profiles
export async function getProfile(id = uid) {
  if (MODE === 'local') return L.profiles.find(p => p.id === id) || null;
  return check(await sb.from('tb_profiles').select('*').eq('id', id).maybeSingle());
}
export async function getProfiles(ids) {
  if (!ids.length) return [];
  if (MODE === 'local') return L.profiles.filter(p => ids.includes(p.id));
  return check(await sb.from('tb_profiles').select('*').in('id', ids));
}
export async function saveProfile(p) {
  if (MODE === 'local') {
    const i = L.profiles.findIndex(x => x.id === p.id);
    const row = { created_at: now(), ...(i >= 0 ? L.profiles[i] : {}), ...p };
    if (i >= 0) L.profiles[i] = row; else L.profiles.push(row);
    lsave(); return row;
  }
  return check(await sb.from('tb_profiles').upsert(p).select().single());
}

// ---------------------------------------------------------------- recipes
const RCOLS = 'id,owner,name,descr,mode,steps,uniform,loops,source_id,is_public,created_at,updated_at';
export async function myRecipes() {
  if (MODE === 'local') return L.recipes.filter(r => r.owner === uid);
  return check(await sb.from('tb_recipes').select(RCOLS).eq('owner', uid).order('updated_at', { ascending: false }));
}
export async function getRecipes(ids) {
  if (!ids.length) return [];
  if (MODE === 'local') return L.recipes.filter(r => ids.includes(r.id));
  return check(await sb.from('tb_recipes').select(RCOLS).in('id', ids));
}
export async function publicRecipes(q = '') {
  if (MODE === 'local') {
    return L.recipes.filter(r => r.is_public && r.owner !== uid && r.name.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  }
  let qq = sb.from('tb_recipes').select(RCOLS).eq('is_public', true).neq('owner', uid).order('updated_at', { ascending: false }).limit(60);
  if (q) qq = qq.ilike('name', `%${q}%`);
  return check(await qq);
}
export async function saveRecipe(r) {
  const row = { ...r, owner: uid, updated_at: now() };
  if (!row.id) row.id = uuid();
  if (MODE === 'local') {
    const i = L.recipes.findIndex(x => x.id === row.id);
    if (i >= 0) L.recipes[i] = { ...L.recipes[i], ...row }; else L.recipes.push({ created_at: now(), is_public: true, ...row });
    lsave(); return L.recipes.find(x => x.id === row.id);
  }
  return check(await sb.from('tb_recipes').upsert(row).select(RCOLS).single());
}
export async function deleteRecipe(id) {
  if (MODE === 'local') { L.recipes = L.recipes.filter(r => !(r.id === id && r.owner === uid)); lsave(); return; }
  check(await sb.from('tb_recipes').delete().eq('id', id));
}

// ---------------------------------------------------------------- builds
export async function myBuilds() {
  if (MODE === 'local') return L.builds.filter(b => b.owner === uid);
  return check(await sb.from('tb_builds').select('*').eq('owner', uid).order('created_at'));
}
export async function saveBuild(b) {
  const row = { ...b, owner: uid };
  if (!row.id) row.id = uuid();
  if (MODE === 'local') {
    const i = L.builds.findIndex(x => x.id === row.id);
    if (i >= 0) L.builds[i] = { ...L.builds[i], ...row }; else L.builds.push({ created_at: now(), ...row });
    lsave(); return L.builds.find(x => x.id === row.id);
  }
  return check(await sb.from('tb_builds').upsert(row).select().single());
}
export async function deleteBuild(id) {
  if (MODE === 'local') { L.builds = L.builds.filter(b => b.id !== id); lsave(); return; }
  check(await sb.from('tb_builds').delete().eq('id', id));
}

// ---------------------------------------------------------------- completions
export async function addCompletion(c) {
  const row = { id: uuid(), user_id: uid, finished_at: now(), ...c };
  if (MODE === 'local') { L.completions.push(row); lsave(); return row; }
  return check(await sb.from('tb_completions').insert(row).select().single());
}
export async function updateCompletion(id, patch) {
  if (MODE === 'local') { const c = L.completions.find(x => x.id === id); Object.assign(c, patch); lsave(); return c; }
  return check(await sb.from('tb_completions').update(patch).eq('id', id).select().single());
}
export async function completions(userIds, sinceKey = '2000-01-01') {
  if (!userIds.length) return [];
  if (MODE === 'local') return L.completions.filter(c => userIds.includes(c.user_id) && c.day >= sinceKey);
  const out = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await sb.from('tb_completions').select('*').in('user_id', userIds).gte('day', sinceKey)
      .order('day', { ascending: false }).range(from, from + 999));
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

// ---------------------------------------------------------------- weigh-ins
export async function weighins(buildId) {
  if (MODE === 'local') return L.weighins.filter(w => w.user_id === uid && w.build_id === buildId).sort((a, b) => a.day < b.day ? -1 : 1);
  return check(await sb.from('tb_weighins').select('*').eq('user_id', uid).eq('build_id', buildId).order('day').order('created_at'));
}
export async function weighinsOf(userId) {
  if (MODE === 'local') return L.weighins.filter(w => w.user_id === userId).sort((a, b) => a.day < b.day ? -1 : 1);
  return check(await sb.from('tb_weighins').select('*').eq('user_id', userId).order('day').order('created_at'));
}
export async function buildsOf(userId) {
  if (MODE === 'local') return L.builds.filter(b => b.owner === userId);
  return check(await sb.from('tb_builds').select('id,owner,name,icon,rest_days,target_kg,created_at').eq('owner', userId).order('created_at'));
}
export async function addWeighin(w) {
  const row = { id: uuid(), user_id: uid, created_at: now(), ...w };
  if (MODE === 'local') { L.weighins.push(row); lsave(); return row; }
  return check(await sb.from('tb_weighins').insert(row).select().single());
}
export async function deleteWeighin(id) {
  if (MODE === 'local') { L.weighins = L.weighins.filter(w => w.id !== id); lsave(); return; }
  check(await sb.from('tb_weighins').delete().eq('id', id));
}

// ---------------------------------------------------------------- groups
export async function myGroups() {
  if (MODE === 'local') {
    const gids = L.members.filter(m => m.user_id === uid).map(m => m.group_id);
    return L.groups.filter(g => gids.includes(g.id)).map(g => ({ ...g, members: L.members.filter(m => m.group_id === g.id) }));
  }
  const groups = check(await sb.from('tb_groups').select('*').order('created_at'));
  if (!groups.length) return [];
  const members = check(await sb.from('tb_group_members').select('*').in('group_id', groups.map(g => g.id)));
  return groups.map(g => ({ ...g, members: members.filter(m => m.group_id === g.id) }));
}
export async function createGroup(name) {
  if (MODE === 'local') {
    const g = { id: uuid(), name, code: Math.random().toString(36).slice(2, 8).toUpperCase(), created_by: uid, created_at: now() };
    L.groups.push(g); L.members.push({ group_id: g.id, user_id: uid, joined_at: now() }); lsave(); return g;
  }
  return check(await sb.rpc('tb_create_group', { p_name: name }));
}
export async function joinGroup(code) {
  if (MODE === 'local') {
    const g = L.groups.find(x => x.code === code.trim().toUpperCase());
    if (!g) throw new Error('No group with that code');
    if (!L.members.some(m => m.group_id === g.id && m.user_id === uid)) L.members.push({ group_id: g.id, user_id: uid, joined_at: now() });
    lsave(); return g;
  }
  return check(await sb.rpc('tb_join_group', { p_code: code }));
}
export async function leaveGroup(gid) {
  if (MODE === 'local') { L.members = L.members.filter(m => !(m.group_id === gid && m.user_id === uid)); lsave(); return; }
  check(await sb.from('tb_group_members').delete().eq('group_id', gid).eq('user_id', uid));
}

// ---------------------------------------------------------------- custom exercises + media
export async function customExercises() {
  if (MODE === 'local') return L.exercises;
  return check(await sb.from('tb_exercises').select('*').order('created_at', { ascending: false }).limit(500));
}
export async function addExercise(name, image_url) {
  const row = { id: uuid(), owner: uid, name, image_url, created_at: now() };
  if (MODE === 'local') { L.exercises.push(row); lsave(); return row; }
  return check(await sb.from('tb_exercises').insert(row).select().single());
}
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
export async function uploadMedia(blob, ext) {
  if (MODE === 'local') return await blobToDataUrl(blob);
  const path = `${uid}/${uuid()}.${ext}`;
  check(await sb.storage.from('tb-media').upload(path, blob, { contentType: blob.type || undefined, upsert: false }));
  return sb.storage.from('tb-media').getPublicUrl(path).data.publicUrl;
}

// test helper for the local store
export function _local() { return { L, save: lsave, setUid: v => { uid = v; localStorage.setItem('tb_local_uid', v); } }; }
