document.getElementById('year').textContent = new Date().getFullYear();

const API = '/api/community';
const CATEGORIES = ['نقاش', 'اقتراح حلقة', 'مناقشة حلقة', 'فكرة', 'سؤال', 'كتاب / فيلم / موسيقى', 'أخرى'];

/* ---------- the bot check (Cloudflare Turnstile) ----------
   The check is drawn by hand, and only when the form it belongs to is really
   on screen. Drawing it at page load inside a dialog that is still closed is
   what left it spinning on "Verifying..." on a phone, and on a fast cached
   load what stopped it from drawing at all. */
const TURNSTILE_SITEKEY = '0x4AAAAAAENYjaN9og0O07j5';
const BOT_CHECK_IDS = ['login-turnstile', 'register-turnstile', 'forgot-turnstile'];
const botChecks = new Map(); // container element -> widget id
const botCheckErrors = new Map(); // container element -> the code Turnstile gave
const botCheckRetried = new Set(); // containers that already had one free retry
let botCheckWatch = null;

function botCheckReady(){
  return !!(window.turnstile && typeof window.turnstile.render === 'function');
}

// An empty container has no height yet, so size is the wrong test: a rendered
// element always has a client rect, and one inside a closed dialog has none.
function onScreen(el){
  if(!el || !el.isConnected) return false;
  if(!el.getClientRects().length) return false;
  const modal = el.closest('.modal');
  if(modal && !modal.classList.contains('open')) return false;
  return true;
}

function drawBotCheck(el){
  if(!el || botChecks.has(el) || !onScreen(el) || !botCheckReady()) return;
  el.textContent = '';
  try{
    const id = window.turnstile.render(el, {
      sitekey: TURNSTILE_SITEKEY,
      language: 'ar',
      'error-callback': (code) => onBotCheckError(el, code),
      'timeout-callback': () => onBotCheckError(el, 'timeout')
    });
    botChecks.set(el, id);
    watchBotCheck(el);
  }catch(e){}
}

// Cloudflare's own failure, not a stuck spinner: the widget says so and stops.
// One silent retry first, because most of these clear on a second try; after
// that the person is told, and offered the way forward.
function onBotCheckError(el, code){
  if(!el) return;
  botCheckErrors.set(el, String(code || 'error'));
  if(!botCheckRetried.has(el)){
    botCheckRetried.add(el);
    setTimeout(() => { dropBotCheck(el); drawBotCheck(el); }, 1500);
    return;
  }
  showBotCheckStall(el, String(code || ''));
}

// A check that has not answered in this long is stuck. Offer the way out
// instead of leaving the form spinning with nothing to press.
function watchBotCheck(el){
  if(!botChecks.get(el)) return;
  setTimeout(() => {
    if(!el.isConnected || botCheckToken(el)) return;
    showBotCheckStall(el);
  }, 12000);
}

function showBotCheckStall(el, code){
  if(!el) return;
  const existing = el.querySelector('.bot-check-stall');
  if(existing) return;
  const line = document.createElement('p');
  line.className = 'bot-check-stall';
  if(code){
    line.appendChild(document.createTextNode('التحقق من إنك مش روبوت مش شغال على الجهاز ده. '));
    const codeEl = document.createElement('span');
    codeEl.className = 'bot-check-code';
    codeEl.textContent = 'كود ' + code + ' ';
    line.appendChild(codeEl);
  }
  const link = document.createElement('a');
  link.href = '#';
  link.textContent = code ? 'جرّب تاني' : 'التحقق واقف؟ دوس هنا لإعادة المحاولة';
  link.addEventListener('click', (e) => {
    e.preventDefault();
    dropBotCheck(el);
    botCheckRetried.delete(el);
    drawBotCheck(el);
  });
  line.appendChild(link);
  // Only the register form has somewhere to go without the check: the account
  // it makes starts unverified, so nothing can be written from it until the
  // code on the address is entered.
  if(code && el.id === 'register-turnstile'){
    line.appendChild(document.createTextNode(' أو '));
    const skip = document.createElement('a');
    skip.href = '#';
    skip.textContent = 'سجّل من غير التحقق';
    skip.addEventListener('click', (e) => {
      e.preventDefault();
      const form = document.getElementById('register-form');
      if(form) form.requestSubmit();
    });
    line.appendChild(skip);
  }
  el.appendChild(line);
}

function dropBotCheck(el){
  const id = el && botChecks.get(el);
  if(!id) return;
  try{ window.turnstile.remove(id); }catch(e){}
  botChecks.delete(el);
  el.textContent = '';
}

function botCheckToken(el){
  const id = el && botChecks.get(el);
  if(!id) return '';
  try{ return window.turnstile.getResponse(id) || ''; }catch(e){ return ''; }
}

function resetBotCheck(el){
  const id = el && botChecks.get(el);
  if(!id) return;
  try{ window.turnstile.reset(id); }catch(e){}
}

// Draw whichever checks are on screen now, and keep looking for a moment in
// case the Turnstile script itself is still on its way.
function syncBotChecks(){
  const draw = () => BOT_CHECK_IDS.forEach(id => drawBotCheck(document.getElementById(id)));
  draw();
  if(botCheckWatch) return;
  let ticks = 0;
  botCheckWatch = setInterval(() => {
    draw();
    const waiting = BOT_CHECK_IDS
      .map(id => document.getElementById(id))
      .some(el => onScreen(el) && !botChecks.has(el));
    if(!waiting || ++ticks > 60){ clearInterval(botCheckWatch); botCheckWatch = null; }
  }, 300);
}

let currentUser = null;
let activeCategory = null; // null = الكل
let nextCursor = null;

const HEART_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 20.5s-7.5-4.6-9.7-9C.8 8 2 4.7 5.2 4c2.1-.5 3.9.4 4.9 1.9C11.1 4.4 12.9 3.5 15 4c3.2.7 4.4 4 3 7.5-2.2 4.4-6 9-6 9z"/></svg>';
const COMMENT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 5h16v11H8l-4 4V5z"/></svg>';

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

function timeAgo(iso){
  const diffMs = Date.now() - new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).getTime();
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

/* ---------- auth state ---------- */

function renderAuthArea(){
  const el = document.getElementById('auth-area');
  if(currentUser){
    el.innerHTML = `
      <div class="user-chip">
        <div class="notif-wrap">
          <button class="btn btn-ghost btn-small notif-bell" id="notif-bell-btn">🔔<span class="notif-badge" id="notif-badge" style="display:none;">0</span></button>
          <div class="notif-dropdown" id="notif-dropdown" style="display:none;"></div>
        </div>
        ${currentUser.avatar_url
          ? `<img class="avatar" src="${escapeHTML(uploadSrc(currentUser.avatar_url))}" alt="">`
          : `<span class="avatar-fallback">${escapeHTML(currentUser.username.charAt(0))}</span>`}
        <a class="uname" href="/majlis-profile?u=${encodeURIComponent(currentUser.username)}">${escapeHTML(currentUser.username)}</a>${currentUser.is_admin ? '<span class="founder-badge">👑 المؤسس</span>' : ''}
        <a class="btn btn-ghost btn-small" href="/majlis-chat">الرسائل</a>
        <a class="btn btn-ghost btn-small" href="/majlis-members">الأعضاء</a>
        <a class="btn btn-ghost btn-small" href="/majlis-online">الأونلاين</a>
        <a class="btn btn-ghost btn-small" href="/majlis-rooms">الغرف</a>
        <a class="btn btn-ghost btn-small" href="/majlis-space">مساحتي</a>
        <a class="btn btn-ghost btn-small" href="/majlis-notebook">دفتر البرزخ</a>
        <button class="btn btn-ghost btn-small" id="logout-btn">خروج</button>
      </div>`;
    document.getElementById('logout-btn').addEventListener('click', logout);
    setupNotifications();
    if(window.startPresence) window.startPresence();
  } else {
    el.innerHTML = `<button class="btn btn-ghost" id="login-open-btn">تسجيل الدخول / حساب جديد</button>`;
    document.getElementById('login-open-btn').addEventListener('click', () => openAuthModal('login'));
  }

  const banner = document.getElementById('verify-banner');
  if(banner) banner.classList.toggle('show', !!(currentUser && currentUser.email_verified === 0));
}

function notifTimeAgo(iso){
  const diffMs = Date.now() - new Date(iso + 'Z').getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'الآن';
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  return `منذ ${Math.floor(hours / 24)} يوم`;
}

async function setupNotifications(){
  const bellBtn = document.getElementById('notif-bell-btn');
  const dropdown = document.getElementById('notif-dropdown');
  const badge = document.getElementById('notif-badge');

  async function refresh(){
    try{
      const res = await fetch(`${API}/notifications`, { credentials: 'include' });
      const data = await res.json();
      const list = data.notifications || [];
      if(data.unread_count > 0){
        badge.style.display = 'flex';
        badge.textContent = data.unread_count > 9 ? '9+' : data.unread_count;
      } else {
        badge.style.display = 'none';
      }
      dropdown.innerHTML = list.length
        ? list.map(n => `<a class="notif-item${n.is_read ? '' : ' unread'}" href="${escapeHTML(n.link || '#')}">
            <span class="notif-msg">${escapeHTML(n.message)}</span>
            <span class="notif-time">${notifTimeAgo(n.created_at)}</span>
          </a>`).join('')
        : `<p class="notif-empty">مفيش إشعارات لسه.</p>`;
    } catch(e){}
  }

  bellBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const isOpen = dropdown.style.display === 'block';
    dropdown.style.display = isOpen ? 'none' : 'block';
    if(!isOpen){
      await fetch(`${API}/notifications`, { method: 'PATCH', credentials: 'include', headers: {'Content-Type':'application/json'}, body: '{}' });
      badge.style.display = 'none';
      dropdown.querySelectorAll('.notif-item.unread').forEach(a => a.classList.remove('unread'));
    }
  });
  document.addEventListener('click', () => { dropdown.style.display = 'none'; });

  await refresh();
}

async function fetchSession(){
  try{
    const res = await fetch(`${API}/session`, { credentials: 'include' });
    const data = await res.json();
    currentUser = data.user || null;
  } catch(e){
    currentUser = null;
  }
  renderAuthArea();
}

async function logout(){
  try{
    await fetch(`${API}/logout`, { method: 'POST', credentials: 'include' });
  } catch(e){}
  currentUser = null;
  renderAuthArea();
}

/* ---------- auth modal ---------- */

function openAuthModal(tab){
  switchAuthTab(tab || 'login');
  document.getElementById('login-error').classList.remove('show');
  document.getElementById('register-error').classList.remove('show');
  document.getElementById('auth-modal').classList.add('open');
  syncBotChecks();
}
function closeAuthModal(){
  document.getElementById('auth-modal').classList.remove('open');
}
function switchAuthTab(tab){
  document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('panel-login').classList.toggle('active', tab === 'login');
  document.getElementById('panel-register').classList.toggle('active', tab === 'register');
  syncBotChecks();
}
document.querySelectorAll('.auth-tab').forEach(b => b.addEventListener('click', () => switchAuthTab(b.dataset.tab)));
document.getElementById('auth-modal-close').addEventListener('click', closeAuthModal);
document.querySelector('#auth-modal .modal-overlay').addEventListener('click', closeAuthModal);

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.classList.remove('show');
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const turnstileEl = document.getElementById('login-turnstile');
  const turnstile_token = botCheckToken(turnstileEl);
  if (!turnstile_token) {
    errEl.textContent = 'من فضلك أكمل التحقق من إنك مش روبوت.'; errEl.classList.add('show');
    if (botChecks.has(turnstileEl)) showBotCheckStall(turnstileEl); else syncBotChecks();
    return;
  }
  try{
    const res = await fetch(`${API}/login`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, turnstile_token })
    });
    const data = await res.json();
    if(!res.ok){
      errEl.textContent = data.error || 'حصل خطأ، حاول تاني.'; errEl.classList.add('show');
      resetBotCheck(turnstileEl);
      return;
    }
    currentUser = data.user;
    renderAuthArea();
    closeAuthModal();
    document.getElementById('login-form').reset();
    resetBotCheck(turnstileEl);
  } catch(e){
    errEl.textContent = 'حصل خطأ في الاتصال، حاول تاني.'; errEl.classList.add('show');
    resetBotCheck(turnstileEl);
  }
});

/* "forgot password": the member types their email, gets a 6-digit code, and
   sets a new password with it. Two steps, same panel, no dead ends and nobody
   told to ask anyone: the answer is the same neutral line whether or not the
   address has an account. */
(function(){
  const link = document.getElementById('forgot-link');
  const panel = document.getElementById('forgot-panel');
  const codePanel = document.getElementById('forgot-code-panel');
  const emailInput = document.getElementById('forgot-email');
  const submitBtn = document.getElementById('forgot-submit');
  const codeInput = document.getElementById('forgot-code');
  const passInput = document.getElementById('forgot-password');
  const pass2Input = document.getElementById('forgot-password2');
  const codeSubmit = document.getElementById('forgot-code-submit');
  const againBtn = document.getElementById('forgot-again');
  const note = document.getElementById('forgot-note');

  function say(text, isError){
    note.hidden = false;
    note.textContent = text;
    note.style.color = isError ? '#d98a8a' : '';
  }

  async function requestCode(){
    const email = emailInput.value.trim();
    note.style.color = '';
    if(!email){ say('اكتب بريدك الأول.', true); emailInput.focus(); return false; }
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ say('البريد الإلكتروني مش صحيح.', true); emailInput.focus(); return false; }

    // Asking for a code sends mail to an address anyone can type, so the
    // request has to prove a person made it, exactly like signing in does.
    const turnstileEl = document.getElementById('forgot-turnstile');
    const turnstile_token = botCheckToken(turnstileEl);
    if(!turnstile_token){
      say('من فضلك أكمل التحقق من إنك مش روبوت.', true);
      if (botChecks.has(turnstileEl)) showBotCheckStall(turnstileEl); else syncBotChecks();
      return false;
    }

    submitBtn.disabled = true;
    const label = submitBtn.textContent;
    submitBtn.textContent = 'بنبعت...';
    try{
      const res = await fetch(`${API}/password/forgot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, turnstile_token })
      });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){ say(data.error || 'مش قادرين نبعت الكود دلوقتي، جرّب تاني.', true); return false; }
      say(data.message || 'لو الإيميل ده مسجل عندنا، بعتنالك كود على بريدك.');
      return true;
    }catch(err){
      say('مش قادرين نوصل للسيرفر دلوقتي، جرّب تاني.', true);
      return false;
    }finally{
      submitBtn.disabled = false;
      submitBtn.textContent = label;
      resetBotCheck(turnstileEl);
    }
  }

  link.addEventListener('click', (e) => {
    e.preventDefault();
    panel.hidden = false;
    codePanel.hidden = true;
    syncBotChecks();
    if(!emailInput.value) emailInput.value = document.getElementById('login-email').value.trim();
    note.hidden = true;
    emailInput.focus();
  });

  emailInput.addEventListener('keydown', (e) => {
    if(e.key === 'Enter'){ e.preventDefault(); submitBtn.click(); }
  });

  submitBtn.addEventListener('click', async () => {
    const ok = await requestCode();
    if(!ok) return;
    panel.hidden = true;
    codePanel.hidden = false;
    codeInput.focus();
  });

  againBtn.addEventListener('click', async () => {
    const ok = await requestCode();
    if(ok) say('بعتنالك كود جديد. الكود القديم بقى مش شغال.');
  });

  codeInput.addEventListener('keydown', (e) => {
    if(e.key === 'Enter'){ e.preventDefault(); codeSubmit.click(); }
  });

  codeSubmit.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    const code = codeInput.value.replace(/\D/g, '');
    const p1 = passInput.value;
    const p2 = pass2Input.value;
    note.style.color = '';
    if(code.length !== 6){ say('الكود 6 أرقام.', true); codeInput.focus(); return; }
    if(p1.length < 8){ say('كلمة المرور لازم تكون 8 حروف على الأقل.', true); passInput.focus(); return; }
    if(p1 !== p2){ say('كلمتين المرور مش زي بعض.', true); pass2Input.focus(); return; }

    codeSubmit.disabled = true;
    const label = codeSubmit.textContent;
    codeSubmit.textContent = 'بنحفظ...';
    try{
      const res = await fetch(`${API}/password/reset-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code, password: p1 })
      });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        say(data.error || 'الكود مش صح أو انتهت صلاحيته. اطلب كود جديد.', true);
        return;
      }
      codePanel.hidden = true;
      say('اتغيّرت كلمة المرور، وكل الأجهزة اللي كانت داخلة خرجت. سجّل دخول بكلمة المرور الجديدة.');
      document.getElementById('login-email').value = email;
      document.getElementById('login-password').value = '';
      document.getElementById('login-password').focus();
    }catch(err){
      say('مش قادرين نوصل للسيرفر دلوقتي، جرّب تاني.', true);
    }finally{
      codeSubmit.disabled = false;
      codeSubmit.textContent = label;
    }
  });
})();

// A code that did not go out must not look like one that did: the banner keeps
// the member on the page and tells him to ask for another one, which is the
// endpoint that reports its own failures.
function showCodeSendFailure(){
  const banner = document.getElementById('verify-banner');
  if(!banner) return;
  banner.style.display = '';
  let line = document.getElementById('code-send-failed');
  if(!line){
    line = document.createElement('span');
    line.id = 'code-send-failed';
    line.style.cssText = 'display:block; margin-top:8px; color:#e0c496;';
    banner.appendChild(line);
  }
  line.textContent = 'مقدرناش نبعت الكود دلوقتي — اضغط «أكّد بريدك من هنا» واطلب كود جديد.';
}

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('register-error');
  errEl.classList.remove('show');
  const username = document.getElementById('register-username').value.trim();
  const email = document.getElementById('register-email').value.trim();
  const password = document.getElementById('register-password').value;
  const turnstileEl = document.getElementById('register-turnstile');
  const turnstile_token = botCheckToken(turnstileEl);
  const turnstile_error = botCheckErrors.get(turnstileEl) || '';
  if (!turnstile_token && !turnstile_error) {
    errEl.textContent = 'من فضلك أكمل التحقق من إنك مش روبوت.'; errEl.classList.add('show');
    if (botChecks.has(turnstileEl)) showBotCheckStall(turnstileEl); else syncBotChecks();
    return;
  }
  try{
    const res = await fetch(`${API}/register`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password, turnstile_token, turnstile_error: turnstile_error || undefined })
    });
    const data = await res.json();
    if(!res.ok){
      errEl.textContent = data.error || 'حصل خطأ، حاول تاني.'; errEl.classList.add('show');
      resetBotCheck(turnstileEl);
      return;
    }
    currentUser = data.user;
    renderAuthArea();
    closeAuthModal();
    document.getElementById('register-form').reset();
    resetBotCheck(turnstileEl);
    if(data.verification_required){
      if(data.code_sent === false){
        showCodeSendFailure();
      } else {
        location.href = '/verify';
      }
    }
  } catch(e){
    errEl.textContent = 'حصل خطأ في الاتصال، حاول تاني.'; errEl.classList.add('show');
    resetBotCheck(turnstileEl);
  }
});

/* ---------- composer modal ---------- */

function populateComposerCategories(){
  const sel = document.getElementById('composer-category');
  sel.innerHTML = CATEGORIES.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
}
populateComposerCategories();

function openComposer(){
  if(!currentUser){ openAuthModal('login'); return; }
  document.getElementById('composer-error').classList.remove('show');
  document.getElementById('composer-modal').classList.add('open');
}
function closeComposer(){
  document.getElementById('composer-modal').classList.remove('open');
}
document.getElementById('start-discussion-btn').addEventListener('click', openComposer);
document.getElementById('composer-modal-close').addEventListener('click', closeComposer);
document.querySelector('#composer-modal .modal-overlay').addEventListener('click', closeComposer);

document.getElementById('composer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('composer-error');
  errEl.classList.remove('show');
  const title = document.getElementById('composer-title').value.trim();
  const body = document.getElementById('composer-body').value.trim();
  const category = document.getElementById('composer-category').value;
  const imageInput = document.getElementById('composer-image');
  const imageStatus = document.getElementById('composer-image-status');
  const submitBtn = e.target.querySelector('button[type="submit"]');

  let imageUrl = null;
  let uploadedUrl = null;
  try{
    if (imageInput.files && imageInput.files[0]) {
      submitBtn.disabled = true;
      imageStatus.textContent = 'جاري رفع الصورة...';
      const fd = new FormData();
      fd.append('image', imageInput.files[0]);
      const upRes = await fetch(`${API}/upload-image`, { method: 'POST', credentials: 'include', body: fd });
      let upData = {};
      try { upData = await upRes.json(); } catch(e){ upData = {}; }
      if (!upRes.ok || !upData.url) {
        errEl.textContent = upData.error || 'تعذر رفع الصورة، حاول تاني.'; errEl.classList.add('show');
        submitBtn.disabled = false; imageStatus.textContent = ''; return;
      }
      imageUrl = upData.url;
      uploadedUrl = upData.url;
      imageStatus.textContent = 'الصورة اتحملت.';
    }

    const res = await fetch(`${API}/posts`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body, category, image_url: imageUrl })
    });
    let data = {};
    try { data = await res.json(); } catch(e){ data = {}; }
    submitBtn.disabled = false;
    if(!res.ok){ errEl.textContent = data.error || 'حصل خطأ، حاول تاني.'; errEl.classList.add('show'); imageStatus.textContent = ''; return; }
    document.getElementById('composer-form').reset();
    imageStatus.textContent = '';
    closeComposer();
    nextCursor = null;
    loadPosts(true);
    if(uploadedUrl) watchUploaded(uploadedUrl, () => loadPosts(true));
  } catch(e){
    submitBtn.disabled = false;
    imageStatus.textContent = '';
    errEl.textContent = 'حصل خطأ في الاتصال، حاول تاني.'; errEl.classList.add('show');
  }
});

document.addEventListener('keydown', (e) => {
  if(e.key === 'Escape'){ closeAuthModal(); closeComposer(); }
});

/* ---------- filters ---------- */

function renderFilters(){
  const el = document.getElementById('filters');
  const items = [{ label: 'أحدث النقاشات', value: null }, ...CATEGORIES.map(c => ({ label: c, value: c }))];
  el.innerHTML = items.map(i =>
    `<button class="pill${activeCategory === i.value ? ' active' : ''}" data-val="${i.value ? escapeHTML(i.value) : ''}">${escapeHTML(i.label)}</button>`
  ).join('');
  el.querySelectorAll('.pill').forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      activeCategory = items[idx].value;
      renderFilters();
      nextCursor = null;
      loadPosts(true);
    });
  });
}

/* ---------- posts feed ---------- */

function postCardHTML(p){
  const pinned = p.is_pinned ? ' pinned' : '';
  return `<div class="post-card${pinned}" data-href="/majlis-post?id=${p.id}">
    <div class="post-top">
      ${p.avatar_url
        ? `<img class="avatar" style="width:24px;height:24px;" src="${escapeHTML(uploadSrc(p.avatar_url))}" alt="">`
        : `<span class="avatar-fallback" style="width:24px;height:24px;font-size:.8rem;">${escapeHTML((p.username||'?').charAt(0))}</span>`}
      <a class="uname" href="/majlis-profile?u=${encodeURIComponent(p.username)}">${escapeHTML(p.username)}</a>${p.is_admin ? '<span class="founder-badge">👑 المؤسس</span>' : ''}
      <span class="dot">·</span>
      <span>${timeAgo(p.created_at)}</span>
      <span class="post-cat">${escapeHTML(p.category)}</span>
    </div>
    <h3>${escapeHTML(p.title)}</h3>
    <p class="excerpt">${escapeHTML(p.body)}</p>
    ${p.image_url ? `<img src="${escapeHTML(uploadSrc(p.image_url))}" alt="" style="width:100%; aspect-ratio:16/9; max-height:220px; object-fit:cover; border-radius:2px; margin-bottom:14px; display:block; background:var(--panel);" loading="lazy">` : ''}
    <div class="post-meta">
      <span class="stat">${HEART_ICON} ${p.like_count}</span>
      <span class="stat">${COMMENT_ICON} ${p.comment_count}</span>
    </div>
  </div>`;
}

async function loadPosts(reset){
  const listEl = document.getElementById('post-list');
  const emptyEl = document.getElementById('empty-state');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  if(reset){ listEl.innerHTML = ''; }

  const params = new URLSearchParams();
  if(activeCategory) params.set('category', activeCategory);
  if(nextCursor) params.set('cursor', nextCursor);

  try{
    const res = await fetch(`${API}/posts?${params.toString()}`);
    const data = await res.json();
    const posts = data.posts || [];
    nextCursor = data.next_cursor || null;

    if(reset && posts.length === 0){
      emptyEl.style.display = 'block';
    } else {
      emptyEl.style.display = 'none';
      listEl.insertAdjacentHTML('beforeend', posts.map(postCardHTML).join(''));
    }
    loadMoreWrap.style.display = nextCursor ? 'block' : 'none';
  } catch(e){
    if(reset){
      emptyEl.textContent = 'مقدرناش نجيب النقاشات دلوقتي — حاول تحدّث الصفحة.';
      emptyEl.style.display = 'block';
    }
  }
}

document.getElementById('load-more-btn').addEventListener('click', () => loadPosts(false));

/* ---------- init ---------- */

document.getElementById('post-list').addEventListener('click', (e) => {
  if(e.target.closest('a.uname')) return; // let the profile link navigate on its own
  const card = e.target.closest('.post-card');
  if(card && card.dataset.href) window.location.href = card.dataset.href;
});

renderFilters();
fetchSession();
loadPosts(true);
