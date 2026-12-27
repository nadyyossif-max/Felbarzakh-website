document.getElementById('year').textContent = new Date().getFullYear();
const API = '/api/community';

let me = null;
let rooms = [];
let query = '';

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

// Arabic counts change shape with the number: one, two, a few (3-10), many.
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
  if(months < 12) return 'منذ ' + arabicCount(months, { zero: 'شهر', one: 'شهر', two: 'شهرين', few: 'شهور', many: 'شهر' });
  return 'منذ ' + arabicCount(Math.floor(months / 12), { zero: 'سنة', one: 'سنة', two: 'سنتين', few: 'سنين', many: 'سنة' });
}

async function api(path, options){
  const res = await fetch(`${API}${path}`, Object.assign({ credentials: 'include' }, options || {}));
  let data = {};
  try { data = await res.json(); } catch(e){}
  return { ok: res.ok, status: res.status, data };
}

function roomCardHTML(r){
  const bits = [];
  bits.push(`فتحها ${escapeHTML(r.creator_username)}${r.creator_online ? ' <span class="dot-online" title="أونلاين دلوقتي"></span>' : ''}`);
  bits.push(arabicCount(r.poster_count, { zero: 'لسه محدش كتب', one: 'عضو واحد كتب فيها', two: 'عضوين كتبوا فيها', few: 'أعضاء كتبوا فيها', many: 'عضو كتبوا فيها' }));
  bits.push(arabicCount(r.message_count, { zero: 'مفيش رسايل', one: 'رسالة واحدة', two: 'رسالتين', few: 'رسائل', many: 'رسالة' }));
  bits.push(r.last_message_at ? `آخر كلام ${timeAgo(r.last_message_at)}` : `اتفتحت ${timeAgo(r.created_at)}`);
  if(r.online_now > 0){
    bits.push(`<span class="online-chip">${arabicCount(r.online_now, { zero: '', one: 'عضو في الغرفة دلوقتي', two: 'عضوين في الغرفة دلوقتي', few: 'أعضاء في الغرفة دلوقتي', many: 'عضو في الغرفة دلوقتي' })}</span>`);
  }
  return `<a class="room-card" href="/majlis-room?id=${r.id}">
    <h3>${escapeHTML(r.name)}${r.closed ? '<span class="closed-chip">مقفولة</span>' : ''}</h3>
    ${r.description ? `<div class="room-desc">${escapeHTML(r.description)}</div>` : ''}
    <div class="room-meta">${bits.map(b => (/<span class="online-chip"/.test(b) ? b : `<span>${b}</span>`)).join('<span class="sep">·</span>')}</div>
  </a>`;
}

function renderRooms(){
  const list = document.getElementById('room-list');
  const countEl = document.getElementById('count-line');
  if(!list) return;

  const q = query.trim();
  const shown = q
    ? rooms.filter(r => r.name.toLowerCase().indexOf(q.toLowerCase()) !== -1 || (r.description || '').toLowerCase().indexOf(q.toLowerCase()) !== -1)
    : rooms;

  countEl.textContent = q
    ? arabicCount(shown.length, { zero: 'مفيش نتائج', one: 'نتيجة واحدة', two: 'نتيجتين', few: 'نتائج بالاسم ده', many: 'نتيجة بالاسم ده' })
    : arabicCount(rooms.length, { zero: 'مفيش غرف لسه', one: 'غرفة واحدة', two: 'غرفتين', few: 'غرف', many: 'غرفة' });

  if(!shown.length){
    list.innerHTML = `<p class="empty-state">${q ? 'مفيش غرفة بالاسم ده.' : 'مفيش غرف لسه — اعمل أول واحدة وابدأ الكلام.'}</p>`;
    return;
  }
  list.innerHTML = shown.map(roomCardHTML).join('');
}

function renderPage(){
  document.getElementById('main-content').innerHTML = `
    <div class="page-head">
      <div class="threshold"><span>المجلس</span></div>
      <h1>الغرف</h1>
      <p>غرف مفتوحة لكل الأعضاء: أي حد يقدر يدخل أي غرفة ويكتب فيها. اللي بيفتح غرفة يقدر يعدّلها أو يقفلها.</p>
    </div>

    <div class="rooms-tools">
      <div class="search-field">
        <input type="search" id="room-search" placeholder="دوّر على غرفة بالاسم..." autocomplete="off" aria-label="دوّر على غرفة">
      </div>
      <button class="btn btn-primary" id="create-open">+ اعمل غرفة</button>
    </div>

    <p class="count-line" id="count-line"></p>
    <div class="room-list" id="room-list"></div>`;

  document.getElementById('room-search').addEventListener('input', (e) => {
    query = e.target.value;
    renderRooms();
  });
  document.getElementById('create-open').addEventListener('click', openCreate);
}

function openCreate(){
  document.getElementById('create-error').classList.remove('show');
  document.getElementById('create-form').reset();
  document.getElementById('create-modal').classList.add('open');
  document.getElementById('room-name').focus();
}
function closeCreate(){
  document.getElementById('create-modal').classList.remove('open');
}

async function loadRooms(){
  const { ok, data } = await api('/rooms');
  if(!ok){
    document.getElementById('room-list').innerHTML =
      '<p class="empty-state">مش قادر أجيب الغرف دلوقتي. جرب تحدّث الصفحة.</p>';
    return;
  }
  rooms = data.rooms || [];
  renderRooms();
}

async function submitCreate(e){
  e.preventDefault();
  const errEl = document.getElementById('create-error');
  const btn = document.getElementById('create-submit');
  errEl.classList.remove('show');
  const name = document.getElementById('room-name').value.trim();
  const description = document.getElementById('room-desc').value.trim();

  btn.disabled = true;
  const { ok, data } = await api('/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description }),
  });
  btn.disabled = false;

  if(!ok){
    errEl.textContent = data.error || 'الغرفة مفتحتش، جرب تاني.';
    errEl.classList.add('show');
    return;
  }
  closeCreate();
  if(data.room && data.room.id){
    window.location.href = `/majlis-room?id=${data.room.id}`;
    return;
  }
  await loadRooms();
}

async function init(){
  const session = await api('/session');
  me = session.ok ? (session.data.user || null) : null;

  if(!me){
    document.getElementById('main-content').innerHTML = `
      <div class="page-head">
        <div class="threshold"><span>المجلس</span></div>
        <h1>الغرف</h1>
        <p>الغرف لأعضاء المجلس.</p>
      </div>
      <p class="empty-state">
        لازم تسجل دخول الأول عشان تشوف الغرف وتدخلها.<br><br>
        <a class="btn btn-primary" href="/majlis">روح لمجلس البرزخ ↗</a>
      </p>`;
    return;
  }

  renderPage();
  document.getElementById('create-close').addEventListener('click', closeCreate);
  document.querySelector('#create-modal .modal-overlay').addEventListener('click', closeCreate);
  document.getElementById('create-form').addEventListener('submit', submitCreate);
  await loadRooms();
  if(window.startPresence) window.startPresence();
}

init();
