import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CirclePlay, Maximize2, Minimize2, Play, RotateCw, X } from "lucide-react";
import { useLanguage } from "../i18n";

/**
 * Turns a pasted YouTube / Vimeo / Google Drive / direct-video link into an embeddable source.
 * Returns null when the link is empty or not recognised.
 */
export function toEmbedUrl(url: string): string | null {
  const clean = url.trim();
  if (!clean) return null;

  const youtube = clean.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/i
  );
  if (youtube) {
    return `https://www.youtube.com/embed/${youtube[1]}?rel=0&modestbranding=1&playsinline=1`;
  }

  const vimeo = clean.match(/vimeo\.com\/(?:video\/)?(\d{5,})/i);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;

  // Google Drive share link -> embeddable preview (file must be shared as "Anyone with the link").
  const drive = clean.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([\w-]{10,})/i);
  if (drive) return `https://drive.google.com/file/d/${drive[1]}/preview`;

  if (/\.(mp4|webm|ogg|ogv|mov)(\?.*)?$/i.test(clean)) return clean;

  return null;
}

function isDirectVideo(src: string): boolean {
  return /\.(mp4|webm|ogg|ogv|mov)(\?.*)?$/i.test(src);
}

interface VideoFrameProps {
  /** Video link for this slot. Leave null to keep the reserved placeholder box. */
  video: string | null;
  /** Thumbnail image shown before play (used for embedded videos). */
  thumbnail?: string;
  title: string;
  label?: string;
  /** Optional line shown inside the placeholder (already translated). */
  note?: string;
  className?: string;
}

/**
 * YouTube player built on the IFrame Player API (instead of a plain embed
 * iframe) so we can request the highest available playback quality. The raw
 * embed iframe routinely defaults to 360p and stays there; the API lets us
 * call setPlaybackQuality("hd1080") once the player is ready. Falls back to
 * the plain embed iframe if the API script cannot load.
 */
function YouTubePlayer({ videoId, title }: { videoId: string; title: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<{ destroy: () => void } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const mountPlayer = () => {
      const YT = (window as any).YT;
      if (cancelled || !hostRef.current || !YT || !YT.Player) return;
      playerRef.current = new YT.Player(hostRef.current, {
        videoId,
        width: "100%",
        height: "100%",
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, autoplay: 1, controls: 1 },
        events: {
          onReady: (event: any) => {
            try { event.target.setPlaybackQuality("hd1080"); } catch {}
            try { event.target.playVideo(); } catch {}
          },
        },
      });
    };

    const w = window as any;
    if (w.YT && w.YT.Player) {
      mountPlayer();
    } else {
      const previous = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => { if (previous) previous(); mountPlayer(); };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }
    }

    const timer = window.setTimeout(() => {
      if (!cancelled && hostRef.current && !hostRef.current.querySelector("iframe")) setFailed(true);
    }, 3500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      try { if (playerRef.current) playerRef.current.destroy(); } catch {}
    };
  }, [videoId]);

  if (failed) {
    return (
      <iframe
        className="absolute inset-0 h-full w-full"
        src={`https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1&autoplay=1`}
        title={title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
        allowFullScreen
      />
    );
  }

  return (
    <div
      ref={hostRef}
      className="absolute inset-0 h-full w-full bg-black"
      role="region"
      aria-label={title}
    />
  );
}

/**
 * Full-screen video player (YouTube-style).
 *
 * Opens the moment the user taps Play — on laptop AND mobile:
 *  - Tries real browser fullscreen (Fullscreen API) so the video fills the
 *    whole screen, and locks the screen to landscape on mobile where the
 *    browser allows it (Android Chrome).
 *  - The player itself is a fixed, full-viewport overlay sized to the
 *    largest 16:9 box that fits the screen, so it still looks full-screen
 *    on browsers that block the Fullscreen API (e.g. iOS Safari, where
 *    direct files fall back to the native video fullscreen).
 *  - On a portrait phone the video stays wide (16:9, full width, like
 *    YouTube) with a "rotate your phone" hint; rotating to landscape makes
 *    it fill the screen height.
 */
function FullscreenPlayer({
  kind,
  src,
  title,
  label,
  onClose,
}: {
  kind: "embed" | "file";
  src: string;
  title: string;
  label?: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPortrait, setIsPortrait] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(orientation: portrait)").matches
  );

  // Keep the "rotate your phone" hint in sync with the device orientation.
  useEffect(() => {
    const mq = window.matchMedia("(orientation: portrait)");
    const update = () => setIsPortrait(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Track whether the browser is in real fullscreen (for the button icon).
  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const enterFullscreen = useCallback(async () => {
    const el = overlayRef.current;
    try {
      if (el && typeof el.requestFullscreen === "function" && !document.fullscreenElement) {
        await el.requestFullscreen();
        // Mobile landscape lock (Android Chrome) — best effort, ignore failures.
        try {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (orientation: string) => Promise<void>;
          };
          if (orientation && typeof orientation.lock === "function") {
            await orientation.lock("landscape");
          }
        } catch {
          /* Orientation lock unsupported — the wide player still shows. */
        }
      } else if (kind === "file" && videoRef.current) {
        // iOS Safari cannot fullscreen a div, but the <video> element can
        // go native-fullscreen on its own.
        const video = videoRef.current as HTMLVideoElement & {
          webkitEnterFullscreen?: () => void;
        };
        video.webkitEnterFullscreen?.();
      }
    } catch {
      /* Fullscreen blocked — the full-viewport overlay still plays big. */
    }
  }, [kind]);

  // On open: lock page scroll, focus Close, Esc to close, and go fullscreen.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    // Auto full screen on play (still inside the tap's activation window).
    void enterFullscreen();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          unlock?: () => void;
        };
        orientation?.unlock?.();
      } catch {
        /* Nothing to unlock. */
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    // enterFullscreen / onClose are stable enough for this mount-only effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      void enterFullscreen();
    }
  };

  const ytMatch = src.match(/youtube\.com\/embed\/([\w-]+)/);
  const ytId = ytMatch?.[1];
  const isYouTube = kind === "embed" && Boolean(ytId);

  const playerSrc =
    kind === "embed" ? `${src}${src.includes("?") ? "&" : "?"}autoplay=1` : src;

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={label ? `${label} — ${title}` : title}
      className="fixed inset-0 z-[100] flex h-[100dvh] w-full flex-col bg-black text-white"
    >
      {/* Top bar — overlays the video (YouTube-style) so the video stays as big as possible */}
      <div className="absolute inset-x-0 top-0 z-20 flex items-center gap-2 bg-gradient-to-b from-black/85 via-black/40 to-transparent px-3 pb-8 pt-3 sm:px-5">
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold sm:text-[15px]">
          {label ? `${label} — ${title}` : title}
        </p>
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? t("Exit full screen") : t("Full screen")}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-2 text-[12.5px] font-semibold text-white ring-1 ring-white/20 backdrop-blur transition-colors hover:bg-white/20 sm:px-3 sm:text-[13px]"
        >
          {isFullscreen ? (
            <Minimize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{isFullscreen ? t("Exit full screen") : t("Full screen")}</span>
        </button>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label={t("Close video")}
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/20 backdrop-blur transition-colors hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Stage — tap the black area around the video to close */}
      <div
        className="flex min-h-0 flex-1 items-center justify-center"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {/* Largest 16:9 box that fits the screen: full width on portrait
            phones (wide, YouTube-like), full height in landscape / laptop. */}
        <div className="video-fullscreen-stage relative bg-black">
          {isYouTube && ytId ? (
            <YouTubePlayer videoId={ytId} title={label ? `${label} — ${title}` : title} />
          ) : kind === "embed" ? (
            <iframe
              className="absolute inset-0 h-full w-full"
              src={playerSrc}
              title={label ? `${label} — ${title}` : title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              loading="eager"
              allowFullScreen
            />
          ) : (
            <video
              ref={videoRef}
              className="absolute inset-0 h-full w-full bg-black object-contain"
              src={playerSrc}
              controls
              autoPlay
              playsInline
              preload="auto"
              aria-label={title}
            />
          )}
        </div>
      </div>

      {/* Portrait-phone hint — hidden once the phone is rotated to landscape */}
      {isPortrait && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pb-4 pt-10">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-2 text-[12px] font-medium text-white/95 ring-1 ring-white/15 backdrop-blur sm:text-[12.5px]">
            <RotateCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t("Rotate your phone for a bigger view")}
          </p>
        </div>
      )}
    </div>,
    document.body
  );
}

/**
 * Card slot: the video stays exactly as before (thumbnail + play button in
 * the card). Tapping Play opens the full-screen player above.
 */
function PlaySlot({
  thumbnail,
  title,
  className,
  onPlay,
}: {
  thumbnail?: string;
  title: string;
  className: string;
  onPlay: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPlay}
      aria-label={`Play video: ${title}`}
      className={`group relative block w-full min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-[#0B1220] shadow-sm transition-shadow duration-300 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2563EB]/40 ${className}`}
      style={{ aspectRatio: "16 / 9" }}
    >
      {thumbnail ? (
        <img
          src={thumbnail}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <div className="bg-grid-dark pointer-events-none absolute inset-0 opacity-80" aria-hidden="true" />
      )}
      {/* Hover dim so the play button stands out */}
      <span className="pointer-events-none absolute inset-0 bg-slate-900/0 transition-colors duration-300 group-hover:bg-slate-900/25" aria-hidden="true" />
      <span className="pointer-events-none absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#2563EB] text-white shadow-lg ring-4 ring-white/30 transition-transform duration-300 ease-out group-hover:scale-110 group-hover:bg-[#1D4ED8] group-hover:ring-white/50 group-active:scale-95 sm:h-20 sm:w-20" aria-hidden="true">
        <Play className="ml-1 h-6 w-6 fill-current sm:h-8 sm:w-8" />
      </span>
    </button>
  );
}

/**
 * Reserved, responsive 16:9 video slot (services and project cards).
 * When `video` is empty it renders a polished "coming soon" frame instead of an
 * empty box, so the layout already looks finished before videos are added.
 * When a video exists, the card keeps its thumbnail + play button and tapping
 * Play opens the video in full screen (laptop and mobile, landscape-wide).
 */
export default function VideoFrame({ video, thumbnail, title, label, note, className = "" }: VideoFrameProps) {
  const { t } = useLanguage();
  const src = useMemo(() => (video ? toEmbedUrl(video) : null), [video]);
  const [open, setOpen] = useState(false);

  if (src) {
    const kind: "embed" | "file" = isDirectVideo(src) ? "file" : "embed";
    return (
      <>
        <PlaySlot thumbnail={thumbnail} title={title} className={className} onPlay={() => setOpen(true)} />
        {open && (
          <FullscreenPlayer
            kind={kind}
            src={src}
            title={title}
            label={label}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    );
  }

  // Reserved placeholder — no link added yet.
  return (
    <div
      className={`relative flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-[#0B1220] px-4 text-center ${className}`}
      style={{ aspectRatio: "16 / 9" }}
    >
      <div className="bg-grid-dark pointer-events-none absolute inset-0 opacity-80" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{ background: "radial-gradient(60% 60% at 50% 40%, rgba(37,99,235,0.35) 0%, transparent 70%)" }}
        aria-hidden="true"
      />

      <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white/85 ring-1 ring-white/15 sm:left-4 sm:top-4 sm:text-[11px]">
        <CirclePlay className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label ?? t("Explainer Video")}
      </span>

      <span className="absolute right-3 top-3 rounded-full bg-[#38BDF8] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#0B1220] sm:right-4 sm:top-4 sm:text-[11px]">
        {t("Coming soon")}
      </span>

      <span className="relative mt-5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/25 backdrop-blur sm:mt-6 sm:h-16 sm:w-16">
        <Play className="ml-0.5 h-5 w-5 shrink-0 fill-current sm:h-6 sm:w-6" aria-hidden="true" />
      </span>

      <p className="relative mt-2.5 text-[12.5px] font-semibold leading-snug text-white sm:mt-4 sm:text-[15px]">
        {t("Video coming soon")}
      </p>
      <p className="relative mt-1 hidden max-w-[18rem] text-[12px] leading-relaxed text-slate-300 sm:block sm:max-w-sm sm:text-[12.5px]">
        {note ?? t("We are recording a short walkthrough for this service. This space is reserved for it.")}
      </p>

    </div>
  );
}
