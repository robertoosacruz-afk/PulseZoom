import { MediaOverlay } from "@/components/MediaOverlay";

// Full-screen photo viewer; the phone's back button (also in the installed app) closes it.
export const ImageLightbox = ({ src, fileId, filename, onClose }) => (
  <MediaOverlay testId="image-lightbox" fileId={fileId} filename={filename} onClose={onClose}>
    <div className="absolute inset-0 flex items-center justify-center p-2 overflow-hidden">
      <img src={src} alt={filename} onClick={(e) => e.stopPropagation()} data-testid="image-lightbox-img"
        style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto" }} className="block object-contain select-none" />
    </div>
  </MediaOverlay>
);
