"use client";

import { useState, useEffect, useMemo } from "react";
import { Search, X, Clock, Sparkles } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import {
  GIF_CATEGORIES,
  VIMORE_GIFS,
  type GifCategory,
  type VimoreGifItem,
  getGifDisplayLabel,
  getRecentGifs,
  loadGifCatalogCache,
  resolveGifFallbackUrl,
  resolveGifRenderUrl,
  saveGifCatalogCache,
} from "@/lib/vimore-gifs";
import { cacheGifOffline } from "@/lib/offline-cache";

interface GifPickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (gif: VimoreGifItem) => void;
  showRecent?: boolean;
  title?: string;
}

export function GifPickerSheet({
  open,
  onOpenChange,
  onSelect,
  showRecent = false,
  title = "ViMore GIFs",
}: GifPickerSheetProps) {
  const [gifs, setGifs] = useState<VimoreGifItem[]>(() => loadGifCatalogCache());
  const [activeCategory, setActiveCategory] = useState<GifCategory>("Trending");
  const [search, setSearch] = useState("");
  const [recentGifs, setRecentGifs] = useState<VimoreGifItem[]>([]);
  const [loadStages, setLoadStages] = useState<Record<string, "proxy" | "failed">>({});

  useEffect(() => {
    if (!open) return;
    if (showRecent) {
      setRecentGifs(getRecentGifs());
    }
    let cancelled = false;
    fetch("/api/gifs")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.gifs && Array.isArray(data.gifs) && data.gifs.length > 0) {
          setGifs(data.gifs);
          saveGifCatalogCache(data.gifs);
        }
      })
      .catch(() => {
        // Keep cached / static VIMORE_GIFS when offline
      });
    return () => {
      cancelled = true;
    };
  }, [open, showRecent]);

  const trimmedQuery = search.trim().toLowerCase();

  const visibleGifs = useMemo(() => {
    const active = (gifs.length ? gifs : VIMORE_GIFS).filter((g) => g.is_active !== false);
    if (trimmedQuery) {
      return active.filter((g) => {
        const label = getGifDisplayLabel(g.name).toLowerCase();
        return (
          g.name.toLowerCase().includes(trimmedQuery) ||
          label.includes(trimmedQuery) ||
          g.tags.toLowerCase().includes(trimmedQuery) ||
          g.category.toLowerCase().includes(trimmedQuery)
        );
      });
    }
    return active
      .filter((g) => g.category === activeCategory)
      .sort((a, b) => a.order - b.order);
  }, [gifs, trimmedQuery, activeCategory]);

  const handlePick = (gif: VimoreGifItem) => {
    void cacheGifOffline(resolveGifRenderUrl(gif.file_url));
    onSelect(gif);
    setSearch("");
    onOpenChange(false);
  };

  const getActiveImgSrc = (gif: VimoreGifItem, key: string) => {
    const stage = loadStages[key];
    const primary = resolveGifRenderUrl(gif.file_url);
    if (stage === "proxy") {
      return resolveGifFallbackUrl(gif.file_url) || primary;
    }
    return primary;
  };

  const handleImgError = (gif: VimoreGifItem, key: string) => {
    const proxy = resolveGifFallbackUrl(gif.file_url);
    setLoadStages((prev) => {
      const current = prev[key];
      if (!current && proxy) {
        return { ...prev, [key]: "proxy" };
      }
      return { ...prev, [key]: "failed" };
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="rounded-t-[2.25rem] p-0 border-primary/10 bg-white/95 dark:bg-[#080808]/95 backdrop-blur-2xl h-[76vh] sm:h-[70vh] flex flex-col overflow-hidden z-[650]"
      >
        <div className="mx-auto w-12 h-1.5 bg-primary/20 rounded-full mt-3 mb-1 shrink-0" />

        <SheetHeader className="px-5 pt-2 pb-3 border-b border-primary/5 shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg bg-primary text-white text-[10px] font-black tracking-wider uppercase">
                GIF
              </span>
              <SheetTitle className="text-base font-black italic uppercase tracking-tight">
                {title}
              </SheetTitle>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full h-9 w-9"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search GIFs..."
              className="h-11 pl-10 pr-9 rounded-2xl bg-secondary/40 border-none text-sm font-medium focus-visible:ring-primary/20"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear GIF search"
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {!trimmedQuery && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {GIF_CATEGORIES.map((category) => {
                const isActive = activeCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setActiveCategory(category)}
                    className={cn(
                      "shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap",
                      isActive
                        ? "bg-primary text-white shadow-sm shadow-primary/30"
                        : "bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          )}
        </SheetHeader>

        <ScrollArea className="flex-1 px-4 py-3">
          <div className="space-y-5 pb-8">
            {showRecent && !trimmedQuery && recentGifs.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 px-1">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                    Recent GIFs
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {recentGifs.slice(0, 10).map((gif) => {
                    const key = `recent:${gif.name}`;
                    const failed = loadStages[key] === "failed";
                    return (
                      <button
                        key={`recent-${gif.name}`}
                        type="button"
                        onClick={() => handlePick(gif)}
                        aria-label={`Send ${getGifDisplayLabel(gif.name)} GIF`}
                        className="group relative aspect-square rounded-2xl overflow-hidden bg-secondary/40 border border-primary/10 hover:border-primary transition-all active:scale-95"
                      >
                        {!failed && (
                          <img
                            src={getActiveImgSrc(gif, key)}
                            alt={getGifDisplayLabel(gif.name)}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={() => handleImgError(gif, key)}
                          />
                        )}
                        {failed && (
                          <div className="absolute inset-0 flex items-center justify-center bg-secondary/80 text-[10px] font-bold px-2 text-center">
                            {getGifDisplayLabel(gif.name)}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {showRecent && !trimmedQuery && recentGifs.length > 0 && (
                <div className="flex items-center gap-1.5 px-1">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                    {activeCategory}
                  </span>
                </div>
              )}

              {visibleGifs.length === 0 ? (
                <div className="py-16 text-center space-y-2 text-muted-foreground">
                  <p className="text-sm font-bold">No GIFs found for &ldquo;{search}&rdquo;</p>
                  <p className="text-xs">Try words like fire, love, liberia, momo, or happy.</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {visibleGifs.map((gif) => {
                    const key = `grid:${gif.name}`;
                    const failed = loadStages[key] === "failed";
                    return (
                      <button
                        key={gif.name}
                        type="button"
                        onClick={() => handlePick(gif)}
                        aria-label={`Send ${getGifDisplayLabel(gif.name)} GIF`}
                        className="group relative aspect-square rounded-2xl overflow-hidden bg-secondary/40 border border-primary/10 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-all active:scale-95"
                      >
                        {!failed && (
                          <img
                            src={getActiveImgSrc(gif, key)}
                            alt={getGifDisplayLabel(gif.name)}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={() => handleImgError(gif, key)}
                          />
                        )}
                        {failed && (
                          <div className="absolute inset-0 flex items-center justify-center bg-secondary/80 text-[10px] font-bold px-2 text-center">
                            {getGifDisplayLabel(gif.name)}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
