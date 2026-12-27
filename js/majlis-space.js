document.getElementById('year').textContent = new Date().getFullYear();
const API = '/api/community';

const BADGE_LABELS = {
  first_step: { label: 'أول خطوة', icon: '🌱' },
  discussant: { label: 'المحاور', icon: '🗣️' },
  reader: { label: 'القارئ', icon: '📖' },
  explorer: { label: 'المستكشف', icon: '🧭' },
  council: { label: 'عضو مجلس البرزخ', icon: '🏛️' },
};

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

function timeAgo(iso){
  const diffMs = Date.now() - new Date(iso + 'Z').getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'الآن';
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `منذ ${days} يوم`;
  return new Date(iso + 'Z').toLocaleDateString('ar-EG');
}

function postCardHTML(p){
  return `<a class="post-card" href="/majlis-post?id=${p.id}">
    <span class="post-cat">${escapeHTML(p.category || '')}</span>
    <h3>${escapeHTML(p.title)}</h3>
    <div class="post-meta"><span>${timeAgo(p.created_at)}</span>${p.comment_count != null ? `<span>💬 ${p.comment_count}</span>` : ''}${p.like_count != null ? `<span>♡ ${p.like_count}</span>` : ''}</div>
    ${p.note ? `<div class="save-note">${escapeHTML(p.note)}</div>` : ''}
  </a>`;
}

async function init(){
  const params = new URLSearchParams(window.location.search);
  const targetUsername = params.get('u');

  let session;
  try {
    const res = await fetch(`${API}/session`, { credentials: 'include' });
    session = await res.json();
  } catch { session = { user: null }; }

  const viewingUsername = targetUsername || (session.user ? session.user.username : null);

  if (!viewingUsername) {
    document.getElementById('main-content').innerHTML =
      `<p class="empty-state">لازم تسجل دخول الأول عشان تشوف مساحتك.<br><br><a class="btn btn-ghost" href="/majlis">روح لمجلس البرزخ ↗</a></p>`;
    return;
  }

  const isOwn = session.user && session.user.username === viewingUsername;

  const [profileRes, savesRes, followsRes] = await Promise.all([
    fetch(`${API}/users/${encodeURIComponent(viewingUsername)}`).then(r => r.json()),
    fetch(`${API}/saves?username=${encodeURIComponent(viewingUsername)}`).then(r => r.json()),
    fetch(`${API}/follows?username=${encodeURIComponent(viewingUsername)}`).then(r => r.json()),
  ]);

  if (!profileRes.user) {
    document.getElementById('main-content').innerHTML =
      `<p class="empty-state">المستخدم ده مش موجود.<br><br><a class="btn btn-ghost" href="/majlis">روح لمجلس البرزخ ↗</a></p>`;
    return;
  }

  const user = profileRes.user;
  const stats = profileRes.stats || {};
  const posts = profileRes.posts || [];
  const badges = profileRes.badges || [];
  const saves = savesRes.saves || [];
  const follows = followsRes.follows || [];

  const avatarHTML = user.avatar_url
    ? `<img class="avatar-lg" src="${escapeHTML(uploadSrc(user.avatar_url))}" alt="">`
    : `<div class="avatar-lg-fallback">${escapeHTML((user.username || '؟')[0])}</div>`;

  const joinedDate = new Date(user.created_at + 'Z').toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' });

  document.getElementById('main-content').innerHTML = `
    <div class="profile-head">
      ${avatarHTML}
      <div>
        <h1>${escapeHTML(user.username)}</h1>
        <div class="joined">عضو منذ ${joinedDate}</div>
      </div>
    </div>
    <p class="profile-bio${user.bio ? '' : ' empty'}">${user.bio ? escapeHTML(user.bio) : 'مفيش نبذة لسه.'}</p>
    <a class="btn btn-ghost" href="/majlis-profile?u=${encodeURIComponent(user.username)}">${isOwn ? 'عدّل البروفايل ↗' : 'البروفايل ↗'}</a>
    <a class="btn btn-ghost" href="/majlis-notebook?u=${encodeURIComponent(user.username)}">دفتر البرزخ ↗</a>

    <div class="stats-row">
      <div class="stat-box"><span class="num">${user.reputation ?? 0}</span><span class="label">نقاط السمعة</span></div>
      <div class="stat-box"><span class="num">${stats.posts_count ?? 0}</span><span class="label">نقاشات</span></div>
      <div class="stat-box"><span class="num">${stats.comments_count ?? 0}</span><span class="label">تعليقات</span></div>
      <div class="stat-box"><span class="num">${stats.reactions_received ?? 0}</span><span class="label">تفاعلات استلمتها</span></div>
    </div>

    ${badges.length ? `<div class="badges-row">${badges.map(b => {
      const info = BADGE_LABELS[b.badge_key] || { label: b.badge_key, icon: '🎖️' };
      return `<span class="badge-chip"><span class="icon">${info.icon}</span>${escapeHTML(info.label)}</span>`;
    }).join('')}</div>` : ''}

    <div class="tabs">
      <button class="tab-btn active" data-tab="posts">النقاشات (${posts.length})</button>
      <button class="tab-btn" data-tab="saves">المحفوظات (${saves.length})</button>
      <button class="tab-btn" data-tab="follows">متابَع (${follows.length})</button>
      <button class="tab-btn" data-tab="activity">آخر نشاط</button>
    </div>

    <div class="tab-panel active" id="tab-posts">
      ${posts.length ? `<div class="post-list">${posts.map(postCardHTML).join('')}</div>` : '<p class="empty-state">لسه مفيش نقاشات.</p>'}
    </div>
    <div class="tab-panel" id="tab-saves">
      ${saves.length ? `<div class="post-list">${saves.filter(s => s.target_type === 'post').map(s => postCardHTML({ id: s.target_id, title: s.post_title, category: s.post_category, created_at: s.created_at, note: s.note })).join('')}</div>` : '<p class="empty-state">لسه مفيش حاجة محفوظة.</p>'}
    </div>
    <div class="tab-panel" id="tab-follows">
      ${follows.length ? `<div class="post-list">${follows.map(f => postCardHTML({ id: f.post_id, title: f.title, category: f.category, created_at: f.created_at })).join('')}</div>` : '<p class="empty-state">مفيش نقاشات متابَعة دلوقتي.</p>'}
    </div>
    <div class="tab-panel" id="tab-activity">
      <p class="empty-state" id="activity-loading">جاري التحميل...</p>
    </div>
  `;

  fetch(`${API}/activity?username=${encodeURIComponent(user.username)}`)
    .then(r => r.json())
    .then(data => {
      const items = data.activity || [];
      const el = document.getElementById('tab-activity');
      el.innerHTML = items.length
        ? `<div class="activity-list">${items.map(a => `<div class="activity-item"><span class="activity-msg">${escapeHTML(a.message)}</span><span class="activity-date">${timeAgo(a.created_at)}</span></div>`).join('')}</div>`
        : '<p class="empty-state">لسه مفيش نشاط.</p>';
    })
    .catch(() => { document.getElementById('activity-loading').textContent = 'تعذر تحميل النشاط.'; });

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    });
  });
}

init();
