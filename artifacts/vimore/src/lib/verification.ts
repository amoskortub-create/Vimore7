export function isUserActivelyVerified(docOrUser: any, now = Date.now()): boolean {
  if (!docOrUser) return false;
  const flag = Boolean(docOrUser.isVerified ?? docOrUser.is_verified);
  if (!flag) return false;

  const rawExpiry = docOrUser.verificationExpiry ?? docOrUser.verification_expiry;
  if (rawExpiry === undefined || rawExpiry === null || rawExpiry === '') {
    // Legacy manually-verified accounts without an expiry window remain valid unless
    // they previously had a paid/timed verification cycle (`has_ever_been_verified`).
    const hadTimedCycle = Boolean(
      docOrUser.hasEverBeenVerified ?? docOrUser.has_ever_been_verified
    );
    return !hadTimedCycle;
  }

  const expiryMs =
    typeof rawExpiry === 'number' ? rawExpiry : new Date(rawExpiry).getTime();
  if (!Number.isFinite(expiryMs)) return false;
  return expiryMs > now;
}

export function isUserVerificationExpired(docOrUser: any, now = Date.now()): boolean {
  if (!docOrUser) return false;
  const rawExpiry = docOrUser.verificationExpiry ?? docOrUser.verification_expiry;
  const hasEver = Boolean(
    docOrUser.hasEverBeenVerified ?? docOrUser.has_ever_been_verified
  );
  if (rawExpiry !== undefined && rawExpiry !== null && rawExpiry !== '') {
    const expiryMs =
      typeof rawExpiry === 'number' ? rawExpiry : new Date(rawExpiry).getTime();
    if (Number.isFinite(expiryMs) && expiryMs <= now) return true;
  }
  return hasEver && !isUserActivelyVerified(docOrUser, now);
}
