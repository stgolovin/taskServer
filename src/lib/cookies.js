/** Minimal cookie helpers — no dependency, predictable flags. */

export function parseCookies(header) {
  const cookies = {};
  if (typeof header !== 'string' || header.length === 0) return cookies;

  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index <= 0) continue;

    const name = pair.slice(0, index).trim();
    if (!name) continue;

    const raw = pair.slice(index + 1).trim();
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw;
    }
  }

  return cookies;
}

export function serializeCookie(
  name,
  value,
  { maxAge, httpOnly = true, secure = false, sameSite = 'Lax', path = '/' } = {},
) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (path) parts.push(`Path=${path}`);
  if (maxAge !== undefined) parts.push(`Max-Age=${Math.floor(maxAge)}`);
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (sameSite) parts.push(`SameSite=${sameSite}`);
  return parts.join('; ');
}

export function clearCookie(name, options = {}) {
  return serializeCookie(name, '', { ...options, maxAge: 0 });
}
