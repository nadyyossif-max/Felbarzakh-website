const API = '/api/community';
let currentUser = null;
let activeStatus = 'pending';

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

async function fetchSession(){
  try{
    const res = await fetch(`${API}/session`, { credentials: 'include' });
    const data = await res.json();
    currentUser = data.user || null;
  } catch(e){ currentUser = null; }
}

/* ---------- gate + shell ---------- */

async function init(){
  await fetchSession();
  const main = document.getElementById('main-content');
  if(!currentUser || !currentUser.is_admin){
    main.innerHTML = `<p class="gate">الصفحة دي للإشراف بس.<br><a href="/majlis" class="btn" style="margin-top:16px;">رجوع لمجلس البرزخ</a></p>`;
    return;
  }
  main.innerHTML = `
    <div class="stats-row" id="stats-row"></div>
    <div class="view-switch">
      <button class="view-btn active" data-view="reports">البلاغات</button>
      <button class="view-btn" data-view="users">المستخدمين</button>
      <button class="view-btn" data-view="mail">إيميلات فشلت</button>
    </div>
    <div id="reports-section">
      <div class="tabs" id="tabs"></div>
      <div id="reports-list"></div>
    </div>
    <div id="users-section" style="display:none;"></div>
    <div id="mail-failures-section" style="display:none;"></div>
  `;
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b === btn));
      const view = btn.dataset.view;
      document.getElementById('reports-section').style.display = view === 'reports' ? '' : 'none';
      document.getElementById('users-section').style.display = view === 'users' ? '' : 'none';
      document.getElementById('mail-failures-section').style.display = view === 'mail' ? '' : 'none';
      if(view === 'users') loadUsers();
      if(view === 'mail') loadMailFailures();
    });
  });
  renderTabs();
  loadStats();
  loadReports();
}

function renderTabs(){
  const items = [
    { label: 'قيد المراجعة', value: 'pending' },
    { label: 'تمت المراجعة', value: 'resolved' },
    { label: 'تم التجاهل', value: 'dismissed' },
  ];
  document.getElementById('tabs').innerHTML = items.map(i =>
    `<button class="tab${activeStatus === i.value ? ' active' : ''}" data-val="${i.value}">${i.label}</button>`
  ).join('');
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      activeStatus = btn.dataset.val;
      renderTabs();
      loadReports();
    });
  });
}

/* ---------- stats ---------- */

async function loadStats(){
  try{
    const res = await fetch(`${API}/admin/stats`, { credentials: 'include' });
    const data = await res.json();
    const boxes = [
      { num: data.pending_reports, label: 'بلاغات قيد المراجعة' },
      { num: data.total_posts, label: 'منشورات ظاهرة' },
      { num: data.total_comments, label: 'تعليقات ظاهرة' },
      { num: data.total_users, label: 'مستخدمين' },
      { num: data.banned_users, label: 'محظورين' },
    ];
    document.getElementById('stats-row').innerHTML = boxes.map(b =>
      `<div class="stat-box"><div class="num">${b.num}</div><div class="label">${b.label}</div></div>`
    ).join('');
  } catch(e){}
}

/* ---------- reports ---------- */

function reportCardHTML(r){
  const typeLabel = r.target_type === 'post' ? 'منشور' : 'تعليق';
  const hiddenNow = !!r.target_hidden;
  const isPending = r.status === 'pending';
  return `<div class="report-card" data-id="${r.id}" data-target-type="${r.target_type}" data-target-id="${r.target_id}" data-author-id="${r.target_author_id || ''}">
    <div class="report-top">
      <span class="type-tag">${typeLabel}</span>
      ${hiddenNow ? '<span class="hidden-tag">مخفي حاليًا</span>' : ''}
      <span>بلّغ عنه: ${escapeHTML(r.reporter_username)}</span>
      <span>·</span>
      <span>كاتب المحتوى: ${r.target_author_username ? escapeHTML(r.target_author_username) : 'محذوف'}</span>
    </div>
    ${r.reason ? `<div class="report-reason">السبب: ${escapeHTML(r.reason)}</div>` : ''}
    <div class="report-preview">${r.target_preview ? escapeHTML(r.target_preview) : '(المحتوى الأصلي اتحذف)'}</div>
    <div class="report-actions">
      ${isPending ? `
        <button class="btn toggle-hide-btn">${hiddenNow ? 'إظهار المحتوى' : 'إخفاء المحتوى'}</button>
        <button class="btn btn-danger delete-btn">حذف نهائي</button>
        ${r.target_author_id ? `<button class="btn btn-danger ban-btn">حظر الكاتب</button>` : ''}
        <button class="btn resolve-btn">تحديد كمُراجَع</button>
        <button class="btn dismiss-btn">تجاهل البلاغ</button>
      ` : `<button class="btn reopen-btn">إرجاع لقيد المراجعة</button>`}
    </div>
  </div>`;
}

async function loadReports(){
  const container = document.getElementById('reports-list');
  container.innerHTML = `<p class="empty-state">بنجيب البلاغات...</p>`;
  try{
    const res = await fetch(`${API}/admin/reports?status=${activeStatus}`, { credentials: 'include' });
    const data = await res.json();
    const reports = data.reports || [];
    if(reports.length === 0){
      container.innerHTML = `<p class="empty-state">مفيش بلاغات في القسم ده دلوقتي.</p>`;
      return;
    }
    container.innerHTML = reports.map(reportCardHTML).join('');
    wireCardActions();
  } catch(e){
    container.innerHTML = `<p class="empty-state">مقدرناش نجيب البلاغات — حاول تحدّث الصفحة.</p>`;
  }
}

function wireCardActions(){
  document.querySelectorAll('.report-card').forEach(card => {
    const reportId = parseInt(card.dataset.id, 10);
    const targetType = card.dataset.targetType;
    const targetId = parseInt(card.dataset.targetId, 10);
    const authorId = card.dataset.authorId ? parseInt(card.dataset.authorId, 10) : null;

    card.querySelector('.toggle-hide-btn')?.addEventListener('click', async () => {
      const hiddenNow = card.querySelector('.hidden-tag') !== null;
      await moderateContent(targetType, targetId, !hiddenNow);
      loadReports(); loadStats();
    });
    card.querySelector('.delete-btn')?.addEventListener('click', async () => {
      if(!confirm('حذف نهائي للمحتوى ده؟ الإجراء ده مش قابل للتراجع.')) return;
      await deleteContent(targetType, targetId);
      loadReports(); loadStats();
    });
    card.querySelector('.ban-btn')?.addEventListener('click', async () => {
      if(!authorId) return;
      if(!confirm('حظر الكاتب ده من مجلس البرزخ؟')) return;
      await setBanned(authorId, true);
      loadReports(); loadStats();
    });
    card.querySelector('.resolve-btn')?.addEventListener('click', async () => {
      await setReportStatus(reportId, 'resolved');
      loadReports(); loadStats();
    });
    card.querySelector('.dismiss-btn')?.addEventListener('click', async () => {
      await setReportStatus(reportId, 'dismissed');
      loadReports(); loadStats();
    });
    card.querySelector('.reopen-btn')?.addEventListener('click', async () => {
      await setReportStatus(reportId, 'pending');
      loadReports(); loadStats();
    });
  });
}

/* ---------- mail failures ---------- */

async function loadMailFailures(){
  const container = document.getElementById('mail-failures-section');
  container.innerHTML = `<p class="empty-state">بنجيب السجل...</p>`;
  try{
    const res = await fetch(`${API}/admin/mail-failures`, { credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if(!res.ok){ container.innerHTML = `<p class="empty-state">${escapeHTML(data.error || 'مقدرناش نجيب السجل.')}</p>`; return; }
    const rows = data.failures || [];
    if(rows.length === 0){
      container.innerHTML = `<p class="empty-state">مفيش إيميلات فشلت. تمام.</p>`;
      return;
    }
    container.innerHTML = rows.map(f => `
      <div class="user-row">
        <div class="user-main">
          <span class="uname">${escapeHTML(f.email || '')}</span>
          <span class="user-tag">${f.kind === 'verify' ? 'كود تأكيد' : 'كود استعادة'}</span>
          <div class="user-meta">
            <span>${escapeHTML(f.username || '')}</span>
            <span>${escapeHTML(f.provider || 'بدون مزود')}</span>
            <span>محاولات: ${f.attempts ?? 0}</span>
            <span dir="ltr">${escapeHTML(f.created_at || '')}</span>
          </div>
          <div class="user-meta"><span dir="ltr">${escapeHTML((f.error || '').slice(0, 180))}</span></div>
        </div>
        <button class="btn mail-failure-done" data-id="${f.id}">تم</button>
      </div>
    `).join('');
    container.querySelectorAll('.mail-failure-done').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try{
          await fetch(`${API}/admin/mail-failures`, {
            method: 'PATCH', credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: parseInt(btn.dataset.id, 10) })
          });
          loadMailFailures();
        }catch(e){ btn.disabled = false; }
      });
    });
  }catch(e){
    container.innerHTML = `<p class="empty-state">حصل خطأ في الاتصال، جرّب تاني.</p>`;
  }
}

/* ---------- users ---------- */

function userRowHTML(u){
  const joined = u.created_at
    ? new Date(u.created_at + 'Z').toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' })
    : '';
  return `<div class="user-row">
    <div class="user-main">
      <a class="uname" href="/majlis-profile?u=${encodeURIComponent(u.username)}">${escapeHTML(u.username)}</a>
      ${u.is_admin ? '<span class="user-tag">أدمن</span>' : ''}
      ${u.is_banned ? '<span class="user-tag banned">محظور</span>' : ''}
      ${u.email_verified ? '' : '<span class="user-tag">بريد غير متأكد</span>'}
      <div class="user-meta">
        <span dir="ltr">${escapeHTML(u.email)}</span>
        <span>انضم: ${joined}</span>
        <span>منشورات: ${u.posts_count}</span>
        <span>تعليقات: ${u.comments_count}</span>
        <span>سمعة: ${u.reputation ?? 0}</span>
      </div>
    </div>
    ${u.is_admin ? '' : `<button class="btn ${u.is_banned ? '' : 'btn-danger'} user-ban-btn" data-id="${u.id}" data-ban="${u.is_banned ? '0' : '1'}">${u.is_banned ? 'إلغاء الحظر' : 'حظر'}</button>`}
    <button class="btn user-reset-btn" data-id="${u.id}" data-name="${escapeHTML(u.username)}">لينك استعادة</button>
    <button class="btn user-email-btn" data-id="${u.id}" data-name="${escapeHTML(u.username)}" data-email="${escapeHTML(u.email || '')}">تعديل البريد</button>
    <div class="user-reset-out" id="reset-out-${u.id}" hidden></div>
  </div>`;
}

async function loadUsers(){
  const container = document.getElementById('users-section');
  container.innerHTML = `<p class="empty-state">بنجيب المستخدمين...</p>`;
  try{
    const res = await fetch(`${API}/admin/users`, { credentials: 'include' });
    const data = await res.json();
    const users = data.users || [];
    if(users.length === 0){
      container.innerHTML = `<p class="empty-state">مفيش مستخدمين لسه.</p>`;
      return;
    }
    container.innerHTML = users.map(userRowHTML).join('');
    container.querySelectorAll('.user-ban-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const ban = btn.dataset.ban === '1';
        if(!confirm(ban ? 'حظر المستخدم ده من مجلس البرزخ؟' : 'إلغاء حظر المستخدم ده؟')) return;
        await setBanned(parseInt(btn.dataset.id, 10), ban);
        loadUsers(); loadStats();
      });
    });

    container.querySelectorAll('.user-email-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = parseInt(btn.dataset.id, 10);
        const current = btn.dataset.email || '';
        const next = prompt('البريد الإلكتروني الجديد لـ ' + (btn.dataset.name || '') + ' (هيتسجل إنه متأكد):', current);
        if(next === null) return;
        const email = next.trim().toLowerCase();
        if(!email) return;
        btn.disabled = true;
        try{
          const res = await fetch(`${API}/admin/users`, {
            method: 'PATCH', credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: id, email })
          });
          const data = await res.json().catch(() => ({}));
          if(!res.ok){ alert(data.error || 'مقدرناش نحفظ البريد.'); return; }
          loadUsers();
        }catch(e){
          alert('حصل خطأ في الاتصال، جرّب تاني.');
        }finally{
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('.user-reset-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = parseInt(btn.dataset.id, 10);
        const name = btn.dataset.name || '';
        const box = document.getElementById(`reset-out-${id}`);
        btn.disabled = true;
        btn.textContent = 'بيتولّد...';
        try{
          const res = await fetch(`${API}/admin/reset-link`, {
            method: 'POST', credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: id })
          });
          const data = await res.json();
          if(!res.ok || !data.url){
            alert(data.error || 'مقدرناش نولّد اللينك.');
            return;
          }
          box.hidden = false;
          box.innerHTML = `
            <input type="text" readonly value="${escapeHTML(data.url)}">
            <button class="btn reset-copy-btn" type="button">نسخ اللينك</button>
            <button class="btn reset-close-btn" type="button">قفل</button>
            <span class="reset-note">لينك لإعادة تعيين كلمة مرور ${escapeHTML(name)} — صالح ${data.minutes} دقيقة وباستخدام واحد. ابعتهوله بنفسك على واتساب أو تليجرام. لما يستخدمه كل الأجهزة اللي داخلة بحسابه هتخرج.</span>`;
          const input = box.querySelector('input');
          input.focus(); input.select();
          box.querySelector('.reset-copy-btn').addEventListener('click', async () => {
            input.select();
            try{ await navigator.clipboard.writeText(data.url); }catch(e){ document.execCommand('copy'); }
          });
          box.querySelector('.reset-close-btn').addEventListener('click', () => { box.hidden = true; });
        }catch(e){
          alert('حصل خطأ في الاتصال، جرّب تاني.');
        }finally{
          btn.disabled = false;
          btn.textContent = 'لينك استعادة';
        }
      });
    });
  } catch(e){
    container.innerHTML = `<p class="empty-state">مقدرناش نجيب المستخدمين — حاول تحدّث الصفحة.</p>`;
  }
}

/* ---------- actions ---------- */

async function moderateContent(targetType, targetId, hide){
  const endpoint = targetType === 'post' ? '/admin/posts' : '/admin/comments';
  const key = targetType === 'post' ? 'post_id' : 'comment_id';
  try{
    await fetch(`${API}${endpoint}`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: targetId, is_hidden: hide })
    });
  } catch(e){}
}

async function deleteContent(targetType, targetId){
  try{
    if(targetType === 'post'){
      await fetch(`${API}/posts/${targetId}`, { method: 'DELETE', credentials: 'include' });
    } else {
      await fetch(`${API}/comments`, {
        method: 'DELETE', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment_id: targetId })
      });
    }
  } catch(e){}
}

async function setBanned(userId, isBanned){
  try{
    await fetch(`${API}/admin/users`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, is_banned: isBanned })
    });
  } catch(e){}
}

async function setReportStatus(reportId, status){
  try{
    await fetch(`${API}/admin/reports`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report_id: reportId, status })
    });
  } catch(e){}
}

init();
