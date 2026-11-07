import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileUp, Smartphone, Loader2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

export function ImportContactsDialog({ open, onOpenChange, onDone, onWhatsAppStarted }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);

  const startWhatsApp = async () => {
    setBusy("wa");
    try {
      await api.post("/contacts/import-whatsapp");
      toast.success("Importação do WhatsApp iniciada. Você pode continuar usando o sistema.");
      onWhatsAppStarted?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Não foi possível iniciar a importação");
    } finally { setBusy(null); }
  };

  const run = async (kind, request) => {
    setBusy(kind); setResult(null);
    try {
      const r = await request();
      setResult(r.data);
      toast.success(`${r.data.created} contatos novos importados`);
      onDone?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Falha na importação");
    } finally { setBusy(null); }
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    run("file", () => api.post("/contacts/import", form));
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setResult(null); }}>
      <DialogContent data-testid="import-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-lg">
        <DialogHeader><DialogTitle>Importar agenda</DialogTitle></DialogHeader>
        <p className="text-xs text-slate-400 -mt-2">Contatos que já estão cadastrados não são alterados. Até 10.000 números por vez.</p>
        <input ref={fileRef} type="file" accept=".vcf,.csv,text/vcard,text/csv" className="hidden" data-testid="import-file-input" onChange={onFile} />
        <div className="grid gap-3 mt-2">
          <Option testId="import-file-btn" icon={FileUp} busy={busy === "file"} disabled={!!busy} onClick={() => fileRef.current?.click()}
            title="Arquivo exportado do celular" desc="Arquivo .vcf (Android/iPhone) ou .csv (Google Contatos)" />
          <Option testId="import-whatsapp-btn" icon={Smartphone} busy={busy === "wa"} disabled={!!busy}
            onClick={startWhatsApp}
            title="Puxar do WhatsApp conectado" desc="Contatos salvos no celular do número da empresa" />
        </div>
        {result && (
          <div data-testid="import-result" className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Importação concluída</p>
            <p className="mt-1 text-slate-300">{result.created} novos · {result.existing} já cadastrados{result.invalid ? ` · ${result.invalid} números inválidos` : ""}</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const Option = ({ icon: Icon, title, desc, busy, testId, ...props }) => (
  <Button data-testid={testId} variant="outline" {...props}
    className="h-auto justify-start gap-3 p-4 bg-[#0A0D14]/60 border-white/[0.08] hover:bg-emerald-500/5 hover:border-emerald-500/40 text-left">
    {busy ? <Loader2 className="h-5 w-5 animate-spin text-emerald-400" /> : <Icon className="h-5 w-5 text-emerald-400" />}
    <span><span className="block text-sm font-semibold text-slate-100">{title}</span><span className="block text-xs text-slate-400 font-normal whitespace-normal">{desc}</span></span>
  </Button>
);
