
"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Plus, CheckCircle2, Eye, Radio } from "lucide-react";
import { usePosts } from "@/context/PostContext";
import { useLive } from "@/context/LiveContext";
import { useNetwork } from "@/context/NetworkContext";
import { getAdaptivePreview } from "@/lib/adaptive-media";
import { isMediaUrl } from "@/lib/appwrite";
import { StoryViewer } from "./story-viewer";
import { cn } from "@/lib/utils";

interface StoriesProps {
  onOpenCreate?: () => void;
}

export function Stories({ onOpenCreate }: StoriesProps) {
  const { stories, setActiveStoryIndex, currentUser, triggerHaptic, settings } = usePosts();
  const { activeLives } = useLive();
  const { tier } = useNetwork();

  /**
   * Spatial Sorting Handshake:
   * Prioritize the user's own story at the front of the rail.
   */
  const sortedStories = useMemo(() => {
    // Map stories with their original indices to ensure the click handshake remains valid
    const storiesWithIndices = stories.map((story, index) => ({ story, index }));
    
    if (!currentUser) return storiesWithIndices;

    const myStoryNode = storiesWithIndices.find(item => item.story.user.username === currentUser.username);
    const otherStoryNodes = storiesWithIndices.filter(item => item.story.user.username !== currentUser.username);
    
    return myStoryNode ? [myStoryNode, ...otherStoryNodes] : otherStoryNodes;
  }, [stories, currentUser?.username]);

  const handleStoryClick = (index: number) => {
    triggerHaptic(10);
    setActiveStoryIndex(index);
  };

  return (
    <div className="relative">
      <ScrollArea className="w-full whitespace-nowrap">
        <div className="flex gap-3 p-1 pb-4">
          {/* Create Story Button - Fixed far left */}
          <div 
            className="relative w-28 h-48 rounded-2xl overflow-hidden shrink-0 border border-primary/10 bg-white dark:bg-card cursor-pointer group shadow-sm"
            onClick={() => { triggerHaptic(5); onOpenCreate?.(); }}
          >
            <div className="relative h-3/4 w-full overflow-hidden bg-primary/10">
              {isMediaUrl(currentUser?.avatar) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getAdaptivePreview(currentUser.avatar, 'thumb', tier) || currentUser.avatar}
                  alt="My Profile" 
                  className="w-full h-full object-cover transition-transform group-hover:scale-110"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-primary/10">
                  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-1/2 h-1/2 text-primary">
                    <path d="M3 7L10 19L17 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M13 15L17 7L21 15" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </div>
              )}
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1/4 bg-white dark:bg-card flex items-center justify-center p-2">
              <div className="absolute -top-4 left-1/2 -translate-x-1/2 h-8 w-8 bg-primary rounded-full border-4 border-white dark:border-card flex items-center justify-center text-white shadow-lg">
                <Plus className="h-5 w-5" />
              </div>
              <span className="text-[10px] font-black uppercase tracking-widest mt-2">Create</span>
            </div>
          </div>

          {/* Active LIVE Creators - Pinned at the FRONT of Story Tray */}
          {activeLives.map((live) => (
            <Link
              key={`live-story-${live.$id}`}
              href={`/live/${encodeURIComponent(live.host_username)}`}
              onClick={() => triggerHaptic(10)}
              className="relative w-28 h-48 rounded-2xl overflow-hidden shrink-0 border-2 border-rose-500 cursor-pointer group shadow-lg shadow-rose-500/20 transition-all hover:scale-[1.02]"
            >
              {isMediaUrl(live.cover_url || live.host_avatar) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getAdaptivePreview(live.cover_url || live.host_avatar, 'thumb', tier) || live.cover_url || live.host_avatar}
                  alt={live.host_name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform group-hover:scale-110"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-rose-600 to-purple-800" />
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/75" />

              <div className="absolute top-2 left-2">
                <div className="relative">
                  <div className="absolute -inset-1 rounded-full border-2 border-rose-500 animate-ping opacity-75" />
                  <Avatar className="h-9 w-9 border-2 border-rose-500 shadow-lg relative">
                    <AvatarImage src={isMediaUrl(live.host_avatar) ? (getAdaptivePreview(live.host_avatar, 'avatar', tier) || live.host_avatar) : undefined} />
                    <AvatarFallback>{live.host_name?.[0] || 'V'}</AvatarFallback>
                  </Avatar>
                </div>
              </div>

              <div className="absolute top-2 right-2 flex items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[8px] font-bold text-white backdrop-blur-sm">
                <Eye className="h-2.5 w-2.5 text-rose-400" />
                {live.viewer_count || 0}
              </div>

              <div className="absolute bottom-2 left-2 right-2 flex flex-col items-center gap-1">
                <p className="text-[10px] font-bold text-white truncate w-full text-center drop-shadow-md">
                  {live.host_name}
                </p>
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-white shadow">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  LIVE
                </span>
              </div>
            </Link>
          ))}

          {/* Stories Rail - Sorted with current user first */}
          {sortedStories.map(({ story, index }) => {
            const firstSegment = story.segments[0];
            if (!firstSegment) return null;
            const isVideo = firstSegment.type === 'video';
            const mediaUrl = (firstSegment as any).mediaUrl || (firstSegment as any).image;
            const isTextStory = firstSegment.type === 'text' || (!mediaUrl && firstSegment.text);

            return (
              <div 
                key={story.$id} 
                className={cn(
                  "relative w-28 h-48 rounded-2xl overflow-hidden shrink-0 border border-primary/5 cursor-pointer group shadow-sm transition-all hover:scale-[1.02]",
                  isTextStory ? ((firstSegment as any).background || "bg-gradient-to-br from-primary to-accent") : ""
                )}
                onClick={() => handleStoryClick(index)}
              >
                {isVideo ? (
                    mediaUrl ? (
                      tier === 'lite' ? (
                        // Lite Mode: render thumb image, never load the video element
                        <div className="w-full h-full bg-black/60 flex items-center justify-center">
                          <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-accent/20" />
                          <div className="h-10 w-10 rounded-full bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center relative z-10">
                            <svg className="h-4 w-4 text-white fill-current ml-0.5" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                          </div>
                        </div>
                      ) : (
                        <video 
                          src={mediaUrl} 
                          className={cn("object-cover w-full h-full transition-transform group-hover:scale-110", (firstSegment as any).filter)}
                          muted
                          playsInline
                          preload="none"
                        />
                      )
                    ) : null
                  ) : isTextStory ? (
                    <div className="w-full h-full flex items-center justify-center p-3 text-center">
                      <span className="text-white text-xs font-bold line-clamp-4 italic">{firstSegment.text}</span>
                    </div>
                  ) : (
                    mediaUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={getAdaptivePreview(mediaUrl, 'thumb', tier) || mediaUrl}
                        alt={story.user.name} 
                        className={cn("w-full h-full object-cover transition-transform group-hover:scale-110", (firstSegment as any).filter)}
                      />
                    ) : null
                )}
                <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/60" />
                
                <div className={cn(
                  "absolute transition-all duration-500",
                  "top-2 left-2"
                )}>
                  <div className="relative">
                    <Avatar className={cn(
                      "border-2 shadow-lg transition-all",
                      "h-8 w-8",
                      story.isCloseFriends ? "border-[#42b72a]" : "border-primary"
                    )}>
                      <AvatarImage src={isMediaUrl(story.user.avatar) ? (getAdaptivePreview(story.user.avatar, 'avatar', tier) || story.user.avatar) : undefined} />
                      <AvatarFallback>{story.user.name[0]}</AvatarFallback>
                    </Avatar>
                    {story.user.isVerified && (
                      <div className="absolute -bottom-0.5 -right-0.5 bg-white dark:bg-card rounded-full p-px shadow-md">
                        <CheckCircle2 className="h-3 w-3 text-primary fill-primary" />
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="absolute bottom-2 left-2 right-2">
                  <p className="text-[10px] font-bold text-white truncate drop-shadow-md">
                    {story.user.username === currentUser?.username ? "Your Story" : story.user.name}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
        <ScrollBar orientation="horizontal" className="opacity-0" />
      </ScrollArea>

      <StoryViewer />
    </div>
  );
}
