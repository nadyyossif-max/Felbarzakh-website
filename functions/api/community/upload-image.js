// functions/api/community/upload-image.js
// POST multipart/form-data with a single field "image" -> uploads the file to
// the GitHub repo (images/community-uploads/<random>.<ext>) using a token
// scoped ONLY to Contents read/write on this repo (GITHUB_UPLOAD_TOKEN) —
// completely separate from the Decap CMS OAuth flow in auth.js/callback.js.
// Returns { url } once GitHub confirms the commit. The file becomes live on
// the site after Cloudflare Pages finishes its automatic redeploy (roughly
// 10-30 seconds later), since this is a static-hosted repo.
import { getSessionUser, unverifiedResponse } from './_lib/crypto.js';
import { tooMany, note } from './_lib/limits.js';

const REPO_OWNER = 'nadyyossif-max';
const REPO_NAME = 'Felbarzakh-website';
const REPO_BRANCH = 'main';
const MAX_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

// What the bytes actually are, not what the browser said they are. A file is
// only kept when its first bytes match the format its type claims.
const SIGNATURES = {
  jpg: [[0xff, 0xd8, 0xff]],
  png: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  gif: [[0x47, 0x49, 0x46, 0x38]],
  webp: [[0x52, 0x49, 0x46, 0x46]], // RIFF....WEBP
};

// Every upload is a commit to the repository, so the number a member can make
// is capped hard: enough for a real conversation, nothing like a pipeline.
const UPLOADS_PER_DAY = 20;

function looksLike(bytes, ext) {
  const wanted = SIGNATURES[ext] || [];
  return wanted.some((sig) => sig.every((b, i) => bytes[i] === b));
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;

  const user = await getSessionUser(request, db);
  if (!user) return json({ error: 'لازم تسجل دخول الأول.' }, 401);
  // A confirmed address before a member can write into the repository.
  const blocked = unverifiedResponse(user);
  if (blocked) return blocked;

  if (!env.GITHUB_UPLOAD_TOKEN) {
    return json({ error: 'رفع الصور مش مفعّل على السيرفر لسه.' }, 500);
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return json({ error: 'بيانات غير صالحة.' }, 400);
  }

  const file = formData.get('image');
  if (!file || typeof file === 'string') {
    return json({ error: 'لازم ترفع صورة.' }, 400);
  }
  if (!ALLOWED_TYPES[file.type]) {
    return json({ error: 'نوع الصورة مش مدعوم. استخدم JPG أو PNG أو WEBP أو GIF.' }, 400);
  }
  if (file.size > MAX_BYTES) {
    return json({ error: 'الصورة أكبر من 5 ميجا.' }, 400);
  }

  const ext = ALLOWED_TYPES[file.type];

  const buffer = await file.arrayBuffer();
  if (!looksLike(new Uint8Array(buffer), ext)) {
    return json({ error: 'الملف ده مش صورة بالشكل اللي بيقول عليه.' }, 400);
  }

  const bucket = `upload:${user.id}`;
  if (await tooMany(db, bucket, UPLOADS_PER_DAY, 86400)) {
    return json({ error: 'رفعت صور كتير النهاردة. جرّب تاني بكرة.' }, 429);
  }
  await note(db, bucket);

  const filename = `${crypto.randomUUID()}.${ext}`;
  const repoPath = `images/community-uploads/${filename}`;
  const base64Content = arrayBufferToBase64(buffer);

  const ghRes = await fetch(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${repoPath}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${env.GITHUB_UPLOAD_TOKEN}`,
        'User-Agent': 'felbarzakh-community-upload',
        Accept: 'application/vnd.github+json',
      },
      body: JSON.stringify({
        message: `صورة مجتمع من ${user.username}`,
        content: base64Content,
        branch: REPO_BRANCH,
      }),
    }
  );

  if (!ghRes.ok) {
    const errText = await ghRes.text();
    console.error('GitHub upload failed:', ghRes.status, errText);
    return json({ error: 'تعذر رفع الصورة، حاول تاني.' }, 502);
  }

  const publicUrl = `https://felbarzakh-website.pages.dev/${repoPath}`;

  // Answer straight away. This used to wait here for Pages to publish the
  // commit, which held the member's editor for up to sixteen seconds on a
  // request that may be cut short long before that; a member watching
  // "جاري رفع الصورة..." with no end is worse than a picture that appears a
  // few seconds late. The page asks again in the background instead, and a
  // missing upload now answers 404 with no-store (functions/images/
  // community-uploads/[[path]].js), so an early look cannot stick.
  return json({ url: publicUrl }, 201);
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
