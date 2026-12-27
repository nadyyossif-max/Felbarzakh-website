document.getElementById('year').textContent = new Date().getFullYear();

(function(){
  const navEl = document.querySelector('nav');
  const onScroll = () => navEl.classList.toggle('scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

(function(){
  const items = document.querySelectorAll('.reveal');
  const io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if(entry.isIntersecting){ entry.target.classList.add('in-view'); io.unobserve(entry.target); }
    });
  }, { threshold: .1, rootMargin: '0px 0px -50px 0px' });
  items.forEach(el => io.observe(el));
})();

let portfolioData = null;
let activeSection = 'الكل';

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

function renderFilters(){
  const container = document.getElementById('filters');
  const sectionTitles = ['الكل', ...portfolioData.sections.map(s => s.title)];
  container.innerHTML = sectionTitles.map(t =>
    `<button class="pill${t===activeSection ? ' active':''}" data-sec="${escapeHTML(t)}">${escapeHTML(t)}</button>`
  ).join('');
  container.querySelectorAll('.pill').forEach(btn => {
    btn.addEventListener('click', () => {
      activeSection = btn.dataset.sec;
      renderFilters();
      renderGrid();
    });
  });
}

function allItemsFlat(){
  const flat = [];
  portfolioData.sections.forEach(sec => {
    sec.items.forEach(item => flat.push({ ...item, sectionTitle: sec.title }));
  });
  return flat;
}

function cardHTML(item){
  const excerpt = (item.full_text || '').slice(0, 160).trim() + '…';
  const skillsHTML = (item.skills || []).slice(0, 3).map(s => `<span class="skill-chip">${escapeHTML(s)}</span>`).join('');
  return `<div class="p-card" data-id="${item.id}">
    <span class="subcat">${escapeHTML(item.subcategory || item.sectionTitle)}</span>
    <h3>${escapeHTML(item.title)}</h3>
    ${item.meta ? `<div class="meta">${escapeHTML(item.meta)}</div>` : ''}
    <p class="excerpt">${escapeHTML(excerpt)}</p>
    <div class="skill-chips">${skillsHTML}</div>
    <span class="read-btn">اقرأ النص كامل ↗</span>
  </div>`;
}

function renderGrid(){
  const container = document.getElementById('portfolio-container');
  const items = allItemsFlat().filter(it => activeSection === 'الكل' || it.sectionTitle === activeSection);
  container.innerHTML = items.map(cardHTML).join('');
  container.querySelectorAll('.p-card').forEach(card => {
    card.addEventListener('click', () => openModal(card.dataset.id));
  });
}

function openModal(id){
  const item = allItemsFlat().find(it => it.id === id);
  if(!item) return;
  document.getElementById('modal-subcat').textContent = item.subcategory || item.sectionTitle || '';
  document.getElementById('modal-title').textContent = item.title || '';
  document.getElementById('modal-meta').textContent = item.meta || '';
  document.getElementById('modal-skills').innerHTML = (item.skills || []).map(s => `<span class="skill-chip">${escapeHTML(s)}</span>`).join('');
  const challengeEl = document.getElementById('modal-challenge');
  if(item.creative_challenge){ challengeEl.textContent = item.creative_challenge; challengeEl.style.display = 'block'; }
  else { challengeEl.style.display = 'none'; }
  document.getElementById('modal-fulltext').textContent = item.full_text || '';
  const noteEl = document.getElementById('modal-note');
  if(item.note){ noteEl.textContent = item.note; noteEl.style.display = 'block'; }
  else { noteEl.style.display = 'none'; }
  document.getElementById('p-modal').classList.add('open');
  document.querySelector('.p-modal-box').scrollTop = 0;
}

function closeModal(){
  document.getElementById('p-modal').classList.remove('open');
}

document.getElementById('p-modal-close').addEventListener('click', closeModal);
document.querySelector('.p-modal-overlay').addEventListener('click', closeModal);
document.addEventListener('keydown', (e) => { if(e.key === 'Escape') closeModal(); });

fetch('/content/portfolio.json').then(r => r.json()).then(data => {
  portfolioData = data;
  renderFilters();
  renderGrid();
}).catch(e => console.error('failed to load portfolio.json', e));
