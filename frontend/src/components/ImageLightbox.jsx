import { MediaOverlay } from "@/components/MediaOverlay";

// Full-screen photo viewer; the phone's back button (also in the installed app) closes it.
export const ImageLightbox = ({ src, fileId, filename, onClose }) => (
  <MediaOverlay testId="image-lightbox" fileId={fileId} filename={filename} onClose={onClose}>
    <div className="absolute inset-0 grid place-items-center p-2">
      <img src={src} alt={filename} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full object-contain select-none" />
    </div>
  </MediaOverlay>
);
