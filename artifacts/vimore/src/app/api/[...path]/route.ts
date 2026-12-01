import { NextRequest, NextResponse } from 'next/server';

import * as AuthChangePassword from '@/server/api-impl/root/auth/change-password';
import * as AuthLogin from '@/server/api-impl/root/auth/login';
import * as AuthLogout from '@/server/api-impl/root/auth/logout';
import * as AuthMe from '@/server/api-impl/root/auth/me';
import * as AuthRegister from '@/server/api-impl/root/auth/register';
import * as AuthRefresh from '@/server/api-impl/root/auth/refresh';
import * as AuthResetPassword from '@/server/api-impl/root/auth/reset-password';
import * as AuthLookupPhone from '@/server/api-impl/root/auth/lookup-phone';
import * as AuthCreateProfile from '@/server/api-impl/root/auth/create-profile';
import * as AccountDelete from '@/server/api-impl/root/account/delete';
import * as AdvertiseSubmit from '@/server/api-impl/root/advertise/submit';
import * as CronCleanup from '@/server/api-impl/root/cron/cleanup';
import * as CronExpiryAlerts from '@/server/api-impl/root/cron/expiry-alerts';
import * as Calls from '@/server/api-impl/root/calls';
import * as File from '@/server/api-impl/root/file';
import * as FriendsAction from '@/server/api-impl/root/friends/action';
import * as DebugAdminWrite from '@/server/api-impl/root/debug-adminwrite';
import * as Intelligent from '@/server/api-impl/root/intelligent';
import * as IntelligentDelete from '@/server/api-impl/root/intelligent-delete';
import * as KnowledgeAdmin from '@/server/api-impl/root/knowledge-admin';
import * as LinkPreview from '@/server/api-impl/root/link-preview';
import * as MarketplaceCreateStore from '@/server/api-impl/root/marketplace/create-store';
import * as MarketplaceMessagesConversations from '@/server/api-impl/root/marketplace/messages/conversations';
import * as MarketplaceMessagesList from '@/server/api-impl/root/marketplace/messages/list';
import * as MarketplaceMessagesSend from '@/server/api-impl/root/marketplace/messages/send';
import * as MessagesMarkRead from '@/server/api-impl/root/messages/mark-read';
import * as MessagesSend from '@/server/api-impl/root/messages/send';
import * as MessagesViewOnce from '@/server/api-impl/root/messages/view-once';
import * as Moderate from '@/server/api-impl/root/moderate';
import * as MusicCatalog from '@/server/api-impl/root/music/catalog';
import * as MusicStream from '@/server/api-impl/root/music/stream';
import * as NotificationsDelete from '@/server/api-impl/root/notifications-delete';
import * as NotificationsList from '@/server/api-impl/root/notifications-list';
import * as NotificationsMarkRead from '@/server/api-impl/root/notifications-mark-read';
import * as PaymentApprove from '@/server/api-impl/root/payment/approve';
import * as PaymentCreate from '@/server/api-impl/root/payment/create';
import * as PaymentReject from '@/server/api-impl/root/payment/reject';
import * as PostsCreate from '@/server/api-impl/root/posts/create';
import * as Presence from '@/server/api-impl/root/presence';
import * as PushSend from '@/server/api-impl/root/push/send';
import * as PushSubscribe from '@/server/api-impl/root/push/subscribe';
import * as PushUnsubscribe from '@/server/api-impl/root/push/unsubscribe';
import * as NativePushSubscribe from '@/server/api-impl/root/push/native-subscribe';
import * as PushVapidKey from '@/server/api-impl/root/push/vapid-key';
import * as TransactionBoost from '@/server/api-impl/root/transaction/boost';
import * as TransactionGift from '@/server/api-impl/root/transaction/gift';
import * as TransactionLockPost from '@/server/api-impl/root/transaction/lock-post';
import * as TransactionSubscribe from '@/server/api-impl/root/transaction/subscribe';
import * as TransactionUnlockMusic from '@/server/api-impl/root/transaction/unlock-music';
import * as TransactionUnlockPost from '@/server/api-impl/root/transaction/unlock-post';
import * as TransactionVerify from '@/server/api-impl/root/transaction/verify';
import * as UploadChunk from '@/server/api-impl/root/upload-chunk';
import * as UploadReel from '@/server/api-impl/root/upload-reel';
import * as UploadVoice from '@/server/api-impl/root/upload-voice';
import * as StoriesCreate from '@/server/api-impl/root/stories/create';
import * as UserActivity from '@/server/api-impl/root/user/activity';
import * as UserBiometricPin from '@/server/api-impl/root/user/biometric-pin';
import * as UserBlock from '@/server/api-impl/root/user/block';
import * as UserExport from '@/server/api-impl/root/user/export';
import * as UserProfile from '@/server/api-impl/root/user/profile';
import * as UserSettings from '@/server/api-impl/root/user/settings';
import * as Withdraw from '@/server/api-impl/root/withdraw';
import * as WithdrawProcess from '@/server/api-impl/root/withdraw/process';
import * as PostReaction from '@/server/api-impl/root/post-reaction';
import * as MonetizationValidateCreatorEligibility from '@/server/api-impl/root/monetization/validate-creator-eligibility';
import * as MonetizationGenerateUssd from '@/server/api-impl/root/monetization/generate-ussd';
import * as MonetizationLogTransaction from '@/server/api-impl/root/monetization/log-transaction';
import * as MonetizationUpdateCreatorEarnings from '@/server/api-impl/root/monetization/update-creator-earnings';
import * as MonetizationOrangeMoneyAccount from '@/server/api-impl/root/monetization/orange-money-account';
import * as MonetizationSubscribe from '@/server/api-impl/root/monetization/subscribe';
import * as MonetizationUnlockPost from '@/server/api-impl/root/monetization/unlock-post';
import * as MonetizationEarningsSummary from '@/server/api-impl/root/monetization/earnings-summary';
import * as LiveActive from '@/server/api-impl/root/live/active';
import * as LiveEligibility from '@/server/api-impl/root/live/eligibility';
import * as LiveState from '@/server/api-impl/root/live/state';
import * as LiveStart from '@/server/api-impl/root/live/start';
import * as LiveJoin from '@/server/api-impl/root/live/join';
import * as LiveLeave from '@/server/api-impl/root/live/leave';
import * as LiveEnd from '@/server/api-impl/root/live/end';
import * as LiveReplay from '@/server/api-impl/root/live/replay';
import * as LiveRequestJoin from '@/server/api-impl/root/live/request-join';
import * as LiveAcceptGuest from '@/server/api-impl/root/live/accept-guest';
import * as LiveGuestControl from '@/server/api-impl/root/live/guest-control';
import * as LiveGift from '@/server/api-impl/root/live/gift';
import * as LiveComment from '@/server/api-impl/root/live/comment';
import * as LiveHeart from '@/server/api-impl/root/live/heart';
import * as LivePoll from '@/server/api-impl/root/live/poll';
import * as LivePk from '@/server/api-impl/root/live/pk';
import * as LiveModerate from '@/server/api-impl/root/live/moderate';
import * as LiveRecording from '@/server/api-impl/root/live/recording';
import * as WebhooksRecording from '@/server/api-impl/root/webhooks/recording';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type Handler = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'OPTIONS', (...args: any[]) => Promise<Response> | Response>>;

const ROUTES: Record<string, Handler> = {
  'auth/change-password': AuthChangePassword,
  'auth/login': AuthLogin,
  'auth/logout': AuthLogout,
  'auth/me': AuthMe,
  'auth/register': AuthRegister,
  'auth/refresh': AuthRefresh,
  'auth/reset-password': AuthResetPassword,
  'auth/lookup-phone': AuthLookupPhone,
  'auth/create-profile': AuthCreateProfile,
  'account/delete': AccountDelete,
  'advertise/submit': AdvertiseSubmit,
  'cron/cleanup': CronCleanup,
  'cron/expiry-alerts': CronExpiryAlerts,
  'calls': Calls,
  'friends/action': FriendsAction,
  'debug/adminwrite': DebugAdminWrite,
  'intelligent': Intelligent,
  'intelligent/delete': IntelligentDelete,
  'knowledge-admin': KnowledgeAdmin,
  'link-preview': LinkPreview,
  'marketplace/create-store': MarketplaceCreateStore,
  'marketplace/messages/conversations': MarketplaceMessagesConversations,
  'marketplace/messages/list': MarketplaceMessagesList,
  'marketplace/messages/send': MarketplaceMessagesSend,
  'messages/mark-read': MessagesMarkRead,
  'messages/send': MessagesSend,
  'messages/view-once': MessagesViewOnce,
  'moderate': Moderate,
  'music/catalog': MusicCatalog,
  'music/stream': MusicStream,
  'notifications/delete': NotificationsDelete,
  'notifications/list': NotificationsList,
  'notifications/mark-read': NotificationsMarkRead,
  'payment/approve': PaymentApprove,
  'payment/create': PaymentCreate,
  'payment/reject': PaymentReject,
  'posts/create': PostsCreate,
  'presence': Presence,
  'push/send': PushSend,
  'push/subscribe': PushSubscribe,
  'push/unsubscribe': PushUnsubscribe,
  'push/native-subscribe': NativePushSubscribe,
  'push/web-subscribe': NativePushSubscribe,
  'push/web-unsubscribe': PushUnsubscribe,
  'push/vapid-key': PushVapidKey,
  'transaction/boost': TransactionBoost,
  'transaction/gift': TransactionGift,
  'transaction/lock-post': TransactionLockPost,
  'transaction/subscribe': TransactionSubscribe,
  'transaction/unlock-music': TransactionUnlockMusic,
  'transaction/unlock-post': TransactionUnlockPost,
  'transaction/verify': TransactionVerify,
  'stories/create': StoriesCreate,
  'upload/chunk': UploadChunk,
  'upload/reel': UploadReel,
  'upload/voice': UploadVoice,
  'user/activity': UserActivity,
  'user/biometric-pin': UserBiometricPin,
  'user/block': UserBlock,
  'user/export': UserExport,
  'user/profile': UserProfile,
  'user/settings': UserSettings,
  'withdraw': Withdraw,
  'withdraw/process': WithdrawProcess,
  'post/reaction': PostReaction,
  'monetization/validate-creator-eligibility': MonetizationValidateCreatorEligibility,
  'monetization/generate-ussd': MonetizationGenerateUssd,
  'monetization/log-transaction': MonetizationLogTransaction,
  'monetization/update-creator-earnings': MonetizationUpdateCreatorEarnings,
  'monetization/orange-money-account': MonetizationOrangeMoneyAccount,
  'monetization/subscribe': MonetizationSubscribe,
  'monetization/unlock-post': MonetizationUnlockPost,
  'monetization/earnings-summary': MonetizationEarningsSummary,
  'live/active': LiveActive,
  'live/eligibility': LiveEligibility,
  'live/state': LiveState,
  'live/start': LiveStart,
  'live/start_live': LiveStart,
  'live/join': LiveJoin,
  'live/join_live': LiveJoin,
  'live/leave': LiveLeave,
  'live/end': LiveEnd,
  'live/end_live': LiveEnd,
  'live/replay': LiveReplay,
  'live/request-join': LiveRequestJoin,
  'live/request_join': LiveRequestJoin,
  'live/accept-guest': LiveAcceptGuest,
  'live/accept_guest': LiveAcceptGuest,
  'live/guest-control': LiveGuestControl,
  'live/gift': LiveGift,
  'live/send_gift_in_live': LiveGift,
  'live/comment': LiveComment,
  'live/heart': LiveHeart,
  'live/poll': LivePoll,
  'live/pk': LivePk,
  'live/moderate': LiveModerate,
  'live/recording': LiveRecording,
  'webhooks/recording': WebhooksRecording,
};

async function dispatch(req: NextRequest, method: string, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const segments = path || [];

  if (segments[0] === 'file' && segments.length === 3) {
    const fn = (File as Handler)[method as keyof Handler];
    if (!fn) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return fn(req, { params: Promise.resolve({ bucket: segments[1], fileId: segments[2] }) });
  }

  const key = segments.join('/');
  const mod = ROUTES[key];
  const fn = mod?.[method as keyof Handler];
  if (!fn) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return fn(req);
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'GET', ctx);
}
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'POST', ctx);
}
export async function PUT(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'PUT', ctx);
}
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'DELETE', ctx);
}
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'PATCH', ctx);
}
export async function OPTIONS(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'OPTIONS', ctx);
}
