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

function fileCardHTML(f){
  return `<a class="file-card" href="/file?slug=${encodeURIComponent(f.slug)}">
    <div class="thumb-wrap">
      <img class="thumb" src="${escapeHTML(f.cover_image)}" alt="${escapeHTML(f.title)}">
      <span class="file-number">${escapeHTML(f.number)}</span>
    </div>
    <div class="card-body">
      <span class="file-cat">${escapeHTML(f.category)}</span>
      <h3>${escapeHTML(f.title)}</h3>
      <p>${escapeHTML(f.short_description)}</p>
      <span class="explore-btn">استكشف الملف ↗</span>
    </div>
  </a>`;
}

fetch('/content/files.json').then(r => r.json()).then(data => {
  const container = document.getElementById('files-container');
  container.innerHTML = (data.files || []).map(fileCardHTML).join('');
}).catch(e => console.error('failed to load files.json', e));
