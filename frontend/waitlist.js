// Google sign-in reserves a place. Answers are optional and saved separately.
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
const gisError = root.querySelector('[data-gerror]');
let memberId, generation = 0;
let profileComplete = false;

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
const LABELS = { signin:'Join the waitlist', saving:'Signing in', retry:'Check your spot', form:'You’re on the waitlist', done:'Your invitation' };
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
  const request = ++generation;
  root.querySelector('[data-sharing]').hidden = true;
  root.querySelector('[data-reload]').hidden = true;
  root.querySelector('[data-resume]').hidden = profileComplete;
  show('done');
  const { data, error } = await supabase.rpc('my_status').abortSignal(AbortSignal.timeout(15000));
  if (request !== generation) return;
  const s = Array.isArray(data) ? data[0] : data;
  if (!error && s?.referral_code && s.queue_position != null) {
    root.querySelector('[data-sharing]').hidden = false;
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
  } else root.querySelector('[data-reload]').hidden = false;
}

async function route(session, fresh = false) {
  const request = ++generation;
  memberId = session?.user.id;
  profileComplete = false;
  form.reset();
  count.textContent = '0';
  busy(form.querySelector('[type=submit]'), false, 'Save profile');
  if (!session) { show('signin'); return; }
  show('saving');
  const meta = session.user.user_metadata || {};
  const first = (meta.full_name || meta.name || '').split(' ')[0];
  root.querySelector('[data-hi]').textContent = first ? `Hi ${first}.` : 'Hi.';
  root.querySelector('[data-email]').textContent = session.user.email || '';
  root.querySelector('[data-done-email]').textContent = session.user.email ? `Signed in as ${session.user.email}` : '';
  const saved = read();
  const device = matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop';
  const {data, error} = await supabase.rpc('join_waitlist', {
    p_src: saved.src || null, p_ref: saved.ref || null, p_device: fresh ? device : null
  }).abortSignal(AbortSignal.timeout(15000));
  if (generation !== request) return;
  if (error || typeof data !== 'boolean') { show('retry'); return; }
  // A later account on this browser must not inherit this member's invite.
  write({});
  profileComplete = data;
  if (profileComplete) return showDone();
  if (saved.path && !form.goal.value) form.goal.value = saved.path;
  root.querySelector('[data-hi]').textContent = first ? `Hi ${first}.` : 'Hi.';
  show('form');
  goTo(0);
  syncButtons();
}

// ---------- Google sign-in ----------
// Straight to Google's own page with vaeryx.com as the return address, so Google
// says "continue to vaeryx.com". No embedded Google frame (often blocked on phones),
// no detour through the Supabase domain. Google sends back a signed ID token, and
// Supabase verifies it (signature, audience, nonce) before creating the session.
const OIDC_KEY = 'vaeryx-oidc';

async function makeNonce() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  const hashed = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  return [nonce, hashed];
}

async function googleSignIn() {
  busy(googleBtn, true, 'Opening Google…');
  const [nonce, hashed] = await makeNonce();
  const state = crypto.randomUUID();
  sessionStorage.setItem(OIDC_KEY, JSON.stringify({ nonce, state }));
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: location.origin + '/join/',
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: hashed,
    state,
    prompt: 'select_account'
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params);
}

// Back from Google: the ID token arrives in the URL fragment.
async function finishGoogleSignIn() {
  if (!location.hash.includes('id_token=') && !location.hash.includes('error=')) return;
  const back = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(OIDC_KEY)) || {}; } catch {}
  sessionStorage.removeItem(OIDC_KEY);
  const fail = msg => { gisError.textContent = msg; gisError.hidden = false; };
  if (back.get('error')) return fail(back.get('error') === 'access_denied'
    ? 'Sign-in was cancelled. Try again when you are ready.'
    : 'Google sign-in did not finish. Please try again.');
  if (!saved.state || back.get('state') !== saved.state) return fail('That sign-in link expired. Please try again.');
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: back.get('id_token'), nonce: saved.nonce });
  if (error) return fail('Google sign-in did not finish. Please try again.');
  return true;
}

// ---------- in-app browsers ----------
// LinkedIn, Instagram, Facebook, TikTok… open links in their own built-in browser,
// and Google refuses to sign anyone in there (403 disallowed_useragent). Instead of
// letting people hit that error, ask them to open the page in Chrome / Safari.
function inAppBrowser() {
  const ua = navigator.userAgent || '';
  const apps = [
    ['LinkedIn', /LinkedInApp/i], ['Instagram', /Instagram/i], ['Facebook', /FBAN|FBAV|FB_IAB|FB4A|FBIOS/i],
    ['Messenger', /Messenger/i], ['TikTok', /musical_ly|BytedanceWebview|TikTok/i], ['Snapchat', /Snapchat/i],
    ['Threads', /Barcelona/i], ['LINE', /\bLine\//i]
  ];
  for (const [name, re] of apps) if (re.test(ua)) return name;
  if (/Android/i.test(ua) && /; wv\)/.test(ua)) return 'this app';               // Android WebView
  if (/iPhone|iPad|iPod/i.test(ua) && !/Safari\//.test(ua) && !navigator.standalone) return 'this app'; // iOS WebView
  return null;
}

function setupInApp(app) {
  const box = root.querySelector('[data-inapp]');
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua), android = /Android/i.test(ua);
  // Chrome / Safari don't share this app's storage, so carry channel + referral in the link.
  const saved = read(), q = new URLSearchParams();
  for (const k of ['src', 'ref', 'path']) if (saved[k]) q.set(k, saved[k]);
  const url = location.origin + '/join/' + (q.size ? '?' + q : '');
  const open = box.querySelector('[data-inapp-open]');
  const hint = box.querySelector('[data-inapp-hint]');
  box.querySelector('[data-inapp-name]').textContent = app === 'this app' ? 'this app' : `the ${app} app`;
  if (android) {
    open.href = `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`;
    open.querySelector('span').textContent = 'Open in Chrome';
    hint.textContent = 'If nothing happens, tap ⋮ at the top and choose “Open in browser”, or copy the link below.';
  } else if (ios) {
    open.href = 'x-safari-' + url; // iOS 17+ opens Safari directly
    open.querySelector('span').textContent = 'Open in Safari';
    hint.textContent = 'If nothing happens, tap ••• or the compass icon and choose “Open in Safari”, or copy the link below.';
  } else {
    open.hidden = true;
    hint.textContent = 'Copy the link below and open it in Chrome or Safari.';
  }
  const input = box.querySelector('[data-inapp-link]');
  input.value = url;
  const copy = box.querySelector('[data-inapp-copy]');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(url); } catch { input.select(); document.execCommand('copy'); }
    copy.textContent = 'Copied';
    setTimeout(() => { copy.textContent = 'Copy'; }, 1600);
  });
  box.querySelector('[data-inapp-anyway]').addEventListener('click', () => toggleInApp(false));
  toggleInApp(true);
}
function toggleInApp(on) {
  root.querySelector('[data-inapp]').hidden = !on;
  root.querySelector('[data-gsub]').hidden = on;
  googleBtn.hidden = on;
}

// ---------- wire up ----------
remember();
const inApp = inAppBrowser();
if (inApp) setupInApp(inApp);
googleBtn.addEventListener('click', googleSignIn);
root.querySelector('[data-later]').onclick = () => {
  if (!form.querySelector('[type=submit]').disabled) showDone();
};
root.querySelector('[data-reload]').onclick = showDone;
root.querySelector('[data-resume]').onclick = () => { generation++; show('form'); };
root.querySelector('[data-retry]').onclick = async () => {
  const {data} = await supabase.auth.getSession();
  await route(data.session, freshSignIn);
};

for (const b of root.querySelectorAll('[data-signout]')) b.addEventListener('click', async () => {
  await supabase.auth.signOut();
  show('signin');
  memberId = null;
  generation++;
  busy(googleBtn, false, 'Continue with Google');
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
  const request = generation;
  busy(btn, true, 'Saving…');
  const goal = form.goal.value;
  const lang = form.language.value === 'other' ? form.language_other.value.trim() : form.language.value;
  const { error } = await supabase.rpc('complete_waitlist_profile', {
    p_goal: goal,
    p_language: goal === 'language' ? lang : null,
    p_moment: form.scary_moment.value,
    p_country: form.country.value.trim(),
    p_city: form.city.value.trim() || null,
    p_motivation: form.motivation.value.trim() || null,
    p_whatsapp: form.whatsapp.value.trim() || null
  }).abortSignal(AbortSignal.timeout(15000));
  if (request !== generation) return;
  if (error) {
    busy(btn, false, 'Save profile');
    formError(error.code === '23514'
      ? 'Please check your answers. The WhatsApp number should look like +92 300 1234567.'
      : 'Your spot is saved, but your answers weren’t. Please retry.');
    return;
  }
  profileComplete = true;
  await showDone();
});

const copyBtn = root.querySelector('[data-copy]');
copyBtn.addEventListener('click', async () => {
  const input = root.querySelector('[data-link]');
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
  copyBtn.textContent = 'Copied';
  setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1600);
});

const freshSignIn = await finishGoogleSignIn();
const { data } = await supabase.auth.getSession();
await route(data.session, freshSignIn);
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && session.user.id !== memberId))
    setTimeout(() => route(session), 0);
});
// Back/forward cache: never leave the button stuck on "Opening Google…".
addEventListener('pageshow', () => busy(googleBtn, false, 'Continue with Google'));
