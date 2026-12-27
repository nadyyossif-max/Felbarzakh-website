// functions/api/community/_lib/urls.js
// One place that decides whether a URL a member supplied may be stored.
//
// Every stored URL ends up inside a quoted attribute on a page: an avatar in
// <img src>, a post's image, a link in a notebook. Those pages build their
// markup out of strings, so a value that carries a double quote closes the
// attribute and whatever follows becomes markup of the attacker's choosing.
// A URL is therefore only kept when it parses, uses an allowed scheme, and
// contains none of the characters that can end an attribute or start a tag.
//
// What is stored is the parsed href, not the raw input: the parser
// percent-encodes anything that would otherwise be read as markup.

// Control characters, space, and the characters that can break out of an
// attribute or open a tag.
const UNSAFE = /[\u0000-\u0020\u007F"'`<>\\]/;

export function cleanUrl(value, { max = 500, protocols = ['https:'], prefix = null } = {}) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return { url: null };
  if (raw.length > max) {
    return { error: `الرابط طويل أوي — الحد ${max} حرف.`, status: 400 };
  }
  if (UNSAFE.test(raw)) {
    return { error: 'الرابط فيه حروف مش مسموحة.', status: 400 };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch (e) {
    return { error: 'الرابط غير صالح.', status: 400 };
  }
  if (!protocols.includes(parsed.protocol)) {
    const allowed = protocols.map((p) => p.replace(':', '://')).join(' أو ');
    return { error: `الرابط لازم يبدأ بـ ${allowed}`, status: 400 };
  }

  const href = parsed.href;
  // Belt and braces: the href the browser will see is checked as well.
  if (UNSAFE.test(href)) {
    return { error: 'الرابط فيه حروف مش مسموحة.', status: 400 };
  }
  if (prefix && !href.startsWith(prefix)) {
    return { error: 'الرابط غير صالح.', status: 400 };
  }

  return { url: href };
}
