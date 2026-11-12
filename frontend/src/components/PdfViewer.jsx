import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/esm/Page/AnnotationLayer.css";
import "react-pdf/dist/esm/Page/TextLayer.css";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { api } from "@/lib/api";
import { MediaOverlay, OverlayButton } from "@/components/MediaOverlay";

pdfjs.GlobalWorkerOptions.workerSrc = `${process.env.PUBLIC_URL || ""}/pdf.worker.min.js`;
const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 3];

const useWidth = (ref) => {
  const [w, setW] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return w;
};

// In-app PDF reader, page by page with zoom; works the same on every phone.
export const PdfViewer = ({ fileId, filename, onClose }) => {
  const [blob, setBlob] = useState(null);
  const [error, setError] = useState(false);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const boxRef = useRef(null);
  const width = useWidth(boxRef);

  useEffect(() => {
    api.get(`/media/${fileId}`, { responseType: "blob" }).then((r) => setBlob(r.data)).catch(() => setError(true));
  }, [fileId]);

  const onScroll = (e) => {
    const els = e.currentTarget.querySelectorAll("[data-page]");
    const mid = e.currentTarget.getBoundingClientRect().top + e.currentTarget.clientHeight / 3;
    for (const el of els) if (el.getBoundingClientRect().bottom > mid) { setPage(Number(el.dataset.page)); break; }
  };
  const step = (d) => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + d))]);
  const pageWidth = Math.max(200, Math.min(width - 16, 900) * zoom);
  const spinner = <Loader2 className="h-6 w-6 animate-spin text-emerald-400 mx-auto mt-16" />;

  return (
    <MediaOverlay testId="pdf-viewer" fileId={fileId} filename={filename} onClose={onClose} onBackdrop={false}
      subtitle={pages ? `Página ${page} de ${pages}` : null}
      extra={<>
        <OverlayButton testId="pdf-zoom-out" label="Diminuir" onClick={() => step(-1)}><ZoomOut className="h-5 w-5" /></OverlayButton>
        <OverlayButton testId="pdf-zoom-in" label="Aumentar" onClick={() => step(1)}><ZoomIn className="h-5 w-5" /></OverlayButton>
      </>}>
      <div ref={boxRef} onScroll={onScroll} data-testid="pdf-pages" className="absolute inset-0 overflow-auto overscroll-contain">
        {error && <p data-testid="pdf-error" className="text-sm text-rose-300 text-center mt-16 px-6">Não foi possível abrir o PDF. Use o botão Baixar.</p>}
        {blob && width > 0 && (
          <Document file={blob} loading={spinner} onLoadSuccess={({ numPages }) => setPages(numPages)} onLoadError={() => setError(true)}
            error={<span />} className="flex flex-col items-center gap-3 py-3 w-max min-w-full">
            {Array.from({ length: pages }, (_, i) => (
              <div key={i} data-page={i + 1} data-testid={`pdf-page-${i + 1}`} className="shadow-lg bg-white">
                <Page pageNumber={i + 1} width={pageWidth} renderAnnotationLayer={false} renderTextLayer={false} loading={<div style={{ width: pageWidth, height: pageWidth * 1.4 }} />} />
              </div>
            ))}
          </Document>
        )}
        {!blob && !error && spinner}
      </div>
    </MediaOverlay>
  );
};
