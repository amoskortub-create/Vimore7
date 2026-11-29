'use client';

import { usePosts } from '@/context/PostContext';
import { type LiveStreamDoc } from '@/context/LiveContext';
import { LiveHostScreen } from './LiveHostScreen';
import { LiveViewerScreen } from './LiveViewerScreen';

export interface LiveRoomStageProps {
  initialLive: LiveStreamDoc;
  initialToken: string;
  initialServerUrl: string;
  initialSnapshot?: any;
  initialBeautyFilter?: string;
  initialLowBandwidth?: boolean;
  onExit: () => void;
}

export function LiveRoomStage(props: LiveRoomStageProps) {
  const { currentUser } = usePosts();
  const isHost = Boolean(currentUser?.$id && currentUser.$id === props.initialLive.host_id);

  if (isHost) {
    return <LiveHostScreen {...props} />;
  }

  return <LiveViewerScreen {...props} />;
}
