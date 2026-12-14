"use client";

import { useState, useRef } from "react";
import {
  Image as ImageIcon,
  Clapperboard,
  ArrowLeft,
  Loader2,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { usePosts } from "@/context/PostContext";
import { cn } from "@/lib/utils";
import { BUCKET_STORIES, getFileUrl } from "@/lib/appwrite";

const GRADIENTS = [
  { id: "vimore",   label: "ViMore",   class: "bg-gradient-to-br from-primary to-accent" },
  { id: "sunset",   label: "Sunset",   class: "bg-gradient-to-br from-orange-500 to-rose-500" },
  { id: "ocean",    label: "Ocean",    class: "bg-gradient-to-br from-blue-400 to-emerald-400" },
  { id: "midnight", label: "Midnight", class: "bg-gradient-to-br from-indigo-900 to-slate-900" },
  { id: "carbon",   label: "Carbon",   class: "bg-zinc-900" },
];

const STORY_IMAGE_MAX_EDGE = 2000;
const STORY_IMAGE_JPEG_QUALITY = 0.85;
const HEIC_FALLBACK_MESSAGE =
  "This is iPhone HEIC photo. Please screenshot it and upload screenshot";

const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
  "heif",
]);

class HeicConversionError extends Error {
  constructor(message = HEIC_FALLBACK_MESSAGE) {
    super(message);
    this.name = "HeicConversionError";
  }
}

type SniffedImageKind = "heic" | "gif" | "standard" | "ftyp_unknown" | "unknown";

function readAscii4(bytes: Uint8Array, offset: number): string {
  if (offset + 4 > bytes.length) return "";
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  );
}

async function sniffStoryImageKind(file: File): Promise<SniffedImageKind> {
  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();

  if (
    mime === "image/heic" ||
    mime === "image/heif" ||
    mime === "image/heic-sequence" ||
    mime === "image/heif-sequence" ||
    name.endsWith(".heic") ||
    name.endsWith(".heif")
  ) {
    return "heic";
  }

  try {
    const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (header.length >= 12) {
      if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
        return "standard";
      }
      if (
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47
      ) {
        return "standard";
      }
      if (readAscii4(header, 0) === "GIF8") {
        return "gif";
      }
      if (readAscii4(header, 0) === "RIFF" && readAscii4(header, 8) === "WEBP") {
        return "standard";
      }
      if (readAscii4(header, 4) === "ftyp") {
        const majorBrand = readAscii4(header, 8).toLowerCase();
        if (HEIC_BRANDS.has(majorBrand)) {
          return "heic";
        }
        for (let offset = 16; offset + 4 <= header.length; offset += 4) {
          const compat = readAscii4(header, offset).toLowerCase();
          if (HEIC_BRANDS.has(compat)) {
            return "heic";
          }
        }
        if (majorBrand === "avif" || majorBrand === "avis") {
          return "standard";
        }
        return "ftyp_unknown";
      }
    }
  } catch {
    // Fall back to MIME/extension checks below
  }

  if (mime === "image/gif" || name.endsWith(".gif")) {
    return "gif";
  }
  if (mime.startsWith("image/")) {
    return "standard";
  }
  return "unknown";
}

async function compressBlobToStoryJpeg(
  blob: Blob,
  baseName: string,
  maxEdge = STORY_IMAGE_MAX_EDGE,
  quality = STORY_IMAGE_JPEG_QUALITY
): Promise<File> {
  const tempUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed"));
      el.src = tempUrl;
    });

    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) {
      throw new Error("Empty image dimensions");
    }

    const longest = Math.max(naturalW, naturalH);
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2d context");
    ctx.drawImage(img, 0, 0, width, height);

    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
    if (!outBlob) throw new Error("Canvas encoding failed");

    return new File([outBlob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

export function CreateStoryModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { addStory, triggerHaptic } = usePosts();
  const { toast } = useToast();

  const [step, setStep] = useState<"choice" | "confirm" | "text">("choice");
  const [mediaType, setMediaType] = useState<"image" | "video" | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedGradient, setSelectedGradient] = useState(GRADIENTS[0]);
  const [storyText, setStoryText] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPreparingMedia, setIsPreparingMedia] = useState(false);

  const [mediaDuration, setMediaDuration] = useState<number>(5);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const convertHeicToStoryJpeg = async (file: File, baseName: string): Promise<File> => {
    try {
      const heic2anyModule = await import("heic2any");
      const heic2any = heic2anyModule.default || heic2anyModule;
      const converted = await heic2any({
        blob: file,
        toType: "image/jpeg",
        quality: 0.92,
      });
      const jpgBlob = Array.isArray(converted) ? converted[0] : converted;
      if (!jpgBlob) {
        throw new HeicConversionError();
      }
      return await compressBlobToStoryJpeg(
        jpgBlob,
        baseName,
        STORY_IMAGE_MAX_EDGE,
        STORY_IMAGE_JPEG_QUALITY
      );
    } catch (err) {
      if (err instanceof HeicConversionError) throw err;
      throw new HeicConversionError();
    }
  };

  const prepareStoryImage = async (file: File): Promise<File> => {
    const baseName = (file.name || "story").replace(/\.[^.]+$/, "") || "story";
    const kind = await sniffStoryImageKind(file);

    if (kind === "gif") {
      const buf = await file.arrayBuffer();
      return new File([buf], `${baseName}.gif`, { type: "image/gif" });
    }

    if (kind === "heic") {
      return convertHeicToStoryJpeg(file, baseName);
    }

    try {
      return await compressBlobToStoryJpeg(
        file,
        baseName,
        STORY_IMAGE_MAX_EDGE,
        STORY_IMAGE_JPEG_QUALITY
      );
    } catch {
      if (kind === "ftyp_unknown" || kind === "unknown") {
        return convertHeicToStoryJpeg(file, baseName);
      }
      const buf = await file.arrayBuffer();
      return new File([buf], file.name || `${baseName}.jpg`, {
        type: file.type || "image/jpeg",
      });
    }
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: "image" | "video") => {
    const file = e.target.files?.[0];
    if (!file) return;
    triggerHaptic(10);
    setIsPreparingMedia(true);

    try {
      let preparedFile = file;
      let detectedDuration = 5;

      if (type === "video") {
        const objUrl = URL.createObjectURL(file);
        const tempVid = document.createElement("video");
        tempVid.preload = "metadata";
        tempVid.src = objUrl;
        await new Promise<void>(resolve => {
          const done = () => {
            tempVid.onloadedmetadata = null;
            tempVid.onerror = null;
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(done, 3000);
          tempVid.onloadedmetadata = done;
          tempVid.onerror = done;
          try { tempVid.load(); } catch { done(); }
        });
        if (Number.isFinite(tempVid.duration) && tempVid.duration > 0) {
          detectedDuration = Math.min(80, Math.max(1, Math.round(tempVid.duration)));
        }
        URL.revokeObjectURL(objUrl);
        if (tempVid.duration > 80) {
          toast({ title: "Video Too Long", description: "Story videos must be 1 minute 20 seconds or shorter." });
          e.target.value = "";
          return;
        }
      } else {
        preparedFile = await prepareStoryImage(file);
      }

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setMediaDuration(detectedDuration);
      setSelectedFile(preparedFile);
      setPreviewUrl(URL.createObjectURL(preparedFile));
      setMediaType(type);
      setStep("confirm");
    } catch (err) {
      if (err instanceof HeicConversionError) {
        toast({
          variant: "destructive",
          title: "iPhone HEIC Photo",
          description: HEIC_FALLBACK_MESSAGE,
        });
      } else {
        toast({
          variant: "destructive",
          title: "Could not load media",
          description: "Please select the photo or video again.",
        });
      }
    } finally {
      setIsPreparingMedia(false);
      e.target.value = "";
    }
  };

  const handleShare = async () => {
    if (step === "text" && !storyText.trim()) return;
    if (step === "confirm" && !selectedFile) return;
    setIsProcessing(true);
    setUploadProgress(0);
    triggerHaptic(30);

    try {
      let finalFileId = "";
      let finalImageUrl = "";

      if (selectedFile) {
        const { uploadLargeViaClient } = await import('@/lib/upload');
        finalFileId = await uploadLargeViaClient(selectedFile, BUCKET_STORIES, undefined, {
          onProgress: (pct) => setUploadProgress(Math.min(95, Math.round(pct * 95))),
          skipImageOptimization: mediaType === "image",
        });
        finalImageUrl = getFileUrl(BUCKET_STORIES, finalFileId);
      }

      setUploadProgress(98);
      await addStory({
        image: finalImageUrl,
        fileId: finalFileId || undefined,
        type: step === "text" ? "text" : (mediaType || "image"),
        duration: mediaType === "video" ? mediaDuration : 5,
        text: step === "text" ? storyText.trim() : undefined,
        filter: "",
        textOverlays: step === "text" ? [{ text: storyText, x: 50, y: 50, color: "#FFFFFF" }] : [],
        background: step === "text" ? selectedGradient.class : undefined,
      });

      toast({ title: "Story posted!" });
      onClose();
      resetState();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Upload failed", description: e?.message || "Please try again." });
    } finally {
      setIsProcessing(false);
      setUploadProgress(0);
    }
  };

  const resetState = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setStep("choice");
    setSelectedFile(null);
    setPreviewUrl(null);
    setMediaType(null);
    setMediaDuration(5);
    setStoryText("");
    setIsProcessing(false);
    setIsPreparingMedia(false);
    setUploadProgress(0);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[110] bg-black flex items-center justify-center">
      <div className="relative w-full max-w-[500px] h-full sm:h-[90vh] bg-zinc-950 sm:rounded-3xl overflow-hidden flex flex-col shadow-2xl">

        {/* Header */}
        <div className="absolute top-6 left-0 right-0 z-50 px-6 flex items-center justify-between">
          <Button
            variant="ghost"
            size="icon"
            className="text-white bg-black/30 backdrop-blur-md rounded-full"
            onClick={step === "choice" ? onClose : resetState}
          >
            <ArrowLeft className="h-6 w-6" />
          </Button>
          {step !== "choice" && (
            <Button
              className="bg-primary text-white font-bold rounded-full px-6 h-9 gap-2"
              onClick={handleShare}
              disabled={isProcessing}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {uploadProgress > 0 && <span className="text-xs">{uploadProgress}%</span>}
                </>
              ) : "Post"}
            </Button>
          )}
        </div>

        <div className="flex-1 flex flex-col min-h-0">

          {/* ── Choice step ── */}
          {step === "choice" && (
            <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-8 animate-in fade-in duration-500">
              <h2 className="text-3xl font-black italic uppercase tracking-tighter text-white">Share a Vibe</h2>
              <div className="grid grid-cols-1 w-full gap-4">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isPreparingMedia}
                  className="flex items-center gap-6 p-6 bg-zinc-900 border border-white/5 rounded-[2rem] hover:bg-zinc-800 transition-all group disabled:opacity-60"
                >
                  <div className="h-14 w-14 rounded-2xl bg-green-500/10 flex items-center justify-center text-green-500 group-hover:scale-110 transition-transform">
                    {isPreparingMedia ? (
                      <Loader2 className="h-7 w-7 animate-spin" />
                    ) : (
                      <ImageIcon className="h-7 w-7" />
                    )}
                  </div>
                  <div className="text-left">
                    <p className="text-lg font-bold text-white">
                      {isPreparingMedia ? "Preparing Photo..." : "Photo"}
                    </p>
                    <p className="text-xs text-zinc-500">Supports JPG, PNG, WebP &amp; iPhone HEIC</p>
                  </div>
                </button>

                <button
                  onClick={() => videoInputRef.current?.click()}
                  disabled={isPreparingMedia}
                  className="flex items-center gap-6 p-6 bg-zinc-900 border border-white/5 rounded-[2rem] hover:bg-zinc-800 transition-all group disabled:opacity-60"
                >
                  <div className="h-14 w-14 rounded-2xl bg-red-500/10 flex items-center justify-center text-red-500 group-hover:scale-110 transition-transform">
                    <Clapperboard className="h-7 w-7" />
                  </div>
                  <div className="text-left">
                    <p className="text-lg font-bold text-white">Video</p>
                    <p className="text-xs text-zinc-500">Max 1 min 20 sec</p>
                  </div>
                </button>

                <button
                  onClick={() => setStep("text")}
                  disabled={isPreparingMedia}
                  className="flex items-center gap-6 p-6 bg-zinc-900 border border-white/5 rounded-[2rem] hover:bg-zinc-800 transition-all group disabled:opacity-60"
                >
                  <div className="h-14 w-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                    <Type className="h-7 w-7" />
                  </div>
                  <div className="text-left">
                    <p className="text-lg font-bold text-white">Text</p>
                    <p className="text-xs text-zinc-500">Share words on a color background</p>
                  </div>
                </button>
              </div>
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/*,.heic,.heif,image/heic,image/heif,*/*"
                onChange={e => handleMediaUpload(e, "image")}
              />
              <input
                type="file"
                ref={videoInputRef}
                className="hidden"
                accept="video/*"
                onChange={e => handleMediaUpload(e, "video")}
              />
            </div>
          )}

          {/* ── Text story step ── */}
          {step === "text" && (
            <div className={cn("flex-1 flex flex-col items-center justify-center relative p-8 transition-all duration-500", selectedGradient.class)}>
              <textarea
                autoFocus
                autoCorrect="on"
                autoComplete="on"
                autoCapitalize="sentences"
                spellCheck={true}
                placeholder="Start typing..."
                className="w-full bg-transparent border-none focus:ring-0 text-4xl text-center font-black italic uppercase text-white placeholder:text-white/30 resize-none"
                value={storyText}
                onChange={e => setStoryText(e.target.value)}
              />
            </div>
          )}

          {/* ── Confirm step — media shown at its natural ratio ── */}
          {step === "confirm" && previewUrl && (
            <div className="flex-1 flex items-center justify-center bg-black px-4 pt-20 pb-6">
              {mediaType === "video" ? (
                <video
                  src={previewUrl}
                  className="max-w-full max-h-full rounded-2xl object-contain"
                  style={{ maxHeight: "calc(100% - 1rem)" }}
                  autoPlay
                  loop
                  playsInline
                  muted
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewUrl}
                  alt="Story preview"
                  className="max-w-full max-h-full rounded-2xl object-contain"
                  style={{ maxHeight: "calc(100% - 1rem)" }}
                />
              )}
            </div>
          )}
        </div>

        {/* Gradient picker — text stories only */}
        {step === "text" && (
          <div className="bg-zinc-900/80 backdrop-blur-md border-t border-white/5 px-4 py-3 flex gap-2 overflow-x-auto scrollbar-hide shrink-0">
            {GRADIENTS.map(g => (
              <button
                key={g.id}
                onClick={() => setSelectedGradient(g)}
                className={cn(
                  "h-8 w-8 rounded-xl shrink-0 transition-all",
                  g.class,
                  selectedGradient.id === g.id ? "ring-2 ring-white scale-110" : "opacity-60 hover:opacity-90"
                )}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
