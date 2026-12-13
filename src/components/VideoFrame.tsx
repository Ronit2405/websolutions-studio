import { useMemo, useRef, useState } from "react";
import { CirclePlay, ExternalLink, Maximize2, Play } from "lucide-react";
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
 * Embedded (YouTube / Vimeo / Drive) video. Shows the video's own thumbnail image
 * (uniform design for every video); the player loads only after the user clicks play.
 */
function EmbedSlot({ src, openUrl, title, label, className, thumbnail }: { src: string; openUrl: string; title: string; label?: string; className: string; thumbnail?: string }) {
  const [playing, setPlaying] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Full screen: Android/desktop browsers can fullscreen the wrapper; iOS Safari
  // cannot fullscreen an iframe, so open the video in a new tab there instead.
  const goFullscreen = () => {
    const el = wrapRef.current;
    if (el && typeof el.requestFullscreen === "function") {
      el.requestFullscreen().catch(() => window.open(openUrl, "_blank", "noopener"));
    } else {
      window.open(openUrl, "_blank", "noopener");
    }
  };

  if (playing) {
    return (
      <div className={`min-w-0 ${className}`}>
        <div ref={wrapRef} className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-black shadow-sm">
          <iframe
            className="absolute inset-0 h-full w-full"
            src={`${src}${src.includes("?") ? "&" : "?"}autoplay=1`}
            title={label ? `${label} — ${title}` : title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
        {/* Action bar sits BELOW the player so it never covers the player's own controls */}
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] font-semibold text-slate-700 shadow-sm transition-colors hover:border-[#2563EB] hover:text-[#2563EB] sm:text-[13px]"
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Open in new tab</span>
          </a>
          <button
            type="button"
            onClick={goFullscreen}
            aria-label={`Full screen: ${title}`}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2 text-[12.5px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8] sm:text-[13px]"
          >
            <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Full screen</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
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
 */
export default function VideoFrame({ video, thumbnail, title, label, note, className = "" }: VideoFrameProps) {
  const { t } = useLanguage();
  const src = useMemo(() => (video ? toEmbedUrl(video) : null), [video]);

  if (src && /\.(mp4|webm|ogg|ogv|mov)(\?.*)?$/i.test(src)) {
    return (
      <div className={`min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-[#0B1220] shadow-sm ${className}`}>
        <video
          className="aspect-video h-full w-full object-cover"
          controls
          playsInline
          preload="metadata"
          aria-label={title}
        >
          <source src={src} />
        </video>
      </div>
    );
  }

  if (src) {
    return <EmbedSlot src={src} openUrl={video ?? src} title={title} label={label} className={className} thumbnail={thumbnail} />;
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
