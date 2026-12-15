import { useEffect, useRef, useState } from "react";
import { ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TagChips, ReminderMedia, RECEIPT_TAGS } from "@/components/gestao/ReminderExtras";
import { fieldCls } from "@/components/gestao/shared";

const SAMPLE = { nome: "Maria", valor: "R$ 35,00", pagamento: "14/12/2026", forma: "PIX", proximo: "14/01/2027", referente: "Mensalidade 3",
  plano: "Mensal", vencimento: "14/01/2027", vencimentopago: "14/12/2026", dia: "14", pix: "sua-chave-pix", empresa: "Sua empresa" };
const ALIAS = { proximovencimento: "proximo", datapagamento: "pagamento", datadopagamento: "pagamento", formadepagamento: "forma", valorpago: "valor", cliente: "nome" };
// same rule as the server: {NOME}, {Nome}, {próximo_vencimento} all work
const key = (raw) => { const k = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s_-]/g, ""); return ALIAS[k] || k; };
const fill = (t) => t.replace(/\{([^{}\n]{1,40})\}/g, (m, raw) => SAMPLE[key(raw)] ?? m);

// The payment receipt written in the chat after "dar baixa" (same style as the WhatsApp reminders).
export function ReceiptTemplateCard({ initial }) {
  const [cfg, setCfg] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const ta = useRef(null);
  useEffect(() => setCfg(initial), [initial]);
  const change = (patch) => { setCfg({ ...cfg, ...patch }); setDirty(true); };
  const save = async () => {
    if (!cfg.template.trim()) return toast.error("Escreva o texto do comprovante");
    setBusy(true);
    try { setCfg((await api.put("/gestao/settings/receipt", { template: cfg.template, media: cfg.media || null })).data); setDirty(false); toast.success("Comprovante salvo"); }
    catch { toast.error("Não foi possível salvar: confira se o texto não passou de 2000 letras"); } finally { setBusy(false); }
  };
  return (
    <div data-testid="greceipt-card" className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4">
      <p className="text-sm font-semibold flex items-center gap-2"><ReceiptText className="h-4 w-4 text-emerald-400" /> Comprovante de pagamento no WhatsApp</p>
      <p className="text-[11px] text-slate-400 mt-0.5">Vai escrito no chat quando você dá baixa (sem PDF). Dá para mudar o texto antes de enviar. Linhas sem informação, como o próximo vencimento de uma venda quitada, saem sozinhas. As etiquetas funcionam em maiúsculas ou minúsculas ({"{NOME}"} ou {"{nome}"}).</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <Textarea ref={ta} data-testid="greceipt-template" rows={10} value={cfg.template} onChange={(e) => change({ template: e.target.value })} className={fieldCls} />
          <TagChips id="receipt" tags={RECEIPT_TAGS} textareaRef={ta} value={cfg.template} onChange={(template) => change({ template })} />
          <ReminderMedia id="receipt-tpl" media={cfg.media} onChange={(media) => { setCfg((c) => ({ ...c, media })); setDirty(true); }} />
          <p className="text-[11px] text-slate-500 mt-1">Com foto ou vídeo, o texto do comprovante vai como legenda.</p>
        </div>
        <div data-testid="greceipt-preview" className="rounded-lg bg-[#0b141a] p-3">
          <p className="text-[11px] text-slate-400 mb-2">Prévia (exemplo)</p>
          <div className="ml-auto max-w-[95%] w-fit rounded-lg rounded-tr-none bg-[#005c4b] px-3 py-2 text-[13px] text-white whitespace-pre-wrap shadow">
            {cfg.media && (cfg.media.kind === "video"
              ? <video data-testid="greceipt-preview-media" src={`${process.env.REACT_APP_BACKEND_URL}/api/media/${cfg.media.file_id}`} controls className="mb-2 max-h-56 rounded-md" />
              : <img data-testid="greceipt-preview-media" src={`${process.env.REACT_APP_BACKEND_URL}/api/media/${cfg.media.file_id}`} alt="" className="mb-2 max-h-56 rounded-md object-contain" />)}
            {fill(cfg.template)}
          </div>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <Button data-testid="greceipt-save" size="sm" disabled={!dirty || busy} onClick={save} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Salvar comprovante</Button>
      </div>
    </div>
  );
}
