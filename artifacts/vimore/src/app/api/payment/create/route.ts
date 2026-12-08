import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { BUCKET, COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases, getAdminStorage } from '@/lib/appwrite-server';
import {
  createAuditEntry,
  getAuthenticatedProfile,
  getClientIp,
  logSecurityEvent,
} from '@/lib/server-helpers';
import { getUsdToLrdRate } from '@/lib/vimore-pay';
import {
  computePackagePrice,
  getManualPackageById,
  type ManualCurrency,
  type ManualNetwork,
} from '@/lib/vimore-pricing';

export const dynamic = 'force-dynamic';

function normalizeNetwork(raw: unknown): ManualNetwork | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'mtn' || s === 'mtn momo' || s === 'mtn_momo') return 'MTN MoMo';
  return null;
}

function normalizeManualCurrency(raw: unknown): ManualCurrency | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'USD') return 'USD';
  if (s === 'LD' || s === 'LRD') return 'LD';
  return null;
}

export async function POST(req: NextRequest) {
  const session = await getAuthenticatedProfile(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: 'Please sign in to submit a payment.' },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: 'Invalid payment payload.' }, { status: 400 });
  }

  const packageId = String(body.packageId || '').trim();
  const pkg = getManualPackageById(packageId);
  if (!pkg) {
    return NextResponse.json({ ok: false, error: 'Selected package not found.' }, { status: 400 });
  }

  const currency = normalizeManualCurrency(body.currency);
  if (!currency) {
    return NextResponse.json({ ok: false, error: 'Currency must be USD or LD.' }, { status: 400 });
  }

  const network = normalizeNetwork(body.network);
  if (!network) {
    return NextResponse.json(
      { ok: false, error: 'Only MTN MoMo payments are supported.' },
      { status: 400 }
    );
  }

  const screenshotId = String(body.screenshotId || '').trim();
  if (!/^[a-zA-Z0-9._-]{6,36}$/.test(screenshotId)) {
    return NextResponse.json(
      { ok: false, error: 'Please upload a valid receipt screenshot first.' },
      { status: 400 }
    );
  }

  const rawRefCode = String(body.refCode || '').trim().toUpperCase();
  const refCode = /^VBC-[A-Z0-9]{4,12}$/.test(rawRefCode)
    ? rawRefCode
    : `VBC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const cleanPhone = String(body.phone || session.profileDoc?.phone || '')
    .replace(/[^\d+]/g, '')
    .slice(0, 20);

  // Verify the uploaded screenshot actually exists in PAYMENT_SCREENSHOTS bucket
  try {
    const storage = getAdminStorage();
    await storage.getFile(BUCKET.PAYMENT_SCREENSHOTS, screenshotId);
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Receipt screenshot could not be verified. Please upload it again.' },
      { status: 400 }
    );
  }

  const db = getAdminDatabases();

  // Prevent duplicate submission with the exact same pending ref code
  const existing = await db
    .listDocuments(DATABASE_ID, COL.PAYMENT_REQUESTS, [
      Query.equal('user_id', session.authUser.$id),
      Query.equal('code', refCode),
      Query.limit(1),
    ])
    .catch(() => ({ documents: [] }));

  if (existing.documents[0]) {
    return NextResponse.json(
      {
        ok: false,
        error: `Reference code ${refCode} was already submitted. Please start a fresh checkout if needed.`,
      },
      { status: 409 }
    );
  }

  const usdToLrdRate = getUsdToLrdRate();
  const authoritativeAmount = computePackagePrice(pkg, currency, usdToLrdRate);
  const username = String(session.profileDoc?.username || session.authUser.name || 'user').slice(0, 64);
  const name = String(session.profileDoc?.name || session.profileDoc?.display_name || username).slice(0, 128);

  const metaMessage = JSON.stringify({
    network,
    phone: cleanPhone,
    packageId: pkg.id,
  }).slice(0, 512);

  // IMPORTANT: Save as PENDING only — NEVER add credits here. Only Super Admin /api/payment/approve credits balances.
  const created = await db.createDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, ID.unique(), {
    user_id: session.authUser.$id,
    from_user_id: session.authUser.$id,
    to_user_id: 'manual_admin',
    username,
    name,
    currency,
    amount: authoritativeAmount,
    message: metaMessage,
    package_name: `${pkg.credits} C — ${pkg.label}`.slice(0, 128),
    coin_type: 'Credits',
    coin_amount: pkg.credits,
    screenshot_id: screenshotId,
    status: 'PENDING',
    code: refCode,
  });

  const ip = getClientIp(req);
  void Promise.allSettled([
    logSecurityEvent({
      event_type: 'MANUAL_PAYMENT_SUBMITTED',
      severity: 'INFO',
      user_id: session.authUser.$id,
      target_id: created.$id,
      amount: authoritativeAmount,
      currency,
      result: 'success',
      endpoint: '/api/payment/create',
      method: 'POST',
      ip_address: ip,
      details: `@${username} submitted manual ${network} receipt (${refCode}) for ${pkg.credits} C (${authoritativeAmount} ${currency})`,
    }),
    createAuditEntry({
      action: 'MANUAL_PAYMENT_SUBMITTED',
      details: `@${username} submitted manual ${network} payment ${refCode} for +${pkg.credits} C (${authoritativeAmount} ${currency})`,
      performedBy: username,
      performedByName: name,
      performedById: session.authUser.$id,
    }),
  ]);

  return NextResponse.json({
    ok: true,
    id: created.$id,
    status: 'PENDING',
    code: refCode,
    amount: authoritativeAmount,
    currency,
    credits: pkg.credits,
    network,
  });
}
