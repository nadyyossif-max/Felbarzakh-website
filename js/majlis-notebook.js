document.getElementById('year').textContent = new Date().getFullYear();
const API = '/api/community';

const KIND_META = {
  post: { label: 'نقاش', icon: '💬' },
  comment: { label: 'تعليق', icon: '💬' },
  episode: { label: 'حلقة', icon: '🎬' },
  article: { label: 'مقال', icon: '📝' },
  link: { label: 'رابط', icon: '🔗' },
  quote: { label: 'اقتباس', icon: '✒️' },
};

let currentFilter = 'الكل';
let allSaves = [];
let isOwnNotebook = false;
let viewingUsername = null;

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

function entryTitle(s){
  if (s.target_type === 'post') return s.post_title || 'نقاش محذوف';
  if (s.target_type === 'comment') return (s.comment_body || '').slice(0, 80) || 'تعليق محذوف';
  return s.title || '(بلا عنوان)';
}

function entryLink(s){
  if (s.target_type === 'post') return `/majlis-post?id=${s.target_id}`;
  if (s.target_type === 'comment') return `/majlis-post?id=${s.target_id}`;
  return s.url || null;
}

function entryHTML(s){
  const meta = KIND_META[s.target_type] || { label: s.target_type, icon: '📌' };
  const rawLink = entryLink(s);
  // A link the member typed is shown as a link only when it is http(s) or a
  // path on this site, and it is escaped like everything else: the notebook is
  // public, so this value is markup on a page other people open.
  const link = rawLink && /^(https?:\/\/|\/)/i.test(rawLink) ? escapeHTML(rawLink) : null;
  const title = escapeHTML(entryTitle(s));
  return `<div class="entry" data-id="${s.id}">
    ${isOwnNotebook ? `<button class="remove-btn" data-id="${s.id}" title="حذف">✕</button>` : ''}
    <span class="kind-tag">${meta.icon} ${meta.label}</span>
    <h3>${link ? `<a class="entry-link" href="${link}" target="${s.target_type==='link' ? '_blank' : '_self'}" rel="noopener">${title}</a>` : title}</h3>
    ${s.note ? `<div class="entry-note">${escapeHTML(s.note)}</div>` : ''}
    <div class="entry-date">${new Date(s.created_at + 'Z').toLocaleDateString('ar-EG')}</div>
  </div>`;
}

function renderFilters(){
  const types = ['الكل', ...new Set(allSaves.map(s => s.target_type))];
  const container = document.getElementById('notebook-filters');
  container.innerHTML = types.map(t => {
    const label = t === 'الكل' ? 'الكل' : (KIND_META[t]?.label || t);
    return `<button class="pill${currentFilter === t ? ' active' : ''}" data-type="${t}">${label}</button>`;
  }).join('');
  container.querySelectorAll('.pill').forEach(btn => {
    btn.addEventListener('click', () => { currentFilter = btn.dataset.type; renderFilters(); renderList(); });
  });
}

function renderList(){
  const list = currentFilter === 'الكل' ? allSaves : allSaves.filter(s => s.target_type === currentFilter);
  const el = document.getElementById('notebook-entries');
  el.innerHTML = list.length ? `<div class="entry-list">${list.map(entryHTML).join('')}</div>` : '<p class="empty-state">مفيش حاجة محفوظة هنا لسه.</p>';
  el.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', () => removeEntry(parseInt(btn.dataset.id, 10)));
  });
}

async function removeEntry(id){
  try{
    await fetch(`${API}/saves`, {
      method: 'DELETE', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ save_id: id })
    });
    allSaves = allSaves.filter(s => s.id !== id);
    renderFilters();
    renderList();
  } catch(e){}
}

function setupAddForm(){
  const toggleBtn = document.getElementById('add-toggle-btn');
  const form = document.getElementById('add-form');
  toggleBtn.addEventListener('click', () => form.classList.toggle('collapsed'));

  let selectedType = 'quote';
  const pills = document.querySelectorAll('.type-pill');
  pills.forEach(p => p.addEventListener('click', () => {
    pills.forEach(x => x.classList.remove('active'));
    p.classList.add('active');
    selectedType = p.dataset.type;
    document.getElementById('field-url').style.display = selectedType === 'link' ? 'block' : 'none';
  }));

  document.getElementById('notebook-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('add-error');
    errEl.style.display = 'none';
    const title = document.getElementById('add-title').value.trim();
    const url = document.getElementById('add-url').value.trim();
    const note = document.getElementById('add-note').value.trim();
    try{
      const res = await fetch(`${API}/saves`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_type: selectedType, title, url: url || undefined, note: note || undefined })
      });
      const data = await res.json();
      if(!res.ok){ errEl.textContent = data.error || 'حصل خطأ.'; errEl.style.display = 'block'; return; }
      document.getElementById('notebook-form').reset();
      form.classList.add('collapsed');
      await loadSaves(viewingUsername);
    } catch(e){
      errEl.textContent = 'حصل خطأ في الاتصال.'; errEl.style.display = 'block';
    }
  });
}

async function loadSaves(username){
  const res = await fetch(`${API}/saves?username=${encodeURIComponent(username)}`);
  const data = await res.json();
  allSaves = data.saves || [];
  renderFilters();
  renderList();
}

async function init(){
  const params = new URLSearchParams(window.location.search);
  const targetUsername = params.get('u');

  let session;
  try {
    const res = await fetch(`${API}/session`, { credentials: 'include' });
    session = await res.json();
  } catch { session = { user: null }; }

  viewingUsername = targetUsername || (session.user ? session.user.username : null);

  if (!viewingUsername) {
    document.getElementById('main-content').innerHTML =
      `<p class="empty-state">لازم تسجل دخول الأول عشان تشوف دفترك.<br><br><a class="btn btn-primary" href="/majlis">روح لمجلس البرزخ ↗</a></p>`;
    return;
  }

  isOwnNotebook = !!(session.user && session.user.username === viewingUsername);

  document.getElementById('main-content').innerHTML = `
    <div class="page-head">
      <div class="threshold"><span>مساحة شخصية</span></div>
      <h1>دفتر البرزخ${isOwnNotebook ? '' : ` — ${escapeHTML(viewingUsername)}`}</h1>
      <p>مكان هادئ يُحتفظ فيه بالأفكار، الأسئلة، الاقتباسات، والروابط اللي تستاهل الرجوع لها${isOwnNotebook ? '' : '.'}${isOwnNotebook ? ' — مع ملاحظة بسيطة لو حبيت.' : ''}</p>
      <p class="notebook-visibility">العناوين والروابط في الدفتر ظاهرة لأي حد يفتح الصفحة. الملاحظة اللي بتكتبها تحت بتظهرلك إنت بس.</p>
    </div>

    ${isOwnNotebook ? `
    <div class="add-form collapsed" id="add-form">
      <button class="add-toggle" id="add-toggle-btn">+ أضف حاجة جديدة للدفتر</button>
      <div class="fields">
        <form id="notebook-form">
          <p class="form-error" id="add-error"></p>
          <div class="type-pills">
            <button type="button" class="type-pill active" data-type="quote">✒️ اقتباس</button>
            <button type="button" class="type-pill" data-type="link">🔗 رابط</button>
            <button type="button" class="type-pill" data-type="episode">🎬 حلقة</button>
            <button type="button" class="type-pill" data-type="article">📝 مقال</button>
          </div>
          <div class="field"><label>العنوان / النص</label><input type="text" id="add-title" required maxlength="200"></div>
          <div class="field" id="field-url" style="display:none;"><label>الرابط (اختياري)</label><input type="url" id="add-url" placeholder="https://..."></div>
          <div class="field"><label>ملاحظتك (اختياري — بتظهرلك إنت بس)</label><textarea id="add-note" maxlength="500" placeholder="مثلًا: حفظت الفكرة دي لأني عايز أبحث أكتر في..."></textarea></div>
          <button type="submit" class="btn btn-primary">حفظ في الدفتر</button>
        </form>
      </div>
    </div>` : ''}

    <div class="filters" id="notebook-filters"></div>
    <div id="notebook-entries"><p class="empty-state">جاري التحميل...</p></div>
  `;

  if (isOwnNotebook) setupAddForm();
  await loadSaves(viewingUsername);
}

init();
