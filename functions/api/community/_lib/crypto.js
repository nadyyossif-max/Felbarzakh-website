// functions/api/community/_lib/crypto.js
// Shared helpers: password hashing (PBKDF2 via Web Crypto) and session tokens.
import { ensureRecoverySchema } from './recovery.js';

// The cost a new password is hashed with. 600k is the current guidance for
// PBKDF2-SHA256; the old 100k is kept only so hashes written before this change
// still verify, and each of those is upgraded on the member's next good login.
const PBKDF2_ITERATIONS = 600000;
const LEGACY_ITERATIONS = 100000;
const HASH_PREFIX = 'pbkdf2';

function bufToHex(buf) {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBuf(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
  return bytes.buffer;
}

export function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bufToHex(bytes.buffer);
}

/* The cost is stored with the hash: "pbkdf2$<iterations>$<hex>". A hash
   written before this existed is a bare hex string and is read as 100k. */
function packHash(iterations, hex) {
  return `${HASH_PREFIX}$${iterations}$${hex}`;
}

export function parseStoredHash(stored) {
  const value = String(stored == null ? '' : stored);
  const parts = value.split('$');
  if (parts.length === 3 && parts[0] === HASH_PREFIX) {
    const iterations = parseInt(parts[1], 10);
    if (Number.isFinite(iterations) && iterations > 0 && /^[0-9a-f]+$/i.test(parts[2])) {
      return { iterations, hex: parts[2] };
    }
    return null;
  }
  if (/^[0-9a-f]+$/i.test(value) && value.length) {
    return { iterations: LEGACY_ITERATIONS, hex: value };
  }
  return null;
}

export async function hashPassword(password) {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = bufToHex(saltBytes.buffer);
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return { hash: packHash(PBKDF2_ITERATIONS, hash), salt };
}

export async function verifyPassword(password, salt, expectedHash) {
  const parsed = parseStoredHash(expectedHash);
  if (!parsed) return false;
  const hash = await pbkdf2(password, salt, parsed.iterations);
  if (hash.length !== parsed.hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ parsed.hex.charCodeAt(i);
  return diff === 0;
}

/* True when a verified password should be written again at today's cost. An
   unreadable stored hash is left alone: it cannot verify anyway, and silently
   replacing it would only hide that. */
export function needsRehash(storedHash) {
  const parsed = parseStoredHash(storedHash);
  if (!parsed) return false;
  return parsed.iterations < PBKDF2_ITERATIONS;
}

export async function upgradePasswordHash(password, salt) {
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return packHash(PBKDF2_ITERATIONS, hash);
}

async function pbkdf2(password, saltHex, iterations) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBuf(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bufToHex(derived);
}

export function sessionCookie(token, maxAgeSeconds) {
  return `majlis_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie() {
  return `majlis_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readSessionToken(request) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/majlis_session=([^;]+)/);
  return match ? match[1] : null;
}

export async function getSessionUser(request, db) {
  const token = readSessionToken(request);
  if (!token) return null;

  // The email columns are added by the recovery migration; making sure they are
  // there first means a session read never fails on a fresh database.
  await ensureRecoverySchema(db);

  const session = await db.prepare(
    `SELECT s.user_id, s.expires_at, u.username, u.avatar_url, u.bio, u.is_admin, u.is_banned,
            u.email, u.email_verified
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`
  ).bind(token).first();
  if (!session) return null;
  if (new Date(session.expires_at) < new Date()) return null;
  if (session.is_banned) return null;
  return {
    id: session.user_id,
    username: session.username,
    avatar_url: session.avatar_url,
    bio: session.bio,
    email: session.email,
    email_verified: session.email_verified ? 1 : 0,
    is_admin: !!session.is_admin,
  };
}

/* Writing needs a confirmed email. Reading does not. */
export function unverifiedResponse(user) {
  if (!user || user.email_verified) return null;
  return new Response(
    JSON.stringify({
      error: 'لازم تأكد بريدك الأول قبل ما تكتب. افتح /verify وحط الكود اللي وصلك على ميلك.',
      needs_verification: true,
    }),
    { status: 403, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
}
