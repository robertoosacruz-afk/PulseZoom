import { api } from "@/lib/api";

const DIRECT_LIMIT = 4 * 1024 * 1024;

// Sends big files in 4 MB pieces (each with a fresh login token) so long uploads never hit an expired session.
// Returns form fields to post with the attachment: either the file itself or the finished upload_id.
export async function prepareUpload(file, onProgress) {
  if (file.size <= DIRECT_LIMIT) return { file };
  const { data } = await api.post("/uploads", { filename: file.name, content_type: file.type || "application/octet-stream", size: file.size });
  const total = Math.ceil(file.size / data.chunk_size);
  for (let i = 0; i < total; i++) {
    const part = file.slice(i * data.chunk_size, Math.min(file.size, (i + 1) * data.chunk_size));
    for (let attempt = 0; ; attempt++) {
      try {
        await api.put(`/uploads/${data.upload_id}/chunks/${i}`, part, {
          headers: { "Content-Type": "application/octet-stream" },
          onUploadProgress: (p) => onProgress?.(Math.min(99, Math.round(((i * data.chunk_size + (p.loaded || 0)) / file.size) * 100))),
        });
        break;
      } catch (e) {
        if (attempt >= 2 || (e.response && e.response.status < 500)) throw e;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }
  return { upload_id: data.upload_id };
}
