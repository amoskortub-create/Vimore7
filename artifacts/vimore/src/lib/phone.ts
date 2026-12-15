export function normalizePhoneE164(rawPhone?: string | null, nationality?: string): string | null {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return null;

  let compact = trimmed.replace(/[\s\-()]/g, '');
  if (compact.startsWith('00')) {
    compact = `+${compact.slice(2)}`;
  }

  if (compact.startsWith('+')) {
    const digits = compact.slice(1).replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15 && !digits.startsWith('0')) {
      return `+${digits}`;
    }
    return null;
  }

  const digits = compact.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return null;
  }

  // Liberian local formats: 077xxxxxxx / 088xxxxxxx / 055xxxxxxx or 77xxxxxxx / 88xxxxxxx
  if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 10) {
    return `+231${digits.slice(1)}`;
  }
  if (/^[578]\d{7,8}$/.test(digits) && (!nationality || nationality.toLowerCase() === 'liberia')) {
    return `+231${digits}`;
  }
  if (digits.startsWith('231') && digits.length >= 11 && digits.length <= 12) {
    return `+${digits}`;
  }

  // Generic international digits without leading '+'
  if (!digits.startsWith('0')) {
    return `+${digits}`;
  }

  return `+${digits.replace(/^0+/, '')}`;
}

export function isValidPhoneInput(rawPhone?: string | null): boolean {
  return Boolean(normalizePhoneE164(rawPhone));
}
