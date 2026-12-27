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

/* Minimal, safe markdown renderer.
   Everything is HTML-escaped FIRST, then a small set of markdown patterns is
   turned into tags — so article text can never inject markup into the page. */
function renderMarkdown(raw){
  if(!raw) return '';
  let text = escapeHTML(raw).replace(/\r\n/g, '\n');

  // split into blocks on blank lines, handle each block by type
  const blocks = text.split(/\n{2,}/);
  const out = blocks.map(block => {
    const b = block.trim();
    if(!b) return '';

    // horizontal rule
    if(/^(---|\*\*\*|___)$/.test(b)) return '<hr>';

    // headings
    const h = b.match(/^(#{1,3})\s+(.+)$/);
    if(h && !b.includes('\n')){
      const level = h[1].length;
      return `<h${level}>${inline(h[2])}</h${level}>`;
    }

    // blockquote (note: '>' is already escaped to '&gt;' at this point)
    if(b.split('\n').every(l => /^(&gt;|>)\s?/.test(l))){
      const inner = b.split('\n').map(l => l.replace(/^(&gt;|>)\s?/, '')).join(' ');
      return `<blockquote>${inline(inner)}</blockquote>`;
    }

    // unordered list
    if(b.split('\n').every(l => /^[-*]\s+/.test(l.trim()))){
      const items = b.split('\n').map(l => `<li>${inline(l.trim().replace(/^[-*]\s+/, ''))}</li>`).join('');
      return `<ul>${items}</ul>`;
    }

    // ordered list
    if(b.split('\n').every(l => /^\d+[.)]\s+/.test(l.trim()))){
      const items = b.split('\n').map(l => `<li>${inline(l.trim().replace(/^\d+[.)]\s+/, ''))}</li>`).join('');
      return `<ol>${items}</ol>`;
    }

    // mixed block that starts with a heading line then prose
    const lines = b.split('\n');
    if(/^#{1,3}\s+/.test(lines[0])){
      const m = lines[0].match(/^(#{1,3})\s+(.+)$/);
      const rest = lines.slice(1).join('\n').trim();
      const head = `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`;
      return rest ? head + `<p>${inline(rest).replace(/\n/g, '<br>')}</p>` : head;
    }

    // plain paragraph (single newlines become line breaks)
    return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
  });

  return out.join('\n');
}

/* inline formatting: bold, italic, links — applied to already-escaped text */
function inline(s){
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function slugify(title){
  return encodeURIComponent((title || '').trim());
}

function render(article){
  document.title = `${article.title || 'مقال'} | في البرزخ`;
  const root = document.getElementById('article-root');
  const cover = article.image || '/images/hero.jpg';

  root.innerHTML = `
    <header class="article-hero">
      <div class="article-hero-bg" style="background-image:url('${escapeHTML(cover)}');"></div>
      <div class="article-hero-inner">
        <span class="article-tag">${escapeHTML(article.tag || 'مقال')}</span>
        <h1>${escapeHTML(article.title || '')}</h1>
      </div>
    </header>
    <main>
      <div class="article-body">${renderMarkdown(article.description || '')}</div>
      <div class="article-foot">
        ${article.link ? `<a class="btn btn-primary" href="${escapeHTML(article.link)}" target="_blank" rel="noopener">المصدر الأصلي ↗</a>` : ''}
        <a class="btn btn-ghost" href="/articles">كل المقالات ↗</a>
        <a class="btn btn-ghost" href="/majlis">ناقش في مجلس البرزخ ↗</a>
      </div>
    </main>
  `;
}

const params = new URLSearchParams(window.location.search);
const wantedTitle = params.get('title');
const wantedIndex = params.get('i');

/* Generated pages carry the article in the HTML already (window.__STATIC__),
   so there is nothing to fetch. Old shared links (?title= or ?i=) are sent to
   the article's own URL, which is what the sitemap and search engines see. */
if(window.__STATIC__){
  /* already on the page */
} else if(wantedTitle || wantedIndex !== null){
  fetch('/content/slugs.json').then(r => r.ok ? r.json() : null).then(map => {
    const list = (map && map.articles) || [];
    const hit = wantedTitle
      ? list.find(a => (a.title || '').trim() === wantedTitle.trim())
      : list[parseInt(wantedIndex, 10)];
    if(hit && hit.slug){ location.replace('/articles/' + hit.slug); return; }
    loadArticle();
  }).catch(loadArticle);
} else {
  loadArticle();
}

function loadArticle(){
fetch('/content/articles.json').then(r => r.json()).then(data => {
  const list = Array.isArray(data.articles) ? data.articles : [];
  let article = null;

  if(wantedTitle){
    article = list.find(a => (a.title || '').trim() === wantedTitle.trim());
  }
  if(!article && wantedIndex !== null){
    const i = parseInt(wantedIndex, 10);
    if(!isNaN(i) && list[i]) article = list[i];
  }

  if(!article){
    document.getElementById('article-root').innerHTML =
      `<p style="padding:160px 8vw; text-align:center; color:var(--mist2);">المقال غير موجود. <a href="/articles" style="color:var(--gold-bright);">ارجع لكل المقالات ↗</a></p>`;
    return;
  }
  render(article);
}).catch(() => {
  document.getElementById('article-root').innerHTML =
    `<p style="padding:160px 8vw; text-align:center; color:var(--mist2);">تعذر تحميل المقال.</p>`;
});
}
