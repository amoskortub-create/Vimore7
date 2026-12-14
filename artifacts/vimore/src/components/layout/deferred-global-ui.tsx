"use client";

import dynamic from "next/dynamic";
import { usePosts } from "@/context/PostContext";

const CallExperience = dynamic(
  () => import("@/components/calls/CallExperience").then((m) => m.CallExperience),
  { ssr: false }
);
const AdPortal = dynamic(
  () => import("@/components/ad/ad-portal").then((m) => m.AdPortal),
  { ssr: false }
);
const PostPortal = dynamic(
  () => import("@/components/post/post-portal").then((m) => m.PostPortal),
  { ssr: false }
);
const ImageViewerPortal = dynamic(
  () => import("@/components/layout/image-viewer-portal").then((m) => m.ImageViewerPortal),
  { ssr: false }
);
const VideoViewerPortal = dynamic(
  () => import("@/components/layout/video-viewer-portal").then((m) => m.VideoViewerPortal),
  { ssr: false }
);
const SearchPortal = dynamic(
  () => import("@/components/layout/search-portal").then((m) => m.SearchPortal),
  { ssr: false }
);
const CommentHub = dynamic(
  () => import("@/components/post/comment-hub").then((m) => m.CommentHub),
  { ssr: false }
);
const GiftHub = dynamic(
  () => import("@/components/post/gift-hub").then((m) => m.GiftHub),
  { ssr: false }
);
const PostGiftFloatOverlay = dynamic(
  () => import("@/components/post/post-gift-float-overlay").then((m) => m.PostGiftFloatOverlay),
  { ssr: false }
);
const GoLiveModal = dynamic(
  () => import("@/components/live/GoLiveModal").then((m) => m.GoLiveModal),
  { ssr: false }
);
const SwUpdateNotifier = dynamic(
  () => import("@/components/layout/sw-update-notifier").then((m) => m.SwUpdateNotifier),
  { ssr: false }
);
const ReelUploadBanner = dynamic(
  () => import("@/components/reels/reel-upload-banner").then((m) => m.ReelUploadBanner),
  { ssr: false }
);
const PwaInstallPrompt = dynamic(
  () => import("@/components/layout/pwa-install-prompt").then((m) => m.PwaInstallPrompt),
  { ssr: false }
);
const ViMorePushAdBanner = dynamic(
  () => import("@/components/ad/vimore-push-ad-banner").then((m) => m.ViMorePushAdBanner),
  { ssr: false }
);

const GlobalRealtimeListener = dynamic(
  () => import("@/components/layout/global-realtime").then((m) => m.GlobalRealtimeListener),
  { ssr: false }
);
const OutboxRetry = dynamic(
  () => import("@/components/layout/outbox-retry").then((m) => m.OutboxRetry),
  { ssr: false }
);
const NotificationScheduler = dynamic(
  () => import("@/components/layout/notification-scheduler").then((m) => m.NotificationScheduler),
  { ssr: false }
);
const AppBadgeSync = dynamic(
  () => import("@/components/layout/app-badge-sync").then((m) => m.AppBadgeSync),
  { ssr: false }
);
const PushAutoSubscribe = dynamic(
  () => import("@/components/layout/push-auto-subscribe").then((m) => m.PushAutoSubscribe),
  { ssr: false }
);
const NativePushAutoSubscribe = dynamic(
  () => import("@/components/layout/native-push-auto-subscribe").then((m) => m.NativePushAutoSubscribe),
  { ssr: false }
);
const ActivityTracker = dynamic(
  () => import("@/components/layout/ActivityTracker").then((m) => m.ActivityTracker),
  { ssr: false }
);
const ExpiryCleanup = dynamic(
  () => import("@/components/layout/expiry-cleanup").then((m) => m.ExpiryCleanup),
  { ssr: false }
);

export function DeferredAuthListeners() {
  const { currentUser } = usePosts();
  if (!currentUser) return null;

  return (
    <>
      <GlobalRealtimeListener />
      <CallExperience />
      <OutboxRetry />
      <NotificationScheduler />
      <AppBadgeSync />
      <PushAutoSubscribe />
      <NativePushAutoSubscribe />
      <ActivityTracker />
      <ExpiryCleanup />
    </>
  );
}

export function DeferredGlobalPortals() {
  const { currentUser } = usePosts();
  return (
    <>
      <PwaInstallPrompt />
      <SwUpdateNotifier />
      <ViMorePushAdBanner />
      <AdPortal />
      <PostPortal />
      <ImageViewerPortal />
      <VideoViewerPortal />
      <SearchPortal />
      <CommentHub />
      <GiftHub />
      <PostGiftFloatOverlay />
      <GoLiveModal />
      {currentUser && <ReelUploadBanner />}
    </>
  );
}
