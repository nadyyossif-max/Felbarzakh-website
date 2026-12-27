document.getElementById('year').textContent = new Date().getFullYear();

(function(){
  const navEl = document.querySelector('nav');
  const onScroll = () => navEl.classList.toggle('scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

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
  }, { threshold: .1, rootMargin: '0px 0px -50px 0px' });
  items.forEach(el => io.observe(el));
})();

let articlesData = [];

function stripMarkdown(s){
  return (s || '')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n+/g, ' ')
    .trim();
}

function cardHTML(item, index, slug){
  const href = slug
    ? '/articles/' + slug
    : `/article.html?i=${index}&title=${encodeURIComponent(item.title || '')}`;
  return `<a class="card" href="${href}">
    <div class="thumb-wrap">
      <img class="thumb" src="${item.image || '/images/hero.jpg'}" alt="${item.title || ''}" loading="lazy">
    </div>
    <div class="card-body">
      <span class="tag">${item.tag || ''}</span>
      <h3>${item.title || ''}</h3>
      <p>${stripMarkdown(item.description).slice(0, 180)}…</p>
    </div>
  </a>`;
}


Promise.all([
  fetch('/content/articles.json').then(r => r.json()),
  fetch('/content/slugs.json').then(r => r.ok ? r.json() : null).catch(() => null)
]).then(([data, slugs]) => {
  articlesData = Array.isArray(data.articles) ? data.articles : [];
  const slugList = (slugs && slugs.articles) || [];
  const container = document.getElementById('articles-container');
  container.innerHTML = articlesData.map((item, i) => cardHTML(item, i, slugList[i] && slugList[i].slug)).join('');
}).catch(e => console.error(e));
