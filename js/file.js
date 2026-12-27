document.getElementById('year').textContent = new Date().getFullYear();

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

const WARAQA_THRESHOLD = 900; // chars — beyond this, القراءة تتعرض كمعاينة فقط

function openWaraqa(f){
  document.getElementById('waraqa-cat').textContent = f.category || '';
  document.getElementById('waraqa-heading').textContent = f.title || '';
  document.getElementById('waraqa-body').textContent = f.reading || '';
  const overlay = document.getElementById('waraqa-overlay');
  overlay.classList.add('open');
  overlay.scrollTop = 0;
  document.body.style.overflow = 'hidden';
}

function closeWaraqa(){
  document.getElementById('waraqa-overlay').classList.remove('open');
  document.body.style.overflow = '';
}

document.getElementById('waraqa-close').addEventListener('click', closeWaraqa);
document.getElementById('waraqa-overlay').addEventListener('click', (e) => {
  if(e.target.id === 'waraqa-overlay') closeWaraqa();
});
document.addEventListener('keydown', (e) => {
  if(e.key === 'Escape') closeWaraqa();
});

function timelineHTML(items){
  if(!items || !items.length) return '';
  return `<section class="dossier-section" id="sec-timeline">
    <div class="section-label"><span>خط زمني</span></div>
    <div class="timeline">
      ${items.map(t => `<div class="timeline-item">
        <span class="t-year">${escapeHTML(t.year)}</span>
        <span class="t-label">${escapeHTML(t.label)}</span>
        <span class="t-note">${escapeHTML(t.note || '')}</span>
      </div>`).join('')}
    </div>
  </section>`;
}

function archiveHTML(items){
  if(!items || !items.length) return '';
  return `<section class="dossier-section" id="sec-archive">
    <div class="section-label"><span>الأرشيف</span></div>
    <div class="archive-grid">
      ${items.map(a => `<div class="archive-item">
        <img src="${escapeHTML(a.image)}" alt="" loading="lazy">
        <div class="caption">${escapeHTML(a.caption || '')}</div>
      </div>`).join('')}
    </div>
  </section>`;
}

function relatedHTML(items){
  if(!items || !items.length) return '';
  return `<section class="dossier-section" id="sec-related">
    <div class="section-label"><span>مرتبط بالملف</span></div>
    <div class="related-list">
      ${items.map(r => `<div class="related-chip"><span class="r-type">${escapeHTML(r.type)}</span><span class="r-name">${escapeHTML(r.name)}</span></div>`).join('')}
    </div>
  </section>`;
}

function episodeHTML(url){
  if(!url) return '';
  return `<section class="dossier-section" id="sec-episode">
    <div class="section-label"><span>الحلقة المرتبطة</span></div>
    <div class="episode-box">
      <p>شاهد الحلقة الكاملة المرتبطة بهذا الملف على القناة.</p>
      <a class="btn" href="${escapeHTML(url)}" target="_blank" rel="noopener">شاهد الحلقة ↗</a>
    </div>
  </section>`;
}

function sourcesHTML(items){
  if(!items || !items.length) return '';
  return `<section class="dossier-section" id="sec-sources">
    <div class="section-label"><span>مصادر ومراجع</span></div>
    <ul class="sources-list">${items.map(s => `<li>${escapeHTML(s)}</li>`).join('')}</ul>
  </section>`;
}

function buildInternalNav(f){
  const links = [{ id: 'sec-intro', label: 'مقدمة' }];
  if (f.reading) links.push({ id: 'sec-reading', label: 'القراءة' });
  if (f.timeline && f.timeline.length) links.push({ id: 'sec-timeline', label: 'الخط الزمني' });
  if (f.archive && f.archive.length) links.push({ id: 'sec-archive', label: 'الأرشيف' });
  if (f.related && f.related.length) links.push({ id: 'sec-related', label: 'مرتبط' });
  if (f.episode_url) links.push({ id: 'sec-episode', label: 'الحلقة' });
  if (f.sources && f.sources.length) links.push({ id: 'sec-sources', label: 'المصادر' });
  return `<div class="dossier-nav">${links.map(l => `<a href="#${l.id}">${l.label}</a>`).join('')}</div>`;
}

function render(f){
  document.title = `${f.title} | ملفات البرزخ`;
  const root = document.getElementById('dossier-root');
  root.innerHTML = `
    <header class="dossier-hero">
      <div class="dossier-hero-bg" style="background-image:url('${escapeHTML(f.cover_image)}');"></div>
      <div class="dossier-hero-inner">
        <span class="dossier-number">ملف ${escapeHTML(f.number)}</span>
        <span class="dossier-cat">${escapeHTML(f.category)}</span>
        <h1>${escapeHTML(f.title)}</h1>
      </div>
    </header>
    ${buildInternalNav(f)}
    <main>
      <section class="dossier-section" id="sec-intro">
        <div class="section-label"><span>مقدمة</span></div>
        <p class="intro-text">${escapeHTML(f.intro)}</p>
      </section>
      ${f.reading ? `<section class="dossier-section" id="sec-reading">
        <div class="section-label"><span>القراءة</span></div>
        <div class="reading-preview-wrap${f.reading.length > WARAQA_THRESHOLD ? ' is-clamped' : ''}">
          <div class="reading-text">${escapeHTML(f.reading)}</div>
        </div>
        ${f.reading.length > WARAQA_THRESHOLD ? `<button class="enter-waraqa-btn" id="enter-waraqa-btn">استكمل القراءة ↓</button>` : ''}
      </section>` : ''}
      ${timelineHTML(f.timeline)}
      ${archiveHTML(f.archive)}
      ${relatedHTML(f.related)}
      ${episodeHTML(f.episode_url)}
      ${sourcesHTML(f.sources)}
    </main>
  `;

  const enterBtn = document.getElementById('enter-waraqa-btn');
  if(enterBtn) enterBtn.addEventListener('click', () => openWaraqa(f));

  const navLinks = root.querySelectorAll('.dossier-nav a');
  const sections = Array.from(root.querySelectorAll('main section'));
  const io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if(entry.isIntersecting){
        navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + entry.target.id));
      }
    });
  }, { rootMargin: '-40% 0px -50% 0px' });
  sections.forEach(s => io.observe(s));
}

const slug = new URLSearchParams(window.location.search).get('slug');
fetch('/content/files.json').then(r => r.json()).then(data => {
  const file = (data.files || []).find(f => f.slug === slug);
  if(!file){
    document.getElementById('dossier-root').innerHTML = `<p style="padding:150px 8vw; text-align:center; color:var(--mist2);">الملف غير موجود. <a href="/files" style="color:var(--gold-bright);">ارجع لملفات البرزخ ↗</a></p>`;
    return;
  }
  render(file);
}).catch(() => {
  document.getElementById('dossier-root').innerHTML = `<p style="padding:150px 8vw; text-align:center; color:var(--mist2);">تعذر تحميل الملف.</p>`;
});
