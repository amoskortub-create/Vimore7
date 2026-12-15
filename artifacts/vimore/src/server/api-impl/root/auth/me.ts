import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getRawAuthenticatedProfile, isAccountDeleted } from '@/lib/server-helpers';
import { isUserVerificationExpired } from '@/lib/verification';
import { normalizePhoneE164 } from '@/lib/phone';

export async function GET(req: NextRequest) {
  const session = await getRawAuthenticatedProfile(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (isAccountDeleted(session.profileDoc)) {
    return NextResponse.json(
      {
        error: 'This account has been deleted and is scheduled for permanent data deletion after 90 days.',
        deleted: true,
        scheduledDeletionAt: session.profileDoc?.scheduled_deletion_at || null,
      },
      { status: 403 }
    );
  }

  const db = getAdminDatabases();
  let safeProfile = session.profileDoc;

  // Self-heal missing users document if an Auth account exists without one
  if (!safeProfile && session.authUser?.$id) {
    try {
      const email = String(session.authUser.email || '').trim().toLowerCase();
      const emailLocal = (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9._]/g, '');
      let username = emailLocal.slice(0, 28) || `user_${session.authUser.$id.slice(0, 8)}`;
      const existingU = await db.listDocuments(DATABASE_ID, COL.USERS, [
        Query.equal('username', username),
        Query.limit(1),
      ]).catch(() => ({ documents: [] as any[] }));
      if (existingU.documents[0] && existingU.documents[0].$id !== session.authUser.$id) {
        username = `${username.slice(0, 20)}.${session.authUser.$id.slice(-4)}`;
      }
      const healedPhone = normalizePhoneE164(session.authUser.phone) || (session.authUser.phone ? String(session.authUser.phone).trim() : '');
      const nowIso = new Date().toISOString();
      safeProfile = await db.createDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
        name: String(session.authUser.name || username).trim(),
        username,
        email,
        ...(healedPhone ? { phone: healedPhone } : {}),
        nationality: '',
        date_of_birth: '',
        gender: '',
        referral_code: `VM${username.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        referral_count: 0,
        role: 'USER',
        diamond_balance: 0,
        credit_balance: 0,
        gold_balance: 0,
        star_balance: 0,
        followers_count: 0,
        following_count: 0,
        friends_count: 0,
        posts_count: 0,
        is_verified: false,
        has_ever_been_verified: false,
        is_online: true,
        last_seen_at: nowIso,
        join_date: session.authUser.$createdAt || nowIso,
      });
    } catch {
      // Non-fatal fallback
    }
  }

  let hasSecurityPin = false;
  if (safeProfile) {
    const updates: Record<string, any> = {};
    const authPhone = session.authUser?.phone ? String(session.authUser.phone).trim() : '';
    if ((!safeProfile.phone || String(safeProfile.phone).trim() === '') && authPhone) {
      const normalized = normalizePhoneE164(authPhone) || authPhone;
      updates.phone = normalized;
      safeProfile = { ...safeProfile, phone: normalized };
    }

    if (safeProfile.is_verified && isUserVerificationExpired(safeProfile)) {
      updates.is_verified = false;
      safeProfile = { ...safeProfile, is_verified: false };
    }

    if (Object.keys(updates).length > 0) {
      await db.updateDocument(DATABASE_ID, COL.USERS, safeProfile.$id, updates).catch(() => {});
    }

    const { biometric_pin_hash, security_answer: _sa, ...rest } = safeProfile;
    hasSecurityPin = Boolean(biometric_pin_hash);
    safeProfile = { ...rest, has_security_pin: hasSecurityPin };
  }

  return NextResponse.json({
    authUser: session.authUser,
    profileDoc: safeProfile,
    hasSecurityPin,
  });
}

