document.getElementById('year').textContent = new Date().getFullYear();
const API = '/api/community';

let me = null;
let members = [];
let nextCursor = null;
let total = 0;
let onlineCount = 0;
let query = '';
let searchTimer = null;
let loading = false;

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

function joinedDate(iso){
  if(!iso) return '';
  const d = new Date(String(iso).endsWith('Z') ? iso : iso + 'Z');
  if(isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
}

function arabicCount(n, forms){
  const c = Number(n) || 0;
  if(c === 0) return forms.zero;
  if(c === 1) return forms.one;
  if(c === 2) return forms.two;
  if(c <= 10) return `${c} ${forms.few}`;
  return `${c} ${forms.many}`;
}

function postsLabel(n){
  const c = Number(n) || 0;
  if(c === 0) return 'مفيش منشورات';
  if(c === 1) return 'منشور واحد';
  if(c === 2) return 'منشورين';
  if(c <= 10) return `${c} منشورات`;
  return `${c} منشور`;
}

async function api(path){
  const res = await fetch(`${API}${path}`, { credentials: 'include' });
  let data = {};
  try { data = await res.json(); } catch(e){}
  return { ok: res.ok, status: res.status, data };
}

function avatarHTML(m){
  if(m.avatar_url) return `<img class="avatar" src="${escapeHTML(uploadSrc(m.avatar_url))}" alt="">`;
  return `<span class="avatar-fallback">${escapeHTML((m.username || '?').charAt(0))}</span>`;
}

function rowHTML(m){
  const isMe = me && m.id === me.id;
  const bits = [];
  const joined = joinedDate(m.created_at);
  if(joined) bits.push(`عضو منذ ${joined}`);
  bits.push(postsLabel(m.posts_count));
  return `<div class="member-row">
    ${avatarHTML(m)}
    <div class="member-body">
      <a class="member-name" href="/majlis-profile?u=${encodeURIComponent(m.username)}">${m.online ? '<span class="dot-online" title="أونلاين دلوقتي"></span>' : ''}${escapeHTML(m.username)}</a>
      <div class="member-meta">${bits.map(escapeHTML).join('<span class="sep">·</span>')}</div>
    </div>
    ${isMe
      ? '<span class="you-chip">أنت</span>'
      : `<a class="btn btn-ghost btn-small" href="/majlis-chat?u=${encodeURIComponent(m.username)}">ابعت رسالة</a>`}
  </div>`;
}

function renderList(){
  const box = document.getElementById('member-list');
  const countEl = document.getElementById('count-line');
  const moreWrap = document.getElementById('load-more-wrap');

  if(!members.length){
    box.innerHTML = `<p class="empty-state">${query ? 'مفيش عضو بالاسم ده.' : 'لسه مفيش أعضاء غيرك.'}</p>`;
    countEl.textContent = '';
    if(moreWrap) moreWrap.style.display = 'none';
    return;
  }

  box.innerHTML = members.map(rowHTML).join('');
  const shownCount = query
    ? arabicCount(members.length, { zero: 'مفيش نتائج', one: 'نتيجة واحدة', two: 'نتيجتين', few: 'نتائج', many: 'نتيجة' })
    : arabicCount(total, { zero: 'مفيش أعضاء لسه', one: 'عضو واحد', two: 'عضوين', few: 'أعضاء', many: 'عضو' });
  countEl.innerHTML = escapeHTML(shownCount) + (onlineCount > 0
    ? ' · <span class="online-chip">' + escapeHTML(arabicCount(onlineCount, { zero: '', one: 'عضو أونلاين دلوقتي', two: 'عضوين أونلاين دلوقتي', few: 'أعضاء أونلاين دلوقتي', many: 'عضو أونلاين دلوقتي' })) + '</span>'
    : '');
  if(moreWrap) moreWrap.style.display = (!query && nextCursor) ? 'block' : 'none';
}

async function loadFirstPage(){
  loading = true;
  const path = query ? `/members?q=${encodeURIComponent(query)}` : '/members';
  const { ok, data } = await api(path);
  loading = false;
  if(!ok){
    document.getElementById('member-list').innerHTML =
      `<p class="empty-state">مش قادر أجيب قائمة الأعضاء دلوقتي. جرب تحدّث الصفحة.</p>`;
    return;
  }
  members = data.members || [];
  nextCursor = data.next_cursor || null;
  total = data.total || 0;
  onlineCount = data.online_count || 0;
  renderList();
}

async function loadMore(){
  if(loading || !nextCursor) return;
  loading = true;
  const btn = document.getElementById('load-more-btn');
  if(btn){ btn.disabled = true; btn.textContent = 'بنجيب...'; }
  const { ok, data } = await api(`/members?cursor=${nextCursor}`);
  loading = false;
  if(ok){
    members = members.concat(data.members || []);
    nextCursor = data.next_cursor || null;
    total = data.total || total;
    renderList();
    const again = document.getElementById('load-more-btn');
    if(again){ again.disabled = false; again.textContent = 'تحميل المزيد'; }
  } else if(btn){
    btn.disabled = false;
    btn.textContent = 'تحميل المزيد';
  }
}

function renderPage(){
  document.getElementById('main-content').innerHTML = `
    <div class="page-head">
      <div class="threshold"><span>المجلس</span></div>
      <h1>أعضاء المجلس</h1>
      <p>كل اللي سجّلوا في مجلس البرزخ. دوّر على اسم، أو ابعت رسالة لأي عضو من هنا على طول.</p>
    </div>

    <div class="members-tools">
      <div class="search-field">
        <input type="search" id="member-search" placeholder="دوّر بالاسم..." autocomplete="off" aria-label="دوّر بالاسم">
      </div>
      <a class="btn btn-ghost btn-small" href="/majlis-chat">الرسائل</a>
    </div>

    <p class="count-line" id="count-line"></p>
    <div class="member-list" id="member-list"></div>
    <div class="load-more-wrap" id="load-more-wrap" style="display:none;">
      <button class="btn btn-ghost" id="load-more-btn">تحميل المزيد</button>
    </div>`;

  document.getElementById('member-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const value = e.target.value.trim();
    searchTimer = setTimeout(() => {
      if(value.length === 1) return;
      query = value.length >= 2 ? value : '';
      loadFirstPage();
    }, 280);
  });

  document.getElementById('load-more-wrap').addEventListener('click', (e) => {
    if(e.target && e.target.id === 'load-more-btn') loadMore();
  });
}

async function init(){
  const session = await api('/session');
  me = session.ok ? (session.data.user || null) : null;

  const main = document.getElementById('main-content');
  if(!me){
    main.innerHTML = `
      <div class="page-head">
        <div class="threshold"><span>المجلس</span></div>
        <h1>أعضاء المجلس</h1>
        <p>قائمة الأعضاء بتظهر لأعضاء المجلس بس.</p>
      </div>
      <p class="empty-state">
        لازم تسجل دخول الأول عشان تشوف الأعضاء وتبعتلهم رسالة.<br><br>
        <a class="btn btn-primary" href="/majlis">روح لمجلس البرزخ ↗</a>
      </p>`;
    return;
  }

  renderPage();
  await loadFirstPage();
  if(window.startPresence) window.startPresence();
}

init();
