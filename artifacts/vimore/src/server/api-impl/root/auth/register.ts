import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases, getAdminUsers } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { normalizePhoneE164 } from '@/lib/phone';
import {
  APPWRITE_ENDPOINT,
  APPWRITE_PROJECT_ID,
  consumeRateLimit,
  extractSessionCookie,
  getClientIp,
  isHttpsRequest,
} from '@/lib/server-helpers';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(req: NextRequest) {
  try {
    const rl = consumeRateLimit(`auth-register:${getClientIp(req)}`, 10, 10 * 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const email = String(body.email || body.vimoreId || '').trim().toLowerCase();
    const password = String(body.password || '');
    const name = String(body.name || '').trim() || 'ViMore User';
    const nationality = String(body.nationality || '').trim();
    const dob = String(body.dob || body.date_of_birth || '').trim();
    const gender = String(body.gender || '').trim();
    const referredBy = String(body.referredBy || '').trim();
    const e164Phone = normalizePhoneE164(body.phone, nationality);

    if (!email || !password || password.length < 8) {
      return NextResponse.json(
        { error: 'Valid email and password (min 8 chars) are required.' },
        { status: 400 }
      );
    }

    if (!e164Phone) {
      return NextResponse.json(
        { error: 'A valid phone number with country code is required.' },
        { status: 400 }
      );
    }

    const users = getAdminUsers();
    const db = getAdminDatabases();

    const created = await users.create(ID.unique(), email, e164Phone, password, name);
    const savedPhone = String(created.phone || e164Phone).trim() || e164Phone;

    const emailLocal = (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9._]/g, '');
    let username = String(body.username || emailLocal || 'user')
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '')
      .slice(0, 28);
    if (!username) username = `user_${created.$id.slice(0, 8)}`;

    try {
      const existingUsername = await db.listDocuments(DATABASE_ID, COL.USERS, [
        Query.equal('username', username),
        Query.limit(1),
      ]);
      if (existingUsername.documents.length > 0 && existingUsername.documents[0].$id !== created.$id) {
        if (emailLocal && emailLocal !== username) {
          const alt = await db.listDocuments(DATABASE_ID, COL.USERS, [
            Query.equal('username', emailLocal),
            Query.limit(1),
          ]);
          username =
            alt.documents.length === 0
              ? emailLocal
              : `${username.slice(0, 20)}.${created.$id.slice(-4)}`;
        } else {
          username = `${username.slice(0, 20)}.${created.$id.slice(-4)}`;
        }
      }
    } catch {
      username = `${username.slice(0, 20)}.${created.$id.slice(-4)}`;
    }

    const referralCode =
      String(body.referralCode || body.referral_code || '').trim() ||
      `VM${username.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)}${Math.random()
        .toString(36)
        .slice(2, 5)
        .toUpperCase()}`;

    const now = new Date().toISOString();
    const profileData: Record<string, any> = {
      name,
      username,
      email,
      phone: savedPhone,
      nationality,
      date_of_birth: dob,
      gender,
      referral_code: referralCode,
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
      last_seen_at: now,
      join_date: now,
    };

    // Retry saving the users document up to 3 times with a 2-second gap before failing & rolling back Auth.
    let profileDoc: any = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        profileDoc = await db.createDocument(DATABASE_ID, COL.USERS, created.$id, profileData);
        break;
      } catch (docErr: any) {
        if (Number(docErr?.code) === 409) {
          const existing = await db.getDocument(DATABASE_ID, COL.USERS, created.$id).catch(() => null);
          if (existing) {
            if (!existing.phone) {
              profileDoc = await db
                .updateDocument(DATABASE_ID, COL.USERS, created.$id, { phone: savedPhone })
                .catch(() => ({ ...existing, phone: savedPhone }));
            } else {
              profileDoc = existing;
            }
            break;
          }
          // Username collision retry with unique suffix
          username = `${username.slice(0, 18)}.${created.$id.slice(-5)}`;
          profileData.username = username;
        }
        if (attempt < 3) {
          await sleep(2000);
        }
      }
    }

    if (!profileDoc) {
      await users.delete(created.$id).catch(() => {});
      return NextResponse.json(
        { error: 'Signup failed, try again' },
        { status: 500 }
      );
    }

    const sessionRes = await fetch(`${APPWRITE_ENDPOINT}/account/sessions/email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Appwrite-Project': APPWRITE_PROJECT_ID,
      },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });

    const sessionData = await sessionRes.json().catch(() => ({}));
    const cookieSecret = extractSessionCookie(sessionRes.headers.get('set-cookie'));
    const secret = cookieSecret || String(sessionData?.secret || '');

    if (!sessionRes.ok || !secret) {
      await db.deleteDocument(DATABASE_ID, COL.USERS, created.$id).catch(() => {});
      await users.delete(created.$id).catch(() => {});
      return NextResponse.json(
        { error: 'Signup failed, try again' },
        { status: 500 }
      );
    }

    // Optional referral bonus (non-fatal)
    if (referredBy) {
      try {
        const cleanRef = referredBy.replace(/^@/, '');
        const referrers = await db.listDocuments(DATABASE_ID, COL.USERS, [
          Query.equal('username', cleanRef),
          Query.limit(1),
        ]);
        const referrerDoc = referrers.documents[0];
        if (referrerDoc && referrerDoc.$id !== created.$id) {
          const referralBonus = 5000;
          await Promise.allSettled([
            db.createDocument(DATABASE_ID, COL.REFERRALS, ID.unique(), {
              referrer_id: referrerDoc.$id,
              referee_id: created.$id,
              referral_code: referralCode,
              status: 'COMPLETED',
            }),
            db.updateDocument(DATABASE_ID, COL.USERS, referrerDoc.$id, {
              star_balance: Number(referrerDoc.star_balance || 0) + referralBonus,
              referral_count: Number(referrerDoc.referral_count || 0) + 1,
            }),
            db.createDocument(DATABASE_ID, COL.FOLLOWS, ID.unique(), {
              follower_id: created.$id,
              following_id: referrerDoc.$id,
              follower_username: username,
              following_username: referrerDoc.username,
            }),
            db.createDocument(DATABASE_ID, COL.NOTIFICATIONS, ID.unique(), {
              user_id: referrerDoc.$id,
              from_user_id: created.$id,
              from_user_name: name,
              from_user_avatar: '',
              type: 'SYSTEM',
              title: 'Referral Bonus!',
              content: `${name} (@${username}) joined via your referral link. You earned ${referralBonus} stars!`,
              message: `${name} (@${username}) joined via your referral link. You earned ${referralBonus} stars!`,
              is_read: false,
            }),
          ]);
        }
      } catch {
        // non-fatal
      }
    }

    const response = NextResponse.json({
      ok: true,
      userId: created.$id,
      email: created.email,
      phone: profileDoc.phone || savedPhone,
      secret,
      profileDoc,
    });

    response.cookies.set(`a_session_${APPWRITE_PROJECT_ID}`, secret, {
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });

    return response;
  } catch (err: any) {
    const code = Number(err?.code) || 500;
    const rawMsg = String(err?.message || '');
    const msg =
      code === 409 && /phone/i.test(rawMsg)
        ? 'An account with this phone number already exists.'
        : code === 409
        ? 'An account with this ViMore ID already exists.'
        : rawMsg || 'Signup failed, try again';
    return NextResponse.json(
      { error: msg },
      { status: code >= 400 && code < 600 ? code : 500 }
    );
  }
}

