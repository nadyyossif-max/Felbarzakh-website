document.getElementById('year').textContent = new Date().getFullYear();
const API = '/api/community';
const POLL_MS = 15000;

let me = null;
let threads = [];
let active = null;        // { id: threadId|null, other: { id?, username, avatar_url } }
let lastMessageId = 0;
let pollTimer = null;
let searchTimer = null;

// A version marker on uploaded pictures: a browser that once kept an old answer
// for that path asks for it again instead of showing a blank box.
const UPLOAD_VERSION = '2';
function uploadSrc(url){
  if(!url) return '';
  const s = String(url);
  if(s.indexOf('/images/community-uploads/') === -1) return s;
  return s + (s.indexOf('?') === -1 ? '?v=' + UPLOAD_VERSION : '&v=' + UPLOAD_VERSION);
}

function escapeHTML(str){
  // Everything a member can type or paste passes through here before it becomes
  // HTML, including values that land inside a quoted attribute. Quotes are
  // escaped too: without that, a URL carrying a double quote closes the
  // attribute and the rest of the value turns into markup.
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseDate(iso){
  if(!iso) return new Date();
  return new Date(String(iso).endsWith('Z') ? iso : iso + 'Z');
}

function timeAgo(iso){
  const diffMs = Date.now() - parseDate(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if(mins < 1) return 'الآن';
  if(mins < 60) return `منذ ${mins} د`;
  const hours = Math.floor(mins / 60);
  if(hours < 24) return `منذ ${hours} س`;
  const days = Math.floor(hours / 24);
  if(days < 30) return `منذ ${days} يوم`;
  const months = Math.floor(days / 30);
  if(months < 12) return `منذ ${months} شهر`;
  return `منذ ${Math.floor(months / 12)} سنة`;
}

function clockOf(iso){
  return parseDate(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function dayOf(iso){
  return parseDate(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
}

function avatarHTML(user, cls){
  const klass = cls || 'avatar';
  if(user && user.avatar_url){
    return `<img class="${klass}" src="${escapeHTML(uploadSrc(user.avatar_url))}" alt="">`;
  }
  const letter = (user && user.username ? user.username.charAt(0) : '?');
  return `<span class="avatar-fallback">${escapeHTML(letter)}</span>`;
}

async function api(path, options){
  const res = await fetch(`${API}${path}`, Object.assign({ credentials: 'include' }, options || {}));
  let data = {};
  try { data = await res.json(); } catch(e){}
  return { ok: res.ok, status: res.status, data };
}

/* ---------- shell ---------- */

function renderShell(){
  const main = document.getElementById('main-content');
  main.innerHTML = `
    <div class="page-head">
      <div class="threshold"><span>خاص</span></div>
      <h1>الرسائل</h1>
      <p>رسائل خاصة بينك وبين أي عضو في مجلس البرزخ. مفيش حد تالت يقدر يقراها.</p>
      <div class="page-links">
        <a class="btn btn-ghost btn-small" href="/majlis-rooms">الغرف</a>
        <a class="btn btn-ghost btn-small" href="/majlis-members">الأعضاء</a>
        <a class="btn btn-ghost btn-small" href="/majlis-online">الأونلاين</a>
      </div>
      <label class="alert-toggle" id="alert-toggle-wrap" hidden>
        <input type="checkbox" id="alert-toggle">
        <span>ابعتلي إيميل لما حد يبعتلي رسالة</span>
      </label>
    </div>
    <div class="chat-shell" id="chat-shell">
      <section class="chat-list" aria-label="المحادثات">
        <div class="chat-list-head">
          <div class="chat-list-title">
            <span>المحادثات</span>
            <span class="unread-pill" id="unread-pill" style="display:none;">0</span>
          </div>
          <button class="btn btn-ghost btn-small" id="new-msg-btn" style="justify-content:center;">+ رسالة جديدة</button>
          <div id="search-wrap" hidden>
            <input class="member-search" id="member-search" type="text" placeholder="اكتب اسم العضو..." autocomplete="off">
            <div id="search-results" style="margin-top:8px;"></div>
            <a class="all-members" href="/majlis-members">مش لاقيه؟ شوف كل الأعضاء ←</a>
          </div>
        </div>
        <div class="thread-list" id="thread-list">
          <p class="search-hint">جاري التحميل...</p>
        </div>
      </section>

      <section class="chat-pane" aria-label="المحادثة">
        <div class="chat-pane-head" id="pane-head">
          <button class="back-btn" id="back-btn" title="رجوع">→</button>
          <span class="search-hint" style="padding:0;">اختار محادثة من القائمة</span>
        </div>
        <div class="chat-messages" id="chat-messages">
          <div class="chat-empty" id="chat-empty">
            اختار محادثة من القائمة، أو ابدأ واحدة جديدة بزر «رسالة جديدة».
          </div>
        </div>
        <p class="form-error" id="chat-error"></p>
        <div class="chat-composer" id="chat-composer" hidden>
          <textarea id="chat-input" rows="1" maxlength="2000" placeholder="اكتب رسالتك..."></textarea>
          <button class="btn btn-primary" id="send-btn">إرسال</button>
        </div>
        <p class="composer-note" id="composer-note" hidden>Enter يبعت، و Shift+Enter سطر جديد.</p>
      </section>
    </div>`;

  document.getElementById('new-msg-btn').addEventListener('click', toggleSearch);
  document.getElementById('member-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    searchTimer = setTimeout(() => runSearch(q), 280);
  });
  document.getElementById('back-btn').addEventListener('click', () => {
    document.getElementById('chat-shell').classList.remove('thread-open');
    document.body.classList.remove('chatting');
    active = null;
    renderPaneHead();
    renderMessages([]);
    renderThreadList();
  });
  document.getElementById('send-btn').addEventListener('click', sendMessage);
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendMessage(); }
  });
  document.getElementById('chat-input').addEventListener('input', (e) => {
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px';
  });
}

function toggleSearch(){
  const wrap = document.getElementById('search-wrap');
  const open = wrap.hasAttribute('hidden');
  if(open){
    wrap.removeAttribute('hidden');
    document.getElementById('member-search').focus();
  } else {
    wrap.setAttribute('hidden', '');
    document.getElementById('member-search').value = '';
    document.getElementById('search-results').innerHTML = '';
  }
}

/* ---------- member search ---------- */

async function runSearch(q){
  const box = document.getElementById('search-results');
  if(q.length < 2){ box.innerHTML = ''; return; }
  const { ok, data } = await api(`/members?q=${encodeURIComponent(q)}`);
  if(!ok){ box.innerHTML = '<p class="search-hint">مش قادر أدور دلوقتي.</p>'; return; }
  const members = (data.members || []).filter(m => m.id !== me.id);
  if(!members.length){ box.innerHTML = '<p class="search-hint">مفيش عضو بالاسم ده.</p>'; return; }
  box.innerHTML = members.map(m => `
    <div class="search-result" data-username="${escapeHTML(m.username)}">
      ${avatarHTML(m, 'avatar')}
      <span>${escapeHTML(m.username)}</span>
    </div>`).join('');
  box.querySelectorAll('.search-result').forEach(el => {
    el.addEventListener('click', () => {
      const member = members.find(m => m.username === el.dataset.username);
      toggleSearch();
      openConversationWith(member);
    });
  });
}

/* ---------- thread list ---------- */

function renderThreadList(){
  const el = document.getElementById('thread-list');
  const pill = document.getElementById('unread-pill');
  const total = threads.reduce((sum, t) => sum + (t.unread || 0), 0);
  if(total > 0){
    pill.style.display = '';
    pill.textContent = total > 9 ? '9+' : String(total);
  } else {
    pill.style.display = 'none';
  }

  if(!threads.length){
    el.innerHTML = '<p class="search-hint">مفيش محادثات لسه. اضغط «رسالة جديدة» وابعت لأول عضو.</p>';
    return;
  }

  el.innerHTML = threads.map(t => `
    <div class="thread-item${active && active.id === t.id ? ' active' : ''}" data-id="${t.id}">
      ${avatarHTML({ username: t.other_username, avatar_url: t.other_avatar })}
      <div class="thread-body">
        <div class="thread-name">
          <b>${escapeHTML(t.other_username)}</b>
          <span class="thread-time">${timeAgo(t.last_message_at)}</span>
        </div>
        <div class="thread-last">${t.last_sender_id === me.id ? 'أنت: ' : ''}${escapeHTML((t.last_body || '').slice(0, 80))}</div>
      </div>
      ${t.unread ? `<span class="thread-badge">${t.unread > 9 ? '9+' : t.unread}</span>` : ''}
    </div>`).join('');

  el.querySelectorAll('.thread-item').forEach(item => {
    item.addEventListener('click', () => openConversation(parseInt(item.dataset.id, 10)));
  });
}

async function loadThreads(){
  const { ok, data } = await api('/messages');
  if(!ok) return;
  threads = data.threads || [];
  renderThreadList();
}

/* ---------- one conversation ---------- */

function renderPaneHead(){
  const head = document.getElementById('pane-head');
  const composer = document.getElementById('chat-composer');
  const note = document.getElementById('composer-note');

  if(!active){
    head.innerHTML = `<button class="back-btn" id="back-btn" title="رجوع">→</button>
      <span class="search-hint" style="padding:0;">اختار محادثة من القائمة</span>`;
    head.querySelector('#back-btn').addEventListener('click', backToList);
    composer.setAttribute('hidden', '');
    note.setAttribute('hidden', '');
    return;
  }

  head.innerHTML = `
    <button class="back-btn" id="back-btn" title="رجوع">→</button>
    ${avatarHTML(active.other)}
    <a class="who" href="/majlis-profile?u=${encodeURIComponent(active.other.username)}">${escapeHTML(active.other.username)}</a>
    <div class="pane-actions">
      <a class="btn btn-ghost btn-small" href="/majlis-profile?u=${encodeURIComponent(active.other.username)}">البروفايل</a>
    </div>`;
  head.querySelector('#back-btn').addEventListener('click', backToList);
  composer.removeAttribute('hidden');
  note.removeAttribute('hidden');
}

function backToList(){
  document.getElementById('chat-shell').classList.remove('thread-open');
  document.body.classList.remove('chatting');
  active = null;
  lastMessageId = 0;
  renderPaneHead();
  renderMessages([]);
  renderThreadList();
}

function renderMessages(messages, append){
  const box = document.getElementById('chat-messages');
  if(!active){
    box.innerHTML = `<div class="chat-empty">اختار محادثة من القائمة، أو ابدأ واحدة جديدة بزر «رسالة جديدة».</div>`;
    return;
  }
  if(!append || !box.querySelector('.bubble')){
    box.innerHTML = '';
  }
  if(!messages.length && !box.querySelector('.bubble')){
    box.innerHTML = `<div class="chat-empty">لسه مفيش رسائل هنا — اكتب أول واحدة تحت.</div>`;
    return;
  }

  const empty = box.querySelector('.chat-empty');
  if(empty) empty.remove();

  let lastDay = null;
  const existing = box.querySelectorAll('.bubble');
  if(existing.length){
    const last = existing[existing.length - 1];
    lastDay = last.dataset.day || null;
  }

  messages.forEach(m => {
    const day = dayOf(m.created_at);
    if(day !== lastDay){
      const sep = document.createElement('div');
      sep.className = 'chat-day';
      sep.textContent = day;
      box.appendChild(sep);
      lastDay = day;
    }
    const div = document.createElement('div');
    div.className = `bubble ${m.sender_id === me.id ? 'mine' : 'theirs'}`;
    div.dataset.day = day;
    div.dataset.id = m.id;
    div.textContent = m.body;
    const t = document.createElement('span');
    t.className = 'bubble-time';
    t.textContent = clockOf(m.created_at);
    div.appendChild(t);
    box.appendChild(div);
  });

  box.scrollTop = box.scrollHeight;
}

function chatVisible(){
  return document.visibilityState !== 'hidden' ? '?visible=1' : '';
}

async function openConversation(threadId){
  const { ok, data } = await api(`/messages/${threadId}${chatVisible()}`);
  if(!ok){
    showError(data.error || 'مش قادر أفتح المحادثة.');
    return;
  }
  active = { id: data.thread_id, other: data.other };
  lastMessageId = data.last_id || 0;
  document.getElementById('chat-shell').classList.add('thread-open');
  document.body.classList.add('chatting');
  renderPaneHead();
  renderMessages(data.messages || []);
  renderThreadList();
  hideError();
  focusComposer();
  await markRead(data.thread_id);
  await loadThreads();
}

async function openConversationWith(member){
  if(!member) return;
  // Already have a conversation with them? Open it. Otherwise open an empty
  // pane: the thread is only created when the first message is sent.
  const existing = threads.find(t => t.other_id === member.id || t.other_username === member.username);
  if(existing) return openConversation(existing.id);

  active = { id: null, other: { id: member.id, username: member.username, avatar_url: member.avatar_url } };
  lastMessageId = 0;
  document.getElementById('chat-shell').classList.add('thread-open');
  document.body.classList.add('chatting');
  renderPaneHead();
  renderMessages([]);
  renderThreadList();
  hideError();
  focusComposer();
}

// Focus the box without the browser scrolling the page to it: the header is
// fixed, and jumping would slide the conversation's own header underneath it.
function focusComposer(){
  try { document.getElementById('chat-input').focus({ preventScroll: true }); }
  catch(e){ document.getElementById('chat-input').focus(); }
}

async function markRead(threadId){
  try { await api(`/messages/${threadId}`, { method: 'PATCH' }); } catch(e){}
}

function showError(text){
  const el = document.getElementById('chat-error');
  el.textContent = text;
  el.classList.add('show');
}
function hideError(){
  const el = document.getElementById('chat-error');
  el.textContent = '';
  el.classList.remove('show');
}

async function sendMessage(){
  if(!active) return;
  const input = document.getElementById('chat-input');
  const btn = document.getElementById('send-btn');
  const body = input.value.trim();
  if(!body) return;
  if(me.email_verified === 0){
    showError('لازم تأكد بريدك الأول قبل ما تكتب. افتح /verify وحط الكود اللي وصلك على ميلك.');
    return;
  }

  btn.disabled = true;
  hideError();

  const path = active.id ? `/messages/${active.id}` : '/messages';
  const payload = active.id ? { body } : { to_username: active.other.username, body };
  const { ok, data } = await api(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  btn.disabled = false;

  if(!ok){
    showError(data.error || 'الرسالة مابعتتش، جرب تاني.');
    return;
  }

  if(!active.id && data.thread_id){
    active.id = data.thread_id;
    if(data.other) active.other = data.other;
  }
  input.value = '';
  input.style.height = 'auto';
  if(data.message){
    lastMessageId = data.message.id;
    renderMessages([data.message], true);
  }
  await loadThreads();
}

/* ---------- email alerts ---------- */

// The switch for the email that goes out when somebody writes to you. The link
// at the bottom of that email does the same thing without signing in.
async function loadAlertSetting(){
  const wrap = document.getElementById('alert-toggle-wrap');
  const box = document.getElementById('alert-toggle');
  if(!wrap || !box) return;
  const { ok, data } = await api('/alert-settings');
  if(!ok) return;
  box.checked = !!data.enabled;
  wrap.hidden = false;
  box.addEventListener('change', async () => {
    wrap.classList.add('busy');
    const want = box.checked;
    const res = await api('/alert-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: want }),
    });
    wrap.classList.remove('busy');
    if(!res.ok){
      box.checked = !want;
      showError(res.data.error || 'الحفظ ماحصلش، جرب تاني.');
      return;
    }
    box.checked = !!res.data.enabled;
    hideError();
  });
}

/* ---------- polling ---------- */

async function pollOnce(){
  if(!me) return;
  if(active && active.id){
    const visible = document.visibilityState !== 'hidden';
    const { ok, data } = await api(`/messages/${active.id}?after=${lastMessageId}${visible ? '&visible=1' : ''}`);
    if(ok && data.messages && data.messages.length){
      const incoming = data.messages.filter(m => m.sender_id !== me.id);
      lastMessageId = data.messages[data.messages.length - 1].id;
      renderMessages(data.messages, true);
      if(incoming.length) await markRead(active.id);
    }
  }
  await loadThreads();
}

function startPolling(){
  clearInterval(pollTimer);
  pollTimer = setInterval(pollOnce, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'visible') pollOnce();
  });
}

/* ---------- boot ---------- */

async function init(){
  const session = await api('/session');
  me = session.ok ? (session.data.user || null) : null;

  const main = document.getElementById('main-content');
  if(!me){
    main.innerHTML = `
      <div class="page-head">
        <div class="threshold"><span>خاص</span></div>
        <h1>الرسائل</h1>
        <p>الرسائل بين أعضاء مجلس البرزخ، وكل عضو بيشوف رسايله هو بس.</p>
      </div>
      <p class="empty-state">
        لازم تسجل دخول الأول عشان تشوف رسايلك.<br><br>
        <a class="btn btn-primary" href="/majlis">روح لمجلس البرزخ ↗</a>
      </p>`;
    return;
  }

  renderShell();
  if(window.startPresence) window.startPresence();
  loadAlertSetting();
  await loadThreads();

  const wanted = new URLSearchParams(window.location.search).get('u');
  if(wanted){
    const found = threads.find(t => t.other_username === wanted);
    if(found){
      await openConversation(found.id);
    } else {
      const profile = await api(`/users/${encodeURIComponent(wanted)}`);
      if(profile.ok && profile.data.user){
        await openConversationWith(profile.data.user);
      }
    }
  }

  startPolling();
}

init();
