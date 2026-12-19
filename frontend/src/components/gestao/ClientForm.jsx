import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { F, PlanTab, InfoTab } from "@/components/gestao/ClientPlanFields";
import { WaCheck } from "@/components/gestao/WaCheck";
import { fieldCls, toCents, centsInput, todayISO } from "@/components/gestao/shared";

const EMPTY = { name: "", phone: "", phone2: "", document: "", email: "", birth_date: "", notes: "",
  address: { street: "", number: "", district: "", city: "", state: "", zip: "" } };
const EMPTY_PLAN = { server: "", plan: "", value: "", payment_method: "", due_date: "", screens: "", total_cost: "", credits: "", pix: "", billing: true };
const EMPTY_INFO = { source: "", referred_by: "", device: "", app: "", app_due: "", mac: "", device_key: "", m3u: "", signup_date: "", no_messages: false, no_messages_until: "", client_type: null, has_cell_point: null };

const planIn = (p = {}) => ({ ...EMPTY_PLAN, ...p, value: p.value_cents == null ? "" : centsInput(p.value_cents), due_date: p.due_date || "",
  total_cost: p.total_cost_cents == null ? "" : centsInput(p.total_cost_cents), screens: p.screens ?? "", period_days: p.period_days ?? "", billing: p.billing ?? !p.value_cents });
const planOut = ({ value, total_cost, ...p }) => ({ ...p, value_cents: value === "" ? null : toCents(value), total_cost_cents: total_cost === "" ? null : toCents(total_cost),
  screens: p.screens === "" ? null : Number(p.screens) || null, due_date: p.due_date || null,
  period_days: p.period_days === "" || p.period_days == null ? null : Number(p.period_days) || null });

export function ClientForm({ open, onOpenChange, client, onSaved, prefill }) {
  const [f, setF] = useState(EMPTY);
  const [plan, setPlan] = useState(EMPTY_PLAN);
  const [info, setInfo] = useState(EMPTY_INFO);
  const [lists, setLists] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setF(client ? { ...EMPTY, ...client, phone2: client.phone2 || "", birth_date: client.birth_date || "", address: { ...EMPTY.address, ...client.address } } : { ...EMPTY, ...prefill });
    setPlan(planIn(client?.plan));
    setInfo({ ...EMPTY_INFO, ...client?.info, app_due: client?.info?.app_due || "", signup_date: client ? client.info?.signup_date || "" : todayISO(), no_messages_until: client?.info?.no_messages_until || "", no_messages_until_time: client?.info?.no_messages_until_time || "" });
    Promise.all([api.get("/gestao/lists"), api.get("/gestao/payment-methods")])
      .then(([l, pm]) => setLists({ ...l.data, payment_methods: pm.data })).catch(() => {});
  }, [open, client]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setA = (k) => (e) => setF({ ...f, address: { ...f.address, [k]: k === "state" ? e.target.value.toUpperCase().slice(0, 2) : e.target.value } });
  const save = async () => {
    if (!f.name.trim()) return toast.error("Informe o nome do cliente");
    const p = planOut(plan);
    if (p.billing && !p.value_cents && !p.due_date) p.billing = false;
    if (p.billing && (!p.value_cents || !p.due_date)) return toast.error("Para gerar cobrança, informe o valor e o vencimento na aba Pagamento");
    setBusy(true);
    const { id, sales, owed_cents, created_at, updated_at, plan_charge, history, paid_recent, ...rest } = f;
    const body = { ...rest, birth_date: rest.birth_date || null, plan: p, info: { ...info, app_due: info.app_due || null, signup_date: info.signup_date || null, no_messages_until: info.no_messages_until || null,
      no_messages_until_time: (info.no_messages_until && info.no_messages_until_time) || null } };
    try {
      const r = client ? await api.put(`/gestao/clients/${client.id}`, body, { params: { loaded_due: client.plan?.due_date || "" } }) : await api.post("/gestao/clients", body);
      toast.success(client ? "Cliente atualizado" : "Cliente cadastrado");
      onSaved(r.data); onOpenChange(false);
    } catch (e) { toast.error(e.response?.data?.detail?.[0]?.msg || e.response?.data?.detail || "Não foi possível salvar"); }
    finally { setBusy(false); }
  };
  const tab = (v, l) => <TabsTrigger value={v} data-testid={`gclient-tab-form-${v}`} className="data-[state=active]:bg-emerald-500 data-[state=active]:text-emerald-950">{l}</TabsTrigger>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="gclient-form" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{client ? "Editar cliente" : "Novo cliente"}</DialogTitle></DialogHeader>
        <Tabs defaultValue="dados">
          <TabsList className="bg-white/[0.04] mb-3">{tab("dados", "Dados")}{tab("pagamento", "Pagamento")}{tab("info", "Info")}</TabsList>
          <TabsContent value="dados">
            <div className="grid grid-cols-6 gap-3">
              <F label="Nome *" className="col-span-6"><Input data-testid="gclient-name" value={f.name} onChange={set("name")} className={fieldCls} /></F>
              <F label="Telefone / WhatsApp" className="col-span-6 sm:col-span-3"><Input data-testid="gclient-phone" value={f.phone} onChange={set("phone")} className={fieldCls} /><WaCheck id="phone" phone={f.phone} /></F>
              <F label="Telefone secundário" className="col-span-6 sm:col-span-3"><Input data-testid="gclient-phone2" value={f.phone2} onChange={set("phone2")} className={fieldCls} /><WaCheck id="phone2" phone={f.phone2} /></F>
              <F label="CPF / CNPJ" className="col-span-6 sm:col-span-3"><Input data-testid="gclient-document" value={f.document} onChange={set("document")} className={fieldCls} /></F>
              <F label="Nascimento" className="col-span-6 sm:col-span-3"><Input data-testid="gclient-birth" type="date" value={f.birth_date} onChange={set("birth_date")} className={fieldCls} /></F>
              <F label="E-mail" className="col-span-6"><Input data-testid="gclient-email" type="email" value={f.email} onChange={set("email")} className={fieldCls} /></F>
              <F label="Rua" className="col-span-6 sm:col-span-4"><Input data-testid="gclient-street" value={f.address.street} onChange={setA("street")} className={fieldCls} /></F>
              <F label="Número" className="col-span-2"><Input data-testid="gclient-number" value={f.address.number} onChange={setA("number")} className={fieldCls} /></F>
              <F label="Bairro" className="col-span-4 sm:col-span-2"><Input data-testid="gclient-district" value={f.address.district} onChange={setA("district")} className={fieldCls} /></F>
              <F label="Cidade" className="col-span-4 sm:col-span-2"><Input data-testid="gclient-city" value={f.address.city} onChange={setA("city")} className={fieldCls} /></F>
              <F label="UF" className="col-span-2 sm:col-span-1"><Input data-testid="gclient-state" value={f.address.state} onChange={setA("state")} className={fieldCls} /></F>
              <F label="CEP" className="col-span-6 sm:col-span-1"><Input data-testid="gclient-zip" value={f.address.zip} onChange={setA("zip")} className={fieldCls} /></F>
              <F label="Observações" className="col-span-6"><Textarea data-testid="gclient-notes" rows={3} value={f.notes} onChange={set("notes")} className={fieldCls} /></F>
            </div>
          </TabsContent>
          <TabsContent value="pagamento"><PlanTab plan={plan} setPlan={setPlan} lists={lists} setLists={setLists} /></TabsContent>
          <TabsContent value="info"><InfoTab info={info} setInfo={setInfo} lists={lists} setLists={setLists} /></TabsContent>
        </Tabs>
        <DialogFooter>
          <Button data-testid="gclient-save" disabled={busy} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
