import { api } from "@/lib/api";

export async function downloadMedia(fileId, filename) {
  const r = await api.get(`/media/${fileId}`, { responseType: "blob" });
  const url = URL.createObjectURL(r.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "banner";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function fetchMediaFile(fileId, filename, type) {
  const r = await api.get(`/media/${fileId}`, { responseType: "blob" });
  return new File([r.data], filename || "imagem.jpg", { type: type || r.data.type || "image/jpeg" });
}
