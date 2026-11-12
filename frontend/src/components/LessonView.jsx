import { useCallback, useState } from "react";
import { ExternalLink, Download, FileText, VideoOff } from "lucide-react";
import { API } from "@/lib/api";
import { PdfViewer } from "@/components/PdfViewer";

// YouTube / Vimeo / Google Drive / Loom links -> embeddable player URLs; direct video files play natively.
export function embedOf(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return { type: "iframe", src: `https://www.youtube.com/embed/${u.pathname.slice(1)}` };
    if (host.endsWith("youtube.com")) {
      const id = u.searchParams.get("v") || u.pathname.match(/\/(embed|shorts|live)\/([^/?]+)/)?.[2];
      if (id) return { type: "iframe", src: `https://www.youtube.com/embed/${id}` };
    }
    if (host === "vimeo.com") return { type: "iframe", src: `https://player.vimeo.com/video/${u.pathname.split("/").filter(Boolean)[0]}` };
    if (host === "drive.google.com") {
      const id = u.pathname.match(/\/d\/([^/]+)/)?.[1] || u.searchParams.get("id");
      if (id) return { type: "iframe", src: `https://drive.google.com/file/d/${id}/preview` };
    }
    if (host === "loom.com") return { type: "iframe", src: url.replace("/share/", "/embed/") };
    if (/\.(mp4|webm|ogg|mov|m3u8)$/i.test(u.pathname)) return { type: "video", src: url };
    return { type: "iframe", src: url };
  } catch {
    return null;
  }
}

export const VideoPlayer = ({ url }) => {
  const e = embedOf(url);
  return (
    <section data-testid="lesson-video" className="rounded-xl overflow-hidden border border-white/[0.06] bg-black aspect-video">
      {!e ? (
        <div className="h-full grid place-items-center text-slate-500 text-sm"><span className="inline-flex items-center gap-2"><VideoOff className="h-5 w-5" /> Aula sem vídeo</span></div>
      ) : e.type === "video" ? (
        <video data-testid="lesson-video-native" src={e.src} controls className="h-full w-full" />
      ) : (
        <iframe data-testid="lesson-video-iframe" src={e.src} title="Vídeo da aula" className="h-full w-full" allowFullScreen
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" />
      )}
    </section>
  );
};

export const RichText = ({ html }) => (
  <section data-testid="lesson-content"
    className="lesson-prose rounded-xl border border-white/[0.06] bg-[#0E121B] p-5 sm:p-6 text-slate-200 leading-relaxed"
    dangerouslySetInnerHTML={{ __html: html || "<p style='opacity:.6'>Sem explicação para esta aula.</p>" }} />
);

export const PdfMaterial = ({ file, url }) => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const src = file ? `${API}/media/${file.file_id}` : url;
  if (!src) return null;
  const name = file?.filename || "Material complementar (PDF)";
  return (
    <section data-testid="lesson-pdf" className="rounded-xl border border-white/[0.06] bg-[#0E121B] overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/[0.06]">
        <FileText className="h-5 w-5 text-rose-300 shrink-0" />
        <p data-testid="lesson-pdf-name" className="flex-1 min-w-0 truncate text-sm font-medium">{name}</p>
        {file ? (
          <button data-testid="lesson-pdf-open" type="button" onClick={() => setOpen(true)} title="Abrir"
            className="h-8 px-2.5 rounded-md text-xs inline-flex items-center gap-1.5 text-slate-300 hover:bg-white/[0.06]"><ExternalLink className="h-3.5 w-3.5" /><span className="hidden sm:inline">Abrir</span></button>
        ) : (
          <a data-testid="lesson-pdf-open" href={src} target="_blank" rel="noreferrer" title="Abrir em nova aba"
            className="h-8 px-2.5 rounded-md text-xs inline-flex items-center gap-1.5 text-slate-300 hover:bg-white/[0.06]"><ExternalLink className="h-3.5 w-3.5" /><span className="hidden sm:inline">Abrir</span></a>
        )}
        <a data-testid="lesson-pdf-download" href={src} download={file?.filename || true} target="_blank" rel="noreferrer"
          className="h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Download className="h-3.5 w-3.5" /> Baixar</a>
      </div>
      <iframe data-testid="lesson-pdf-viewer" src={src} title={name} className="w-full h-[70vh] bg-white hidden sm:block" />
      {open && <PdfViewer fileId={file.file_id} filename={name} onClose={close} />}
    </section>
  );
};

// The lesson page: video, explanation and PDF stacked vertically.
export const LessonView = ({ lesson }) => (
  <article data-testid="lesson-view" className="space-y-5 max-w-4xl mx-auto">
    <h1 data-testid="lesson-title" className="text-2xl sm:text-3xl font-semibold tracking-tight">{lesson.title}</h1>
    <VideoPlayer url={lesson.video_url} />
    <RichText html={lesson.content} />
    <PdfMaterial file={lesson.pdf_file} url={lesson.pdf_url} />
  </article>
);
