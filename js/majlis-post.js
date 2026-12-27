document.getElementById('year').textContent = new Date().getFullYear();

const API = '/api/community';
const postId = new URLSearchParams(window.location.search).get('id');

let currentUser = null;
let postData = null;
let commentsData = [];

const CATEGORIES = ['نقاش', 'اقتراح حلقة', 'مناقشة حلقة', 'فكرة', 'سؤال', 'كتاب / فيلم / موسيقى', 'أخرى'];

function openEditPostModal(){
  const sel = document.getElementById('edit-post-category');
  sel.innerHTML = CATEGORIES.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
  sel.value = postData.category;
  document.getElementById('edit-post-title').value = postData.title;
  document.getElementById('edit-post-body').value = postData.body;
  document.getElementById('edit-post-error').classList.remove('show');
  document.getElementById('edit-post-modal').classList.add('open');
}
function closeEditPostModal(){
  document.getElementById('edit-post-modal').classList.remove('open');
}
document.getElementById('edit-post-modal-close').addEventListener('click', closeEditPostModal);
document.querySelector('#edit-post-modal .modal-overlay').addEventListener('click', closeEditPostModal);
document.addEventListener('keydown', (e) => { if(e.key === 'Escape') closeEditPostModal(); });

document.getElementById('edit-post-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('edit-post-error');
  errEl.classList.remove('show');
  const submitBtn = e.target.querySelector('button[type="submit"]');
  const payload = {
    title: document.getElementById('edit-post-title').value.trim(),
    body: document.getElementById('edit-post-body').value.trim(),
    category: document.getElementById('edit-post-category').value,
    related_episode_slug: postData.related_episode_slug || null,
    related_article_slug: postData.related_article_slug || null
  };
  try{
    submitBtn.disabled = true;
    const res = await fetch(`${API}/posts/${postId}`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    submitBtn.disabled = false;
    if(!res.ok){ errEl.textContent = data.error || 'حصل خطأ، حاول تاني.'; errEl.classList.add('show'); return; }
    postData.title = payload.title;
    postData.body = payload.body;
    postData.category = payload.category;
    closeEditPostModal();
    renderPage();
  } catch(err){
    submitBtn.disabled = false;
    errEl.textContent = 'حصل خطأ في الاتصال، حاول تاني.'; errEl.classList.add('show');
  }
});

const HEART_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 20.5s-7.5-4.6-9.7-9C.8 8 2 4.7 5.2 4c2.1-.5 3.9.4 4.9 1.9C11.1 4.4 12.9 3.5 15 4c3.2.7 4.4 4 3 7.5-2.2 4.4-6 9-6 9z"/></svg>';
const FLAG_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 21V4h13l-3 4 3 4H5"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/></svg>';
const REPLY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 17l-5-5 5-5M4 12h11a5 5 0 0 1 5 5v2"/></svg>';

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

function avatarHTML(username, avatarUrl, sizeClass){
  return avatarUrl
    ? `<img class="avatar ${sizeClass||''}" src="${escapeHTML(avatarUrl)}" alt="">`
    : `<span class="avatar-fallback ${sizeClass||''}">${escapeHTML((username||'?').charAt(0))}</span>`;
}

async function fetchSession(){
  try{
    const res = await fetch(`${API}/session`, { credentials: 'include' });
    const data = await res.json();
    currentUser = data.user || null;
  } catch(e){ currentUser = null; }
}

/* ---------- render ---------- */

function renderPage(){
  const main = document.getElementById('main-content');
  if(!postData){
    main.innerHTML = `<p class="empty-state">المنشور ده مش موجود، أو اتحذف.<br><a href="/majlis" class="btn btn-ghost" style="margin-top:16px;">رجوع لمجلس البرزخ</a></p>`;
    return;
  }
  const p = postData;
  const canDeletePost = currentUser && (currentUser.id === p.user_id || currentUser.is_admin);

  main.innerHTML = `
    <div class="post-top">
      ${avatarHTML(p.username, p.avatar_url)}
      <a class="uname" href="/majlis-profile?u=${encodeURIComponent(p.username)}">${escapeHTML(p.username)}</a>${p.is_admin ? '<span class="founder-badge">👑 المؤسس</span>' : ''}
      <span class="dot">·</span>
      <span>${timeAgo(p.created_at)}</span>
      <span class="post-cat">${escapeHTML(p.category)}</span>
    </div>
    <h1 id="post-title">${escapeHTML(p.title)}</h1>
    ${p.image_url ? `<img src="${escapeHTML(uploadSrc(p.image_url))}" alt="" style="width:100%; aspect-ratio:16/9; max-height:480px; object-fit:cover; border-radius:2px; margin-bottom:24px; display:block; background:var(--panel);" loading="lazy">` : ''}
    <div id="post-body">${escapeHTML(p.body)}</div>
    <div class="post-actions">
      <div class="reaction-bar" data-target-type="post" data-target-id="${p.id}">
        <button class="reaction-btn${p.my_reaction === 'مفيد' ? ' active' : ''}" data-type="مفيد" title="مفيد">💡</button>
        <button class="reaction-btn${p.my_reaction === 'مثير_للتفكير' ? ' active' : ''}" data-type="مثير_للتفكير" title="مثير للتفكير">🤔</button>
        <button class="reaction-btn${p.my_reaction === 'اتفق' ? ' active' : ''}" data-type="اتفق" title="أتفق">❤️</button>
        <button class="reaction-btn${p.my_reaction === 'مختلف_عليه' ? ' active' : ''}" data-type="مختلف_عليه" title="مختلف عليه">🧐</button>
        <span class="reaction-total">${p.like_count}</span>
      </div>
      <button class="icon-btn" id="report-post-btn">${FLAG_ICON} إبلاغ</button>
      ${currentUser && currentUser.is_admin ? `<button class="icon-btn spacer" id="pin-post-btn">${p.is_pinned ? '📌 إلغاء التثبيت' : '📌 تثبيت المنشور'}</button>` : ''}
      ${canDeletePost ? `<button class="icon-btn spacer" id="edit-post-btn">✏️ تعديل</button>` : ''}
      ${canDeletePost ? `<button class="icon-btn danger spacer" id="delete-post-btn">${TRASH_ICON} حذف</button>` : ''}
    </div>

    <h2 class="section-title">التعليقات (${commentsData.filter(c => !c.parent_comment_id).length + commentsData.filter(c => c.parent_comment_id).length})</h2>
    <div id="comment-form-area"></div>
    <div id="comments-container"></div>
  `;

  document.querySelectorAll('.reaction-bar[data-target-type="post"] .reaction-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const bar = btn.closest('.reaction-bar');
      toggleReaction(bar.dataset.targetType, parseInt(bar.dataset.targetId, 10), btn.dataset.type, bar);
    });
  });
  document.getElementById('report-post-btn').addEventListener('click', () => reportContent('post', p.id));
  if(canDeletePost){
    document.getElementById('delete-post-btn').addEventListener('click', deletePost);
    document.getElementById('edit-post-btn').addEventListener('click', openEditPostModal);
  }

  const pinBtn = document.getElementById('pin-post-btn');
  if(pinBtn){
    pinBtn.addEventListener('click', togglePin);
  }

  renderCommentFormArea();
  renderComments();
}

function renderCommentFormArea(){
  const el = document.getElementById('comment-form-area');
  if(currentUser){
    el.innerHTML = `
      <div class="comment-form">
        <p class="form-error" id="comment-error"></p>
        <textarea id="comment-body" placeholder="اكتب تعليقك..." maxlength="3000"></textarea>
        <button class="btn btn-primary" id="submit-comment-btn">أضف تعليق</button>
      </div>`;
    document.getElementById('submit-comment-btn').addEventListener('click', () => submitComment(null));
  } else {
    el.innerHTML = `
      <div class="login-prompt">
        <span>لازم تسجل دخول عشان تشارك بتعليق.</span>
        <a href="/majlis" class="btn btn-ghost">تسجيل الدخول</a>
      </div>`;
  }
}

function commentHTML(c, isReply){
  const canDelete = currentUser && (currentUser.id === c.user_id || currentUser.is_admin);
  return `<div class="comment" data-id="${c.id}">
    <div class="post-top" style="margin-bottom:0;">
      ${avatarHTML(c.username, c.avatar_url, 'avatar-sm')}
      <a class="uname" href="/majlis-profile?u=${encodeURIComponent(c.username)}">${escapeHTML(c.username)}</a>${c.is_admin ? '<span class="founder-badge">👑 المؤسس</span>' : ''}
      <span class="dot">·</span>
      <span>${timeAgo(c.created_at)}</span>
    </div>
    <div class="c-body" id="c-body-${c.id}">${escapeHTML(c.body)}</div>
    <div class="c-actions">
      <div class="reaction-bar compact" data-target-type="comment" data-target-id="${c.id}">
        <button class="reaction-btn${c.my_reaction === 'مفيد' ? ' active' : ''}" data-type="مفيد" title="مفيد">💡</button>
        <button class="reaction-btn${c.my_reaction === 'مثير_للتفكير' ? ' active' : ''}" data-type="مثير_للتفكير" title="مثير للتفكير">🤔</button>
        <button class="reaction-btn${c.my_reaction === 'اتفق' ? ' active' : ''}" data-type="اتفق" title="أتفق">❤️</button>
        <button class="reaction-btn${c.my_reaction === 'مختلف_عليه' ? ' active' : ''}" data-type="مختلف_عليه" title="مختلف عليه">🧐</button>
        <span class="reaction-total">${c.like_count}</span>
      </div>
      ${!isReply ? `<button class="icon-btn reply-btn" data-id="${c.id}">${REPLY_ICON} رد</button>` : ''}
      ${canDelete ? `<button class="icon-btn edit-comment-btn" data-id="${c.id}">✏️</button>` : ''}
      <button class="icon-btn report-comment-btn" data-id="${c.id}">${FLAG_ICON}</button>
      ${canDelete ? `<button class="icon-btn danger delete-comment-btn" data-id="${c.id}">${TRASH_ICON}</button>` : ''}
    </div>
    ${!isReply ? `<div class="reply-form" id="reply-form-${c.id}">
      <textarea placeholder="اكتب ردك..." maxlength="3000"></textarea>
      <button class="btn btn-primary" style="padding:9px 20px; font-size:.82rem;" data-parent="${c.id}">إرسال الرد</button>
    </div>` : ''}
  </div>`;
}

function renderComments(){
  const container = document.getElementById('comments-container');
  const topLevel = commentsData.filter(c => !c.parent_comment_id);

  if(topLevel.length === 0){
    container.innerHTML = `<p class="empty-state">لسه مفيش تعليقات — كن أول من يعلّق.</p>`;
    return;
  }

  container.innerHTML = topLevel.map(c => {
    const replies = commentsData.filter(r => r.parent_comment_id === c.id);
    const repliesHTML = replies.length
      ? `<div class="replies">${replies.map(r => commentHTML(r, true)).join('')}</div>`
      : '';
    return commentHTML(c, false) + repliesHTML;
  }).join('');

  container.querySelectorAll('.reaction-bar[data-target-type="comment"] .reaction-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const bar = btn.closest('.reaction-bar');
      toggleReaction(bar.dataset.targetType, parseInt(bar.dataset.targetId, 10), btn.dataset.type, bar);
    });
  });
  container.querySelectorAll('.report-comment-btn').forEach(btn => {
    btn.addEventListener('click', () => reportContent('comment', parseInt(btn.dataset.id, 10)));
  });
  container.querySelectorAll('.edit-comment-btn').forEach(btn => {
    btn.addEventListener('click', () => startEditComment(parseInt(btn.dataset.id, 10)));
  });
  container.querySelectorAll('.delete-comment-btn').forEach(btn => {
    btn.addEventListener('click', () => deleteComment(parseInt(btn.dataset.id, 10)));
  });
  container.querySelectorAll('.reply-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if(!currentUser){ window.location.href = '/majlis'; return; }
      const form = document.getElementById(`reply-form-${btn.dataset.id}`);
      form.classList.toggle('open');
    });
  });
  container.querySelectorAll('.reply-form button[data-parent]').forEach(btn => {
    btn.addEventListener('click', () => {
      const parentId = parseInt(btn.dataset.parent, 10);
      const textarea = btn.closest('.reply-form').querySelector('textarea');
      submitComment(parentId, textarea);
    });
  });
}

/* ---------- actions ---------- */

async function toggleReaction(targetType, targetId, reactionType, barEl){
  if(!currentUser){ window.location.href = '/majlis'; return; }
  try{
    const res = await fetch(`${API}/likes`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_type: targetType, target_id: targetId, reaction_type: reactionType })
    });
    const data = await res.json();
    if(!res.ok) return;
    barEl.querySelectorAll('.reaction-btn').forEach(b => b.classList.toggle('active', b.dataset.type === data.reaction));
    const totalEl = barEl.querySelector('.reaction-total');
    if(totalEl) totalEl.textContent = data.total;
  } catch(e){}
}

async function reportContent(targetType, targetId){
  if(!currentUser){ window.location.href = '/majlis'; return; }
  if(!confirm('تأكيد الإبلاغ عن المحتوى ده؟')) return;
  try{
    await fetch(`${API}/reports`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_type: targetType, target_id: targetId })
    });
    alert('تم الإبلاغ، شكرًا لك.');
  } catch(e){
    alert('حصل خطأ، حاول تاني.');
  }
}

async function deletePost(){
  if(!confirm('متأكد إنك عايز تحذف المنشور ده؟ الإجراء ده مش قابل للتراجع.')) return;
  try{
    const res = await fetch(`${API}/posts/${postId}`, { method: 'DELETE', credentials: 'include' });
    if(res.ok){ window.location.href = '/majlis'; }
  } catch(e){}
}

async function togglePin(){
  const willPin = !postData.is_pinned;
  try{
    const res = await fetch(`${API}/admin/posts`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ post_id: postId, is_pinned: willPin })
    });
    if(res.ok){
      postData.is_pinned = willPin;
      renderPage();
    }
  } catch(e){}
}

async function deleteComment(commentId){
  if(!confirm('متأكد إنك عايز تحذف التعليق ده؟')) return;
  try{
    const res = await fetch(`${API}/comments`, {
      method: 'DELETE', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment_id: commentId })
    });
    if(res.ok){
      commentsData = commentsData.filter(c => c.id !== commentId && c.parent_comment_id !== commentId);
      renderComments();
    }
  } catch(e){}
}

function startEditComment(id){
  const c = commentsData.find(x => x.id === id);
  if(!c) return;
  const bodyEl = document.getElementById(`c-body-${id}`);
  bodyEl.innerHTML = `<div class="field" style="margin:0 0 8px;">
    <textarea id="edit-c-textarea-${id}" maxlength="3000"></textarea>
  </div>
  <div style="display:flex; gap:8px;">
    <button class="btn btn-primary" style="padding:8px 18px; font-size:.8rem;" id="save-c-${id}">حفظ</button>
    <button class="icon-btn" id="cancel-c-${id}">إلغاء</button>
  </div>`;
  document.getElementById(`edit-c-textarea-${id}`).value = c.body;
  document.getElementById(`save-c-${id}`).addEventListener('click', () => saveEditComment(id));
  document.getElementById(`cancel-c-${id}`).addEventListener('click', () => renderComments());
}

async function saveEditComment(id){
  const textarea = document.getElementById(`edit-c-textarea-${id}`);
  const newBody = textarea.value.trim();
  if(!newBody) return;
  try{
    const res = await fetch(`${API}/comments`, {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment_id: id, body: newBody })
    });
    if(res.ok){
      const c = commentsData.find(x => x.id === id);
      if(c) c.body = newBody;
      renderComments();
    }
  } catch(e){}
}

async function submitComment(parentId, textareaEl){
  const textarea = textareaEl || document.getElementById('comment-body');
  const errEl = parentId ? null : document.getElementById('comment-error');
  const body = textarea.value.trim();
  if(errEl) errEl.classList.remove('show');
  if(body.length < 1){ return; }
  try{
    const res = await fetch(`${API}/comments`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ post_id: parseInt(postId, 10), body, parent_comment_id: parentId })
    });
    const data = await res.json();
    if(!res.ok){
      if(errEl){ errEl.textContent = data.error || 'حصل خطأ، حاول تاني.'; errEl.classList.add('show'); }
      return;
    }
    textarea.value = '';
    await loadComments();
    renderComments();
  } catch(e){
    if(errEl){ errEl.textContent = 'حصل خطأ في الاتصال، حاول تاني.'; errEl.classList.add('show'); }
  }
}

/* ---------- load ---------- */

async function loadPost(){
  const res = await fetch(`${API}/posts/${postId}`);
  if(!res.ok){ postData = null; return; }
  const data = await res.json();
  postData = data.post;
}

async function loadComments(){
  const res = await fetch(`${API}/comments?post_id=${postId}`);
  if(!res.ok){ commentsData = []; return; }
  const data = await res.json();
  commentsData = data.comments || [];
}

async function init(){
  if(!postId){
    document.getElementById('main-content').innerHTML = `<p class="empty-state">رابط منشور غير صالح.<br><a href="/majlis" class="btn btn-ghost" style="margin-top:16px;">رجوع لمجلس البرزخ</a></p>`;
    return;
  }
  await fetchSession();
  await loadPost();
  if(postData){ await loadComments(); }
  renderPage();
}

init();
