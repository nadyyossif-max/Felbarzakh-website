// functions/_lib/items.js
// One place that turns content/articles.json and content/episodes.json into
// URLs, head tags and HTML. Used by:
//   /articles/<slug>        functions/articles/[slug].js
//   /episodes/<slug>        functions/episodes/[slug].js
//   /content/slugs.json     functions/content/slugs.json.js
//   /sitemap.xml            functions/sitemap.xml.js
//   old ?title= links       functions/article.js
// So the pages, the slug map and the sitemap can never drift from the content.

import { VIDEO_DATES } from './video-dates.js';

export const SITE = 'https://felbarzakh-website.pages.dev';
export const AUTHOR = 'يوسف السليني';
export const DEFAULT_IMAGE = '/images/logo.jpg';

/* ------------------------------------------------------------- escaping */

export function escapeHTML(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
export function escapeAttr(str) {
  return escapeHTML(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function plainText(raw, max = 0) {
  const text = String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (max && text.length > max) return text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return text;
}

/* The body's opening, without the heading line that just repeats the title. */
export function metaDescription(item, max = 180) {
  const body = String(item.description || '').replace(/^\s*#{1,6}\s+[^\n]*\n+/, '');
  return plainText(body, max);
}

/* ------------------------------------------------- markdown (port of article.html)
 * Same algorithm as the inline renderer in article.html so a generated page
 * renders exactly like the live one. Keep the two in step if either changes. */

function inline(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

export function renderMarkdown(raw) {
  if (!raw) return '';
  const text = escapeHTML(raw).replace(/\r\n/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const out = blocks.map((block) => {
    const b = block.trim();
    if (!b) return '';
    if (/^(---|\*\*\*|___)$/.test(b)) return '<hr>';
    const h = b.match(/^(#{1,3})\s+(.+)$/);
    if (h && !b.includes('\n')) {
      const level = h[1].length;
      return `<h${level}>${inline(h[2])}</h${level}>`;
    }
    if (b.split('\n').every((l) => /^(&gt;|>)\s?/.test(l))) {
      const inner = b.split('\n').map((l) => l.replace(/^(&gt;|>)\s?/, '')).join(' ');
      return `<blockquote>${inline(inner)}</blockquote>`;
    }
    if (b.split('\n').every((l) => /^[-*]\s+/.test(l.trim()))) {
      const items = b.split('\n').map((l) => `<li>${inline(l.trim().replace(/^[-*]\s+/, ''))}</li>`).join('');
      return `<ul>${items}</ul>`;
    }
    if (b.split('\n').every((l) => /^\d+[.)]\s+/.test(l.trim()))) {
      const items = b.split('\n').map((l) => `<li>${inline(l.trim().replace(/^\d+[.)]\s+/, ''))}</li>`).join('');
      return `<ol>${items}</ol>`;
    }
    const lines = b.split('\n');
    if (/^#{1,3}\s+/.test(lines[0])) {
      const m = lines[0].match(/^(#{1,3})\s+(.+)$/);
      const rest = lines.slice(1).join('\n').trim();
      const head = `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`;
      return rest ? head + `<p>${inline(rest).replace(/\n/g, '<br>')}</p>` : head;
    }
    return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
  });
  return out.join('\n');
}

/* --------------------------------------------------------------- slugs */

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export function slugify(title) {
  let s = String(title || '')
    .normalize('NFKC')
    .replace(DIACRITICS, '')
    .replace(/\u0640/g, '')
    .toLowerCase()
    .replace(/[«»"'“”‘’()\[\]{}]/g, '')
    .replace(/[؟?!.,،؛:;…—–_/\\|]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  s = s.replace(/[^\p{L}\p{N}-]/gu, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (s.length > 70) s = s.slice(0, 70).replace(/-[^-]*$/, '');
  return s || 'item';
}

function withUniqueSlugs(list) {
  const seen = new Map();
  return list.map((item) => {
    const base = slugify(item.title);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...item, slug: n === 1 ? base : `${base}-${n}` };
  });
}

export async function loadItems(env, url) {
  const [aRes, eRes] = await Promise.all([
    env.ASSETS.fetch(new URL('/content/articles.json', url)),
    env.ASSETS.fetch(new URL('/content/episodes.json', url)),
  ]);
  const aData = aRes.ok ? await aRes.json() : {};
  const eData = eRes.ok ? await eRes.json() : {};
  return {
    articles: withUniqueSlugs(Array.isArray(aData.articles) ? aData.articles : []),
    episodes: withUniqueSlugs(Array.isArray(eData.episodes) ? eData.episodes : []),
  };
}

/* ------------------------------------------------------------ head tags */

export function headTags({ title, description, image, url, ogType, jsonLd }) {
  const abs = (p) => (/^https?:\/\//.test(p || '') ? p : SITE + (p || DEFAULT_IMAGE));
  return `<title>${escapeHTML(title)}</title>
<link rel="icon" href="/images/logo.jpg">
<meta name="description" content="${escapeAttr(description)}">
<link rel="canonical" href="${escapeAttr(url)}">
<meta property="og:title" content="${escapeAttr(title)}">
<meta property="og:description" content="${escapeAttr(description)}">
<meta property="og:image" content="${escapeAttr(abs(image))}">
<meta property="og:url" content="${escapeAttr(url)}">
<meta property="og:type" content="${escapeAttr(ogType)}">
<meta property="og:site_name" content="في البرزخ">
<meta property="og:locale" content="ar_AR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeAttr(title)}">
<meta name="twitter:description" content="${escapeAttr(description)}">
<meta name="twitter:image" content="${escapeAttr(abs(image))}">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`;
}

/* --------------------------------------------------------------- pages */

const HEAD_RE = /<title>[\s\S]*?<meta name="twitter:card" content="summary_large_image">/;
const ROOT_RE = /<div id="article-root">[\s\S]*?\n<\/div>/;

export async function loadTemplate(env, url) {
  const res = await env.ASSETS.fetch(new URL('/article.html', url));
  if (!res.ok) throw new Error('template missing');
  return res.text();
}

function renderPage(tpl, { head, body }) {
  if (!HEAD_RE.test(tpl) || !ROOT_RE.test(tpl)) throw new Error('template markers changed');
  return tpl
    .replace(HEAD_RE, head)
    .replace(ROOT_RE, `<div id="article-root">\n${body}\n</div>`)
    .replace('<link rel="stylesheet" href="/fonts/fonts.css">',
      '<link rel="stylesheet" href="/fonts/fonts.css">\n<script src="/js/static-page.js"></script>');
}

function articleBody(item) {
  const cover = item.image || '/images/hero.jpg';
  return `  <header class="article-hero">
    <div class="article-hero-bg" style="background-image:url('${escapeAttr(cover)}');"></div>
    <div class="article-hero-inner">
      <span class="article-tag">${escapeHTML(item.tag || 'مقال')}</span>
      <h1>${escapeHTML(item.title || '')}</h1>
    </div>
  </header>
  <main>
    <div class="article-body">${renderMarkdown(item.description || '')}</div>
    <div class="article-foot">
      ${item.link ? `<a class="btn btn-primary" href="${escapeAttr(item.link)}" target="_blank" rel="noopener">المصدر الأصلي ↗</a>` : ''}
      <a class="btn btn-ghost" href="/articles">كل المقالات ↗</a>
      <a class="btn btn-ghost" href="/majlis">ناقش في مجلس البرزخ ↗</a>
    </div>
  </main>`;
}

function episodeBody(item) {
  const cover = item.image || '/images/hero.jpg';
  const paras = String(item.description || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHTML(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n      ');
  return `  <header class="article-hero">
    <div class="article-hero-bg" style="background-image:url('${escapeAttr(cover)}');"></div>
    <div class="article-hero-inner">
      <span class="article-tag">${escapeHTML(item.tag || 'حلقة')}</span>
      <h1>${escapeHTML(item.title || '')}</h1>
    </div>
  </header>
  <main>
    <div class="article-body">
      ${paras}
    </div>
    <div class="article-foot">
      ${item.link ? `<a class="btn btn-primary" href="${escapeAttr(item.link)}" target="_blank" rel="noopener">شاهد الحلقة ↗</a>` : ''}
      <a class="btn btn-ghost" href="/episodes">كل الحلقات ↗</a>
      <a class="btn btn-ghost" href="/majlis">ناقش في مجلس البرزخ ↗</a>
    </div>
  </main>`;
}

export function articleURL(item) {
  return `${SITE}/articles/${item.slug}`;
}
export function episodeURL(item) {
  return `${SITE}/episodes/${item.slug}`;
}

export function articlePage(tpl, item) {
  const url = articleURL(item);
  const description = metaDescription(item);
  const head = headTags({
    title: `${item.title} | في البرزخ`,
    description,
    image: item.image || DEFAULT_IMAGE,
    url,
    ogType: 'article',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: item.title,
      description,
      image: [/^https?:\/\//.test(item.image || '') ? item.image : SITE + (item.image || DEFAULT_IMAGE)],
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      inLanguage: 'ar',
      author: { '@type': 'Person', name: AUTHOR },
      publisher: {
        '@type': 'Organization',
        name: 'في البرزخ',
        logo: { '@type': 'ImageObject', url: `${SITE}/images/logo.jpg` },
      },
    },
  });
  return renderPage(tpl, { head, body: articleBody(item) });
}

export function episodePage(tpl, item) {
  const url = episodeURL(item);
  const description = metaDescription(item);
  const id = youtubeId(item.link);
  const video = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: item.title,
    description,
    thumbnailUrl: [/^https?:\/\//.test(item.image || '') ? item.image : SITE + (item.image || DEFAULT_IMAGE)],
    url,
    inLanguage: 'ar',
    publisher: { '@type': 'Organization', name: 'في البرزخ' },
  };
  if (id) {
    video.embedUrl = `https://www.youtube.com/embed/${id}`;
    video.contentUrl = `https://www.youtube.com/watch?v=${id}`;
    if (VIDEO_DATES[id]) video.uploadDate = VIDEO_DATES[id];
  }
  const head = headTags({
    title: `${item.title} | في البرزخ`,
    description,
    image: item.image || DEFAULT_IMAGE,
    url,
    ogType: 'video.other',
    jsonLd: video,
  });
  const page = renderPage(tpl, { head, body: episodeBody(item) });
  return page.replace(
    '<a href="/articles" class="back">→ كل المقالات</a>',
    '<a href="/episodes" class="back">→ كل الحلقات</a>'
  );
}

/* ------------------------------------------------------------ listings
 * /episodes and /articles are static pages whose card grid is filled from the
 * content JSON in the browser. A crawler that does not run that script sees an
 * empty page and no path to any /episodes/<slug> or /articles/<slug>, which is
 * why Google never found the item pages. These helpers fill the same grid in
 * the HTML that is served, so the links are there before any script runs.
 *
 * The card markup mirrors the inline cardHTML() in episodes.html and
 * articles.html, so the page's own script draws the same cards again and a
 * visitor sees no difference. Keep the two in step. */

function listContainer(id) {
  return new RegExp(`(<div class="cards[^"]*" id="${id}">)[\\s\\S]*?</div>`);
}

export function episodeCard(item) {
  return `  <a class="card" href="${escapeAttr('/episodes/' + item.slug)}">
    <div class="thumb-wrap">
      <img class="thumb" src="${escapeAttr(item.image || '/images/hero.jpg')}" alt="${escapeAttr(item.title || '')}" loading="lazy">
    </div>
    <div class="card-body">
      <span class="tag">${escapeHTML(item.tag || '')}</span>
      <h3>${escapeHTML(item.title || '')}</h3>
      <p>${escapeHTML(item.description || '')}</p>
    </div>
  </a>`;
}

/* Same as stripMarkdown() in articles.html: the card shows a plain excerpt. */
export function stripMarkdown(str) {
  return String(str || '')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n+/g, ' ')
    .trim();
}

export function articleCard(item) {
  return `  <a class="card" href="${escapeAttr('/articles/' + item.slug)}">
    <div class="thumb-wrap">
      <img class="thumb" src="${escapeAttr(item.image || '/images/hero.jpg')}" alt="${escapeAttr(item.title || '')}" loading="lazy">
    </div>
    <div class="card-body">
      <span class="tag">${escapeHTML(item.tag || '')}</span>
      <h3>${escapeHTML(item.title || '')}</h3>
      <p>${escapeHTML(stripMarkdown(item.description).slice(0, 180))}…</p>
    </div>
  </a>`;
}

/* Serve a listing page with its cards already in the HTML. If anything is
 * missing or changed shape, the untouched page is served exactly as before. */
export async function listingResponse(env, url, { asset, containerId, cards }) {
  const res = await env.ASSETS.fetch(new URL(asset, url));
  if (!res.ok) return res;
  const html = await res.text();
  const re = listContainer(containerId);
  if (!re.test(html)) return htmlResponse(html);
  return htmlResponse(html.replace(re, (m, open) => `${open}\n${cards.join('\n')}\n  </div>`));
}

/* ------------------------------------------------------------ responses */

/* _headers only applies to static files, so a page served by a Function has
   to carry the same security headers itself. Keep in step with _headers. */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
};

/* The Content-Security-Policy the pages get from _headers. A page rendered by a
   Function never passes through that file, so it carries the policy itself.
   This string is the strict rule in _headers, character for character: change
   one and change the other. */
export const PAGE_CSP = "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https://challenges.cloudflare.com https://cloudflareinsights.com; frame-src https://challenges.cloudflare.com; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; upgrade-insecure-requests";

export function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': status === 200 ? 'public, max-age=0, must-revalidate' : 'no-store',
      ...SECURITY_HEADERS,
      'Content-Security-Policy': PAGE_CSP,
    },
  });
}

/* A real 404 in the site's own clothes: Pages would otherwise answer a missing
   /articles/<slug> with the home page and a 200. */
export function notFoundPage(tpl) {
  const head = `<title>الصفحة مش موجودة | في البرزخ</title>
<link rel="icon" href="/images/logo.jpg">
<meta name="robots" content="noindex">`;
  const body = `  <header class="article-hero">
    <div class="article-hero-bg" style="background-image:url('/images/hero.jpg');"></div>
    <div class="article-hero-inner">
      <span class="article-tag">404</span>
      <h1>الصفحة دي مش موجودة</h1>
    </div>
  </header>
  <main>
    <div class="article-body"><p>يمكن اللينك يكون قديم أو اتغيّر. ارجع من هنا:</p></div>
    <div class="article-foot">
      <a class="btn btn-primary" href="/articles">كل المقالات ↗</a>
      <a class="btn btn-ghost" href="/episodes">كل الحلقات ↗</a>
      <a class="btn btn-ghost" href="/">الرئيسية ↗</a>
    </div>
  </main>`;
  return renderPage(tpl, { head, body });
}

export function jsonResponse(data, maxAge = 300) {
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      ...SECURITY_HEADERS,
    },
  });
}

export function youtubeId(link) {
  const m = String(link || '').match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}
