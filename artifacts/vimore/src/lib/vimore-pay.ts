import 'server-only';
import crypto from 'node:crypto';
import { Query, type Databases } from 'node-appwrite';
import { BUCKET, COL, getAvatarUrl } from './appwrite';
import { DATABASE_ID, getAdminDatabases } from './appwrite-server';
import {
  createAuditEntry,
  listAllDocuments,
  logSecurityEvent,
  safeNotify,
} from './server-helpers';
import {
  computePackagePrice,
  getCreditPackageById,
  maskMsisdn,
  UNVERIFIED_COLLECTION_LIMIT_USD,
  UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD,
  validateLiberiaMsisdn,
  WINAGGREGATOR_NET_RATE,
  type PaymentCurrency,
} from './vimore-pricing';

const RUNTIME_HMAC_FALLBACK = crypto.randomBytes(32).toString('hex');
const inFlightCreditLocks = new Map<string, Promise<CreditResult>>();
let vimoreSchemaReadyPromise: Promise<boolean> | null = null;

export interface VimorePaymentRecord {
  $id: string;
  userId: string;
  username: string;
  packageId: string;
  packageName: string;
  credits: number;
  amountPaid: number;
  netReceived: number;
  currency: PaymentCurrency;
  exchangeRate: number;
  rateSignature: string;
  externalID: string;
  referenceId: string;
  msisdn: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  deliveryId: string;
  credited: boolean;
  failureReason: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreditResult {
  alreadyCredited: boolean;
  newBalance: number;
  creditsAdded: number;
}

// WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
export function isWinEnabled(): boolean {
  return String(process.env.WIN_ENABLED || '').trim().toLowerCase() === 'true';
}

export function isMockMode(): boolean {
  const raw = String(process.env.MOCK_MODE ?? 'true').trim().toLowerCase();
  return raw !== 'false';
}

export function getWinAggregatorConfig() {
  const baseUrl = (process.env.WINAGGREGATOR_BASE_URL || 'https://winaggregator-mtn.com')
    .trim()
    .replace(/\/$/, '');
  const companyName = (process.env.WINAGGREGATOR_COMPANY_NAME || 'Media Tech Liberia').trim();
  const secretString = (process.env.WINAGGREGATOR_SECRET_STRING || '').trim();
  const isVerified = String(process.env.WINAGGREGATOR_ACCOUNT_VERIFIED || '').toLowerCase() === 'true';

  return {
    baseUrl,
    companyName,
    secretString,
    isVerified,
    isConfigured: Boolean(secretString),
    winEnabled: isWinEnabled(),
    mockMode: isMockMode(),
  };
}

export function getUsdToLrdRate(): number {
  const parsed = Number(process.env.USD_TO_LRD_RATE || 200);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 200;
}

function getRateSigningSecret(): string {
  const cfg = getWinAggregatorConfig();
  return cfg.secretString || process.env.CRON_SECRET || RUNTIME_HMAC_FALLBACK;
}

export function signLrdExchangeRate(params: {
  currency: PaymentCurrency;
  rate: number;
  amount: string;
  externalID: string;
}): string {
  const payload = `${params.currency}:${params.rate}:${params.amount}:${params.externalID}`;
  return crypto.createHmac('sha256', getRateSigningSecret()).update(payload).digest('hex');
}

export function sanitizeGatewayMessage(raw: unknown): string {
  const text = String(raw || '').trim();
  if (!text) return 'Payment request failed.';
  const cfg = getWinAggregatorConfig();
  if (cfg.secretString && text.includes(cfg.secretString)) {
    return 'Payment gateway error. Please try again.';
  }
  return text.slice(0, 300);
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function paymentDocId(externalID: string): string {
  return `vp_${sha256Hex(externalID).slice(0, 30)}`;
}

function creditLockDocId(lockKey: string): string {
  return `vlk_${sha256Hex(lockKey).slice(0, 30)}`;
}

function deliveryLockDocId(deliveryId: string): string {
  return `vdl_${sha256Hex(deliveryId).slice(0, 30)}`;
}

export function generateExternalId(previousExternalId?: string, retryAttempt?: number): string {
  const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  if (previousExternalId && previousExternalId.startsWith('VIMORE-')) {
    const cleanBase = previousExternalId.replace(/-R\d+$/i, '').slice(0, 44);
    const nextAttempt = Math.max(2, Math.floor(Number(retryAttempt) || 2));
    return `${cleanBase}-R${nextAttempt}-${randomSuffix.slice(0, 3)}`.slice(0, 64);
  }
  return `VIMORE-${Date.now()}-${randomSuffix}`.slice(0, 64);
}

export async function ensureVimorePaymentsSchema(db: Databases): Promise<boolean> {
  if (vimoreSchemaReadyPromise) {
    return vimoreSchemaReadyPromise;
  }

  vimoreSchemaReadyPromise = (async () => {
    try {
      await db.getCollection(DATABASE_ID, COL.VIMORE_PAYMENTS);
      return true;
    } catch (err: any) {
      if (err?.code !== 404) {
        return false;
      }
    }

    try {
      await db.createCollection(DATABASE_ID, COL.VIMORE_PAYMENTS, 'ViMore Payments', [], false, true);

      const attrs: Array<() => Promise<unknown>> = [
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'userId', 36, true),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'username', 64, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'packageId', 16, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'packageName', 128, false),
        () => db.createIntegerAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'credits', false, 0, 10000000, 0),
        () => db.createFloatAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'amountPaid', false, 0, 100000000, 0),
        () => db.createFloatAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'netReceived', false, 0, 100000000, 0),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'currency', 8, false, 'USD'),
        () => db.createFloatAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'exchangeRate', false, 0, 1000000, 200),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'rateSignature', 128, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'externalID', 64, true),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'referenceId', 128, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'msisdn', 24, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'status', 16, false, 'PENDING'),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'deliveryId', 128, false),
        () => db.createBooleanAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'credited', false, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'failureReason', 512, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'createdAt', 40, false),
        () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_PAYMENTS, 'updatedAt', 40, false),
      ];

      for (const create of attrs) {
        try {
          await create();
        } catch (e: any) {
          if (e?.code !== 409) throw e;
        }
      }

      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        const col = await db.getCollection(DATABASE_ID, COL.VIMORE_PAYMENTS);
        const allReady = (col.attributes || []).every((a: any) => a.status === 'available');
        if (allReady) break;
        await new Promise((r) => setTimeout(r, 600));
      }

      const indexes: Array<[string, any, string[], string[]]> = [
        ['idx_vp_external_id', 'unique', ['externalID'], ['ASC']],
        ['idx_vp_reference_id', 'key', ['referenceId'], ['ASC']],
        ['idx_vp_user_id', 'key', ['userId'], ['ASC']],
        ['idx_vp_status', 'key', ['status'], ['ASC']],
      ];
      for (const [key, type, fields, orders] of indexes) {
        try {
          await db.createIndex(DATABASE_ID, COL.VIMORE_PAYMENTS, key, type, fields, orders);
        } catch {
          // ignore duplicate index
        }
      }

      return true;
    } catch {
      vimoreSchemaReadyPromise = null;
      return false;
    }
  })();

  return vimoreSchemaReadyPromise;
}

function mapDocToPaymentRecord(doc: any): VimorePaymentRecord {
  return {
    $id: String(doc.$id),
    userId: String(doc.userId || doc.user_id || ''),
    username: String(doc.username || ''),
    packageId: String(doc.packageId || ''),
    packageName: String(doc.packageName || doc.package_name || 'Credit Package'),
    credits: Number(doc.credits ?? doc.coin_amount ?? 0),
    amountPaid: Number(doc.amountPaid ?? doc.amount ?? 0),
    netReceived: Number(doc.netReceived ?? 0),
    currency: (String(doc.currency || 'USD').toUpperCase() === 'LRD' ? 'LRD' : 'USD') as PaymentCurrency,
    exchangeRate: Number(doc.exchangeRate || 200),
    rateSignature: String(doc.rateSignature || ''),
    externalID: String(doc.externalID || doc.code || ''),
    referenceId: String(doc.referenceId || doc.reviewed_by || ''),
    msisdn: String(doc.msisdn || ''),
    status: normalizeLocalStatus(doc.status),
    deliveryId: String(doc.deliveryId || ''),
    credited: Boolean(doc.credited),
    failureReason: String(doc.failureReason || doc.rejection_reason || ''),
    createdAt: String(doc.createdAt || doc.$createdAt || new Date().toISOString()),
    updatedAt: String(doc.updatedAt || doc.$updatedAt || new Date().toISOString()),
  };
}

function mapBackupDocToPaymentRecord(doc: any): VimorePaymentRecord {
  let meta: any = {};
  if (typeof doc.message === 'string' && doc.message.startsWith('{')) {
    try {
      meta = JSON.parse(doc.message);
    } catch {
      meta = {};
    }
  }
  const amountPaid = Number(doc.amount ?? meta.amountPaid ?? 0);
  return {
    $id: String(doc.$id),
    userId: String(doc.user_id || ''),
    username: String(doc.username || ''),
    packageId: String(meta.packageId || ''),
    packageName: String(doc.package_name || meta.packageName || 'Credit Package'),
    credits: Number(doc.coin_amount ?? meta.credits ?? 0),
    amountPaid,
    netReceived: Number(meta.netReceived ?? Math.round(amountPaid * WINAGGREGATOR_NET_RATE * 100) / 100),
    currency: (String(doc.currency || 'USD').toUpperCase() === 'LRD' ? 'LRD' : 'USD') as PaymentCurrency,
    exchangeRate: Number(meta.exchangeRate || 200),
    rateSignature: String(meta.rateSignature || ''),
    externalID: String(doc.code || meta.externalID || ''),
    referenceId: String(doc.reviewed_by || meta.referenceId || ''),
    msisdn: String(meta.msisdn || ''),
    status: normalizeLocalStatus(doc.status),
    deliveryId: String(meta.deliveryId || ''),
    credited: Boolean(meta.credited || normalizeLocalStatus(doc.status) === 'SUCCESS'),
    failureReason: String(doc.rejection_reason || ''),
    createdAt: String(doc.$createdAt || new Date().toISOString()),
    updatedAt: String(doc.$updatedAt || new Date().toISOString()),
  };
}

function normalizeLocalStatus(raw: unknown): 'PENDING' | 'SUCCESS' | 'FAILED' {
  const s = String(raw || '').toUpperCase();
  if (s === 'SUCCESS' || s === 'SUCCESSFUL' || s === 'COMPLETED' || s === 'APPROVED') return 'SUCCESS';
  if (s === 'FAILED' || s === 'EXPIRED' || s === 'REJECTED' || s === 'CANCELLED') return 'FAILED';
  return 'PENDING';
}

export async function createPaymentTransaction(
  db: Databases,
  record: Omit<VimorePaymentRecord, '$id'>
): Promise<VimorePaymentRecord> {
  const docId = paymentDocId(record.externalID);
  const ready = await ensureVimorePaymentsSchema(db);

  if (ready) {
    try {
      const created = await db.createDocument(DATABASE_ID, COL.VIMORE_PAYMENTS, docId, record);
      return mapDocToPaymentRecord(created);
    } catch {
      // fallback below if attribute propagation is still settling
    }
  }

  const backupMeta = JSON.stringify({
    packageId: record.packageId,
    packageName: record.packageName,
    credits: record.credits,
    amountPaid: record.amountPaid,
    netReceived: record.netReceived,
    exchangeRate: record.exchangeRate,
    rateSignature: record.rateSignature,
    externalID: record.externalID,
    referenceId: record.referenceId,
    msisdn: record.msisdn,
    deliveryId: record.deliveryId,
    credited: record.credited,
  }).slice(0, 512);

  const backupDoc = await db.createDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, docId, {
    user_id: record.userId,
    from_user_id: record.userId,
    to_user_id: 'winaggregator',
    username: record.username.slice(0, 64),
    name: record.username.slice(0, 128),
    currency: record.currency,
    amount: record.amountPaid,
    message: backupMeta,
    package_name: record.packageName.slice(0, 128),
    coin_type: 'Credits',
    coin_amount: record.credits,
    status: record.status,
    code: record.externalID.slice(0, 64),
    reviewed_by: record.referenceId.slice(0, 64),
  });

  return mapBackupDocToPaymentRecord(backupDoc);
}

export async function updatePaymentTransaction(
  db: Databases,
  docId: string,
  patch: Partial<VimorePaymentRecord>
): Promise<VimorePaymentRecord | null> {
  const ready = await ensureVimorePaymentsSchema(db);
  const nowIso = new Date().toISOString();

  if (ready) {
    try {
      const updated = await db.updateDocument(DATABASE_ID, COL.VIMORE_PAYMENTS, docId, {
        ...patch,
        updatedAt: nowIso,
      });
      return mapDocToPaymentRecord(updated);
    } catch {
      // fall through to backup update
    }
  }

  try {
    const existing = await db.getDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, docId);
    const current = mapBackupDocToPaymentRecord(existing);
    const merged: VimorePaymentRecord = {
      ...current,
      ...patch,
      updatedAt: nowIso,
    };
    const backupMeta = JSON.stringify({
      packageId: merged.packageId,
      packageName: merged.packageName,
      credits: merged.credits,
      amountPaid: merged.amountPaid,
      netReceived: merged.netReceived,
      exchangeRate: merged.exchangeRate,
      rateSignature: merged.rateSignature,
      externalID: merged.externalID,
      referenceId: merged.referenceId,
      msisdn: merged.msisdn,
      deliveryId: merged.deliveryId,
      credited: merged.credited,
    }).slice(0, 512);

    const updatedBackup = await db.updateDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, docId, {
      status: merged.status,
      reviewed_by: merged.referenceId.slice(0, 64),
      reviewed_at: merged.status === 'SUCCESS' ? nowIso : existing.reviewed_at || null,
      rejection_reason: (merged.failureReason || '').slice(0, 512),
      message: backupMeta,
    });
    return mapBackupDocToPaymentRecord(updatedBackup);
  } catch {
    return null;
  }
}

export async function findPaymentTransaction(
  db: Databases,
  lookup: { externalID?: string; referenceId?: string }
): Promise<VimorePaymentRecord | null> {
  const ext = (lookup.externalID || '').trim();
  const ref = (lookup.referenceId || '').trim();
  const ready = await ensureVimorePaymentsSchema(db);

  if (ready) {
    if (ext) {
      try {
        const direct = await db.getDocument(DATABASE_ID, COL.VIMORE_PAYMENTS, paymentDocId(ext));
        return mapDocToPaymentRecord(direct);
      } catch {
        const res = await db
          .listDocuments(DATABASE_ID, COL.VIMORE_PAYMENTS, [Query.equal('externalID', ext), Query.limit(1)])
          .catch(() => ({ documents: [] }));
        if (res.documents[0]) return mapDocToPaymentRecord(res.documents[0]);
      }
    }
    if (ref) {
      const res = await db
        .listDocuments(DATABASE_ID, COL.VIMORE_PAYMENTS, [Query.equal('referenceId', ref), Query.limit(1)])
        .catch(() => ({ documents: [] }));
      if (res.documents[0]) return mapDocToPaymentRecord(res.documents[0]);
    }
  }

  // Fallback lookup in COL.PAYMENT_REQUESTS
  if (ext) {
    try {
      const doc = await db.getDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, paymentDocId(ext));
      return mapBackupDocToPaymentRecord(doc);
    } catch {
      const res = await db
        .listDocuments(DATABASE_ID, COL.PAYMENT_REQUESTS, [Query.equal('code', ext), Query.limit(1)])
        .catch(() => ({ documents: [] }));
      if (res.documents[0]) return mapBackupDocToPaymentRecord(res.documents[0]);
    }
  }
  if (ref) {
    const res = await db
      .listDocuments(DATABASE_ID, COL.PAYMENT_REQUESTS, [Query.equal('reviewed_by', ref.slice(0, 64)), Query.limit(1)])
      .catch(() => ({ documents: [] }));
    if (res.documents[0]) return mapBackupDocToPaymentRecord(res.documents[0]);
  }

  return null;
}

export function normalizeGatewayStatus(rawStatus: unknown, httpStatus?: number): 'PENDING' | 'SUCCESS' | 'FAILED' {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (s === 'SUCCESS' || s === 'SUCCESSFUL' || s === 'COMPLETED' || s === 'PAID' || s === 'APPROVED') {
    return 'SUCCESS';
  }
  if (
    s === 'FAILED' ||
    s === 'FAILURE' ||
    s === 'REJECTED' ||
    s === 'CANCELLED' ||
    s === 'CANCELED' ||
    s === 'EXPIRED' ||
    s === 'DECLINED' ||
    s === 'TIMEOUT' ||
    s === 'ERROR'
  ) {
    return 'FAILED';
  }
  if (s === 'PENDING' || s === 'PROCESSING' || s === 'INITIATED' || s === 'ACCEPTED' || s === 'IN_PROGRESS') {
    return 'PENDING';
  }
  if (httpStatus === 202) return 'PENDING';
  return 'PENDING';
}

export function extractWinAggregatorFields(payload: any): {
  statusRaw: string;
  referenceId: string;
  externalID: string;
  message: string;
  event: string;
} {
  const data =
    payload?.data?.data && typeof payload.data.data === 'object'
      ? payload.data.data
      : payload?.data && typeof payload.data === 'object'
      ? payload.data
      : payload;
  const statusRaw = String(
    data?.status ?? payload?.status ?? data?.state ?? payload?.state ?? ''
  ).trim();
  const referenceId = String(
    data?.reference_id ??
      data?.referenceId ??
      data?.ref_id ??
      data?.transaction_id ??
      data?.transactionId ??
      payload?.reference_id ??
      payload?.referenceId ??
      payload?.ref_id ??
      data?.id ??
      ''
  ).trim();
  const externalID = String(
    data?.externalID ??
      data?.externalId ??
      data?.external_id ??
      payload?.externalID ??
      payload?.externalId ??
      payload?.external_id ??
      ''
  ).trim();
  const message = String(
    data?.message ?? payload?.message ?? payload?.error ?? data?.reason ?? ''
  ).trim();
  const event = String(payload?.event ?? data?.event ?? '').trim().toLowerCase();

  return { statusRaw, referenceId, externalID, message, event };
}

export async function callWinAggregatorCollection(params: {
  amount: string;
  currency: PaymentCurrency;
  externalID: string;
  msisdn: string;
  rateSignature?: string;
}): Promise<{
  httpStatus: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  referenceId: string;
  message: string;
  raw: any;
}> {
  const cfg = getWinAggregatorConfig();
  if (!cfg.secretString) {
    throw new Error('Payment gateway is not configured on the server.');
  }

  const bodyPayload: Record<string, string> = {
    company_name: cfg.companyName,
    secret_string: cfg.secretString,
    amount: params.amount,
    currency: params.currency,
    externalID: params.externalID,
    msisdn: params.msisdn,
  };
  if (params.currency === 'LRD' && params.rateSignature) {
    bodyPayload.rate_signature = params.rateSignature;
  }

  const res = await fetch(`${cfg.baseUrl}/api/v1/collection`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(bodyPayload),
    cache: 'no-store',
    signal: AbortSignal.timeout(90_000),
  });

  const data = await res.json().catch(() => ({}));
  const extracted = extractWinAggregatorFields(data);

  if (res.status === 202) {
    return {
      httpStatus: res.status,
      status: 'PENDING',
      referenceId: extracted.referenceId,
      message: sanitizeGatewayMessage(extracted.message || 'Waiting for MTN MoMo PIN confirmation.'),
      raw: data,
    };
  }

  if (!res.ok) {
    return {
      httpStatus: res.status,
      status: 'FAILED',
      referenceId: extracted.referenceId,
      message: sanitizeGatewayMessage(extracted.message || `Payment request declined (${res.status}).`),
      raw: data,
    };
  }

  const normalized = normalizeGatewayStatus(extracted.statusRaw, res.status);
  return {
    httpStatus: res.status,
    status: normalized,
    referenceId: extracted.referenceId,
    message: sanitizeGatewayMessage(extracted.message),
    raw: data,
  };
}

export async function callWinAggregatorStatus(referenceId: string): Promise<{
  httpStatus: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  referenceId: string;
  externalID: string;
  message: string;
}> {
  const cfg = getWinAggregatorConfig();
  if (!cfg.secretString) {
    throw new Error('Payment gateway is not configured on the server.');
  }

  const res = await fetch(
    `${cfg.baseUrl}/api/v1/collection/status/${encodeURIComponent(referenceId)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-company-name': cfg.companyName,
        'x-secret-string': cfg.secretString,
        Authorization: `Bearer ${cfg.secretString}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    }
  );

  const data = await res.json().catch(() => ({}));
  const extracted = extractWinAggregatorFields(data);

  if (!res.ok && res.status !== 202) {
    const isTransient =
      res.status === 404 ||
      res.status === 408 ||
      res.status === 425 ||
      res.status === 429 ||
      res.status >= 500;
    return {
      httpStatus: res.status,
      status: isTransient ? 'PENDING' : 'FAILED',
      referenceId: extracted.referenceId || referenceId,
      externalID: extracted.externalID,
      message: sanitizeGatewayMessage(extracted.message || `Status check returned ${res.status}`),
    };
  }

  return {
    httpStatus: res.status,
    status: normalizeGatewayStatus(extracted.statusRaw, res.status),
    referenceId: extracted.referenceId || referenceId,
    externalID: extracted.externalID,
    message: sanitizeGatewayMessage(extracted.message),
  };
}

export async function callWinAggregatorAccountBalance(): Promise<any> {
  const cfg = getWinAggregatorConfig();
  if (!cfg.secretString) {
    throw new Error('Payment gateway is not configured on the server.');
  }

  const res = await fetch(`${cfg.baseUrl}/api/v1/account-balance`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'x-company-name': cfg.companyName,
      'x-secret-string': cfg.secretString,
      Authorization: `Bearer ${cfg.secretString}`,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(sanitizeGatewayMessage(data?.message || data?.error || `Balance request failed (${res.status})`));
  }
  return data;
}

export async function callWinAggregatorWithdraw(params: {
  amount: string;
  currency: PaymentCurrency;
  msisdn: string;
  externalID: string;
}): Promise<any> {
  const cfg = getWinAggregatorConfig();
  if (!cfg.secretString) {
    throw new Error('Payment gateway is not configured on the server.');
  }

  const res = await fetch(`${cfg.baseUrl}/api/v1/withdraw`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      company_name: cfg.companyName,
      secret_string: cfg.secretString,
      amount: params.amount,
      currency: params.currency,
      msisdn: params.msisdn,
      externalID: params.externalID,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(45_000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(sanitizeGatewayMessage(data?.message || data?.error || `Withdrawal failed (${res.status})`));
  }
  return data;
}

/**
 * Atomically credit a user's wallet EXACTLY ONCE for a successful payment.
 * Uses Appwrite unique document ID creation on COL.PAYMENT_REQUESTS as a
 * distributed atomic lock so concurrent webhook retries or status polls
 * can never credit the same reference_id or delivery_id twice.
 */
export async function creditPaymentOnce(
  db: Databases,
  tx: VimorePaymentRecord,
  opts?: { referenceId?: string; deliveryId?: string; source?: string; ip?: string }
): Promise<CreditResult> {
  const lockKey = (opts?.referenceId || tx.referenceId || tx.externalID).trim();
  const existingFlight = inFlightCreditLocks.get(lockKey);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<CreditResult> => {
    // 1. Fast check on current record state
    if (tx.credited || tx.status === 'SUCCESS') {
      const userDoc = await db.getDocument(DATABASE_ID, COL.USERS, tx.userId).catch(() => null);
      const currentBalance = Number(userDoc?.diamond_balance ?? userDoc?.credit_balance ?? 0);
      return { alreadyCredited: true, newBalance: currentBalance, creditsAdded: 0 };
    }

    // 2. Webhook delivery deduplication lock (atomic 409 check)
    const deliveryId = (opts?.deliveryId || '').trim();
    if (deliveryId) {
      if (tx.deliveryId && tx.deliveryId === deliveryId) {
        const userDoc = await db.getDocument(DATABASE_ID, COL.USERS, tx.userId).catch(() => null);
        return {
          alreadyCredited: true,
          newBalance: Number(userDoc?.diamond_balance ?? userDoc?.credit_balance ?? 0),
          creditsAdded: 0,
        };
      }
      try {
        await db.createDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, deliveryLockDocId(deliveryId), {
          user_id: tx.userId,
          status: 'DELIVERY_LOCK',
          code: deliveryId.slice(0, 64),
          coin_amount: tx.credits,
          amount: tx.amountPaid,
          currency: tx.currency,
        });
      } catch (e: any) {
        if (e?.code === 409) {
          const userDoc = await db.getDocument(DATABASE_ID, COL.USERS, tx.userId).catch(() => null);
          return {
            alreadyCredited: true,
            newBalance: Number(userDoc?.diamond_balance ?? userDoc?.credit_balance ?? 0),
            creditsAdded: 0,
          };
        }
      }
    }

    // 3. Distributed atomic credit lock on reference_id / externalID
    try {
      await db.createDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, creditLockDocId(lockKey), {
        user_id: tx.userId,
        status: 'CREDIT_LOCK',
        code: lockKey.slice(0, 64),
        coin_amount: tx.credits,
        amount: tx.amountPaid,
        currency: tx.currency,
      });
    } catch (e: any) {
      if (e?.code === 409) {
        const userDoc = await db.getDocument(DATABASE_ID, COL.USERS, tx.userId).catch(() => null);
        return {
          alreadyCredited: true,
          newBalance: Number(userDoc?.diamond_balance ?? userDoc?.credit_balance ?? 0),
          creditsAdded: 0,
        };
      }
      throw e;
    }

    // 4. Increment user's Credits balance
    const userDoc = await db.getDocument(DATABASE_ID, COL.USERS, tx.userId);
    const currentCredits = Number(userDoc.diamond_balance ?? userDoc.credit_balance ?? 0);
    const nextCredits = Math.round((currentCredits + tx.credits) * 100) / 100;

    await db.updateDocument(DATABASE_ID, COL.USERS, tx.userId, {
      diamond_balance: nextCredits,
      credit_balance: nextCredits,
    });

    const finalRef = (opts?.referenceId || tx.referenceId || '').trim();
    await updatePaymentTransaction(db, tx.$id, {
      status: 'SUCCESS',
      credited: true,
      referenceId: finalRef,
      deliveryId: deliveryId || tx.deliveryId,
      failureReason: '',
    });

    // 5. Non-blocking notifications & audit logs (do slow work after core commit)
    void Promise.allSettled([
      safeNotify({
        user_id: tx.userId,
        from_user_id: 'system',
        from_user_name: 'ViMore Gateway',
        type: 'SYSTEM',
        title: 'Credits Added',
        content: `Payment Successful! +${tx.credits.toLocaleString()} Credits added (${tx.currency === 'USD' ? `$${tx.amountPaid.toFixed(2)}` : `L$${tx.amountPaid.toLocaleString()}`}).`,
        action_href: '/currency',
      }),
      logSecurityEvent({
        event_type: 'VIMORE_PAYMENT_SUCCESS',
        severity: 'INFO',
        user_id: tx.userId,
        target_id: tx.externalID,
        amount: tx.amountPaid,
        currency: tx.currency,
        result: 'success',
        endpoint: opts?.source || '/api/vimore/pay',
        method: 'POST',
        ip_address: opts?.ip || '',
        details: `Credited +${tx.credits} C for @${tx.username || tx.userId} (${tx.externalID}, net ${tx.netReceived} ${tx.currency})`,
      }),
      createAuditEntry({
        action: 'VIMORE_PAYMENT_SUCCESS',
        details: `@${tx.username || tx.userId} paid ${tx.amountPaid} ${tx.currency} (96% net: ${tx.netReceived} ${tx.currency}) for +${tx.credits} Credits [${tx.externalID}]`,
        performedBy: 'winaggregator',
        performedByName: 'WinAggregator MTN MoMo',
        performedById: tx.userId,
        performedByAvatar: userDoc.avatar_id ? getAvatarUrl(BUCKET.AVATARS, userDoc.avatar_id) : '',
      }),
    ]);

    return {
      alreadyCredited: false,
      newBalance: nextCredits,
      creditsAdded: tx.credits,
    };
  })();

  inFlightCreditLocks.set(lockKey, task);
  try {
    return await task;
  } finally {
    inFlightCreditLocks.delete(lockKey);
  }
}

export function verifyWinAggregatorWebhookSignature(params: {
  timestampHeader: string | null;
  signatureHeader: string | null;
  rawBody: string;
}): { valid: boolean; reason?: string } {
  const cfg = getWinAggregatorConfig();
  if (!cfg.secretString) {
    return { valid: false, reason: 'Webhook secret not configured.' };
  }

  const tsRaw = (params.timestampHeader || '').trim();
  const sigRaw = (params.signatureHeader || '').trim();
  if (!tsRaw || !sigRaw) {
    return { valid: false, reason: 'Missing required webhook signature headers.' };
  }

  // Parse timestamp (Unix seconds, Unix ms, or ISO string) and reject > 5 minutes old
  let tsMs = Number(tsRaw);
  if (Number.isFinite(tsMs) && /^\d+$/.test(tsRaw)) {
    if (tsRaw.length <= 11) tsMs *= 1000;
  } else {
    tsMs = Date.parse(tsRaw);
  }
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
    return { valid: false, reason: 'Webhook timestamp expired or invalid.' };
  }

  const cleanSig = sigRaw.replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[0-9a-f]+$/i.test(cleanSig)) {
    return { valid: false, reason: 'Invalid webhook signature format.' };
  }

  const expectedHex = crypto
    .createHmac('sha256', cfg.secretString)
    .update(`${tsRaw}.${params.rawBody}`)
    .digest('hex')
    .toLowerCase();

  const sigBuf = Buffer.from(cleanSig, 'hex');
  const expBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid webhook signature.' };
  }

  return { valid: true };
}

export async function listVimorePaymentsForAdmin(db: Databases): Promise<{
  transactions: Array<VimorePaymentRecord & { maskedMsisdn: string }>;
  summary: {
    collectedUsd: number;
    collectedLrd: number;
    lrdAsUsd: number;
    totalUsdEquivalent: number;
    netUsdEquivalent: number;
    limitUsd: number;
    remainingUsd: number;
    withdrawAllowanceUsd: number;
    isVerified: boolean;
    exchangeRate: number;
    successCount: number;
  };
}> {
  const cfg = getWinAggregatorConfig();
  const currentRate = getUsdToLrdRate();
  const ready = await ensureVimorePaymentsSchema(db);

  const byExt = new Map<string, VimorePaymentRecord>();

  if (ready) {
    const docs = await listAllDocuments(
      db,
      COL.VIMORE_PAYMENTS,
      [Query.orderDesc('$createdAt')],
      500
    ).catch(() => []);
    for (const d of docs) {
      const rec = mapDocToPaymentRecord(d);
      if (rec.externalID.startsWith('VIMORE-')) {
        byExt.set(rec.externalID, rec);
      }
    }
  }

  // Also check COL.PAYMENT_REQUESTS for any gateway records stored before/during schema warm-up
  const backupDocs = await listAllDocuments(
    db,
    COL.PAYMENT_REQUESTS,
    [Query.startsWith('code', 'VIMORE-'), Query.orderDesc('$createdAt')],
    500
  ).catch(() => []);
  for (const d of backupDocs) {
    const rec = mapBackupDocToPaymentRecord(d);
    if (rec.externalID.startsWith('VIMORE-') && !byExt.has(rec.externalID)) {
      byExt.set(rec.externalID, rec);
    }
  }

  const transactions = Array.from(byExt.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((tx) => ({
      ...tx,
      maskedMsisdn: maskMsisdn(tx.msisdn),
    }));

  let collectedUsd = 0;
  let collectedLrd = 0;
  let lrdAsUsd = 0;
  let successCount = 0;

  for (const tx of transactions) {
    if (tx.status === 'SUCCESS') {
      successCount++;
      if (tx.currency === 'USD') {
        collectedUsd += tx.amountPaid;
      } else {
        collectedLrd += tx.amountPaid;
        const rateUsed = tx.exchangeRate > 0 ? tx.exchangeRate : currentRate;
        lrdAsUsd += tx.amountPaid / rateUsed;
      }
    }
  }

  collectedUsd = Math.round(collectedUsd * 100) / 100;
  collectedLrd = Math.round(collectedLrd * 100) / 100;
  lrdAsUsd = Math.round(lrdAsUsd * 100) / 100;
  const totalUsdEquivalent = Math.round((collectedUsd + lrdAsUsd) * 100) / 100;
  const netUsdEquivalent = Math.round(totalUsdEquivalent * WINAGGREGATOR_NET_RATE * 100) / 100;
  const remainingUsd = cfg.isVerified
    ? Infinity
    : Math.max(0, Math.round((UNVERIFIED_COLLECTION_LIMIT_USD - totalUsdEquivalent) * 100) / 100);

  return {
    transactions,
    summary: {
      collectedUsd,
      collectedLrd,
      lrdAsUsd,
      totalUsdEquivalent,
      netUsdEquivalent,
      limitUsd: UNVERIFIED_COLLECTION_LIMIT_USD,
      remainingUsd: cfg.isVerified ? -1 : remainingUsd,
      withdrawAllowanceUsd: UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD,
      isVerified: cfg.isVerified,
      exchangeRate: currentRate,
      successCount,
    },
  };
}

export function buildValidatedServerOrder(input: {
  packageId: string;
  currency: string;
  msisdn: string;
  previousExternalId?: string;
  retryAttempt?: number;
}) {
  const pkg = getCreditPackageById(String(input.packageId || '').trim());
  if (!pkg) {
    throw new Error('Selected credit package was not found.');
  }

  const rawCurrency = String(input.currency || '').trim().toUpperCase();
  const currency: PaymentCurrency = rawCurrency === 'USD' ? 'USD' : rawCurrency === 'LRD' || rawCurrency === 'LD' ? 'LRD' : (() => {
    throw new Error('Currency must be USD or LRD.');
  })();

  const phoneCheck = validateLiberiaMsisdn(input.msisdn);
  if (!phoneCheck.valid) {
    throw new Error(phoneCheck.error || 'Invalid MTN MoMo phone number.');
  }

  const exchangeRate = getUsdToLrdRate();
  const amountPaid = computePackagePrice(pkg, currency, exchangeRate);
  const netReceived = Math.round(amountPaid * WINAGGREGATOR_NET_RATE * 100) / 100;
  const formattedAmount = currency === 'USD' ? amountPaid.toFixed(2) : String(Math.round(amountPaid));
  const externalID = generateExternalId(input.previousExternalId, input.retryAttempt);
  const rateSignature =
    currency === 'LRD'
      ? signLrdExchangeRate({ currency, rate: exchangeRate, amount: formattedAmount, externalID })
      : '';

  return {
    pkg,
    currency,
    msisdn: phoneCheck.normalized,
    exchangeRate,
    amountPaid,
    netReceived,
    formattedAmount,
    externalID,
    rateSignature,
  };
}

export { getAdminDatabases, computePackagePrice, getCreditPackageById };
