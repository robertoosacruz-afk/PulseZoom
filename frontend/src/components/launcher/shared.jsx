import { createContext, useContext, useRef, useState } from "react";
import axios from "axios";
import { ImagePlus, Loader2, Plus, Pencil, Trash2, ArrowUp, ArrowDown, X } from "lucide-react";
import { toast } from "sonner";
import { api, API } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

// One panel, two doors: the owner (Pulse Zoom login, /launcher) and resellers (own login, /launcher-r).
export const LbCtx = createContext(null);
export const useLb = () => useContext(LbCtx);
export const rootClient = { get: (p, c) => api.get(`/launcher${p}`, c), post: (p, d, c) => api.post(`/launcher${p}`, d, c), put: (p, d) => api.put(`/launcher${p}`, d),
  patch: (p, d) => api.patch(`/launcher${p}`, d), delete: (p) => api.delete(`/launcher${p}`) };
export const resellerClient = (token) => axios.create({ baseURL: `${API}/launcher-r`, headers: { "X-LB-Token": token } });

export const lbImg = (company, fid) => (fid ? `${API}/launcher/${company}/img/${fid}` : null);
export const fmtD = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
export const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const STATE = {
  active: ["Ativo", "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"],
  warn: ["Vence em breve", "text-orange-300 border-orange-500/40 bg-orange-500/10"],
  expired: ["Expirado", "text-rose-300 border-rose-500/40 bg-rose-500/10"],
  blocked: ["Bloqueado", "text-rose-300 border-rose-500/40 bg-rose-500/10"],
  inactive: ["Não ativado", "text-slate-300 border-white/15 bg-white/5"],
};
export const errMsg = (e, fallback = "Não foi possível") => (typeof e?.response?.data?.detail === "string" ? e.response.data.detail : fallback);
export const inputCls = "w-full h-9 rounded-md bg-[var(--lb-input,#0A0D14)] border border-[var(--lb-line,#1E2A44)] text-[var(--lb-text,#E2E8F0)] px-3 text-sm outline-none focus:border-[var(--lb-accent,#22D3EE)]";
export const btn = "h-9 px-3 rounded-md text-sm inline-flex items-center gap-1.5 transition-colors";
export const btnMain = `${btn} bg-[var(--lb-accent,#22D3EE)] hover:brightness-110 text-[#05202a] font-semibold disabled:opacity-50`;
export const btnGhost = `${btn} border border-[var(--lb-line,#1E2A44)] text-[var(--lb-text,#CBD5E1)] hover:bg-[var(--lb-hover,rgba(255,255,255,.05))]`;
export const Card = ({ children, className = "", ...p }) => <section className={`rounded-2xl border border-[var(--lb-line,#1E2A44)] bg-[var(--lb-card,#111A2E)] p-4 ${className}`} {...p}>{children}</section>;

export function FilePick({ value, onChange, testId, label = "Imagem", wide, accept = "image/*" }) {
  const { client, company } = useLb();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true);
    try { const form = new FormData(); form.append("file", f); onChange((await client.post("/files", form)).data.file_id); }
    catch (err) { toast.error(errMsg(err, "Não foi possível enviar o arquivo")); } finally { setBusy(false); }
  };
  const src = lbImg(company, value);
  return (
    <div className="flex items-center gap-2">
      <button type="button" data-testid={testId} onClick={() => ref.current?.click()}
        className={`${wide ? "w-40 h-20" : "w-20 h-20"} shrink-0 rounded-lg border border-dashed border-white/15 bg-[#0A0D14] grid place-items-center overflow-hidden hover:border-emerald-500/50 transition-colors`}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : src ? (accept.includes("video") ? <span className="text-[10px] text-emerald-300 px-1">Arquivo enviado</span> : <img src={src} alt="" className="w-full h-full object-cover" />)
          : <span className="text-[10px] text-slate-500 flex flex-col items-center gap-1"><ImagePlus className="h-5 w-5" />{label}</span>}
        <input ref={ref} type="file" accept={accept} hidden onChange={pick} />
      </button>
      {value && <button type="button" data-testid={`${testId}-clear`} onClick={() => onChange(null)} className="text-slate-500 hover:text-rose-300"><X className="h-4 w-4" /></button>}
    </div>
  );
}

// Ordered pick of items (apps, drawers, links, banners) with up/down.
export function OrderedPick({ value = [], onChange, options, max, testId }) {
  const left = options.filter((o) => !value.includes(o.id));
  const move = (i, d) => { const v = [...value]; [v[i], v[i + d]] = [v[i + d], v[i]]; onChange(v); };
  return (
    <div data-testid={testId} className="space-y-1.5">
      {value.map((id, i) => { const o = options.find((x) => x.id === id); return o && (
        <div key={id} className="flex items-center gap-2 rounded-md bg-white/[0.03] px-2 py-1 text-sm">
          <span className="text-[10px] text-slate-500 w-4">{i + 1}</span><span className="flex-1 truncate">{o.name}</span>
          <button type="button" disabled={!i} onClick={() => move(i, -1)} className="text-slate-400 disabled:opacity-20"><ArrowUp className="h-3.5 w-3.5" /></button>
          <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="text-slate-400 disabled:opacity-20"><ArrowDown className="h-3.5 w-3.5" /></button>
          <button type="button" data-testid={`${testId}-remove-${i}`} onClick={() => onChange(value.filter((x) => x !== id))} className="text-rose-300"><X className="h-3.5 w-3.5" /></button>
        </div>); })}
      {(!max || value.length < max) && left.length > 0 && (
        <select data-testid={`${testId}-add`} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} className={inputCls}>
          <option value="">+ Adicionar{max ? ` (${value.length}/${max})` : ""}</option>
          {left.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
    </div>
  );
}

export function Field({ f, v, set, setMany, all }) {
  const id = `lb-f-${f.k}`;
  const common = { "data-testid": id, className: inputCls };
  const input = {
    text: () => <input {...common} value={v ?? ""} onChange={(e) => set(e.target.value)} placeholder={f.ph} />,
    password: () => <input {...common} type="password" value={v ?? ""} onChange={(e) => set(e.target.value)} placeholder={f.ph} />,
    textarea: () => <textarea data-testid={id} rows={4} value={v ?? ""} onChange={(e) => set(e.target.value)} className={`${inputCls} h-auto py-2`} />,
    number: () => <input {...common} type="number" value={v ?? 0} onChange={(e) => set(Number(e.target.value))} />,
    money: () => <input {...common} inputMode="decimal" value={((v || 0) / 100).toFixed(2).replace(".", ",")} onChange={(e) => set(Math.round(Number(e.target.value.replace(/\D/g, "")) || 0))} />,
    date: () => <input {...common} type="date" value={v ?? ""} onChange={(e) => set(e.target.value)} />,
    color: () => <input data-testid={id} type="color" value={v || "#ffffff"} onChange={(e) => set(e.target.value)} className="h-9 w-16 rounded bg-transparent" />,
    select: () => <select {...common} value={v ?? ""} onChange={(e) => set(e.target.value || null)}>{f.opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>,
    switch: () => <Switch data-testid={id} checked={!!v} onCheckedChange={set} className="data-[state=unchecked]:bg-slate-600" />,
    image: () => <FilePick testId={id} value={v} onChange={set} label={f.label} wide={f.wide} />,
    media: () => <FilePick testId={id} value={v} onChange={set} label="Imagem/MP4" accept="image/*,video/mp4" />,
    multi: () => <OrderedPick testId={id} value={v || []} onChange={set} options={f.opts} max={f.max} />,
    custom: () => f.render({ v, set, setMany, all }),
  }[f.t || "text"];
  return (
    <label className={`block space-y-1 ${f.t === "switch" ? "flex items-center justify-between gap-3 space-y-0" : ""}`}>
      <span className="text-xs text-slate-400">{f.label}{f.hint && <span className="block text-[10px] text-slate-500">{f.hint}</span>}</span>{input()}
    </label>
  );
}

export function FormDialog({ open, title, fields, initial, onClose, onSubmit, testId = "lb-form", steps, preview, confirmText }) {
  const [ask, setAsk] = useState(false);
  const [v, setV] = useState(initial || {});
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const groups = steps || [{ title: "", keys: fields.map((f) => f.k) }];
  const visible = fields.filter((f) => groups[step].keys.includes(f.k) && (!f.when || f.when(v)));
  const last = step === groups.length - 1;
  const save = async () => {
    if (confirmText && !ask) return setAsk(true);
    setBusy(true);
    try { await onSubmit(v); onClose(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid={testId} className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        {groups.length > 1 && (
          <div className="flex gap-1.5 text-[11px]">{groups.map((g, i) => (
            <span key={g.title} className={`flex-1 rounded-full px-2 py-1 text-center border ${i === step ? "border-emerald-500/50 text-emerald-200 bg-emerald-500/10" : "border-white/[0.08] text-slate-500"}`}>{i + 1}. {g.title}</span>))}</div>
        )}
        {preview && <div data-testid={`${testId}-preview`}>{preview(v)}</div>}
        {ask ? <div data-testid={`${testId}-confirm`} className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm whitespace-pre-line">{confirmText(v)}<p className="mt-2 font-semibold">Os dados estão corretos?</p></div> :
        <div className="space-y-3">{visible.map((f) => <Field key={f.k} f={f} v={v[f.k]} set={(x) => setV((o) => ({ ...o, [f.k]: x }))} setMany={(x) => setV((o) => ({ ...o, ...x }))} all={v} />)}</div>}
        <div className="flex justify-between gap-2 pt-2">
          <button type="button" data-testid={`${testId}-back`} className={btnGhost} onClick={() => (ask ? setAsk(false) : step ? setStep(step - 1) : onClose())}>{step || ask ? "Voltar" : "Cancelar"}</button>
          {last ? <button type="button" data-testid={`${testId}-save`} disabled={busy} className={btnMain} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} {ask ? "Confirmar" : "Salvar"}</button>
            : <button type="button" data-testid={`${testId}-next`} className={btnMain} onClick={() => setStep(step + 1)}>Próximo</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Generic list + create/edit/delete for simple collections.
export function CrudSection({ title, path, fields, defaults = {}, rows, onChanged, render, testId, steps, toBody = (v) => v, extra, noEdit, actions, preview, confirmText }) {
  const { client } = useLb();
  const [edit, setEdit] = useState(null);
  const del = async (r) => {
    if (!window.confirm(`Excluir "${r.name || r.subject}"?`)) return;
    try { await client.delete(`${path}/${r.id}`); toast.success("Excluído"); onChanged(); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <Card data-testid={testId}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="font-semibold">{title} <span className="text-xs text-slate-500">({rows.length})</span></h3>
        {actions ? <div className="flex flex-wrap justify-end gap-2">{actions((extra) => setEdit({ ...defaults, ...extra }))}</div>
          : <button data-testid={`${testId}-add`} className={btnMain} onClick={() => setEdit({ ...defaults })}><Plus className="h-4 w-4" /> Novo</button>}
      </div>
      <div className="divide-y divide-white/[0.05]">
        {rows.length === 0 && <p className="text-xs text-slate-500 py-2">Nada cadastrado ainda.</p>}
        {rows.map((r) => (
          <div key={r.id} data-testid={`${testId}-row-${r.id}`} className="flex items-center gap-3 py-2">
            <div className="flex-1 min-w-0">{render(r)}</div>
            {extra?.(r)}
            {!noEdit && <button data-testid={`${testId}-edit-${r.id}`} onClick={() => setEdit(r)} className="p-1.5 text-slate-400 hover:text-slate-100"><Pencil className="h-4 w-4" /></button>}
            <button data-testid={`${testId}-del-${r.id}`} onClick={() => del(r)} className="p-1.5 text-slate-400 hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      {edit && <FormDialog open title={edit.id ? `Editar: ${edit.name || ""}` : `Novo: ${title}`} fields={fields} initial={edit} steps={steps} testId={`${testId}-form`} preview={preview} confirmText={confirmText}
        onClose={() => setEdit(null)} onSubmit={async (v) => { const body = toBody(v); await (edit.id ? client.put(`${path}/${edit.id}`, body) : client.post(path, body)); toast.success("Salvo"); onChanged(); }} />}
    </Card>
  );
}
