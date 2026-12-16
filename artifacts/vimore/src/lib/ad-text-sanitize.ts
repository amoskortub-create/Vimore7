import type React from 'react';

const HTML_TAG_RE = /<[^>]*>/g;
const ZERO_WIDTH_AND_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const ALT_WHITESPACE_RE = /[\r\n\t\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g;
const DOUBLE_SMART_QUOTES_RE = /[\u201C\u201D\u201E\u2033\u00AB\u00BB]/g;
const SINGLE_SMART_QUOTES_RE = /[\u2018\u2019\u201A\u2032\u2039\u203A]/g;
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{E0020}-\u{E007F}]/gu;
const ALLOWED_CHAR_RE = /[a-zA-Z0-9\u00C0-\u024F .,!?'"\-()$:/+@&#%;_*=]/g;

export interface StripAdsTextOptions {
  trim?: boolean;
  collapseSpaces?: boolean;
  maxLength?: number;
}

export function stripAdsFormatting(
  raw: string,
  opts: StripAdsTextOptions = {}
): string {
  if (!raw) return '';
  let text = String(raw)
    .replace(HTML_TAG_RE, ' ')
    .replace(DOUBLE_SMART_QUOTES_RE, '"')
    .replace(SINGLE_SMART_QUOTES_RE, "'")
    .replace(ALT_WHITESPACE_RE, ' ')
    .replace(ZERO_WIDTH_AND_CTRL_RE, '')
    .replace(EMOJI_RE, '');

  const matched = text.match(ALLOWED_CHAR_RE);
  text = matched ? matched.join('') : '';

  if (opts.collapseSpaces !== false) {
    text = text.replace(/ {2,}/g, ' ');
  }
  if (opts.trim) {
    text = text.trim();
  }
  if (typeof opts.maxLength === 'number' && opts.maxLength > 0) {
    text = text.slice(0, opts.maxLength);
  }
  return text;
}

export function sanitizeAdUrlInput(raw: string, opts: { lowercase?: boolean } = {}): string {
  if (!raw) return '';
  let url = String(raw)
    .replace(HTML_TAG_RE, '')
    .replace(DOUBLE_SMART_QUOTES_RE, '')
    .replace(SINGLE_SMART_QUOTES_RE, '')
    .replace(ZERO_WIDTH_AND_CTRL_RE, '')
    .replace(EMOJI_RE, '')
    .replace(/[\s\u00A0\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g, '')
    .trim();

  if (opts.lowercase !== false) {
    url = url.toLowerCase();
  }

  // Collapse duplicated schemes like https://https:// or http://https:// or https//
  url = url.replace(/^(https?:\/\/)+/i, (m) => {
    return /^http:\/\//i.test(m) && !/https:\/\//i.test(m) ? 'http://' : 'https://';
  });
  url = url.replace(/^(https?)\/\//i, (_, proto: string) => `${proto.toLowerCase()}://`);
  url = url.replace(/^(https?:\/\/)(https?:\/\/)+/i, '$1');

  return url.slice(0, 512);
}

export function isValidAdWebsiteUrl(raw: string): boolean {
  const cleaned = sanitizeAdUrlInput(raw);
  if (!cleaned) return false;
  const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(candidate);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes('.')
    );
  } catch {
    return false;
  }
}

export function handlePlainTextPaste(
  e: React.ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  currentValue: string,
  setValue: (next: string) => void,
  opts: { maxLength?: number; isUrl?: boolean } = {}
): void {
  e.preventDefault();
  const plainRaw = e.clipboardData?.getData('text/plain') || '';
  const target = e.currentTarget;
  const start = typeof target.selectionStart === 'number' ? target.selectionStart : currentValue.length;
  const end = typeof target.selectionEnd === 'number' ? target.selectionEnd : currentValue.length;

  const cleanedClip = opts.isUrl
    ? sanitizeAdUrlInput(plainRaw, { lowercase: true })
    : stripAdsFormatting(plainRaw, { trim: true, collapseSpaces: true });

  const merged = currentValue.slice(0, start) + cleanedClip + currentValue.slice(end);
  const finalValue = opts.isUrl
    ? sanitizeAdUrlInput(merged, { lowercase: true })
    : stripAdsFormatting(merged, {
        trim: true,
        collapseSpaces: true,
        maxLength: opts.maxLength,
      });

  setValue(finalValue);

  if (typeof window !== 'undefined') {
    const nextPos = Math.min(finalValue.length, start + cleanedClip.length);
    window.requestAnimationFrame(() => {
      try {
        target.setSelectionRange(nextPos, nextPos);
      } catch {
        /* ignore selection errors */
      }
    });
  }
}
