import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Loader2, Megaphone, Wand2, X } from "lucide-react";
import { ImageEditor } from "@/components/ImageEditor";
import { fetchMediaFile } from "@/lib/downloadMedia";
import { prepareUpload } from "@/lib/chunkedUpload";
import { toast } from "sonner";

const fmt = (d) => d.split("-").reverse().join("/");
const minutes = (s) => (s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`);

// Sends a banner to the chosen groups (vencidos / vencem hoje / vão vencer), one by one 5-10 s apart.
const TAGS = [["{nome}", "Nome"], ["{valor}", "Valor"], ["{vencimento}", "Vencimento"], ["{plano}", "Plano"], ["{servidor}", "Servidor"], ["{pix}", "Pix"], ["{empresa}", "Empresa"]];
const GROUPS = [["late", "Vencidos", "text-rose-300 border-rose-500/40 bg-rose-500/10"], ["today", "Vencem hoje", "text-amber-300 border-amber-500/40 bg-amber-500/10"],
  ["soon", "Vão vencer (7 dias)", "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"], ["all", "Todos os clientes ativos (promoção)", "text-sky-300 border-sky-500/40 bg-sky-500/10"]];
const key = (raw) => raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s_-]/g, "");
const fill = (t, c) => t.replace(/\{([^{}\n]{1,40})\}/g, (m, k) => c.tags?.[key(k)] ?? m);
const LABEL = { late: "Vencido", today: "Vence hoje", soon: "Vence", all: "Ativo" };

export const BroadcastDialog = ({ banner, onOpenChange, onStarted }) => {
  const [audience, setAudience] = useState(null);
  const [caption, setCaption] = useState("");
  const [sending, setSending] = useState(false);
  const [editFile, setEditFile] = useState(null);
  const [custom, setCustom] = useState(null);
  const [groups, setGroups] = useState(["late", "today", "soon"]);
  const toggle = (g) => setGroups((x) => (g === "all" ? (x.includes("all") ? ["late", "today", "soon"] : ["all"])
    : x.includes(g) ? (x.length > 1 ? x.filter((y) => y !== g) : x) : [...x.filter((y) => y !== "all"), g]));
  const openEditor = async () => {
    try { setEditFile(custom?.file || await fetchMediaFile(banner.image.file_id, banner.image.filename, banner.image.content_type)); }
    catch { toast.error("Não foi possível abrir a imagem"); }
  };
  const open = !!banner;

  useEffect(() => {
    if (!open) { setAudience(null); setCaption(""); setCustom(null); return; }
    api.get("/banners/audience", { params: { groups: groups.join(",") } }).then((r) => setAudience(r.data)).catch(() => setAudience({ count: 0, items: [] }));
  }, [open, groups.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    setSending(true);
    try {
      let image_file_id;
      if (custom) {
        const fields = await prepareUpload(custom.file);
        const form = new FormData();
        if (fields.file) form.append("file", fields.file); else form.append("upload_id", fields.upload_id);
        image_file_id = (await api.post("/banners/images", form)).data.file_id;
      }
      const r = await api.post(`/banners/${banner.id}/broadcast`, { caption, image_file_id, groups });
      toast.success(`${r.data.queued} envio(s) na fila · termina em cerca de ${minutes(r.data.eta_seconds)}`);
      onOpenChange(false);
      onStarted?.();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível enviar em massa"); }
    finally { setSending(false); }
  };

  return (
    <>
    {editFile && <ImageEditor files={[editFile]} withCaption={false} onCancel={() => setEditFile(null)}
      onSend={([r]) => { setEditFile(null); setCustom({ file: r.file, url: URL.createObjectURL(r.file) }); }} />}
    <Dialog open={open && !editFile} onOpenChange={(o) => !editFile && onOpenChange(o)}>
      <DialogContent data-testid="broadcast-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar em massa</DialogTitle>
          <DialogDescription className="text-slate-400">Escolha para quem enviar. Um por vez, com 5 a 10 segundos entre cada envio.</DialogDescription>
        </DialogHeader>
        <div data-testid="broadcast-groups" className="flex flex-wrap gap-1.5">
          {GROUPS.map(([g, label, on]) => (
            <button key={g} type="button" data-testid={`broadcast-group-${g}`} aria-pressed={groups.includes(g)} onClick={() => toggle(g)}
              className={`px-3 py-1 rounded-full text-xs border transition-colors ${groups.includes(g) ? on : "border-white/[0.08] text-slate-500 hover:text-slate-300"}`}>
              {label} <span data-testid={`broadcast-group-count-${g}`} className="ml-1 opacity-80">{audience?.counts?.[g] ?? "…"}</span>
            </button>
          ))}
        </div>
        {!audience ? <Loader2 className="h-5 w-5 animate-spin text-emerald-400 mx-auto" /> : (
          <>
            <p data-testid="broadcast-count" className="text-sm"><span className="text-2xl font-semibold text-emerald-300 mr-1.5">{audience.count}</span>cliente(s) vão receber</p>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-white/[0.06] divide-y divide-white/[0.04]">
              {audience.items.map((c) => (
                <div key={c.id} data-testid={`broadcast-target-${c.id}`} className="flex items-center justify-between px-3 py-1.5 text-xs">
                  <span className="truncate">{c.name}</span>
                  <span className={c.group === "late" ? "text-rose-400" : c.group === "today" ? "text-amber-300" : c.group === "all" ? "text-sky-300" : "text-emerald-300"}>
                    {c.group === "all" ? (c.date ? `Vence ${fmt(c.date)}` : LABEL.all) : `${LABEL[c.group]}${c.group === "today" ? "" : ` ${fmt(c.date)}`}`}
                  </span>
                </div>
              ))}
              {audience.count === 0 && <p className="text-xs text-slate-500 p-3">Nenhum cliente nesse período.</p>}
            </div>
          </>
        )}
        <div className="flex items-center gap-2">
          {custom && <img data-testid="broadcast-custom-preview" src={custom.url} alt="Banner editado" className="h-12 w-12 rounded-md object-cover border border-emerald-500/40" />}
          <Button data-testid="broadcast-edit-image-btn" type="button" variant="outline" size="sm" onClick={openEditor} className="bg-transparent border-white/[0.08] text-xs">
            <Wand2 className="h-3.5 w-3.5 mr-1" /> {custom ? "Editar de novo" : "Editar imagem só para este envio"}
          </Button>
          {custom && <Button data-testid="broadcast-edit-reset" type="button" variant="ghost" size="sm" onClick={() => setCustom(null)} className="text-xs text-slate-400"><X className="h-3.5 w-3.5 mr-1" /> Usar original</Button>}
        </div>
        <Textarea data-testid="broadcast-caption-input" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={1000} rows={3}
          placeholder="Ex.: Olá, {nome}! Seu plano {plano} de {valor} vence em {vencimento}. Pix: {pix}" className="resize-none bg-[#111622] border-white/[0.08] text-sm" />
        <div className="flex flex-wrap gap-1.5 -mt-1">
          {TAGS.map(([tag, label]) => (
            <button key={tag} type="button" data-testid={`broadcast-tag-${tag.slice(1, -1)}`} onClick={() => setCaption((c) => `${c}${c && !/\s$/.test(c) ? " " : ""}${tag}`)}
              className="px-2 py-0.5 rounded-full text-[11px] border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 transition-colors">+ {label}</button>
          ))}
        </div>
        {caption.includes("{") && audience?.items[0] && (
          <p data-testid="broadcast-preview" className="text-xs text-slate-400 bg-white/[0.03] border border-white/[0.06] rounded-lg px-3 py-2 whitespace-pre-wrap">
            <span className="text-slate-500">Exemplo para {audience.items[0].name}: </span>{fill(caption, audience.items[0])}
          </p>
        )}
        <Button data-testid="broadcast-send-btn" disabled={sending || !audience?.count} onClick={send}
          className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
          {sending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Megaphone className="h-4 w-4 mr-1.5" />}
          Enviar para {audience?.count || 0} cliente(s)
        </Button>
      </DialogContent>
    </Dialog>
    </>
  );
};
