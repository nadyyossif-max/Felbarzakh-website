document.getElementById('year').textContent = new Date().getFullYear();

let episodesData = [];
let episodeSlugs = [];

function cardHTML(item, index, slug){
  const href = slug ? '/episodes/' + slug : '/episodes';
  return `<a class="card" href="${href}" data-index="${index}">
    <div class="thumb-wrap">
      <img class="thumb" src="${item.image || '/images/hero.jpg'}" alt="${item.title || ''}" loading="lazy">
    </div>
    <div class="card-body">
      <span class="tag">${item.tag || ''}</span>
      <h3>${item.title || ''}</h3>
      <p>${item.description || ''}</p>
    </div>
  </a>`;
}

function openContentModal(item, index){
  if(!item) return;
  document.getElementById('content-modal-tag').textContent = item.tag || '';
  document.getElementById('content-modal-title').textContent = item.title || '';
  document.getElementById('content-modal-text').textContent = item.description || '';
  const linkBtn = document.getElementById('content-modal-link');
  if(item.link){
    linkBtn.href = item.link;
    linkBtn.style.display = 'inline-flex';
  } else {
    linkBtn.style.display = 'none';
  }
  const pageBtn = document.getElementById('content-modal-page');
  const slug = (episodeSlugs[index] || {}).slug;
  if(slug){
    pageBtn.href = '/episodes/' + slug;
    pageBtn.style.display = 'inline-flex';
  } else {
    pageBtn.style.display = 'none';
  }
  document.getElementById('content-modal').classList.add('open');
}

function closeContentModal(){
  document.getElementById('content-modal').classList.remove('open');
}

document.getElementById('content-modal-close').addEventListener('click', closeContentModal);
document.querySelector('.glossary-modal-overlay').addEventListener('click', closeContentModal);
document.addEventListener('keydown', (e) => { if(e.key === 'Escape') closeContentModal(); });

Promise.all([
  fetch('/content/episodes.json').then(r => r.json()),
  fetch('/content/slugs.json').then(r => r.ok ? r.json() : null).catch(() => null)
]).then(([data, slugs]) => {
  episodesData = Array.isArray(data.episodes) ? data.episodes : [];
  episodeSlugs = (slugs && slugs.episodes) || [];
  const container = document.getElementById('episodes-container');
  container.innerHTML = episodesData.map((item, i) => cardHTML(item, i, episodeSlugs[i] && episodeSlugs[i].slug)).join('');
  container.querySelectorAll('.card').forEach(card => {
    card.addEventListener('click', (e) => {
      /* the card is a real link to the episode's page; a plain click keeps
         opening the quick-look modal exactly as before */
      if(e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      openContentModal(episodesData[parseInt(card.dataset.index)], parseInt(card.dataset.index));
    });
  });
}).catch(e => console.error(e));
