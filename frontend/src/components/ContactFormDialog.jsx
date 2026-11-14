import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

const EMPTY = { name: "", phone: "", device: "", app: "", mac: "", key: "", client_type: null, points: null, has_cell_point: null, notes: "" };
export const CLIENT_TYPES = ["P2P", "IPTV", "IPTV + P2P"];
export const typeTone = (t) => (t === "IPTV" ? "cyan" : t === "P2P" ? "fuchsia" : "amber");
const FIELDS = [["device", "Dispositivo", "ex: TV Box, Smart TV Samsung"], ["app", "Aplicativo", "ex: XCIPTV"], ["mac", "MAC", "00:1A:2B:3C:4D:5E"], ["key", "Key", "Chave do aplicativo"]];

const Choice = ({ label, value, options, onChange, testId }) => (
  <div>
    <Label className="text-xs text-slate-400">{label}</Label>
    <RadioGroup value={value === null ? "" : String(value)} onValueChange={onChange} className="flex flex-wrap gap-2 mt-1.5">
      {options.map(([v, text]) => (
        <Label key={v} htmlFor={`${testId}-${v.replace(/\W+/g, "-")}`} className={`flex items-center gap-2 rounded-lg border px-3 py-2 cursor-pointer text-sm ${String(value) === v ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-white/[0.08] text-slate-300"}`}>
          <RadioGroupItem id={`${testId}-${v.replace(/\W+/g, "-")}`} value={v} data-testid={`${testId}-${v.replace(/\W+/g, "-")}`} /> {text}
        </Label>
      ))}
    </RadioGroup>
  </div>
);

export function ContactFormDialog({ open, onOpenChange, contact, defaults, onSaved, conversationId }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) setForm({ ...EMPTY, ...defaults, ...contact }); }, [open]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async () => {
    if (!form.name.trim() || !form.phone.trim()) return toast.error("Nome e telefone são obrigatórios");
    setSaving(true);
    const body = { ...form };
    ["id", "phone_key", "source", "created_at", "updated_at"].forEach((k) => delete body[k]);
    const params = conversationId ? { conversation_id: conversationId } : undefined;
    const done = (r) => { toast.success("Cadastro salvo"); onSaved?.(r.data); onOpenChange(false); };
    try {
      done(contact?.id ? await api.put(`/contacts/${contact.id}`, body, { params }) : await api.post("/contacts", body, { params }));
    } catch (e) {
      const d = e.response?.data?.detail;
      if (e.response?.status === 409 && d?.contact_id && !contact?.id) return updateExisting(d, body, params, done);
      toast.error(typeof d === "string" ? d : d?.message || "Verifique os campos");
    } finally { setSaving(false); }
  };

  // Number already registered (e.g. saved with the phone as the name): update that record instead.
  const updateExisting = async (d, body, params, done) => {
    if (!window.confirm(`Esse telefone já está cadastrado como "${d.name}". Atualizar esse cadastro com os dados informados?`)) return;
    try {
      const { data: cur } = await api.get("/contacts/by-phone", { params: { phone: body.phone } });
      const merged = { ...body };
      Object.keys(merged).forEach((k) => { if ((merged[k] === "" || merged[k] === null) && cur?.[k] != null) merged[k] = cur[k]; });
      ["id", "phone_key", "source", "created_at", "updated_at"].forEach((k) => delete merged[k]);
      done(await api.put(`/contacts/${d.contact_id}`, merged, { params }));
    } catch (e) {
      const m = e.response?.data?.detail;
      toast.error(typeof m === "string" ? m : "Não foi possível atualizar o cadastro");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="contact-form-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{contact?.id ? "Editar cliente" : "Novo cliente"}</DialogTitle></DialogHeader>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><Label className="text-xs text-slate-400">Nome</Label>
            <Input data-testid="contact-name" value={form.name} onChange={set("name")} className="mt-1 bg-[#1A2130] border-white/[0.08]" /></div>
          <div><Label className="text-xs text-slate-400">Telefone (WhatsApp)</Label>
            <Input data-testid="contact-phone" value={form.phone} onChange={set("phone")} placeholder="+55 11 91234-5678" className="mt-1 bg-[#1A2130] border-white/[0.08]" /></div>
          {FIELDS.map(([k, label, ph]) => (
            <div key={k}><Label className="text-xs text-slate-400">{label}</Label>
              <Input data-testid={`contact-${k}`} value={form[k] || ""} onChange={set(k)} placeholder={ph}
                className={`mt-1 bg-[#1A2130] border-white/[0.08] ${k === "mac" || k === "key" ? "font-mono" : ""}`} /></div>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 gap-4 mt-2">
          <div className="sm:col-span-2">
            <Choice label="Tipo de cliente" testId="contact-type" value={form.client_type}
              options={CLIENT_TYPES.map((t) => [t, t])} onChange={(v) => setForm({ ...form, client_type: v })} />
          </div>
          <div>
            <Label className="text-xs text-slate-400">Quantos pontos o cliente possui?</Label>
            <Input data-testid="contact-points" type="number" inputMode="numeric" min={0} max={999} value={form.points ?? ""}
              onChange={(e) => setForm({ ...form, points: e.target.value === "" ? null : Math.max(0, Math.min(999, parseInt(e.target.value, 10) || 0)) })}
              placeholder="ex: 2" className="mt-1 bg-[#1A2130] border-white/[0.08]" />
          </div>
          <Choice label="Possui ponto celular?" testId="contact-cell" value={form.has_cell_point}
            options={[["true", "Sim"], ["false", "Não"]]} onChange={(v) => setForm({ ...form, has_cell_point: v === "true" })} />
        </div>
        <div className="mt-2">
          <Label className="text-xs text-slate-400">Observação</Label>
          <Textarea data-testid="contact-notes" value={form.notes || ""} onChange={set("notes")} rows={8} maxLength={10000}
            placeholder="Anotações sobre o cliente, histórico, combinados…"
            className="mt-1 min-h-[180px] resize-y bg-[#1A2130] border-white/[0.08] text-sm leading-relaxed" />
          <p className="text-[10px] text-slate-500 text-right mt-1">{(form.notes || "").length}/10000</p>
        </div>
        <DialogFooter>
          <Button data-testid="contact-save-btn" onClick={save} disabled={saving} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Salvar cadastro
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
