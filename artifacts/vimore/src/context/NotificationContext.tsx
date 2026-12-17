'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { usePosts } from '@/context/PostContext';
import { databases, DATABASE_ID, COL, BUCKET, ID, Query, getFileUrl, isMediaUrl, toProxyUrl } from '@/lib/appwrite';
import { firePush } from '@/lib/push-fire';
import { authFetch } from '@/lib/auth-fetch';
import { subscribeToPush } from '@/lib/push-notifications';
import { checkNativePushPermission, isNativePushAvailable, registerNativePush } from '@/lib/native-push';
import { safeJson } from '@/lib/utils';
import { isWithinQuietHours, playNotificationSound } from '@/lib/notification-sound';

export type SignalType = 'SOCIAL' | 'SONIC' | 'POST' | 'SYSTEM';
export type PulseCategory = 'HOME' | 'FRIENDS' | 'MUSIC' | 'MESSAGES' | 'ADMIN';

export interface MessagePreview {
  text: string;
  time: string;
}

export interface NotificationNode {
  id: string;
  type: SignalType;
  title: string;
  content: string;
  time: string;
  isRead: boolean;
  recipientId?: string;
  fromUserName?: string;
  avatar?: string;
  image?: string;
  actionLabel?: string;
  actionHref?: string;
  postId?: string;
  trackId?: string | number;
  targetUsername?: string;
}

interface NotificationContextType {
  notifications: NotificationNode[];
  unreadCount: number;
  unreadMessageCount: number;
  categoryPulses: Record<PulseCategory, number>;
  messagePreviews: Record<string, MessagePreview>;
  addSignal: (signal: Omit<NotificationNode, 'id' | 'time' | 'isRead'>) => void;
  markAsRead: (id: string) => Promise<boolean>;
  markAllAsRead: () => Promise<boolean>;
  purgeSignal: (id: string) => Promise<void>;
  clearPulse: (category: PulseCategory) => void;
  incrementPulse: (category: PulseCategory) => void;
  setPulseCount: (category: PulseCategory, count: number) => void;
  incrementUnreadMessageCount: () => void;
  decrementUnreadMessageCount: (by?: number) => void;
  updateMessagePreview: (clusterId: string, text: string, time: string) => void;
  refreshNotifications: (userId: string) => Promise<void>;
  requestPushPermission: () => Promise<{ granted: boolean; backgroundPush: boolean; platform: 'native' | 'web' }>;
  hasPushPermission: boolean;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

const NOTIFICATION_SOUND = "/sounds/notification.mp3";

function sanitizeNotificationText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\*\*ViMore Gold & Credits\*\*/gi, '**ViMore Credits**')
    .replace(/ViMore Gold & Credits/gi, 'ViMore Credits')
    .replace(/\*\*ViMore Gold\*\*/gi, '**ViMore Stars**')
    .replace(/ViMore Gold/gi, 'ViMore Stars')
    .replace(/Every coin you hold/gi, 'Every Credit you hold')
    .replace(/Buy ViMore Currency/gi, 'Buy ViMore Credits');
}

function formatTimeAgoSimple(dateStr: string): string {
  const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function normalizeNotificationAvatar(raw: unknown): string | undefined {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) return undefined;
  if (val === '/icon.svg' || val.startsWith('/icons/')) return val;
  if (val.startsWith('/api/file/') || val.includes('/storage/buckets/')) {
    return toProxyUrl(val) || undefined;
  }
  if (isMediaUrl(val)) return val;
  if (/^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,63}$/.test(val) && !val.includes('..')) {
    return getFileUrl(BUCKET.AVATARS, val) || undefined;
  }
  return undefined;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<NotificationNode[]>([]);
  const [categoryPulses, setCategoryPulses] = useState<Record<PulseCategory, number>>({
    HOME: 0, FRIENDS: 0, MUSIC: 0, MESSAGES: 0, ADMIN: 0,
  });
  const [messagePreviews, setMessagePreviews] = useState<Record<string, MessagePreview>>({});
  const [hasPushPermission, setHasPushPermission] = useState(false);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const { settings, triggerHaptic, currentUser, selectedChatId } = usePosts();

  useEffect(() => {
    if (!currentUser?.$id || typeof window === 'undefined') return;
    if (isNativePushAvailable()) {
      checkNativePushPermission().then((granted) => {
        setHasPushPermission(granted);
      }).catch(() => {});
      return;
    }
    if ('Notification' in window) {
      setHasPushPermission(Notification.permission === 'granted');
    }
  }, [currentUser?.$id]);

  // Tracks IDs currently being deleted so polls don't re-add them
  const pendingDeletions = React.useRef<Set<string>>(new Set());
  // Handles a user opening an optimistic notification before its Appwrite
  // document has finished being created.
  const pendingReads = React.useRef<Set<string>>(new Set());

  const loadNotifications = useCallback(async (userId: string) => {
    try {
      // Use the authenticated server path for reads as well as mutations.
      // This avoids the Android WebView using a different Appwrite permission
      // or session path from the one used by mark-read/delete.
      const response = await authFetch('/api/notifications/list', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`Notification load failed (${response.status})`);
      const data = await safeJson<any>(response, {});
      const mapped: NotificationNode[] = (Array.isArray(data?.documents) ? data.documents : [])
        .filter((doc: any) => !pendingDeletions.current.has(doc.$id))
        .map((doc: any) => ({
          id: doc.$id,
          type: (doc.type as SignalType) || 'SYSTEM',
          title: sanitizeNotificationText(doc.title || ''),
          content: sanitizeNotificationText(doc.content || doc.message || ''),
          time: formatTimeAgoSimple(doc.$createdAt),
          isRead: doc.is_read === true || doc.is_read === 1 || doc.is_read === 'true',
          recipientId: doc.user_id || doc.recipient_id || '',
          postId: doc.post_id || undefined,
          trackId: doc.track_id || undefined,
          targetUsername: doc.target_username || undefined,
          fromUserName: doc.from_user_name || undefined,
          avatar: normalizeNotificationAvatar(doc.avatar || doc.from_user_avatar),
          image: doc.image ? (doc.image.startsWith('/api/file/') || doc.image.includes('/storage/buckets/') ? toProxyUrl(doc.image) : doc.image) : undefined,
          actionLabel: doc.action_label ? sanitizeNotificationText(doc.action_label) : undefined,
          actionHref: doc.action_href || undefined,
        }));
      setNotifications(mapped);
    } catch (err) {
      console.error('loadNotifications error:', err);
    }
  }, []);

  useEffect(() => {
    if (currentUser) {
      loadNotifications(currentUser.$id);
    } else {
      setNotifications([]);
    }
  }, [currentUser, loadNotifications]);

  // Notifications are pushed via the real-time WebSocket in GlobalRealtimeListener.
  // Polling is intentionally removed to save mobile data.

  const triggerSound = useCallback(() => {
    if (isWithinQuietHours(settings)) return;
    playNotificationSound(settings.activeSoundSet);
  }, [settings]);

  const addSignal = useCallback((signal: Omit<NotificationNode, 'id' | 'time' | 'isRead'>) => {
    const localId = 'notif_' + Date.now();
    const currentUserAvatar = normalizeNotificationAvatar(currentUser?.avatar);
    const signalAvatar = normalizeNotificationAvatar(signal.avatar) || currentUserAvatar;
    const newNotif: NotificationNode = {
      ...signal,
      avatar: signalAvatar,
      fromUserName: signal.fromUserName || currentUser?.name || currentUser?.username,
      id: localId,
      time: 'Just now',
      isRead: false,
    };
    setNotifications(prev => [newNotif, ...prev]);
    triggerSound();
    triggerHaptic(15);

    const targetUserId = signal.recipientId || (currentUser?.$id);
    if (targetUserId) {
      const notifData: Record<string, any> = {
        user_id: targetUserId,
        from_user_id: currentUser?.$id || '',
        from_user_name: currentUser?.name || currentUser?.username || '',
        from_user_avatar: currentUserAvatar || signalAvatar || '',
        type: signal.type,
        message: signal.content || signal.title || '',
        is_read: false,
      };
      if (signal.title) notifData.title = signal.title;
      if (signal.content) notifData.content = signal.content;
      if (signal.postId) notifData.post_id = signal.postId;
      if (signal.trackId) notifData.track_id = String(signal.trackId);
      if (signal.targetUsername) notifData.target_username = signal.targetUsername;
      if (signal.actionHref) notifData.action_href = signal.actionHref;
      if (signal.actionLabel) notifData.action_label = signal.actionLabel;
      if (signalAvatar) notifData.avatar = signalAvatar;
      databases.createDocument(DATABASE_ID, COL.NOTIFICATIONS, ID.unique(), notifData)
        .then((doc) => {
          // Replace the temporary optimistic ID with the persisted Appwrite ID.
          // Without this, marking the optimistic item read cannot update the
          // document that loadNotifications reads after a reload.
          setNotifications(prev => prev.map(n => n.id === localId ? { ...n, id: doc.$id } : n));
          if (pendingReads.current.delete(localId)) {
            databases.updateDocument(DATABASE_ID, COL.NOTIFICATIONS, doc.$id, { is_read: true }).catch(() => {});
          }
          // Send only after the notification exists so the server can verify
          // the recipient and origin before delivering a push.
          if (targetUserId !== currentUser?.$id) {
            firePush({
              userId: targetUserId,
              sourceId: doc.$id,
              title: signal.title || 'ViMore',
              body: signal.content || '',
              url: signal.actionHref || '/notifications',
              icon: signal.avatar || '/icons/icon-192.png',
              image: signal.image,
              tag: `vimore-${signal.type.toLowerCase()}`,
              data: {
                type: signal.type,
                postId: signal.postId,
                trackId: signal.trackId,
                targetUsername: signal.targetUsername,
              },
            });
          }
        })
        .catch((err) => {
          console.error('addSignal DB write failed:', err);
        });
    }
  }, [triggerSound, triggerHaptic, currentUser]);

  const markAsRead = useCallback(async (id: string): Promise<boolean> => {
    const previous = notifications.find(n => n.id === id);
    if (!previous || previous.isRead) return true;

    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    if (id.startsWith('notif_')) pendingReads.current.add(id);
    try {
      const response = await authFetch('/api/notifications/mark-read', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationIds: [id] }),
      });
      if (!response.ok) throw new Error(`Notification read update failed (${response.status})`);
      return true;
    } catch (err) {
      pendingReads.current.delete(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: previous.isRead } : n));
      console.error('markAsRead error:', err);
      return false;
    }
  }, [notifications]);

  const markAllAsRead = useCallback(async (): Promise<boolean> => {
    const unreadIds = notifications.filter(n => !n.isRead).map(n => n.id);
    if (unreadIds.length === 0) return true;
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    unreadIds.filter(id => id.startsWith('notif_')).forEach(id => pendingReads.current.add(id));
    try {
      const response = await authFetch('/api/notifications/mark-read', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationIds: unreadIds }),
      });
      if (!response.ok) throw new Error(`Notification read update failed (${response.status})`);
      return true;
    } catch (err) {
      unreadIds.filter(id => id.startsWith('notif_')).forEach(id => pendingReads.current.delete(id));
      setNotifications(prev => prev.map(n => unreadIds.includes(n.id) ? { ...n, isRead: false } : n));
      console.error('markAllAsRead error:', err);
      return false;
    }
  }, [notifications]);

  const purgeSignal = useCallback(async (id: string) => {
    // Remove from UI immediately
    setNotifications(prev => prev.filter(n => n.id !== id));
    // Guard the polling loop so it won't re-add this ID while the delete is in flight
    pendingDeletions.current.add(id);
    // Use server-side route so the delete succeeds regardless of collection permissions
    try {
      const response = await authFetch('/api/notifications/delete', {
        method: 'DELETE',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId: id }),
      });
      if (!response.ok) throw new Error(`Notification delete failed (${response.status})`);
      pendingDeletions.current.delete(id);
    } catch (err) {
      pendingDeletions.current.delete(id);
      if (currentUser?.$id) await loadNotifications(currentUser.$id);
      console.error('purgeSignal error:', err);
    }
  }, [currentUser?.$id, loadNotifications]);

  const clearPulse = useCallback((category: PulseCategory) => {
    setCategoryPulses(prev => ({ ...prev, [category]: 0 }));
    if (category === 'MESSAGES') setUnreadMessageCount(0);
  }, []);

  const incrementPulse = useCallback((category: PulseCategory) => {
    setCategoryPulses(prev => ({ ...prev, [category]: (prev[category] || 0) + 1 }));
    triggerSound();
  }, [triggerSound]);

  const setPulseCount = useCallback((category: PulseCategory, count: number) => {
    setCategoryPulses(prev => ({ ...prev, [category]: count }));
  }, []);

  const fetchUnreadMessageCount = useCallback(async (userId: string) => {
    try {
      const res = await databases.listDocuments(DATABASE_ID, COL.MESSAGES, [
        Query.equal('receiver_id', userId),
        Query.orderDesc('$createdAt'),
        Query.limit(100),
      ]);
      const count = res.documents.filter((doc: any) => doc.is_read === false).length;
      setUnreadMessageCount(count);
      setPulseCount('MESSAGES', count);
    } catch {
      // silently ignore — badge simply won't update if the collection is unreachable
    }
  }, [setPulseCount]);

  // Load unread message count once on login; increments/decrements come from the real-time WebSocket.
  useEffect(() => {
    if (!currentUser?.$id) { setUnreadMessageCount(0); return; }
    fetchUnreadMessageCount(currentUser.$id);
  }, [currentUser?.$id, fetchUnreadMessageCount]);

  const incrementUnreadMessageCount = useCallback(() => {
    setUnreadMessageCount(prev => prev + 1);
  }, []);

  const decrementUnreadMessageCount = useCallback((by = 1) => {
    setUnreadMessageCount(prev => Math.max(0, prev - by));
  }, []);

  const updateMessagePreview = useCallback((clusterId: string, text: string, time: string) => {
    setMessagePreviews(prev => ({
      ...prev,
      [clusterId]: { text, time },
    }));
  }, []);

  const refreshNotifications = useCallback(async (userId: string) => {
    await loadNotifications(userId);
  }, [loadNotifications]);

  const requestPushPermission = async (): Promise<{ granted: boolean; backgroundPush: boolean; platform: 'native' | 'web' }> => {
    if (isNativePushAvailable()) {
      const status = await registerNativePush(currentUser?.$id);
      if (status === 'granted') {
        setHasPushPermission(true);
        return { granted: true, backgroundPush: true, platform: 'native' };
      }
      setHasPushPermission(false);
      if (status === 'denied') {
        throw new Error('Notification permission was denied. Open your phone App Settings for ViMore and enable Notifications.');
      }
      throw new Error('Device push notifications could not be initialized on this Android device.');
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      setHasPushPermission(false);
      throw new Error('This browser does not support push notifications. Install the ViMore app or open ViMore in Chrome.');
    }

    if (Notification.permission === 'denied') {
      setHasPushPermission(false);
      throw new Error('Notifications are blocked in your browser. Tap the lock icon next to the address bar and set Notifications to Allow.');
    }

    const permission = await Notification.requestPermission();
    const granted = permission === 'granted';
    setHasPushPermission(granted);

    if (!granted) {
      throw new Error('Notification permission was not granted. Please tap Allow when your browser asks for notification permission.');
    }

    try {
      const endpoint = await subscribeToPush();
      return {
        granted: true,
        backgroundPush: Boolean(endpoint),
        platform: 'web',
      };
    } catch {
      return {
        granted: true,
        backgroundPush: false,
        platform: 'web',
      };
    }
  };

  const unreadCount = notifications.filter(n => !n.isRead).length;

  return (
    <NotificationContext.Provider value={{
      notifications, unreadCount, unreadMessageCount, categoryPulses, messagePreviews,
      addSignal, markAsRead, markAllAsRead, purgeSignal, clearPulse,
      incrementPulse, setPulseCount, incrementUnreadMessageCount, decrementUnreadMessageCount,
      updateMessagePreview, refreshNotifications,
      requestPushPermission, hasPushPermission,
    }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (context === undefined) throw new Error('useNotifications must be used within a NotificationProvider');
  return context;
}
