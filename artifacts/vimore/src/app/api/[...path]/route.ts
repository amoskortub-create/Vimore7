import { NextRequest, NextResponse } from 'next/server';

import * as AuthChangePassword from '@/server/api-impl/root/auth/change-password';
import * as AuthLogin from '@/server/api-impl/root/auth/login';
import * as AuthLogout from '@/server/api-impl/root/auth/logout';
import * as AuthMe from '@/server/api-impl/root/auth/me';
import * as AuthRegister from '@/server/api-impl/root/auth/register';
import * as AuthRefresh from '@/server/api-impl/root/auth/refresh';
import * as AuthCreateProfile from '@/server/api-impl/root/auth/create-profile';
import * as AccountDelete from '@/server/api-impl/root/account/delete';
import * as AdvertiseActive from '@/server/api-impl/root/advertise/active';
import * as AdvertiseSubmit from '@/server/api-impl/root/advertise/submit';
import * as CronCleanup from '@/server/api-impl/root/cron/cleanup';
import * as CronExpiryAlerts from '@/server/api-impl/root/cron/expiry-alerts';
import * as Calls from '@/server/api-impl/root/calls';
import * as File from '@/server/api-impl/root/file';
import * as FriendsAction from '@/server/api-impl/root/friends/action';
import * as Intelligent from '@/server/api-impl/root/intelligent';
import * as IntelligentDelete from '@/server/api-impl/root/intelligent-delete';
import * as KnowledgeAdmin from '@/server/api-impl/root/knowledge-admin';
import * as LinkPreview from '@/server/api-impl/root/link-preview';
import * as MarketplaceMessagesConversations from '@/server/api-impl/root/marketplace/messages/conversations';
import * as MarketplaceMessagesList from '@/server/api-impl/root/marketplace/messages/list';
import * as MarketplaceMessagesSend from '@/server/api-impl/root/marketplace/messages/send';
import * as MessagesMarkRead from '@/server/api-impl/root/messages/mark-read';
import * as MessagesSend from '@/server/api-impl/root/messages/send';
import * as MessagesViewOnce from '@/server/api-impl/root/messages/view-once';
import * as Moderate from '@/server/api-impl/root/moderate';
import * as NotificationsDelete from '@/server/api-impl/root/notifications-delete';
import * as NotificationsList from '@/server/api-impl/root/notifications-list';
import * as NotificationsMarkRead from '@/server/api-impl/root/notifications-mark-read';
import * as PostsCreate from '@/server/api-impl/root/posts/create';
import * as Presence from '@/server/api-impl/root/presence';
import * as PushSend from '@/server/api-impl/root/push/send';
import * as PushSubscribe from '@/server/api-impl/root/push/subscribe';
import * as PushUnsubscribe from '@/server/api-impl/root/push/unsubscribe';
import * as NativePushSubscribe from '@/server/api-impl/root/push/native-subscribe';
import * as PushVapidKey from '@/server/api-impl/root/push/vapid-key';
import * as TransactionBoost from '@/server/api-impl/root/transaction/boost';
import * as TransactionGift from '@/server/api-impl/root/transaction/gift';
import * as TransactionSubscribe from '@/server/api-impl/root/transaction/subscribe';
import * as TransactionUnlockPost from '@/server/api-impl/root/transaction/unlock-post';
import * as TransactionVerify from '@/server/api-impl/root/transaction/verify';
import * as UploadChunk from '@/server/api-impl/root/upload-chunk';
import * as UploadReel from '@/server/api-impl/root/upload-reel';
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
export const maxDuration = 86400;

type Handler = Partial<Record<'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'OPTIONS', (...args: any[]) => Promise<Response> | Response>>;

const ROUTES: Record<string, Handler> = {
  'auth/change-password': AuthChangePassword,
  'auth/login': AuthLogin,
  'auth/logout': AuthLogout,
  'auth/me': AuthMe,
  'auth/register': AuthRegister,
  'auth/refresh': AuthRefresh,
  'auth/create-profile': AuthCreateProfile,
  'account/delete': AccountDelete,
  'advertise/active': AdvertiseActive,
  'advertise/submit': AdvertiseSubmit,
  'cron/cleanup': CronCleanup,
  'cron/expiry-alerts': CronExpiryAlerts,
  'calls': Calls,
  'friends/action': FriendsAction,
  'intelligent': Intelligent,
  'intelligent/delete': IntelligentDelete,
  'knowledge-admin': KnowledgeAdmin,
  'link-preview': LinkPreview,
  'marketplace/messages/conversations': MarketplaceMessagesConversations,
  'marketplace/messages/list': MarketplaceMessagesList,
  'marketplace/messages/send': MarketplaceMessagesSend,
  'messages/mark-read': MessagesMarkRead,
  'messages/send': MessagesSend,
  'messages/view-once': MessagesViewOnce,
  'moderate': Moderate,
  'notifications/delete': NotificationsDelete,
  'notifications/list': NotificationsList,
  'notifications/mark-read': NotificationsMarkRead,
  'posts/create': PostsCreate,
  'presence': Presence,
  'push/send': PushSend,
  'push/subscribe': PushSubscribe,
  'push/unsubscribe': PushUnsubscribe,
  'push/native-subscribe': NativePushSubscribe,
  'push/vapid-key': PushVapidKey,
  'transaction/boost': TransactionBoost,
  'transaction/gift': TransactionGift,
  'transaction/subscribe': TransactionSubscribe,
  'transaction/unlock-post': TransactionUnlockPost,
  'transaction/verify': TransactionVerify,
  'stories/create': StoriesCreate,
  'upload/chunk': UploadChunk,
  'upload/reel': UploadReel,
  'user/activity': UserActivity,
  'user/biometric-pin': UserBiometricPin,
  'user/block': UserBlock,
  'user/export': UserExport,
  'user/profile': UserProfile,
  'user/settings': UserSettings,
  'withdraw': Withdraw,
  'withdraw/process': WithdrawProcess,
  'post/reaction': PostReaction,
  'monetization/earnings-summary': MonetizationEarningsSummary,
  'live/active': LiveActive,
  'live/eligibility': LiveEligibility,
  'live/state': LiveState,
  'live/start': LiveStart,
  'live/join': LiveJoin,
  'live/leave': LiveLeave,
  'live/end': LiveEnd,
  'live/replay': LiveReplay,
  'live/request-join': LiveRequestJoin,
  'live/accept-guest': LiveAcceptGuest,
  'live/guest-control': LiveGuestControl,
  'live/gift': LiveGift,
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
export async function HEAD(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, 'HEAD', ctx);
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
