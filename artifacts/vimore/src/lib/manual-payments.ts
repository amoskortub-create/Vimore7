import 'server-only';
import { Query, type Databases } from 'node-appwrite';
import { BUCKET, COL, getAvatarUrl, getFileUrl } from './appwrite';
import { DATABASE_ID } from './appwrite-server';
import { listAllDocuments } from './server-helpers';

export interface ManualPaymentItem {
  $id: string;
  userId: string;
  userName: string;
  username: string;
  userAvatar: string;
  userVerified: boolean;
  packageId: string;
  packageName: string;
  credits: number;
  amount: number;
  currency: 'USD' | 'LD';
  network: 'MTN MoMo';
  refCode: string;
  phone: string;
  screenshotId: string;
  screenshotUrl: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason: string;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export function isManualPaymentDocument(doc: any): boolean {
  const status = String(doc?.status || '').toUpperCase();
  if (status === 'CREDIT_LOCK' || status === 'DELIVERY_LOCK') return false;

  const code = String(doc?.code || '').trim().toUpperCase();
  const toUser = String(doc?.to_user_id || '').trim().toLowerCase();

  if (code.startsWith('VIMORE-')) return false;
  if (toUser === 'winaggregator') return false;

  return (
    code.startsWith('VBC-') ||
    toUser === 'manual_admin' ||
    Boolean(doc?.screenshot_id)
  );
}

export function parseManualMessageMeta(rawMessage: unknown): {
  network: 'MTN MoMo';
  phone: string;
  packageId: string;
} {
  let networkRaw = '';
  let phone = '';
  let packageId = '';

  if (typeof rawMessage === 'string' && rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage);
      networkRaw = String(parsed?.network || '');
      phone = String(parsed?.phone || '');
      packageId = String(parsed?.packageId || '');
    } catch {
      // ignore malformed json
    }
  } else if (typeof rawMessage === 'string') {
    networkRaw = rawMessage;
  }

  void networkRaw;
  return {
    network: 'MTN MoMo',
    phone: phone.trim(),
    packageId: packageId.trim(),
  };
}

export async function listManualPaymentsForAdmin(db: Databases): Promise<{
  payments: ManualPaymentItem[];
  counts: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
  };
}> {
  const [docs, users] = await Promise.all([
    listAllDocuments(db, COL.PAYMENT_REQUESTS, [Query.orderDesc('$createdAt')], 500).catch(() => []),
    listAllDocuments(db, COL.USERS, [Query.orderDesc('$createdAt')], 2000).catch(() => []),
  ]);

  const userById = new Map<string, any>();
  const userByUsername = new Map<string, any>();
  for (const u of users) {
    userById.set(u.$id, u);
    if (u.username) userByUsername.set(String(u.username).toLowerCase(), u);
  }

  const manualDocs = docs.filter(isManualPaymentDocument);

  let pending = 0;
  let approved = 0;
  let rejected = 0;

  const payments: ManualPaymentItem[] = manualDocs.map((doc: any) => {
    const meta = parseManualMessageMeta(doc.message);
    const u =
      (doc.user_id && userById.get(doc.user_id)) ||
      (doc.username && userByUsername.get(String(doc.username).toLowerCase())) ||
      null;

    const rawStatus = String(doc.status || 'PENDING').toUpperCase();
    const status: 'PENDING' | 'APPROVED' | 'REJECTED' =
      rawStatus === 'APPROVED' || rawStatus === 'SUCCESS'
        ? 'APPROVED'
        : rawStatus === 'REJECTED' || rawStatus === 'FAILED'
        ? 'REJECTED'
        : 'PENDING';

    if (status === 'PENDING') pending++;
    else if (status === 'APPROVED') approved++;
    else rejected++;

    const rawCur = String(doc.currency || 'USD').toUpperCase();
    const currency: 'USD' | 'LD' = rawCur === 'LD' || rawCur === 'LRD' ? 'LD' : 'USD';
    const screenshotId = String(doc.screenshot_id || '').trim();

    return {
      $id: String(doc.$id),
      userId: String(doc.user_id || u?.$id || ''),
      userName: String(u?.name || u?.display_name || doc.name || doc.username || 'ViMore User'),
      username: String(u?.username || doc.username || 'user'),
      userAvatar: u?.avatar_id ? getAvatarUrl(BUCKET.AVATARS, u.avatar_id) : String(u?.avatar || ''),
      userVerified: Boolean(u?.is_verified),
      packageId: meta.packageId,
      packageName: String(doc.package_name || `${Number(doc.coin_amount || 0)} Credits`),
      credits: Number(doc.coin_amount || 0),
      amount: Number(doc.amount || 0),
      currency,
      network: meta.network,
      refCode: String(doc.code || ''),
      phone: meta.phone || String(u?.phone || ''),
      screenshotId,
      screenshotUrl: screenshotId ? getFileUrl(BUCKET.PAYMENT_SCREENSHOTS, screenshotId) : '',
      status,
      rejectionReason: String(doc.rejection_reason || ''),
      reviewedBy: doc.reviewed_by ? String(doc.reviewed_by) : null,
      reviewedByName: doc.reviewed_by_name ? String(doc.reviewed_by_name) : null,
      reviewedAt: doc.reviewed_at ? String(doc.reviewed_at) : null,
      createdAt: String(doc.$createdAt || new Date().toISOString()),
    };
  });

  return {
    payments,
    counts: {
      pending,
      approved,
      rejected,
      total: payments.length,
    },
  };
}
