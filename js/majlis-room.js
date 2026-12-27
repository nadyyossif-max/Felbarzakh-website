document.getElementById('year').textContent = new Date().getFullYear();
const API = '/api/community';
const POLL_MS = 12000;

const roomId = parseInt(new URLSearchParams(window.location.search).get('id') || '', 10);

let me = null;
let room = null;
let oldestId = 0;
let newestId = 0;
let hasMore = false;
let loadingOlder = false;
let pollTimer = null;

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

function clockOf(iso){
  return parseDate(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function dayOf(iso){
  return parseDate(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
}

function arabicCount(n, forms){
  const c = Number(n) || 0;
  if(c === 0) return forms.zero;
  if(c === 1) return forms.one;
  if(c === 2) return forms.two;
  if(c <= 10) return `${c} ${forms.few}`;
  return `${c} ${forms.many}`;
}

function timeAgo(iso){
  const diffMs = Date.now() - parseDate(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if(mins < 1) return 'الآن';
  if(mins < 60) return 'منذ ' + arabicCount(mins, { zero: 'دقيقة', one: 'دقيقة', two: 'دقيقتين', few: 'دقايق', many: 'دقيقة' });
  const hours = Math.floor(mins / 60);
  if(hours < 24) return 'منذ ' + arabicCount(hours, { zero: 'ساعة', one: 'ساعة', two: 'ساعتين', few: 'ساعات', many: 'ساعة' });
  const days = Math.floor(hours / 24);
  if(days < 30) return 'منذ ' + arabicCount(days, { zero: 'يوم', one: 'يوم', two: 'يومين', few: 'أيام', many: 'يوم' });
  const months = Math.floor(days / 30);
  return 'منذ ' + arabicCount(months, { zero: 'شهر', one: 'شهر', two: 'شهرين', few: 'شهور', many: 'شهر' });
}

async function api(path, options){
  const res = await fetch(`${API}${path}`, Object.assign({ credentials: 'include' }, options || {}));
  let data = {};
  try { data = await res.json(); } catch(e){}
  return { ok: res.ok, status: res.status, data };
}

function avatarHTML(m){
  if(m.avatar_url) return `<img class="avatar" src="${escapeHTML(uploadSrc(m.avatar_url))}" alt="">`;
  return `<span class="avatar-fallback">${escapeHTML((m.username || '?').charAt(0))}</span>`;
}

function messageHTML(m){
  return `<div class="msg${m.mine ? ' mine' : ''}" data-id="${m.id}" data-day="${escapeHTML(dayOf(m.created_at))}">
    ${avatarHTML(m)}
    <div class="msg-body">
      <div class="msg-top">
        <a class="msg-name" href="/majlis-profile?u=${encodeURIComponent(m.username)}">${m.online ? '<span class="dot-online" title="أونلاين دلوقتي"></span>' : ''}${escapeHTML(m.username)}</a>
        <span class="msg-time">${clockOf(m.created_at)}</span>
      </div>
      <div class="msg-text">${escapeHTML(m.body)}</div>
    </div>
    ${m.can_delete ? `<button class="msg-del" data-id="${m.id}" title="حذف الرسالة">✕</button>` : ''}
  </div>`;
}

function daySeparator(day){
  return `<div class="msg-day" data-day="${escapeHTML(day)}"><span>${escapeHTML(day)}</span></div>`;
}

function listEl(){ return document.getElementById('room-list'); }
function boxEl(){ return document.getElementById('room-messages'); }

function renderHead(){
  const head = document.getElementById('room-head');
  const actions = [];
  actions.push(`<a class="btn btn-ghost btn-small" href="/majlis-rooms">كل الغرف</a>`);
  if(room.can_edit) actions.push(`<button class="btn btn-ghost btn-small" id="edit-open">تعديل الغرفة</button>`);
  // closing stops new lines and nothing else, and the same hand reopens it
  if(room.can_close) actions.push(room.closed
    ? `<button class="btn btn-ghost btn-small" id="reopen-room">إعادة فتح الغرفة</button>`
    : `<button class="btn btn-ghost btn-small" id="close-room">قفل الغرفة</button>`);
  // only the site owner gets this; opening a room does not give it
  if(room.can_delete) actions.push(`<button class="btn btn-danger btn-small" id="delete-room">حذف الغرفة</button>`);

  head.innerHTML = `
    <div class="threshold"><span>غرفة</span></div>
    <h1>${escapeHTML(room.name)}${room.closed ? '<span class="closed-chip">مقفولة</span>' : ''}</h1>
    ${room.description ? `<p class="room-desc">${escapeHTML(room.description)}</p>` : ''}
    <p class="room-line">فتحها <a class="msg-name" href="/majlis-profile?u=${encodeURIComponent(room.creator_username)}">${escapeHTML(room.creator_username)}</a> · ${timeAgo(room.created_at)}${room.online_now > 0 ? ` · <span class="online-chip">${arabicCount(room.online_now, { zero: '', one: 'عضو هنا دلوقتي', two: 'عضوين هنا دلوقتي', few: 'أعضاء هنا دلوقتي', many: 'عضو هنا دلوقتي' })}</span>` : ''}</p>
    <div class="head-actions">${actions.join('')}</div>`;

  const editBtn = document.getElementById('edit-open');
  if(editBtn) editBtn.addEventListener('click', openEdit);
  const closeBtn = document.getElementById('close-room');
  if(closeBtn) closeBtn.addEventListener('click', () => setClosed(true));
  const reopenBtn = document.getElementById('reopen-room');
  if(reopenBtn) reopenBtn.addEventListener('click', () => setClosed(false));
  const delBtn = document.getElementById('delete-room');
  if(delBtn) delBtn.addEventListener('click', deleteRoom);
  renderRoomState();
}

function renderShell(){
  document.getElementById('main-content').innerHTML = `
    <div class="page-head" id="room-head"></div>
    <div class="room-shell">
      <div class="room-messages" id="room-messages">
        <div class="older-wrap" id="older-wrap" style="display:none;">
          <button class="btn btn-ghost btn-small" id="older-btn">تحميل رسائل أقدم</button>
        </div>
        <div id="room-list"></div>
      </div>
      <p class="form-error" id="room-error"></p>
      <div class="room-composer">
        <textarea id="room-input" rows="1" maxlength="1000" placeholder="اكتب في الغرفة..."></textarea>
        <button class="btn btn-primary" id="room-send">إرسال</button>
      </div>
      <p class="composer-note">Enter يبعت، و Shift+Enter سطر جديد.</p>
      <div class="closed-note" id="closed-note" hidden></div>
    </div>`;

  document.getElementById('room-send').addEventListener('click', sendMessage);
  document.getElementById('room-input').addEventListener('keydown', (e) => {
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendMessage(); }
  });
  document.getElementById('room-input').addEventListener('input', (e) => {
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 130) + 'px';
  });
  document.getElementById('older-btn').addEventListener('click', loadOlder);
  document.getElementById('room-messages').addEventListener('scroll', onScroll);
  document.getElementById('room-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.msg-del');
    if(btn) deleteMessage(parseInt(btn.dataset.id, 10));
  });
  renderHead();
}

function renderRoomState(){
  const composer = document.querySelector('.room-composer');
  const note = document.querySelector('.composer-note');
  const closedNote = document.getElementById('closed-note');
  if(!composer || !closedNote) return;

  if(room.closed){
    composer.setAttribute('hidden', '');
    note.setAttribute('hidden', '');
    closedNote.removeAttribute('hidden');
    closedNote.innerHTML = 'الغرفة مقفولة — مش بتقبل رسايل جديدة، وكل الكلام اللي فيها زي ما هو.'
      + (room.can_close ? '<br><button class="btn btn-ghost btn-small" id="reopen-inline">إعادة فتح الغرفة</button>' : '');
    const inline = document.getElementById('reopen-inline');
    if(inline) inline.addEventListener('click', () => setClosed(false));
  } else {
    composer.removeAttribute('hidden');
    note.removeAttribute('hidden');
    closedNote.setAttribute('hidden', '');
    closedNote.innerHTML = '';
  }
}

async function setClosed(closed){
  const btn = document.getElementById(closed ? 'close-room' : 'reopen-room')
    || document.getElementById('reopen-inline');
  if(btn) btn.disabled = true;
  const { ok, data } = await api(`/rooms/${roomId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ closed }),
  });
  if(btn) btn.disabled = false;
  if(!ok){ showError(data.error || 'مش قادر أغيّر حالة الغرفة.'); return; }
  hideError();
  room = data.room;
  renderHead();
}

function isNearBottom(){
  const box = boxEl();
  return box.scrollHeight - box.scrollTop - box.clientHeight < 80;
}
function scrollToBottom(){
  const box = boxEl();
  box.scrollTop = box.scrollHeight;
}
function onScroll(){
  const box = boxEl();
  if(box.scrollTop < 60 && hasMore && !loadingOlder) loadOlder();
}

function dedupeDays(){
  const days = listEl().querySelectorAll('.msg-day');
  for(let i = 1; i < days.length; i++){
    if(days[i-1].dataset.day === days[i].dataset.day) days[i].remove();
  }
}

function appendMessages(messages){
  const list = listEl();
  let lastDay = null;
  const existing = list.querySelectorAll('.msg');
  if(existing.length) lastDay = existing[existing.length - 1].dataset.day;
  let html = '';
  messages.forEach(m => {
    const day = dayOf(m.created_at);
    if(day !== lastDay){ html += daySeparator(day); lastDay = day; }
    html += messageHTML(m);
  });
  list.insertAdjacentHTML('beforeend', html);
  dedupeDays();
  if(messages.length) newestId = Math.max(newestId, messages[messages.length - 1].id);
}

function prependMessages(messages){
  const list = listEl();
  if(!messages.length) return;
  let html = '';
  let lastDay = null;
  messages.forEach(m => {
    const day = dayOf(m.created_at);
    if(day !== lastDay){ html += daySeparator(day); lastDay = day; }
    html += messageHTML(m);
  });
  list.insertAdjacentHTML('afterbegin', html);
  dedupeDays();
  if(!oldestId || messages[0].id < oldestId) oldestId = messages[0].id;
}

async function loadInitial(){
  const { ok, data } = await api(`/rooms/${roomId}`);
  if(!ok){
    document.getElementById('main-content').innerHTML =
      `<p class="empty-state">${escapeHTML(data.error || 'الغرفة مش موجودة.')}<br><br>
        <a class="btn btn-primary" href="/majlis-rooms">كل الغرف</a></p>`;
    return;
  }
  room = data.room;
  renderShell();

  const messages = data.messages || [];
  hasMore = !!data.has_more;
  if(messages.length){
    oldestId = messages[0].id;
    newestId = messages[messages.length - 1].id;
    appendMessages(messages);
  } else {
    listEl().innerHTML = '<p class="empty-state">الغرفة لسه فاضية — كن أول واحد يتكلم.</p>';
  }
  document.getElementById('older-wrap').style.display = hasMore ? 'block' : 'none';
  scrollToBottom();
  document.getElementById('room-input').focus({ preventScroll: true });
}

async function loadOlder(){
  if(loadingOlder || !hasMore || !oldestId) return;
  loadingOlder = true;
  const btn = document.getElementById('older-btn');
  if(btn){ btn.disabled = true; btn.textContent = 'بنجيب...'; }
  const box = boxEl();
  const beforeHeight = box.scrollHeight;
  const beforeTop = box.scrollTop;

  const { ok, data } = await api(`/rooms/${roomId}?before=${oldestId}`);
  loadingOlder = false;
  if(btn){ btn.disabled = false; btn.textContent = 'تحميل رسائل أقدم'; }
  if(!ok) return;

  const messages = data.messages || [];
  hasMore = !!data.has_more;
  if(messages.length){
    prependMessages(messages);
    box.scrollTop = box.scrollHeight - beforeHeight + beforeTop;
  }
  document.getElementById('older-wrap').style.display = hasMore ? 'block' : 'none';
}

async function sendMessage(){
  const input = document.getElementById('room-input');
  const btn = document.getElementById('room-send');
  const body = input.value.trim();
  if(!body) return;
  if(me.email_verified === 0){
    showError('لازم تأكد بريدك الأول قبل ما تكتب. افتح /verify وحط الكود اللي وصلك على ميلك.');
    return;
  }
  btn.disabled = true;
  hideError();
  const { ok, data } = await api(`/rooms/${roomId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  btn.disabled = false;
  if(!ok){ showError(data.error || 'الرسالة مابعتتش، جرب تاني.'); return; }
  input.value = '';
  input.style.height = 'auto';
  if(data.message){
    const empty = listEl().querySelector('.empty-state');
    if(empty) empty.remove();
    appendMessages([data.message]);
    scrollToBottom();
  }
}

async function deleteMessage(id){
  if(!id) return;
  if(!window.confirm('تحذف الرسالة دي؟')) return;
  const { ok, data } = await api(`/rooms/${roomId}/messages/${id}`, { method: 'DELETE' });
  if(!ok){ showError(data.error || 'مش قادر أحذف الرسالة.'); return; }
  hideError();
  const el = listEl().querySelector(`.msg[data-id="${id}"]`);
  if(el) el.remove();
}

function openEdit(){
  document.getElementById('edit-error').classList.remove('show');
  document.getElementById('edit-name').value = room.name;
  document.getElementById('edit-desc').value = room.description || '';
  document.getElementById('edit-modal').classList.add('open');
  document.getElementById('edit-name').focus();
}
function closeEdit(){
  document.getElementById('edit-modal').classList.remove('open');
}

async function submitEdit(e){
  e.preventDefault();
  const errEl = document.getElementById('edit-error');
  const btn = document.getElementById('edit-submit');
  errEl.classList.remove('show');
  btn.disabled = true;
  const { ok, data } = await api(`/rooms/${roomId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: document.getElementById('edit-name').value.trim(),
      description: document.getElementById('edit-desc').value.trim(),
    }),
  });
  btn.disabled = false;
  if(!ok){
    errEl.textContent = data.error || 'التعديل ماحصلش، جرب تاني.';
    errEl.classList.add('show');
    return;
  }
  room = data.room;
  closeEdit();
  renderHead();
  document.title = `${room.name} | مجلس البرزخ`;
}

async function deleteRoom(){
  if(!window.confirm('تحذف الغرفة دي؟ كل الرسايل اللي فيها هتتمسح ومش هترجع.')) return;
  const { ok, data } = await api(`/rooms/${roomId}`, { method: 'DELETE' });
  if(!ok){ showError(data.error || 'مش قادر أحذف الغرفة.'); return; }
  window.location.href = '/majlis-rooms';
}

async function pollOnce(){
  if(!me || !room) return;
  if(document.visibilityState !== 'visible') return;
  const { ok, data } = await api(`/rooms/${roomId}?after=${newestId}`);
  if(!ok || !data.messages || !data.messages.length) return;
  const nearBottom = isNearBottom();
  appendMessages(data.messages);
  if(nearBottom) scrollToBottom();
  if(data.room && data.room.online_now !== room.online_now){
    room = data.room;
    renderHead();
  }
}

function startPolling(){
  clearInterval(pollTimer);
  pollTimer = setInterval(pollOnce, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'visible') pollOnce();
  });
}

function showError(text){
  const el = document.getElementById('room-error');
  if(!el) return;
  el.textContent = text;
  el.classList.add('show');
}
function hideError(){
  const el = document.getElementById('room-error');
  if(!el) return;
  el.textContent = '';
  el.classList.remove('show');
}

async function init(){
  const session = await api('/session');
  me = session.ok ? (session.data.user || null) : null;

  if(!me){
    document.getElementById('main-content').innerHTML = `
      <div class="page-head">
        <div class="threshold"><span>غرفة</span></div>
        <h1>الغرف</h1>
        <p>الغرف لأعضاء المجلس.</p>
      </div>
      <p class="empty-state">
        لازم تسجل دخول الأول عشان تدخل الغرف.<br><br>
        <a class="btn btn-primary" href="/majlis">روح لمجلس البرزخ ↗</a>
      </p>`;
    return;
  }

  if(!roomId){
    document.getElementById('main-content').innerHTML =
      `<p class="empty-state">الرابط مش بيحدد غرفة.<br><br><a class="btn btn-primary" href="/majlis-rooms">كل الغرف</a></p>`;
    return;
  }

  await loadInitial();
  if(!room) return;

  document.getElementById('edit-close').addEventListener('click', closeEdit);
  document.querySelector('#edit-modal .modal-overlay').addEventListener('click', closeEdit);
  document.getElementById('edit-form').addEventListener('submit', submitEdit);
  document.title = `${room.name} | مجلس البرزخ`;
  if(window.startPresence) window.startPresence({ roomId: roomId });
  startPolling();
}

init();
