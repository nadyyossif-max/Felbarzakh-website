document.getElementById('year').textContent = new Date().getFullYear();

/* nav shrinks + gains a hairline border once the user scrolls past the hero */
(function(){
  const navEl = document.querySelector('nav');
  const onScroll = () => navEl.classList.toggle('scrolled', window.scrollY > 60);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

/* mobile hamburger menu */
(function(){
  const toggle = document.getElementById('nav-toggle');
  const list = document.getElementById('nav-list');
  if(!toggle || !list) return;
  toggle.addEventListener('click', () => {
    const isOpen = list.classList.toggle('open');
    toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    toggle.textContent = isOpen ? '✕' : '☰';
  });
  list.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', () => {
      list.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = '☰';
    });
  });
})();

/* مجلس البرزخ — auth status shown right in the homepage nav */
(function(){
  const box = document.getElementById('home-auth');
  if(!box) return;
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
  function renderLoggedOut(){
    box.innerHTML = `<a class="auth-btn" href="/majlis">دخول</a><a class="auth-btn primary" href="/majlis">إنشاء حساب</a>`;
  }
  function renderLoggedIn(user){
    box.innerHTML = `<a class="who" href="/majlis-profile?u=${encodeURIComponent(user.username)}">${escapeHTML(user.username)}</a><a class="auth-btn" href="/majlis">مجلس البرزخ</a>`;
  }
  fetch('/api/community/session', { credentials: 'include' })
    .then(r => r.json())
    .then(data => { data && data.user ? renderLoggedIn(data.user) : renderLoggedOut(); })
    .catch(() => renderLoggedOut());
})();

/* manual identity image — loads /images/identity-placeholder.jpg if present,
   otherwise the section keeps its elegant black placeholder look (no broken icon) */
(function(){
  const bg = document.getElementById('identity-shot-bg');
  if(!bg) return;
  const probe = new Image();
  probe.onload = () => {
    bg.style.backgroundImage = "url('/images/identity-placeholder.webp')";
    bg.classList.add('loaded');
  };
  probe.onerror = () => {}; /* keep default gradient placeholder, do nothing */
  probe.src = '/images/identity-placeholder.webp';
})();

/* scroll reveal for .reveal elements — respects prefers-reduced-motion via the
   global transition override at the top of <style> */
(function(){
  const items = document.querySelectorAll('.reveal');
  if(!items.length) return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if(entry.isIntersecting){
        entry.target.classList.add('in-view');
        io.unobserve(entry.target);
      }
    });
  }, { threshold: .12, rootMargin: '0px 0px -60px 0px' });
  items.forEach(el => io.observe(el));
})();

function setText(id, value){
  const el = document.getElementById(id);
  if(el && value !== undefined) el.textContent = value;
}

function cardHTML(item, index){
  return `<div class="card" data-index="${index}">
    <div class="thumb-wrap">
      <img class="thumb" src="${item.image || '/images/hero.jpg'}" alt="${item.title || ''}" loading="lazy">
    </div>
    <div class="card-body">
      <span class="tag">${item.tag || ''}</span>
      <h3>${item.title || ''}</h3>
      <p>${item.description || ''}</p>
      <span class="card-cta">التفاصيل والشراء ↗</span>
    </div>
  </div>`;
}
   
function renderCards(containerId, items){
  const container = document.getElementById(containerId);
  if(!container || !Array.isArray(items)) return;
  container.innerHTML = items.map((item, i) => cardHTML(item, i)).join('');
  container.querySelectorAll('.card[data-index]').forEach(card => {
    card.addEventListener('click', () => openContentModal(items[parseInt(card.dataset.index)]));
  });
}

function openContentModal(item){
  if(!item) return;
  document.getElementById('content-modal-tag').textContent = item.tag || '';
  document.getElementById('content-modal-title').textContent = item.title || '';
  document.getElementById('content-modal-text').textContent = item.description || '';

  const linksBox = document.getElementById('content-modal-links');
  const links = Array.isArray(item.purchase_links) && item.purchase_links.length
    ? item.purchase_links
    : (item.link ? [{ label: 'رابط الشراء', url: item.link }] : []);

  linksBox.innerHTML = links.map(l =>
    `<a href="${l.url}" target="_blank" rel="noopener" class="btn btn-primary">${l.label || 'رابط'} ↗</a>`
  ).join('');

  document.getElementById('content-modal').classList.add('open');
}


function closeContentModal(){
  document.getElementById('content-modal').classList.remove('open');
}

function renderTeam(items){
  const container = document.getElementById('team-container');
  if(!container || !Array.isArray(items)) return;
  container.innerHTML = items.map(m => `
    <div class="team-card">
      <img src="${m.photo || '/images/logo.jpg'}" alt="${m.name || ''}">
      <h3>${m.name || ''}</h3>
      <span class="role">${m.role || ''}</span>
      <p>${m.bio || ''}</p>
      ${m.link ? `<a href="${m.link}" target="_blank" rel="noopener">تواصل ↗</a>` : ''}
    </div>
  `).join('');
}

fetch('/content/site.json').then(r => r.json()).then(site => {
  setText('hero_eyebrow', site.hero_eyebrow);
  setText('hero_lede', site.hero_lede);
  setText('channel_eyebrow', site.channel_eyebrow);
  setText('channel_title', site.channel_title);
  setText('articles_eyebrow', site.articles_eyebrow);
  setText('articles_title', site.articles_title);
  setText('works_eyebrow', site.works_eyebrow);
  setText('works_title', site.works_title);
  setText('writer_eyebrow', site.writer_eyebrow);
  setText('writer_title', site.writer_title);
  setText('writer_bio_1', site.writer_bio_1);
  setText('writer_bio_2', site.writer_bio_2);
  if(site.writer_photo){ document.getElementById('writer_photo').src = site.writer_photo; }
  setText('stat_novels_num', site.stat_novels_num);
  setText('stat_novels_label', site.stat_novels_label);
  setText('stat_years_num', site.stat_years_num);
  setText('stat_years_label', site.stat_years_label);
  setText('stat_plays_num', site.stat_plays_num);
  setText('stat_plays_label', site.stat_plays_label);
  setText('contact_title', site.contact_title);
  setText('contact_lede', site.contact_lede);
setText('services_eyebrow', site.services_eyebrow);
  setText('services_title', site.services_title);
  setText('services_lede', site.services_lede);
  const servicesList = document.getElementById('services-list');
  if(servicesList && Array.isArray(site.services_items)){
    servicesList.innerHTML = site.services_items.map(s => `<li>${typeof s === 'string' ? s : s.item}</li>`).join('');
  }
  const links = document.getElementById('contact-links');
  let linksHTML = '';
  if(site.youtube_url) linksHTML += `<a href="${site.youtube_url}" class="btn btn-primary" target="_blank" rel="noopener">اشترك في القناة ↗</a>`;
  if(site.email) linksHTML += `<a href="mailto:${site.email}" class="btn btn-ghost">راسلني ↗</a>`;
  if(site.facebook_url) linksHTML += `<a href="${site.facebook_url}" class="btn btn-ghost" target="_blank" rel="noopener">فيسبوك ↗</a>`;
  if(site.instagram_url) linksHTML += `<a href="${site.instagram_url}" class="btn btn-ghost" target="_blank" rel="noopener">انستجرام ↗</a>`;
  if(site.twitter_url) linksHTML += `<a href="${site.twitter_url}" class="btn btn-ghost" target="_blank" rel="noopener">X ↗</a>`;
  links.innerHTML = linksHTML;
}).catch(err => console.error('failed to load site.json', err));

fetch('/content/works.json').then(r => r.json()).then(data => renderCards('works-container', data.works)).catch(e => console.error(e));
fetch('/content/team.json').then(r => r.json()).then(data =>  renderTeam(data.team)).catch(e => console.error(e));


 
  document.getElementById('content-modal-close').addEventListener('click', closeContentModal);
document.querySelector('#content-modal .glossary-modal-overlay').addEventListener('click', closeContentModal);
document.addEventListener('keydown', (e) => { if(e.key === 'Escape') closeContentModal(); });
  