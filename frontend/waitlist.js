import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Public values: safe in the browser. Row-level security protects the data.
const SUPABASE_URL = 'https://dheczpwxzlyajxkgnqnf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_PK2zPh8uIWsEoEH4WzcJSg_bv_RrM3_';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const root = document.querySelector('[data-wl]');
const steps = root ? [...root.querySelectorAll('[data-step]')] : [];
const form = root?.querySelector('form');
const STORE = 'vaeryx-wl';

// Keep the channel (?src=), referral (?ref=) and chosen path across the Google redirect.
function remember() {
  const saved = read();
  const q = new URLSearchParams(location.search);
  const src = q.get('src');
  const ref = q.get('ref');
  const path = (location.hash.match(/path=(language|work)/) || [])[1];
  if (src && /^[\w-]{1,40}$/.test(src)) saved.src = src;
  if (ref && /^[a-z0-9]{1,20}$/.test(ref)) saved.ref = ref;
  if (path) saved.path = path;
  write(saved);
  return saved;
}
function read() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
function write(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch {} }

function show(name) {
  for (const s of steps) s.hidden = s.dataset.step !== name;
}
function error(msg) {
  const el = root.querySelector('[data-error]');
  el.textContent = msg || '';
  el.hidden = !msg;
}
function busy(btn, on, label) {
  btn.disabled = on;
  if (label) btn.querySelector('span').textContent = label;
}

async function showDone() {
  const { data, error: e } = await supabase.rpc('my_status');
  const s = Array.isArray(data) ? data[0] : data;
  if (e || !s) { show('done'); return; }
  const link = `${location.origin}/?ref=${s.referral_code}`;
  root.querySelector('[data-pos]').textContent = `#${s.queue_position}`;
  root.querySelector('[data-link]').value = link;
  const n = s.referral_count;
  root.querySelector('[data-refs]').textContent =
    n === 0 ? 'No friends have joined with your link yet.'
            : `${n} ${n === 1 ? 'friend has' : 'friends have'} joined with your link.`;
  const msg = `I just joined Vaeryx, an AI that calls you for 10 minutes a day to practise speaking. Join with my link: ${link}`;
  root.querySelector('[data-wa]').href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  root.querySelector('[data-li]').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`;
  show('done');
}

function fillUser(user) {
  const meta = user.user_metadata || {};
  const first = (meta.full_name || meta.name || '').split(' ')[0];
  root.querySelector('[data-hi]').textContent = first ? `Hi ${first}.` : 'Hi.';
  root.querySelector('[data-email]').textContent = user.email || '';
}

function syncGoal() {
  const goal = form.goal.value;
  const lang = root.querySelector('[data-lang]');
  lang.hidden = goal !== 'language';
  form.language.required = goal === 'language';
}

async function route(session) {
  if (!session) { show('signin'); return; }
  fillUser(session.user);
  const { data: row } = await supabase.from('waitlist').select('id').eq('id', session.user.id).maybeSingle();
  if (row) { await showDone(); return; }
  const saved = read();
  if (saved.path && !form.goal.value) form.goal.value = saved.path;
  syncGoal();
  show('form');
}

async function init() {
  if (!root) return;
  const saved = remember();
  const returning = saved.returning;
  if (returning) { delete saved.returning; write(saved); }

  const googleBtn = root.querySelector('[data-google]');
  async function signIn() {
    busy(googleBtn, true, 'Opening Google…');
    write({ ...read(), returning: true });
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname }
    });
    if (err) { busy(googleBtn, false, 'Continue with Google'); alert('Google sign-in did not start. Please try again.'); }
  }
  googleBtn.addEventListener('click', signIn);

  // Every "Join" button on the page: signed out → straight to Google; signed in → scroll to the form.
  document.addEventListener('click', async e => {
    const link = e.target.closest('a[href^="#waitlist"]');
    if (!link) return;
    e.preventDefault();
    const path = (link.getAttribute('href').match(/path=(language|work)/) || [])[1];
    if (path) {
      write({ ...read(), path });
      if (form && !form.hidden) { form.goal.value = path; syncGoal(); }
    }
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      document.getElementById('waitlist')?.scrollIntoView({ behavior: 'smooth' });
    } else {
      signIn();
    }
  });

  root.querySelector('[data-signout]').addEventListener('click', async () => {
    await supabase.auth.signOut();
    show('signin');
  });

  form.addEventListener('change', e => { if (e.target.name === 'goal') syncGoal(); });

  const motivation = form.motivation;
  const count = root.querySelector('[data-count]');
  motivation.addEventListener('input', () => { count.textContent = `${motivation.value.length}/500`; });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    error('');
    if (!form.reportValidity()) return;
    const btn = form.querySelector('button[type=submit]');
    busy(btn, true, 'Joining…');
    const s = read();
    const goal = form.goal.value;
    const row = {
      goal,
      language: goal === 'language' ? form.language.value : null,
      scary_moment: form.scary_moment.value,
      country: form.country.value,
      city: form.city.value.trim() || null,
      motivation: form.motivation.value.trim() || null,
      whatsapp: form.whatsapp.value.trim(),
      src: s.src || null,
      ref: s.ref || null
    };
    const { error: err } = await supabase.from('waitlist').insert(row);
    if (err && err.code !== '23505') {
      busy(btn, false, 'Join the waitlist');
      error(err.code === '23514'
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

  const { data } = await supabase.auth.getSession();
  await route(data.session);
  if (returning) document.getElementById('waitlist')?.scrollIntoView();

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(() => route(session), 0);
  });
}

init();
