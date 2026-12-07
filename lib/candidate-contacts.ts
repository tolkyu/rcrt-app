import { z } from 'zod';
import { hasOnlyVisibleChars } from './visible-text';

/** `value` is what the card shows; `key` is the company-wide duplicate key (D49) and is never shown. */
export interface ContactKey {
  readonly value: string;
  readonly key: string;
}

export const EMAIL_MAX = 254;
const EMAIL = z.email().max(EMAIL_MAX);
const UKRAINE = /^380[1-9]\d{8}$/;
const INTERNATIONAL = /^[1-9]\d{7,14}$/;

export function parseEmail(raw: string): ContactKey | null {
  const value = raw.trim();
  return EMAIL.safeParse(value).success
    ? { value, key: value.toLowerCase() }
    : null;
}

function internationalDigits(plus: boolean, digits: string): string {
  if (plus) return digits;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.length === 12 && digits.startsWith('380')) return digits;
  if (digits.length === 11 && digits.startsWith('80')) return `3${digits}`;
  if (digits.length === 10 && digits.startsWith('0')) return `38${digits}`;
  return digits.length === 9 ? `380${digits}` : '';
}

/** D140: a number without a country code is Ukrainian; any other country needs `+` or `00`. */
export function parsePhone(raw: string): ContactKey | null {
  const text = raw.trim();
  if (!/^\+?[\d\s().-]+$/.test(text)) return null;
  const international = internationalDigits(
    text.startsWith('+'),
    text.replace(/\D/g, ''),
  );
  if (!INTERNATIONAL.test(international)) return null;
  if (international.startsWith('380') && !UKRAINE.test(international))
    return null;
  const e164 = `+${international}`;
  return { value: e164, key: e164 };
}

const TELEGRAM_LINK =
  /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/([^/?#\s]+)\/?(?:[?#].*)?$/i;
const TELEGRAM_HANDLE = /^[A-Za-z0-9_]{5,32}$/;

/** `@handle`, `handle` or a t.me link; `@User` and `user` share one key. */
export function parseTelegram(raw: string): ContactKey | null {
  const text = raw.trim();
  const handle = (TELEGRAM_LINK.exec(text)?.[1] ?? text).replace(/^@/, '');
  return TELEGRAM_HANDLE.test(handle)
    ? { value: `@${handle}`, key: handle.toLowerCase() }
    : null;
}

const LINKEDIN_SLUG = /^[\p{L}\p{N}_-]{3,100}$/u;

function secureUrl(raw: string): URL | null {
  if (raw.length > 2048 || /\s/.test(raw) || !hasOnlyVisibleChars(raw))
    return null;
  const url = URL.parse(raw);
  return url &&
    url.protocol === 'https:' &&
    url.hostname.includes('.') &&
    !url.username &&
    !url.password
    ? url
    : null;
}

/** `https://` only; `www.`, a country subdomain, a trailing slash and a query string do not change the key. */
export function parseLinkedin(raw: string): ContactKey | null {
  const url = secureUrl(raw.trim());
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return null;
  const [kind, encoded, ...rest] = url.pathname.split('/').filter(Boolean);
  if (kind !== 'in' || !encoded || rest.length > 0) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(encoded).normalize('NFC');
  } catch {
    return null;
  }
  return LINKEDIN_SLUG.test(slug)
    ? {
        value: `https://www.linkedin.com/in/${encodeURIComponent(slug)}`,
        key: `linkedin.com/in/${slug.toLowerCase()}`,
      }
    : null;
}

export function parsePortfolioUrl(raw: string): string | null {
  return secureUrl(raw.trim())?.href ?? null;
}
