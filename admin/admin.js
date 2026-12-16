const SUPABASE_URL = 'https://dheczpwxzlyajxkgnqnf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_PK2zPh8uIWsEoEH4WzcJSg_bv_RrM3_';   // publishable key
const GOOGLE_CLIENT_ID = '179520695091-jhubie27kbqoh0gvkqmjd88753fugie8.apps.googleusercontent.com';
const TIMEZONE = 'Asia/Karachi';   // show every time in PKT

const $ = id => document.getElementById(id);
const node = (tag, value, className) => {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  if (className) el.className = className;
  return el;
};
const stamp = new Intl.DateTimeFormat('en-GB', {timeZone: TIMEZONE, dateStyle:'medium', timeStyle:'short'});
const day = new Intl.DateTimeFormat('sv-SE', {timeZone: TIMEZONE});
const dateKey = value => value ? day.format(new Date(value)) : '';
const dateText = value => value ? stamp.format(new Date(value)) : '';
const reviewDate = new Intl.DateTimeFormat('en-GB',{timeZone:TIMEZONE,dateStyle:'medium'});
let reviewing = false;
const displayDate = value => reviewing ? reviewDate.format(new Date(value)) : dateText(value);
const percent = (n,d) => (d ? +(100*n/d).toFixed(1) : 0) + '%';
const joined = p => p.joined_at != null;
const complete = p => joined(p) && !!p.goal;
const enrollment = p => !joined(p) ? 'No waitlist entry' : complete(p) ? 'Joined · Profile complete' : 'Joined · Profile incomplete';
const source = p => p.src ?? p.first_src ?? 'direct';
const goals = {language:'Learn a language', work:'Explain my work/code'};
const moments = {job_interview:'Job interview', gsoc_mentor_call:'GSoC mentor call',
  explaining_code:'Explaining my code', daily_standup:'Daily stand-up',
  talking_to_strangers:'Talking to strangers', other:'Other'};
const label = (dict, key) => Object.hasOwn(dict,key) ? dict[key] : key;
let supabase, people = [], filtered = [], currentUser, generation = 0, busy = false;
let sortKey = 'last_signin', direction = -1;
const expanded = new Set();

const OIDC_KEY = 'vaeryx-admin-oidc';

async function makeNonce() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  const hashed = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  return [nonce, hashed];
}

async function googleSignIn() {
  const [nonce, hashed] = await makeNonce();
  const state = crypto.randomUUID();
  sessionStorage.setItem(OIDC_KEY, JSON.stringify({ nonce, state }));
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: location.origin + '/',          // https://admin.vaeryx.com/  or  http://localhost:4391/
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: hashed,
    state,
    prompt: 'select_account'
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params);
}


async function finishGoogleSignIn(back) {
  if (!back) return;
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(OIDC_KEY));
    sessionStorage.removeItem(OIDC_KEY);
  } catch {}
  if (back.has('error')) return 'Sign-in was cancelled.';
  if (!saved?.state || !saved.nonce || back.get('state') !== saved.state || !back.get('id_token'))
    return 'That sign-in link expired. Try again.';
  const {error} = await supabase.auth.signInWithIdToken({
    provider:'google', token:back.get('id_token'), nonce:saved.nonce
  });
  if (error) return 'Google sign-in did not finish. Try again.';
}

// Invalidate pending responses as well as removing the visible data.
function clearPrivate() {
  generation++;
  reviewing = false;
  $('review-login').hidden = true;
  $('review-login').reset();
  busy = false;
  currentUser = null;
  people = [];
  filtered = [];
  expanded.clear();
  $('dashboard').hidden = true;
  for (const id of ['metrics','chart','counts','breakdowns','account','updated','rows','total','identity','empty','avatar','name','leaders','recent'])
    $(id).replaceChildren();
  $('channel').length = 1;
  $('filters').reset();
  sortKey = 'last_signin';
  direction = -1;
}
function screen(title, hint, actions, email = '', error = '') {
  clearPrivate();
  $('gate').hidden = false;
  $('title').textContent = title;
  $('hint').textContent = hint;
  $('identity').textContent = email;
  $('error').textContent = error;
  $('actions').replaceChildren();
  actions.forEach(([text, run], i) => {
    const button = node('button', text, i ? '' : 'primary');
    button.onclick = async () => {
      button.disabled = true;
      try { await run(); }
      catch { $('error').textContent = 'Could not continue. Check your connection and browser storage, then retry.'; }
      finally { button.disabled = false; }
    };
    $('actions').append(button);
  });
}
function signedOut(message = '') {
  screen('Vaeryx admin', 'Use Google for team access.', [['Continue with Google', googleSignIn]], '', message);
  $('review-login').hidden = false;
}
$('review-login').onsubmit = async event => {
  event.preventDefault();
  const submit = event.target.querySelector('button');
  const password = $('review-password');
  const google = $('actions').firstElementChild;
  if (submit.disabled || google.disabled) return;
  google.disabled = submit.disabled = true;
  submit.textContent = 'Signing in…';
  $('error').textContent = '';
  try {
    const {error} = await supabase.auth.signInWithPassword({
      email:$('review-email').value.trim(), password:password.value
    });
    if (error) {
      $('error').textContent = error.status === 429 ? 'Too many attempts. Please wait before retrying.'
        : error.status >= 500 || !error.status ? 'Sign-in unavailable. Please retry.'
        : 'Check your reviewer email and password.';
      password.focus();
      return;
    }
    await checkSession();
  } catch {
    $('error').textContent = 'Could not sign in. Check your connection and retry.';
  } finally {
    password.value = '';
    google.disabled = submit.disabled = false;
    submit.textContent = 'View dashboard';
  }
};
async function signOut() {
  screen('Signing out…','',[]);
  try {
    const {error} = await supabase.auth.signOut({scope:'local'});
    if (error) throw error;
    signedOut();
  } catch {
    screen('Sign-out failed','Your session may still be active. Reconnect and try again.',[['Retry sign out', signOut]]);
  }
}
async function checkSession() {
  screen('Vaeryx admin','Checking your session…',[]);
  const attempt = generation;
  try {
    const {data, error} = await supabase.auth.getSession();
    if (generation !== attempt) return;
    if (error) throw error;
    if (!data.session) return signedOut();
    currentUser = data.session.user;
    reviewing = currentUser.app_metadata?.provider === 'email';
    $('hint').textContent = 'Checking admin access…';
    await refresh();
  } catch {
    if (attempt === generation) screen('Session unavailable','Check your connection and retry.',[['Retry',checkSession],['Sign out',signOut]]);
  }
}
async function refresh() {
  if (!currentUser || busy) return;
  const attempt = generation;
  busy = $('refresh').disabled = true;
  $('updated').textContent = 'Refreshing…';
  try {
    // The server independently checks access to each function.
    const {data,error,status} = await supabase.rpc(reviewing ? 'review_people' : 'admin_people').abortSignal(AbortSignal.timeout(20000));
    if (attempt !== generation) return;
    if (error?.code === '42501') {
      screen('Not allowed', reviewing ? 'Reviewer access is missing or has expired.' : "This Google account isn't an admin.", [['Sign out',signOut]], currentUser.email);
      return;
    }
    if (status === 401) return signedOut('Your session expired. Sign in again.');
    if (error || !Array.isArray(data)) throw new Error();
    people = data;
    $('review-note').hidden = !reviewing;
    $('dashboard').classList.toggle('review',reviewing);
    $('search').placeholder = reviewing ? 'Search member number' : 'Search name, email, city or motivation';
    render();
    $('account').textContent = currentUser.email;
    const name = reviewing ? 'Reviewer' : currentUser.user_metadata?.full_name || currentUser.email || 'Admin';
    $('name').textContent = name;
    $('avatar').textContent = name[0].toUpperCase();
    showPage();
    $('updated').textContent = 'Updated ' + dateText(Date.now()) + ' PKT';
    $('gate').hidden = true;
    $('dashboard').hidden = false;
  } catch {
    if (attempt === generation) screen('Unable to load the waitlist',
      'We couldn’t verify access or retrieve the data. Check your connection and retry.',
      [['Retry', checkSession],['Sign out',signOut]]);
  } finally {
    if (attempt === generation) busy = $('refresh').disabled = false;
  }
}
async function start() {
  $('mascot').src = document.querySelector('link[rel=icon]').href;
  $('mark').src = $('mascot').src;
  $('mascot').hidden = false;
  const params = new URLSearchParams(location.hash.slice(1));
  const back = params.has('id_token') || params.has('error') ? params : null;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (!['/', '/index.html'].includes(location.pathname)) {
    screen('Page not found','This admin page doesn’t exist.',[['Back to admin', () => location.replace('/')]]);
    return;
  }
  try {
    const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {auth:{detectSessionInUrl:false}});
    const message = await finishGoogleSignIn(back);
    supabase.auth.onAuthStateChange((event,session) => {
      if (event === 'SIGNED_OUT') signedOut();
      else if (currentUser && session?.user.id !== currentUser.id) signedOut('Account changed. Sign in again.');
    });
    if (message) signedOut(message);
    else await checkSession();
    setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    window.addEventListener('pagehide', clearPrivate);
    window.addEventListener('pageshow', e => { if (e.persisted) checkSession(); });
  } catch {
    screen('Sign-in unavailable','Check your connection and try signing in again.',[['Reload', () => location.reload()]]);
  }
}

const pages = {overview:'Dashboard', people:'People', insights:'Insights'};
function showPage() {
  const view = new URLSearchParams(location.search).get('view');
  const active = Object.hasOwn(pages,view) ? view : 'overview';
  for (const id of Object.keys(pages)) $(id).hidden = id !== active;
  for (const link of document.querySelectorAll('nav [data-view]')) {
    if (link.dataset.view === active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  $('page').textContent = pages[active];
  document.title = pages[active] + ' · Vaeryx Admin';
  $('export').hidden = reviewing || active !== 'people';
  const date = new Date().toLocaleDateString('en-GB',{timeZone:TIMEZONE,weekday:'long',month:'long',day:'numeric'});
  $('eyebrow').textContent = 'Waitlist · ' + date;
}
function navigate() {
  if ($('dashboard').hidden) return;
  showPage();
  $('page').focus({preventScroll:true});
  window.scrollTo(0,0);
}
for (const link of document.querySelectorAll('[data-view]')) {
  link.onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.href !== link.href) history.pushState(null,'',link.href);
    navigate();
  };
}
window.addEventListener('popstate',navigate);
$('theme').onclick = () => {
  const light = document.body.classList.toggle('light');
  $('theme').setAttribute('aria-pressed', String(light));
};

function render() {
  const today = dateKey(Date.now());
  const count = people.length;
  const joins = people.filter(joined).length;
  const profiles = people.filter(complete).length;
  const referrals = people.filter(p => p.ref != null).length;
  const metrics = [
    ['Signed in',count,people.filter(p => dateKey(p.last_signin) === today).length,'signed in today'],
    ['Joined waitlist',joins,people.filter(p => dateKey(p.joined_at) === today).length,'joined today'],
    ['Profile completion',percent(profiles,joins),profiles,'profiles complete'],
    ['Referral joins',referrals,percent(referrals,joins),'of all joins']
  ];
  $('metrics').replaceChildren(...metrics.map(([title,value,n,caption]) => {
    const tile = node('div',null,'card');
    const note = node('p');
    note.append(node('b',n),' '+caption);
    tile.append(node('span',title),node('strong',value),note);
    return tile;
  }));
  $('recent').replaceChildren();
  const recent = [...people].sort((a,b)=>Date.parse(b.last_signin)-Date.parse(a.last_signin));
  for (const p of recent.slice(0,5)) {
    const row = node('div',null,'visit');
    row.append(node('span',p.full_name || p.email || 'Unnamed'),node('span',source(p)),
      node('span',enrollment(p),joined(p)?'badge':'badge pending'),
      node('time',p.last_signin ? reviewing ? displayDate(p.last_signin) : relative(p.last_signin) : '—'));
    $('recent').append(row);
  }
  if (!count) $('recent').append(node('p','No sign-ins yet. Share vaeryx.com/?src=linkedin and watch this fill up.','muted'));
  activity(today);
  breakdowns();
  const channel = $('channel');
  const selected = channel.value;
  channel.length = 1;
  for (const s of [...new Set(people.map(source))].sort()) channel.add(new Option(s,s));
  channel.value = selected;
  if (channel.selectedIndex < 0) channel.selectedIndex = 0;
  table();
}

function activity(today) {
  const days = Array.from({length:14},(_,i) => {
    const date = new Date(Date.parse(today) - (13-i)*86400000);
    return {key:dateKey(date), title:date.toLocaleDateString('en-GB',{timeZone:TIMEZONE,day:'numeric',month:'short'}), first:0, joins:0};
  });
  const lookup = new Map(days.map(d => [d.key,d]));
  for (const p of people) {
    const first = lookup.get(dateKey(p.first_signin));
    const join = lookup.get(dateKey(p.joined_at));
    if (first) first.first++;
    if (join) join.joins++;
  }
  const max = Math.max(1,...days.map(d => Math.max(d.first,d.joins)));
  const buttons = days.map(d => {
    const button = node('button');
    const text = d.title + ' · ' + d.first + ' new · ' + d.joins + ' joined';
    button.setAttribute('aria-label',text);
    for (const value of [d.first,d.joins]) {
      const bar = node('i');
      bar.style.height = value/max*100 + '%';
      button.append(bar);
    }
    button.append(node('span',d.title));
    button.onclick = button.onfocus = button.onmouseenter = () => {
      $('counts').textContent = text;
      $('chart').querySelector('.active')?.classList.remove('active');
      button.classList.add('active');
    };
    return button;
  });
  $('chart').replaceChildren(...buttons);
  buttons.at(-1).click();
}

function meter(value, max) {
  const track = node('div',null,'meter');
  const fill = node('i');
  fill.style.width = percent(value,max);
  track.append(fill);
  return track;
}
function breakdowns() {
  const grid = $('breakdowns');
  grid.replaceChildren();
  function card(title, style='') {
    const section = node('section',null,'card ' + style);
    section.append(node('h2',title));
    grid.append(section);
    return section;
  }
  const empty = () => node('p','No data yet','muted');
  const channels = card('Channels','channels');
  const groups = new Map();
  for (const p of people) {
    const key = source(p);
    const item = groups.get(key) ?? {key,n:0,joins:0,profiles:0};
    item.n++;
    if (joined(p)) item.joins++;
    if (complete(p)) item.profiles++;
    groups.set(key,item);
  }
  const list = [...groups.values()].sort((a,b) => b.joins-a.joins || b.n-a.n);
  $('leaders').replaceChildren();
  for (const item of list.slice(0,5)) {
    const row = node('div',null,'stat');
    row.append(node('span',item.key),node('b',item.joins + ' joined'),meter(item.joins,list[0].joins));
    $('leaders').append(row);
  }
  if (!list.length) $('leaders').append(empty());
  const head = node('div',null,'channel muted');
  for (const text of ['Source','Signed in','Joined','Profiles %']) head.append(node('span',text));
  channels.append(head);
  if (!list.length) channels.append(empty());
  for (const item of list) {
    const row = node('div',null,'channel');
    const name = node('div',item.key);
    name.append(meter(item.joins,list[0].joins));
    row.append(name,node('b',item.n),node('b',item.joins),node('b',percent(item.profiles,item.joins)));
    channels.append(row);
  }
  const refs = people.filter(p=>p.referrals>0).sort((a,b)=>b.referrals-a.referrals).slice(0,5);
  const refCard = card('Top referrers');
  if (!refs.length) refCard.append(empty());
  for (const p of refs) {
    const row = node('div',null,'stat');
    row.append(node('span',p.full_name || p.email || 'Unnamed'),node('b',p.referrals),meter(p.referrals,refs[0].referrals));
    refCard.append(row);
  }
  for (const [title,key,dict] of [['Goal','goal',goals],['Language','language'],['Device','device'],['Hardest moment','scary_moment',moments],['Country','country']]) {
    const panel = card(title);
    const values = people.map(p=>p[key]).filter(Boolean);
    const counts = new Map();
    for (const v of values) counts.set(v,(counts.get(v) || 0)+1);
    const sorted = [...counts].sort((a,b)=>b[1]-a[1]);
    if (key === 'country' && sorted.length > 8) sorted.push(['Others',sorted.splice(8).reduce((sum,item)=>sum+item[1],0)]);
    if (!sorted.length) panel.append(empty());
    for (const [v,n] of sorted) {
      const row = node('div',null,'stat');
      row.append(node('span',dict ? label(dict,v) : v),node('b',n+' · '+percent(n,values.length)),meter(n,values.length));
      panel.append(row);
    }
  }
}

const columns = [
  ['full_name','Name'],['email','Email'],['status','Status',enrollment],
  ['channel','Channel',source],['language','Language'],['scary_moment','Moment',p=>label(moments,p.scary_moment)],
  ['country','Country / City',p=>[p.country,p.city].filter(Boolean).join(' / ')],['device','Device'],
  ['first_signin','First sign-in'],['last_signin','Last sign-in'],['signin_count','Sign-ins'],
  ['joined_at','Joined at'],['referrals','Referrals']
];
const dates = new Set(['first_signin','last_signin','joined_at']);
const collator = new Intl.Collator('en',{numeric:true,sensitivity:'base'});
function relative(value) {
  const mins = Math.max(0,Math.floor((Date.now()-Date.parse(value))/60000));
  if (!mins) return 'Just now';
  return mins<60 ? mins+' min ago' : mins<1440 ? Math.floor(mins/60)+' h ago' : Math.floor(mins/1440)+' d ago';
}
function detail(p) {
  const row = node('tr',null,'detail');
  const cell = node('td');
  cell.colSpan = columns.length;
  const box = node('dl');
  for (const [key,title] of [['motivation','Motivation'],['goal','Goal'],['whatsapp','WhatsApp'],['referral_code','Invite code'],['ref','Invited by']]) {
    const value = key==='goal' ? label(goals,p.goal) : p[key];
    const dd = node('dd',value || '—',['goal','motivation'].includes(key)?'':'mono');
    const digits = key==='whatsapp' && value?.replace(/\D/g,'');
    if (digits) {
      const link = node('a',value+' ↗');
      link.href = 'https://wa.me/'+digits;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      dd.replaceChildren(link);
    }
    box.append(node('dt',title),dd);
  }
  cell.append(box);
  row.append(cell);
  return row;
}
function personRow(p, visibleColumns) {
  const row = node('tr',null,'person');
  const button = node('button',p.full_name || 'Unnamed');
  const open = expanded.has(p.user_id);
  button.setAttribute('aria-expanded',String(open));
  if (!reviewing) row.onclick = () => {
    if (expanded.delete(p.user_id)) row.nextElementSibling.remove();
    else {
      expanded.add(p.user_id);
      row.after(detail(p));
    }
    button.setAttribute('aria-expanded',String(expanded.has(p.user_id)));
  };
  for (const [key,,get] of visibleColumns) {
    const value = get ? get(p) : p[key];
    const td = node('td');
    if (key==='full_name') td.append(reviewing ? p.full_name : button);
    else if (key==='status') td.append(node('span',value,joined(p)?'badge':'badge pending'));
    else if (dates.has(key) && value) {
      td.append(node('time',displayDate(value)));
      if (!reviewing) td.append(node('small',relative(value)));
    }
    else {
      td.textContent = value === '' || value == null ? '—' : value;
      if (['email','signin_count','referrals'].includes(key)) td.className='mono';
    }
    row.append(td);
  }
  return open ? [row,detail(p)] : [row];
}

function table() {
  const query = $('search').value.trim().toLowerCase();
  const status = $('status').value, channel = $('channel').value, goal = $('goal').value;
  filtered = people.filter(p =>
    (!status || (status==='joined' && joined(p)) || (status==='only' && !joined(p)) ||
      (status==='complete' && complete(p)) || (status==='incomplete' && joined(p) && !complete(p))) &&
    (!channel || channel===source(p)) &&
    (!goal || p.goal===goal) && (!query || [p.full_name,p.email,p.city,p.motivation].some(v=>v?.toLowerCase().includes(query))));
  const [, ,get] = columns.find(([key])=>key===sortKey);
  const read = p => dates.has(sortKey) ? Date.parse(p[sortKey]) || 0 : (get ? get(p) : p[sortKey]) ?? '';
  const numeric = dates.has(sortKey) || ['signin_count','referrals'].includes(sortKey);
  filtered.sort((a,b)=>direction*(numeric ? read(a)-read(b) : collator.compare(read(a),read(b))));
  const visibleColumns = reviewing ? columns.filter(([key])=>key!=='email') : columns;
  $('columns').replaceChildren(...visibleColumns.map(([key,title])=>{
    const th = node('th');
    const active = key===sortKey;
    if (active) th.setAttribute('aria-sort',direction===1?'ascending':'descending');
    const button = node('button',title+(active ? direction===1?' ↑':' ↓':''));
    button.onclick = ()=>{
      direction = active ? -direction : 1;
      sortKey = key;
      table();
      $('columns').children[visibleColumns.findIndex(c=>c[0]===key)].firstChild.focus({preventScroll:true});
    };
    th.append(button);
    return th;
  }));
  $('total').textContent = filtered.length+' of '+people.length;
  $('empty').textContent = filtered.length ? '' : people.length ? 'No matching people. Try resetting the filters.' :
    'No sign-ins yet. Share vaeryx.com/?src=linkedin and watch this fill up.';
  $('export').disabled = reviewing || !filtered.length;
  $('rows').replaceChildren(...filtered.flatMap(p=>personRow(p,visibleColumns)));
}

function exportCsv() {
  if (reviewing || !currentUser || !filtered.length) return;
  const fields = Object.keys(filtered[0]);
  function quote(value) {
    let text = String(value ?? '');
    // Prevent spreadsheet programs from evaluating submitted answers as formulas.
    if (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"','""') + '"';
  }
  const lines = [fields.map(quote).join(',')];
  for (const p of filtered) {
    lines.push(fields.map(key=>quote(dates.has(key) ? dateText(p[key]) : p[key])).join(','));
  }
  const link = node('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  link.download = 'vaeryx-waitlist-'+dateKey(Date.now())+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
$('filters').oninput = table;
$('filters').onsubmit = e=>e.preventDefault();
$('filters').onreset = ()=>queueMicrotask(()=>{ if (currentUser) table(); });
$('logout').onclick = signOut;
$('refresh').onclick = refresh;
$('export').onclick = exportCsv;
window.addEventListener('hashchange', () => {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (fragment.has('id_token') || fragment.has('error')) {
    clearPrivate();
    location.reload();
  }
});
start();
