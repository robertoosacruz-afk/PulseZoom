import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2, Video, Image as ImageIcon, GalleryHorizontalEnd, X, Search, Pencil } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { api, API } from "@/lib/api";

export const TAGS = [
  ["nome", "Nome"], ["valor", "Valor"], ["vencimento", "Vencimento"], ["dia", "Dia"], ["plano", "Plano"],
  ["pix", "Pix"], ["parcelas", "Parcelas"], ["empresa", "Empresa"],
];
export const RECEIPT_TAGS = [
  ["nome", "Nome"], ["valor", "Valor pago"], ["pagamento", "Data do pagamento"], ["forma", "Forma"], ["proximo", "Próximo vencimento"],
  ["referente", "Referente"], ["plano", "Plano"], ["vencimentopago", "Vencimento pago"], ["pix", "Pix"], ["empresa", "Empresa"],
];

// Clickable tags that insert {tag} where the cursor is in the message.
export function TagChips({ id, textareaRef, value, onChange, tags = TAGS }) {
  const insert = (tag) => {
    const el = textareaRef.current;
    const at = el ? el.selectionStart : value.length;
    const next = `${value.slice(0, at)}{${tag}}${value.slice(el ? el.selectionEnd : at)}`;
    onChange(next);
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = at + tag.length + 2; } });
  };
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {tags.map(([tag, label]) => (
        <button key={tag} type="button" data-testid={`greminder-${id}-tag-${tag}`} onClick={() => insert(tag)}
          className="rounded-full border border-emerald-500/30 bg-emerald-500/[0.08] px-2.5 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20 transition-colors">
          {label}
        </button>
      ))}
    </div>
  );
}

// Photo or video sent with this reminder (the message becomes its caption).
export function ReminderMedia({ id, media, onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : null;
    if (!kind) return toast.error("Escolha uma foto ou um vídeo");
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const att = (await api.post("/quick-replies/file", form)).data;
      const m = { file_id: att.file_id, kind, filename: att.filename || file.name, content_type: att.content_type || file.type, size: att.size ?? file.size };
      onChange(m);
      api.post("/gestao/media", m).catch(() => {});  // kept in the gallery for the next charges
    } catch (err) {
      toast.error(err.response?.data?.detail || "Não foi possível enviar o arquivo");
    } finally { setBusy(false); }
  };
  const Icon = media?.kind === "video" ? Video : ImageIcon;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input ref={input} type="file" accept="image/*,video/*" className="hidden" data-testid={`greminder-${id}-media-input`} onChange={pick} />
      {media ? (
        <>
          <span data-testid={`greminder-${id}-media`} className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300">
            <Icon className="h-3.5 w-3.5 text-sky-300" /> {media.label || media.filename}
          </span>
          <button type="button" data-testid={`greminder-${id}-media-remove`} onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"><Trash2 className="h-3.5 w-3.5" /> Apagar mídia</button>
        </>
      ) : (
        <button type="button" data-testid={`greminder-${id}-media-add`} disabled={busy} onClick={() => input.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-white/[0.15] px-2.5 py-1 text-xs text-slate-300 hover:border-emerald-500/40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Adicionar foto ou vídeo
        </button>
      )}
      {!media && <MediaGallery id={id} onPick={(m) => { onChange(m); api.post("/gestao/media", m).catch(() => {}); }} />}
    </div>
  );
}

// Photos/videos already used in charges: pick one again with a tap, name them and search by name.
function MediaGallery({ id, onPick }) {
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(null);
  const load = () => api.get("/gestao/media").then((r) => setItems(r.data)).catch(() => setItems([]));
  const hide = (m) => api.post(`/gestao/media/${m.id}/hide`).then(load);
  const saveLabel = (m, label) => { setEditing(null); api.post(`/gestao/media/${m.id}/label`, { label }).then(load).catch(() => toast.error("Não foi possível salvar o nome")); };
  const shown = (items || []).filter((m) => !q.trim() || `${m.label || ""} ${m.filename}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); setEditing(null); if (o) { setQ(""); load(); } }}>
      <PopoverTrigger asChild>
        <button type="button" data-testid={`greminder-${id}-gallery`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 hover:border-sky-400/40">
          <GalleryHorizontalEnd className="h-3.5 w-3.5 text-sky-300" /> Galeria
        </button>
      </PopoverTrigger>
      <PopoverContent data-testid={`greminder-${id}-gallery-panel`} className="w-[22rem] bg-[#111622] border-white/[0.1] p-3">
        <p className="text-xs font-semibold text-slate-200">Fotos e vídeos já usados</p>
        {items?.length > 0 && (
          <div className="relative mt-2">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
            <input data-testid={`greminder-${id}-gallery-search`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pelo nome…"
              className="h-8 w-full rounded-md border border-white/[0.1] bg-[#0B0E14] pl-7 pr-2 text-xs text-slate-200 outline-none focus:border-sky-400/40" />
          </div>
        )}
        {!items ? <p className="mt-2 text-xs text-slate-500">Carregando…</p> : items.length === 0 ? (
          <p data-testid={`greminder-${id}-gallery-empty`} className="mt-2 text-xs text-slate-500">Nenhuma mídia ainda. As que você enviar aparecem aqui.</p>
        ) : shown.length === 0 ? (
          <p data-testid={`greminder-${id}-gallery-noresult`} className="mt-2 text-xs text-slate-500">Nenhuma mídia com esse nome.</p>
        ) : (
          <div className="mt-2 grid grid-cols-3 gap-2 max-h-72 overflow-y-auto">
            {shown.map((m) => (
              <div key={m.id} className="min-w-0">
                <div className="group relative aspect-square rounded-md overflow-hidden border border-white/[0.08] bg-black/30">
                  <button type="button" data-testid={`greminder-${id}-gallery-pick-${m.id}`} title={m.label || m.filename} onClick={() => { onPick(m); setOpen(false); }} className="h-full w-full">
                    {m.kind === "image"
                      ? <img src={`${API}/media/${m.file_id}`} alt={m.label || m.filename} loading="lazy" className="h-full w-full object-cover" />
                      : <span className="h-full w-full grid place-items-center text-slate-400"><Video className="h-6 w-6" /></span>}
                  </button>
                  <button type="button" data-testid={`greminder-${id}-gallery-hide-${m.id}`} title="Tirar da galeria" onClick={() => hide(m)}
                    className="absolute top-1 right-1 h-5 w-5 grid place-items-center rounded bg-black/70 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity"><X className="h-3 w-3" /></button>
                </div>
                {editing === m.id ? (
                  <input autoFocus data-testid={`greminder-${id}-gallery-label-input-${m.id}`} defaultValue={m.label || ""} maxLength={60} placeholder="Ex.: Tabela de planos"
                    onBlur={(e) => saveLabel(m, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }}
                    className="mt-1 h-6 w-full rounded border border-sky-400/40 bg-[#0B0E14] px-1.5 text-[11px] text-slate-200 outline-none" />
                ) : (
                  <button type="button" data-testid={`greminder-${id}-gallery-label-${m.id}`} onClick={() => setEditing(m.id)} title="Dar um nome"
                    className="mt-1 w-full flex items-center gap-1 text-left text-[11px] text-slate-400 hover:text-slate-200">
                    <Pencil className="h-3 w-3 shrink-0" /><span className="truncate">{m.label || "Dar um nome"}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
