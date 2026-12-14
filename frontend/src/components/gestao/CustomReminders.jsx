import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Info, PencilLine, Trash2, Plus } from "lucide-react";
import { api } from "@/lib/api";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { TagChips, ReminderMedia } from "@/components/gestao/ReminderExtras";
import { Preview } from "@/components/gestao/ReminderSettings";
import { fieldCls } from "@/components/gestao/shared";

const when = (o) => (o === 0 ? "no dia do vencimento" : o < 0 ? `${-o} dia(s) antes do vencimento` : `${o} dia(s) depois do vencimento`);
const NEW = () => ({ id: Math.random().toString(36).slice(2, 10), name: "", offset: 1, time: "09:00", enabled: true, media: null,
  template: "Olá, {nome}! Sua mensalidade venceu ontem:\n{parcelas}\nTotal: *{valor}*\nPix: {pix}" });
const btn = "h-8 px-3 rounded-md border-2 text-xs font-semibold flex items-center gap-1.5 transition-colors";

function Editor({ item, onSave, onCancel }) {
  const [f, setF] = useState(item);
  const ta = useRef(null);
  const days = Math.abs(f.offset);
  const side = f.offset < 0 ? "before" : f.offset === 0 ? "day" : "after";
  const setSide = (s, d = days) => setF({ ...f, offset: s === "day" ? 0 : s === "before" ? -Math.max(1, d) : Math.max(1, d) });
  return (
    <div data-testid={`gcustom-editor-${f.id}`} className="mt-3 space-y-2 text-left">
      <input data-testid="gcustom-name" maxLength={60} placeholder="Nome do lembrete (ex.: Venceu ontem)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${fieldCls} h-9 w-full rounded-md px-2 text-sm`} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {[["before", "Antes"], ["day", "No dia"], ["after", "Depois"]].map(([s, l]) => (
          <button key={s} type="button" data-testid={`gcustom-side-${s}`} onClick={() => setSide(s)} className={`h-8 px-3 rounded-md border ${side === s ? "border-emerald-400/60 bg-emerald-500/10 text-emerald-200" : "border-white/[0.1] text-slate-400"}`}>{l}</button>
        ))}
        {side !== "day" && <><input data-testid="gcustom-days" type="number" min={1} max={365} value={days} onChange={(e) => setSide(side, Number(e.target.value) || 1)} className={`${fieldCls} h-8 w-16 rounded-md px-2`} /> dia(s)</>}
        <span className="text-slate-500">às</span>
        <input data-testid="gcustom-time" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} className={`${fieldCls} h-8 w-[100px] rounded-md px-2 [color-scheme:dark]`} />
      </div>
      <Textarea ref={ta} data-testid="gcustom-template" rows={4} value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })} className={fieldCls} />
      <TagChips id={`c_${f.id}`} textareaRef={ta} value={f.template} onChange={(template) => setF({ ...f, template })} />
      <ReminderMedia id={`c_${f.id}`} media={f.media} onChange={(media) => setF({ ...f, media })} />
      <div className="flex justify-end gap-2">
        <button type="button" data-testid="gcustom-cancel" onClick={onCancel} className="h-8 px-3 text-xs text-slate-400">Cancelar</button>
        <button type="button" data-testid="gcustom-save" disabled={!f.name.trim() || !f.template.trim()} onClick={() => onSave({ ...f, name: f.name.trim() })} className="h-8 px-4 rounded-md bg-emerald-500 text-emerald-950 text-xs font-semibold disabled:opacity-40">Salvar lembrete</button>
      </div>
    </div>
  );
}

// The store's own reminders (any number of days before/after the due date), each with Info, Editar and Apagar.
export function CustomReminders() {
  const [items, setItems] = useState(null);
  const [edit, setEdit] = useState(null);
  const [info, setInfo] = useState(null);
  const [preview, setPreview] = useState({});
  const loadPreview = () => api.get("/gestao/reminders/preview").then((r) => setPreview(r.data)).catch(() => {});
  useEffect(() => { api.get("/gestao/custom-reminders").then((r) => setItems(r.data.items)).catch(() => setItems([])); loadPreview(); }, []);
  if (!items) return null;
  const persist = async (next, msg) => {
    try { setItems((await api.put("/gestao/custom-reminders", { items: next })).data.items); toast.success(msg); setEdit(null); loadPreview(); }
    catch (e) { const d = e.response?.data?.detail; toast.error(typeof d === "string" ? d : "Não foi possível salvar o lembrete"); }
  };
  const save = (it) => persist(items.some((x) => x.id === it.id) ? items.map((x) => (x.id === it.id ? it : x)) : [...items, it], "Lembrete salvo");
  const remove = (it) => window.confirm(`Apagar o lembrete "${it.name}"?`) && persist(items.filter((x) => x.id !== it.id), "Lembrete apagado");
  return (
    <section data-testid="gcustom-reminders" className="mt-3 rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4">
      <div className="flex items-center gap-2">
        <p className="font-semibold text-sm flex-1">Meus lembretes</p>
        <button type="button" data-testid="gcustom-add" onClick={() => setEdit(NEW())} className="h-8 px-3 rounded-md bg-emerald-500 text-emerald-950 text-xs font-semibold flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Adicionar lembrete</button>
      </div>
      <p className="text-xs text-slate-400 mt-1">Crie quantos quiser: escolha quantos dias antes ou depois do vencimento, a hora, a mensagem e uma foto ou vídeo.</p>
      {edit && !items.some((x) => x.id === edit.id) && <Editor item={edit} onSave={save} onCancel={() => setEdit(null)} />}
      <div className="mt-3 space-y-3">
        {items.map((it) => (
          <div key={it.id} data-testid={`gcustom-${it.id}`} className="rounded-lg border border-white/[0.08] bg-black/20 p-4 text-center">
            <div className="flex items-center justify-center gap-3">
              <p className="text-lg font-bold">{it.name}</p>
              <Switch data-testid={`gcustom-toggle-${it.id}`} checked={it.enabled} onCheckedChange={(enabled) => persist(items.map((x) => (x.id === it.id ? { ...x, enabled } : x)), enabled ? "Lembrete ligado" : "Lembrete desligado")} />
            </div>
            <div className="mt-3 flex justify-center gap-2 flex-wrap">
              <button type="button" data-testid={`gcustom-info-${it.id}`} onClick={() => setInfo(info === it.id ? null : it.id)} className={`${btn} border-sky-400 text-sky-300 hover:bg-sky-400/10`}><Info className="h-4 w-4" /> Info</button>
              <button type="button" data-testid={`gcustom-edit-${it.id}`} onClick={() => setEdit(edit?.id === it.id ? null : it)} className={`${btn} border-yellow-400 text-yellow-300 hover:bg-yellow-400/10`}><PencilLine className="h-4 w-4" /> Editar</button>
              <button type="button" data-testid={`gcustom-delete-${it.id}`} onClick={() => remove(it)} className={`${btn} border-rose-400 text-rose-300 hover:bg-rose-400/10`}><Trash2 className="h-4 w-4" /> Apagar</button>
            </div>
            {info === it.id && (
              <div data-testid={`gcustom-info-box-${it.id}`} className="mt-3 text-left text-xs text-slate-300">
                <p>Envia {when(it.offset)}, às {it.time}. {it.enabled ? "Ligado." : "Desligado."}</p>
                <Preview p={preview[`c_${it.id}`]} id={`c_${it.id}`} media={it.media} />
              </div>
            )}
            {edit?.id === it.id && <Editor item={edit} onSave={save} onCancel={() => setEdit(null)} />}
          </div>
        ))}
        {items.length === 0 && !edit && <p data-testid="gcustom-empty" className="text-xs text-slate-500">Nenhum lembrete criado ainda.</p>}
      </div>
    </section>
  );
}
