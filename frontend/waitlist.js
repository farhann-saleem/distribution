// Waitlist flow for /join/: Google sign-in → five questions → place in line + referral link.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Public values: safe in the browser. Row-level security protects the data.
const SUPABASE_URL = 'https://dheczpwxzlyajxkgnqnf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_PK2zPh8uIWsEoEH4WzcJSg_bv_RrM3_';
const GOOGLE_CLIENT_ID = '179520695091-jhubie27kbqoh0gvkqmjd88753fugie8.apps.googleusercontent.com';
const STORE = 'vaeryx-wl';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const root = document.querySelector('[data-wl]');
const steps = [...root.querySelectorAll('[data-step]')];
const form = root.querySelector('form');
const stepLabel = document.querySelector('[data-steplabel]');
const googleBtn = root.querySelector('[data-google]');
const gisSlot = root.querySelector('[data-gis]');
const gisError = root.querySelector('[data-gerror]');
let gisReady = false;
let signedIn = false;

// ---------- saved channel / referral / path ----------
function read() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
function write(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch {} }
function remember() {
  const saved = read();
  delete saved.returning; // flag from an older version
  const q = new URLSearchParams(location.search);
  const src = q.get('src'), ref = q.get('ref'), path = q.get('path');
  if (src && /^[\w-]{1,40}$/.test(src)) saved.src = src;
  if (ref && /^[a-z0-9]{1,20}$/.test(ref)) saved.ref = ref;
  if (path === 'language' || path === 'work') saved.path = path;
  write(saved);
}

// ---------- UI helpers ----------
const LABELS = { signin: 'Step 1 of 3 · Sign in', form: 'Step 2 of 3 · About you', done: 'Step 3 of 3 · Done' };
function show(name) {
  for (const s of steps) s.hidden = s.dataset.step !== name;
  if (stepLabel) stepLabel.textContent = LABELS[name];
  document.body.dataset.stage = name;
}
function formError(msg) {
  const el = root.querySelector('[data-error]');
  el.textContent = msg || '';
  el.hidden = !msg;
}
function busy(btn, on, label) {
  btn.disabled = on;
  if (label) btn.querySelector('span').textContent = label;
}
// ---------- one question at a time ----------
const questions = [...form.querySelectorAll('[data-q]')];
let qIndex = 0;
function order() {
  const list = ['goal', 'language', 'moment', 'place', 'why', 'phone'];
  return form.goal.value === 'language' ? list : list.filter(q => q !== 'language');
}
function goTo(i) {
  const ids = order();
  qIndex = Math.max(0, Math.min(i, ids.length - 1));
  const id = ids[qIndex];
  for (const q of questions) q.hidden = q.dataset.q !== id;
  const pad = n => String(n).padStart(2, '0');
  form.querySelector('[data-qcount]').textContent = `${pad(qIndex + 1)} / ${pad(ids.length)}`;
  form.querySelector('[data-bar]').style.width = `${((qIndex + 1) / ids.length) * 100}%`;
  formError('');
  const current = form.querySelector(`[data-q="${id}"]`);
  const focusEl = current.querySelector('input:checked, input:not([type=radio]):not([hidden]), textarea');
  if (focusEl && qIndex > 0) focusEl.focus({ preventScroll: true });
}
function valid(id) {
  if (id === 'goal') return !!form.goal.value;
  if (id === 'language') {
    const v = form.language.value;
    return !!v && (v !== 'other' || form.language_other.value.trim().length > 0);
  }
  if (id === 'moment') return !!form.scary_moment.value;
  if (id === 'place') return form.country.value.trim().length >= 2;
  if (id === 'phone') {
    const v = form.whatsapp.value.trim();
    return !v || /^\+?[0-9 ()-]{7,20}$/.test(v);
  }
  return true;
}
function syncButtons() {
  const id = order()[qIndex];
  const current = form.querySelector(`[data-q="${id}"]`);
  const next = current.querySelector('[data-next]');
  if (next) next.disabled = !valid(id);
  const skip = form.querySelector('[data-skip]');
  skip.textContent = form.motivation.value.trim() ? 'Continue' : 'Skip';
  form.language_other.hidden = form.language.value !== 'other';
}
function next() {
  const id = order()[qIndex];
  if (!valid(id)) return;
  goTo(qIndex + 1);
  syncButtons();
}

// ---------- screens ----------
async function showDone() {
  const { data, error } = await supabase.rpc('my_status');
  const s = Array.isArray(data) ? data[0] : data;
  if (!error && s) {
    const link = `${location.origin}/?ref=${s.referral_code}`;
    root.querySelector('[data-pos]').textContent = `#${s.queue_position}`;
    root.querySelector('[data-link]').value = link;
    const n = s.referral_count;
    root.querySelector('[data-refs]').textContent = n === 0
      ? 'No friends have joined with your link yet.'
      : `${n} ${n === 1 ? 'friend has' : 'friends have'} joined with your link.`;
    const msg = `I just joined Vaeryx, an AI that calls you for 10 minutes a day to practise speaking. Join with my link: ${link}`;
    root.querySelector('[data-wa]').href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
    root.querySelector('[data-li]').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`;
  }
  show('done');
}

async function route(session) {
  signedIn = !!session;
  if (!session) { show('signin'); return; }
  const meta = session.user.user_metadata || {};
  const first = (meta.full_name || meta.name || '').split(' ')[0];
  root.querySelector('[data-hi]').textContent = first ? `Hi ${first}.` : 'Hi.';
  root.querySelector('[data-email]').textContent = session.user.email || '';
  root.querySelector('[data-done-email]').textContent = session.user.email ? `Signed in as ${session.user.email}` : '';
  const { data: row } = await supabase.from('waitlist').select('id').eq('id', session.user.id).maybeSingle();
  if (row) { await showDone(); return; }
  const saved = read();
  if (saved.path && !form.goal.value) form.goal.value = saved.path;
  root.querySelector('[data-hi]').textContent = first ? `Hi ${first}.` : 'Hi.';
  show('form');
  goTo(0);
  syncButtons();
}

// ---------- Google sign-in (on this page, so Google names vaeryx.com) ----------
async function makeNonce() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  const hashed = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  return [nonce, hashed];
}

function renderGis() {
  const light = document.documentElement.dataset.theme === 'light';
  gisSlot.replaceChildren();
  google.accounts.id.renderButton(gisSlot, {
    type: 'standard', theme: light ? 'outline' : 'filled_black', size: 'large',
    text: 'continue_with', shape: 'rectangular', logo_alignment: 'center',
    width: Math.min(400, Math.max(240, Math.round(gisSlot.clientWidth || 400)))
  });
}

function useFallback() {
  gisReady = false;
  gisSlot.hidden = true;
  googleBtn.hidden = false;
}

async function setupGis() {
  if (!window.google?.accounts?.id) { useFallback(); return; }
  const [nonce, hashed] = await makeNonce();
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: hashed,
    context: 'signup',
    ux_mode: 'popup',
    auto_select: false,
    itp_support: true,
    use_fedcm_for_prompt: true,
    callback: async res => {
      gisError.hidden = true;
      const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: res.credential, nonce });
      if (error) {
        gisError.textContent = 'Google sign-in did not finish. Please try again.';
        gisError.hidden = false;
        setupGis();
        return;
      }
      await route(data.session);
    }
  });
  gisSlot.hidden = false;
  googleBtn.hidden = true;
  renderGis();
  gisReady = true;
  if (!signedIn) google.accounts.id.prompt(); // open Google's sign-in right away
  // If Google refuses to draw its button (origin not allowed, blocked), use the fallback.
  setTimeout(() => { if (!gisSlot.querySelector('iframe')?.offsetHeight) useFallback(); }, 3500);
}

// Fallback: full-page redirect through Supabase.
async function redirectSignIn() {
  busy(googleBtn, true, 'Opening Google…');
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + '/join/' }
  });
  if (error) { busy(googleBtn, false, 'Continue with Google'); alert('Google sign-in did not start. Please try again.'); }
}

// ---------- wire up ----------
remember();
googleBtn.addEventListener('click', redirectSignIn);

for (const b of root.querySelectorAll('[data-signout]')) b.addEventListener('click', async () => {
  await supabase.auth.signOut();
  show('signin');
  signedIn = false;
  if (gisReady) { google.accounts.id.disableAutoSelect(); setupGis(); }
});

// Picking a card or chip moves on by itself ("Other" waits for typing).
form.addEventListener('change', e => {
  syncButtons();
  const auto = { goal: true, scary_moment: true, language: e.target.value !== 'other' };
  if (e.target.type === 'radio' && auto[e.target.name]) setTimeout(next, 260);
  if (e.target.name === 'language' && e.target.value === 'other') form.language_other.focus({ preventScroll: true });
});
form.addEventListener('input', syncButtons);
form.addEventListener('click', e => {
  if (e.target.closest('[data-next]')) next();
  if (e.target.closest('[data-back]')) { goTo(qIndex - 1); syncButtons(); }
});
form.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return;
  if (order()[qIndex] === 'phone') return; // Enter submits on the last question
  e.preventDefault();
  next();
});

const count = root.querySelector('[data-count]');
form.motivation.addEventListener('input', () => { count.textContent = `${form.motivation.value.length}/500`; });

form.addEventListener('submit', async e => {
  e.preventDefault();
  formError('');
  if (!valid('phone')) { formError('That number looks off. Try something like +92 300 1234567, or leave it empty.'); return; }
  const btn = form.querySelector('button[type=submit]');
  busy(btn, true, 'Joining…');
  const s = read();
  const goal = form.goal.value;
  const lang = form.language.value === 'other' ? form.language_other.value.trim() : form.language.value;
  const { error } = await supabase.from('waitlist').insert({
    goal,
    language: goal === 'language' ? lang : null,
    scary_moment: form.scary_moment.value,
    country: form.country.value.trim(),
    city: form.city.value.trim() || null,
    motivation: form.motivation.value.trim() || null,
    whatsapp: form.whatsapp.value.trim() || null,
    src: s.src || null,
    ref: s.ref || null
  });
  if (error && error.code !== '23505') {
    busy(btn, false, 'Join the waitlist');
    formError(error.code === '23514'
      ? 'Please check your answers. The WhatsApp number should look like +92 300 1234567.'
      : 'Something went wrong. Please try again in a moment.');
    return;
  }
  await showDone();
});

const copyBtn = root.querySelector('[data-copy]');
copyBtn.addEventListener('click', async () => {
  const input = root.querySelector('[data-link]');
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
  copyBtn.textContent = 'Copied';
  setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1600);
});

new MutationObserver(() => { if (gisReady) renderGis(); })
  .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

const { data } = await supabase.auth.getSession();
await route(data.session);
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(() => route(session), 0);
});

const gisScript = document.createElement('script');
gisScript.src = 'https://accounts.google.com/gsi/client';
gisScript.async = true;
gisScript.onload = setupGis;
gisScript.onerror = useFallback;
document.head.append(gisScript);
