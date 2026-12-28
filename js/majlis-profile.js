document.getElementById('year').textContent = new Date().getFullYear();

const API = '/api/community';
const username = new URLSearchParams(window.location.search).get('u');

let currentUser = null;
let profileUser = null;
let profilePosts = [];

// A version marker on uploaded pictures: a browser that once kept an old answer
// for that path asks for it again instead of showing a blank box. The extra
// stamp is set when a fresh picture finally appears, so the page picks it up
// without a reload.
let UPLOAD_VERSION = '2';
let UPLOAD_BUST = '';
function uploadSrc(url){
  if(!url) return '';
  const s = String(url);
  if(s.indexOf('/images/community-uploads/') === -1) return s;
  return s + (s.indexOf('?') === -1 ? '?v=' : '&v=') + UPLOAD_VERSION + (UPLOAD_BUST ? '&t=' + UPLOAD_BUST : '');
}

// A request that never answers must not leave the editor waiting forever: every
// call below gets a ceiling, and the ceiling ends with a message the member can
// act on.
async function fetchWithTimeout(url, options, ms){
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try{
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

// The picture is committed to the repository, but Pages needs a moment to
// publish it. Ask again in the background and re-render once it is really an
// image, so nothing on the page waits on it.
function watchUploaded(url, done){
  let tries = 0;
  const tick = async () => {
    tries++;
    let live = false;
    try{
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      const type = (res.headers.get('content-type') || '').toLowerCase();
      live = res.ok && type.indexOf('image/') === 0;
    }catch(e){}
    if(live){
      // The picture is on the site now: stamp it so this render fetches it
      // instead of whatever the browser had for that path a moment ago.
      UPLOAD_BUST = String(Date.now());
      if(done) done();
      return;
    }
    if(tries < 40) setTimeout(tick, 2000);
  };
  setTimeout(tick, 1500);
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

function formatDate(iso){
  const d = new Date(iso + (iso.endsWith('Z') ? '' : 'Z'));
  return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' });
}

function timeAgo(iso){
  const diffMs = Date.now() - new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).getTime();
  const mins = Math.floor(diffMs / 60000);
  if(mins < 60) return 'الآن تقريبًا';
  const hours = Math.floor(mins / 60);
  if(hours < 24) return `منذ ${hours} س`;
  const days = Math.floor(hours / 24);
  if(days < 30) return `منذ ${days} يوم`;
  return `منذ ${Math.floor(days / 30)} شهر`;
}

async function fetchSession(){
  try{
    const res = await fetch(`${API}/session`, { credentials: 'include' });
    const data = await res.json();
    currentUser = data.user || null;
  } catch(e){ currentUser = null; }
}

async function loadProfile(){
  // Anything unexpected here (a network drop, or a page served instead of JSON)
  // should read as "no such profile", never as a page stuck on "بنجيب البروفايل".
  try{
    const res = await fetch(`${API}/users/${encodeURIComponent(username)}`);
    if(!res.ok){ profileUser = null; return; }
    const data = await res.json();
    profileUser = data.user || null;
    profilePosts = data.posts || [];
  } catch(e){
    profileUser = null;
  }
}

function postCardHTML(p){
  return `<a class="post-card" href="/majlis-post?id=${p.id}">
    <span class="post-cat">${escapeHTML(p.category)}</span>
    <h3>${escapeHTML(p.title)}</h3>
    <div class="post-meta">
      <span>${timeAgo(p.created_at)}</span>
      <span>♡ ${p.like_count}</span>
      <span>💬 ${p.comment_count}</span>
    </div>
  </a>`;
}


/* The picture, big. One tap to open, one tap anywhere to close. */
function openAvatarViewer(){
  const viewer = document.getElementById('avatar-viewer');
  const img = document.getElementById('avatar-viewer-img');
  const source = document.querySelector('#profile-avatar-btn img');
  if(!viewer || !img || !source) return;
  img.src = source.getAttribute('src') || '';
  viewer.classList.add('open');
  document.body.classList.add('viewer-open');
  const closeBtn = document.getElementById('avatar-viewer-close');
  if(closeBtn) closeBtn.focus();
}
function closeAvatarViewer(){
  const viewer = document.getElementById('avatar-viewer');
  if(!viewer) return;
  viewer.classList.remove('open');
  document.body.classList.remove('viewer-open');
}
document.getElementById('avatar-viewer').addEventListener('click', closeAvatarViewer);
document.getElementById('avatar-viewer-close').addEventListener('click', closeAvatarViewer);
document.addEventListener('keydown', function(e){ if(e.key === 'Escape') closeAvatarViewer(); });

function renderPage(){
  const main = document.getElementById('main-content');
  if(!profileUser){
    main.innerHTML = `<p class="empty-state">المستخدم ده مش موجود.<br><a href="/majlis" class="btn btn-ghost" style="margin-top:16px;">رجوع لمجلس البرزخ</a></p>`;
    return;
  }
  const isOwn = currentUser && currentUser.username === profileUser.username;
  main.innerHTML = `
    <div class="profile-head">
      ${profileUser.avatar_url
        ? `<button class="avatar-lg-btn" id="profile-avatar-btn" aria-label="تكبير الصورة الشخصية"><img class="avatar-lg" src="${escapeHTML(uploadSrc(profileUser.avatar_url))}" alt=""></button>`
        : `<span class="avatar-lg-fallback">${escapeHTML(profileUser.username.charAt(0))}</span>`}
      <div>
        <h1>${profileUser.online ? '<span class="dot-online" title="أونلاين دلوقتي"></span>' : ''}${escapeHTML(profileUser.username)}${profileUser.is_admin ? '<span class="founder-badge">👑 المؤسس</span>' : ''}</h1>
        <div class="joined">عضو منذ ${formatDate(profileUser.created_at)}</div>
      </div>
      ${isOwn ? `<button class="btn btn-ghost" id="edit-btn" style="margin-inline-start:auto;">تعديل البروفايل</button>` : ''}
    </div>
    <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:18px;">
      <a class="btn btn-ghost" href="/majlis-space?u=${encodeURIComponent(profileUser.username)}">المساحة الشخصية ↗</a>
      <a class="btn btn-ghost" href="/majlis-notebook?u=${encodeURIComponent(profileUser.username)}">دفتر البرزخ ↗</a>
      ${!isOwn && currentUser ? `<a class="btn btn-ghost" href="/majlis-chat?u=${encodeURIComponent(profileUser.username)}">ابعت رسالة</a>` : ''}
      ${isOwn ? `<button class="btn btn-ghost" id="sign-out-others">تسجيل الخروج من كل الأجهزة التانية</button>` : ''}
    </div>
    <p class="profile-bio${profileUser.bio ? '' : ' empty'}">${profileUser.bio ? escapeHTML(profileUser.bio) : 'من غير نبذة لسه.'}</p>

    ${isOwn ? `
    <h2 class="section-title">الأمان</h2>
    <div class="security-card">
      <p class="security-note">الدخول بجوجل شغال دايماً. كلمة المرور اختيارية بس: لو حطيتها تقدر تدخل بالإيميل وكلمة المرور بدل جوجل، ولو نسيتها ادخل بجوجل وحط واحدة جديدة.</p>
      ${currentUser.has_password ? `<div class="field"><label for="sec-current">كلمة المرور الحالية</label><input type="password" id="sec-current" autocomplete="current-password"></div>` : ''}
      <div class="field"><label for="sec-new">كلمة المرور الجديدة</label><input type="password" id="sec-new" autocomplete="new-password" minlength="8"></div>
      <div class="field"><label for="sec-new2">تأكيد كلمة المرور</label><input type="password" id="sec-new2" autocomplete="new-password" minlength="8"></div>
      <p class="form-error" id="sec-error"></p>
      <p class="security-ok" id="sec-ok" hidden></p>
      <button class="btn btn-primary" id="sec-save" style="margin-top:6px;">${currentUser.has_password ? 'تغيير كلمة المرور' : 'حط كلمة مرور'}</button>
    </div>` : ''}

    <h2 class="section-title">منشورات ${escapeHTML(profileUser.username)}</h2>
    ${profilePosts.length
      ? `<div class="post-list">${profilePosts.map(postCardHTML).join('')}</div>`
      : `<p class="empty-state">لسه مفيش منشورات.</p>`}
  `;

  if(isOwn){
    document.getElementById('edit-btn').addEventListener('click', openEditModal);
    const signOutOthers = document.getElementById('sign-out-others');
    if(signOutOthers) signOutOthers.addEventListener('click', endOtherSessions);
    const secSave = document.getElementById('sec-save');
    if(secSave) secSave.addEventListener('click', savePassword);
  }
  const avatarBtn = document.getElementById('profile-avatar-btn');
  if(avatarBtn) avatarBtn.addEventListener('click', openAvatarViewer);
}

// Opening the editor always starts from a clean state. Without this, an attempt
// that ended badly leaves the save button disabled, and the next press does
// nothing at all: no message, no upload line, nothing to go on. A phone that
// restores this page from its back/forward cache keeps that dead button too,
// which is why the reset also runs on pageshow below.
function resetEditState(){
  const submitBtn = document.querySelector('#edit-form button[type="submit"]');
  if(submitBtn) submitBtn.disabled = false;
  const statusEl = document.getElementById('edit-avatar-status');
  if(statusEl) statusEl.textContent = '';
  const errEl = document.getElementById('edit-error');
  if(errEl){ errEl.textContent = ''; errEl.classList.remove('show'); }
  const fileInput = document.getElementById('edit-avatar-file');
  if(fileInput) fileInput.value = '';
}

function openEditModal(){
  resetEditState();
  document.getElementById('edit-avatar').value = profileUser.avatar_url || '';
  document.getElementById('edit-username').value = profileUser.username || '';
  document.getElementById('edit-bio').value = profileUser.bio || '';
  document.getElementById('edit-modal').classList.add('open');
}

async function savePassword(){
  const errEl = document.getElementById('sec-error');
  const okEl = document.getElementById('sec-ok');
  const cur = document.getElementById('sec-current');
  const p1 = document.getElementById('sec-new');
  const p2 = document.getElementById('sec-new2');
  const btn = document.getElementById('sec-save');
  if(!btn) return;
  errEl.textContent = ''; errEl.classList.remove('show'); okEl.hidden = true;
  if(p1.value.length < 8){ errEl.textContent = 'كلمة المرور لازم تكون 8 حروف على الأقل.'; errEl.classList.add('show'); p1.focus(); return; }
  if(p1.value !== p2.value){ errEl.textContent = 'كلمتين المرور مش زي بعض.'; errEl.classList.add('show'); p2.focus(); return; }
  btn.disabled = true;
  try{
    const res = await fetch(`${API}/password/set`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: cur ? cur.value : '', new_password: p1.value })
    });
    const data = await res.json().catch(() => ({}));
    if(!res.ok){ errEl.textContent = data.error || 'مش قادرين نحفظ دلوقتي، جرّب تاني.'; errEl.classList.add('show'); return; }
    okEl.textContent = 'اتحفظت. تقدر تدخل بالإيميل وكلمة المرور دي، والدخول بجوجل شغال زي ما هو.';
    okEl.hidden = false;
    p1.value = ''; p2.value = ''; if(cur) cur.value = '';
    if(currentUser) currentUser.has_password = true;
    btn.textContent = 'تغيير كلمة المرور';
  }catch(e){
    errEl.textContent = 'مش قادرين نوصل للسيرفر دلوقتي، جرّب تاني.'; errEl.classList.add('show');
  }finally{
    btn.disabled = false;
  }
}

window.addEventListener('pageshow', function(e){ if(e.persisted) resetEditState(); });
function closeEditModal(){
  document.getElementById('edit-modal').classList.remove('open');
}
document.getElementById('edit-modal-close').addEventListener('click', closeEditModal);
document.querySelector('#edit-modal .modal-overlay').addEventListener('click', closeEditModal);
document.addEventListener('keydown', (e) => { if(e.key === 'Escape') closeEditModal(); });

document.getElementById('edit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('edit-error');
  errEl.classList.remove('show');
  const bio = document.getElementById('edit-bio').value.trim();
  const newUsername = document.getElementById('edit-username').value.trim();
  const fileInput = document.getElementById('edit-avatar-file');
  const statusEl = document.getElementById('edit-avatar-status');
  const submitBtn = e.target.querySelector('button[type="submit"]');
  let avatar_url = document.getElementById('edit-avatar').value.trim() || null;
  let uploadedUrl = null;

  try{
    if (fileInput.files && fileInput.files[0]) {
      submitBtn.disabled = true;
      statusEl.textContent = 'جاري رفع الصورة...';
      const fd = new FormData();
      fd.append('image', fileInput.files[0]);
      const upRes = await fetchWithTimeout(`${API}/upload-image`, { method: 'POST', credentials: 'include', body: fd }, 120000);
      let upData = {};
      try { upData = await upRes.json(); } catch(e){ upData = {}; }
      if (!upRes.ok || !upData.url) {
        errEl.textContent = upData.error || 'تعذر رفع الصورة، حاول تاني.'; errEl.classList.add('show');
        submitBtn.disabled = false; statusEl.textContent = ''; return;
      }
      avatar_url = upData.url;
      uploadedUrl = upData.url;
      statusEl.textContent = 'الصورة اتحملت.';
    }

    const res = await fetchWithTimeout(`${API}/profile`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatar_url, bio: bio || null, username: newUsername })
    }, 30000);
    let data = {};
    try { data = await res.json(); } catch(e){ data = {}; }
    submitBtn.disabled = false;
    if(!res.ok){ errEl.textContent = data.error || 'حصل خطأ، حاول تاني.'; errEl.classList.add('show'); statusEl.textContent = ''; return; }
    const usernameChanged = data.user.username !== profileUser.username;
    profileUser.avatar_url = data.user.avatar_url;
    profileUser.bio = data.user.bio;
    profileUser.username = data.user.username;
    statusEl.textContent = '';
    closeEditModal();
    if(uploadedUrl) watchUploaded(uploadedUrl, () => renderPage());
    if(usernameChanged){
      window.location.href = `/majlis-profile?u=${encodeURIComponent(data.user.username)}`;
      return;
    }
    renderPage();
  } catch(e){
    submitBtn.disabled = false;
    statusEl.textContent = '';
    errEl.textContent = (e && e.name === 'AbortError')
      ? 'السيرفر خد وقت أطول من المعتاد. جرّب تحفظ تاني بعد لحظة.'
      : 'حصل خطأ في الاتصال، حاول تاني.';
    errEl.classList.add('show');
  }
});

// Ends every other session of this member. The device in hand keeps working:
// the server deletes all of his sessions except the one that asks.
async function endOtherSessions(e){
  const btn = e.currentTarget;
  const original = btn.textContent;
  if(!confirm('هتخرج من كل الأجهزة التانية، وهتفضل داخل على الجهاز ده. نكمل؟')) return;
  btn.disabled = true;
  btn.textContent = 'بنخرج...';
  try{
    const res = await fetchWithTimeout(`${API}/sessions/sign-out-others`, { method: 'POST', credentials: 'include' }, 15000);
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || 'حصل خطأ');
    btn.textContent = data.ended ? `تم — خرجت من ${data.ended} جهاز.` : 'مفيش أجهزة تانية مسجلة دخول.';
    setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 5000);
  }catch(err){
    btn.textContent = original;
    btn.disabled = false;
    alert('تعذر تنفيذ الطلب، حاول تاني.');
  }
}

async function init(){
  if(window.startPresence) window.startPresence();
  if(!username){
    document.getElementById('main-content').innerHTML = `<p class="empty-state">رابط بروفايل غير صالح.<br><a href="/majlis" class="btn btn-ghost" style="margin-top:16px;">رجوع لمجلس البرزخ</a></p>`;
    return;
  }
  await fetchSession();
  await loadProfile();
  renderPage();
}

init();
