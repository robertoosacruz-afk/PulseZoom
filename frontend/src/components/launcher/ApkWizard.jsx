import { useRef, useState } from "react";
import { toast } from "sonner";
import { CloudUpload, CheckCircle2, Hourglass, Loader2, AlertTriangle, Lightbulb, Link2, FileUp } from "lucide-react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLb, lbImg, errMsg, btnMain, inputCls, FilePick } from "@/components/launcher/shared";

const STAGES = ["Fazendo upload do arquivo", "Validando arquivo APK", "Analisando estrutura e extraindo dados", "Processando ícone do aplicativo"];
const mb = (b) => `${(b / 1048576).toFixed(2)} MB`;

function Stepper({ step }) {
  return (
    <div data-testid="lb-wiz-stepper" className="flex items-center gap-2 mb-4">
      {["Arquivo APK", "Dados", "Conclusão"].map((t, i) => (
        <div key={t} className="flex items-center gap-2 flex-1">
          <span className={`h-7 w-7 shrink-0 rounded-full grid place-items-center text-xs font-bold ${i <= step ? "bg-sky-500 text-white" : "bg-white/10 text-slate-400"}`}>{i + 1}</span>
          <span className={`text-xs ${i === step ? "text-sky-200 font-semibold" : "text-slate-500"}`}>{t}</span>
          {i < 2 && <span className="flex-1 h-px bg-white/10" />}
        </div>))}
    </div>
  );
}

// Step 1: pick the APK (or paste a link), send it and let the server read name, version and icon.
function FileStep({ onDone }) {
  const { client } = useLb();
  const [mode, setMode] = useState("file");
  const [link, setLink] = useState("");
  const [file, setFile] = useState(null);
  const [prog, setProg] = useState(null);
  const [stage, setStage] = useState(-1);
  const [ok, setOk] = useState(false);
  const inp = useRef(null);
  const fromLink = async () => {
    if (!/^https?:\/\//i.test(link.trim())) return toast.error("Cole o link do APK (começando com https://)");
    setStage(0); setProg({ pct: 10, part: 0, total: 0 });
    const timer = setInterval(() => { setStage((s) => Math.min(3, s + 1)); setProg((p) => ({ ...p, pct: Math.min(86, p.pct + 19) })); }, 4000);
    try {
      const r = (await client.post("/apk-link", { url: link.trim() }, { timeout: 660000 })).data;
      clearInterval(timer);
      setStage(4); setProg({ pct: 100, part: 0, total: 0 }); setOk(true);
      setTimeout(() => onDone(r), 900);
    } catch (e) {
      clearInterval(timer); setStage(-1); setProg(null);
      toast.error(errMsg(e, "Não foi possível baixar o APK"));
    }
  };
  const go = async () => {
    if (mode === "link") return fromLink();
    if (!file) return toast.error("Escolha o arquivo APK");
    if (!/\.apk$/i.test(file.name)) return toast.error("O arquivo precisa ser .apk");
    setStage(0); setProg({ pct: 0, part: 0, total: 1 });
    let timer;
    try {
      const { data } = await client.post("/apk-upload", { filename: file.name, size: file.size });
      const total = Math.max(1, Math.ceil(file.size / data.chunk_size));
      for (let i = 0; i < total; i++) {
        await api.put(`/uploads/${data.upload_id}/chunks/${i}`, file.slice(i * data.chunk_size, (i + 1) * data.chunk_size), { headers: { "Content-Type": "application/octet-stream" } });
        setProg({ pct: Math.round(((i + 1) / total) * 86), part: i + 1, total });
      }
      setStage(1);
      timer = setInterval(() => setStage((s) => Math.min(3, s + 1)), 2500);
      const form = new FormData(); form.append("upload_id", data.upload_id);
      const r = (await client.post("/apk", form, { timeout: 660000 })).data;
      clearInterval(timer);
      setStage(4); setProg((p) => ({ ...p, pct: 100 })); setOk(true);
      setTimeout(() => onDone(r), 900);
    } catch (e) {
      clearInterval(timer);
      setStage(-1); setProg(null);
      toast.error(errMsg(e, "Não foi possível enviar o APK"));
    }
  };
  const busy = stage >= 0 && !ok;
  return (
    <div className="space-y-4">
      <div data-testid="lb-wiz-attention" className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-xs text-amber-100">
        <p className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle className="h-4 w-4" /> ATENÇÃO</p>
        Ao adicionar um novo arquivo, por favor aguarde até 10 minutos nesta página, para que nosso sistema extraia todos os dados deste aplicativo, como nome, ícone, versão, dentre outras informações.
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[["file", "Enviar arquivo", FileUp], ["link", "Colar link", Link2]].map(([k, t, I]) => (
          <button key={k} type="button" data-testid={`lb-wiz-mode-${k}`} disabled={busy} onClick={() => setMode(k)}
            className={`rounded-lg py-2 text-sm inline-flex items-center justify-center gap-2 transition-colors ${mode === k ? "bg-sky-500 text-white" : "bg-white/5 text-slate-300 hover:bg-white/10"}`}><I className="h-4 w-4" />{t}</button>))}
      </div>
      {mode === "link" ? (
        <label className="block text-xs text-slate-400">Link do APK (link direto, Google Drive ou Dropbox)
          <input data-testid="lb-wiz-link" value={link} disabled={busy} onChange={(e) => setLink(e.target.value)} placeholder="https://..." className={`${inputCls} mt-1`} /></label>
      ) : <>
      <button type="button" data-testid="lb-wiz-pick" disabled={busy} onClick={() => inp.current?.click()}
        className="w-full rounded-xl border-2 border-dashed border-sky-400/40 bg-sky-400/[0.04] py-8 flex flex-col items-center gap-2 text-sky-200 hover:bg-sky-400/[0.08] transition-colors disabled:opacity-60">
        {file ? <CheckCircle2 className="h-10 w-10 text-emerald-400" /> : <CloudUpload className="h-10 w-10" />}
        <span data-testid="lb-wiz-file-name" className="text-sm">{file ? file.name : "Clique para escolher o apk"}</span>
      </button>
      <input ref={inp} type="file" hidden accept=".apk,application/vnd.android.package-archive" data-testid="lb-wiz-file-input"
        onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = ""; }} /></>}
      {prog && (
        <div data-testid="lb-wiz-progress" className="rounded-lg border border-white/10 bg-white/[0.03] p-3 space-y-2">
          <p className={`text-sm font-semibold ${ok ? "text-emerald-300" : "text-sky-200"}`}>{ok ? "Upload concluído com sucesso!" : "Upload inteligente em progresso..."}</p>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-sky-500 transition-[width] duration-500" style={{ width: `${prog.pct}%` }} /></div>
          <p data-testid="lb-wiz-pct" className="text-xs text-slate-400">{prog.pct}% {stage === 0 && prog.total > 0 && `(${prog.part}/${prog.total} partes)`}</p>
          <ul className="space-y-1">
            {STAGES.map((t, i) => (
              <li key={t} data-testid={`lb-wiz-stage-${i}`} className={`flex items-center gap-2 text-xs ${stage > i ? "text-emerald-300" : stage === i ? "text-slate-100" : "text-slate-500"}`}>
                {stage > i ? <CheckCircle2 className="h-4 w-4" /> : stage === i ? <Hourglass className="h-4 w-4 animate-pulse" /> : <span className="h-4 w-4" />}{i === 0 && mode === "link" ? "Baixando o arquivo do link" : t}</li>))}
          </ul>
          {mode === "file" ? <p className="text-[11px] text-slate-400">Arquivo: {file?.name} · Tamanho: {file && mb(file.size)}</p>
            : <p className="text-[11px] text-slate-400 truncate">Link: {link}</p>}
        </div>)}
      <div className="flex justify-end">
        <button data-testid="lb-wiz-upload" className={btnMain} disabled={busy || ok} onClick={go}>
          {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Processando...</> : "Prosseguir >>>"}</button>
      </div>
    </div>
  );
}

function DataStep({ v, set, onNext }) {
  const { company } = useLb();
  return (
    <div className="space-y-4">
      <div data-testid="lb-wiz-tip" className="rounded-lg border border-violet-400/40 bg-violet-400/10 p-3 text-xs text-violet-100">
        <p className="font-bold flex items-center gap-1.5 mb-1"><Lightbulb className="h-4 w-4" /> DICA</p>
        Nosso sistema extraiu os dados do arquivo do aplicativo adicionado por você. Se quiser, você pode mudar o nome que aparece na launcher e o ícone do aplicativo.
      </div>
      <label className="block text-xs text-slate-400">Nome do aplicativo
        <input data-testid="lb-wiz-name" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} className={`${inputCls} mt-1`} /></label>
      <label className="block text-xs text-slate-400">Versão
        <input data-testid="lb-wiz-version" value={v.version} onChange={(e) => set({ ...v, version: e.target.value })} className={`${inputCls} mt-1`} /></label>
      <div className="flex items-center gap-3">
        <span className="text-xs text-slate-400">Ícone do app:</span>
        {v.extracted_icon ? <img data-testid="lb-wiz-icon" src={lbImg(company, v.extracted_icon)} alt="" className="h-14 w-14 rounded-lg object-contain bg-white/5" />
          : <span className="text-xs text-slate-500">nenhum ícone no APK</span>}
      </div>
      {v.extracted_icon && <p className="text-[11px] text-slate-500">OBS: ícone extraído do arquivo do aplicativo</p>}
      <label className="block text-xs text-slate-400">Deseja usar este ícone?
        <select data-testid="lb-wiz-use-icon" value={v.use_icon ? "yes" : "no"} onChange={(e) => set({ ...v, use_icon: e.target.value === "yes" })} className={`${inputCls} mt-1`}>
          <option value="yes" disabled={!v.extracted_icon}>SIM</option><option value="no">NÃO, quero enviar outro</option></select></label>
      {!v.use_icon && <FilePick testId="lb-wiz-custom-icon" value={v.custom_icon} onChange={(id) => set({ ...v, custom_icon: id })} label="Ícone do aplicativo" />}
      <div className="flex justify-end">
        <button data-testid="lb-wiz-data-next" className={btnMain} onClick={() => (!v.name.trim() ? toast.error("Informe o nome do aplicativo") : onNext())}>Prosseguir {">>>"}</button>
      </div>
    </div>
  );
}

function ConfirmStep({ v, onBack, onSave, saving }) {
  const { company } = useLb();
  const icon = v.use_icon ? v.extracted_icon : v.custom_icon;
  return (
    <div className="space-y-4">
      <p className="font-semibold">Verifique se as informações estão corretas!</p>
      <div data-testid="lb-wiz-summary" className="rounded-lg border border-white/10 bg-white/[0.03] p-3 space-y-1 text-sm">
        <p>Nome do aplicativo: <b>{v.name}</b></p>
        {v.old_version !== undefined && <p>Versão anterior: <b>{v.old_version || "—"}</b></p>}
        <p>Versão: <b>{v.version || "—"}</b>{v.version_code ? <span className="text-slate-500"> (código {v.version_code})</span> : null}</p>
        <p>Pacote: <b>{v.package || "—"}</b></p>
        <div className="flex items-center gap-2">Ícone do aplicativo: {icon ? <img src={lbImg(company, icon)} alt="" className="h-10 w-10 rounded object-contain bg-white/5" /> : "—"}</div>
      </div>
      <p className="text-xs text-rose-300 font-semibold">ATENÇÃO! Tenha certeza de que as informações estão corretas!</p>
      <p className="text-sm">Os dados acima estão corretos?</p>
      <div className="flex gap-3">
        <button data-testid="lb-wiz-yes" disabled={saving} onClick={onSave} className="flex-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold py-2.5 transition-colors inline-flex items-center justify-center gap-2">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} SIM</button>
        <button data-testid="lb-wiz-no" disabled={saving} onClick={onBack} className="flex-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold py-2.5 transition-colors">NÃO</button>
      </div>
    </div>
  );
}

// item = existing app: the new APK replaces the old one (same steps, saved over the app).
export function ApkWizard({ onClose, onSaved, item }) {
  const { client } = useLb();
  const [step, setStep] = useState(0);
  const [v, setV] = useState(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const body = { name: v.name.trim(), package: v.package, version: v.version, version_code: v.version_code, apk_file_id: v.apk_file_id, file_id: (v.use_icon ? v.extracted_icon : v.custom_icon) || null };
      if (item) {
        const { apk, layouts, id, owner, created_at, apk_updated_at, ...old } = item;
        await client.put(`/items/${item.id}`, { ...old, ...body, source: "apk" });
        toast.success(`${v.name} atualizado para a versão ${v.version || "nova"}`);
      } else {
        await client.post("/items", { kind: "app", active: true, item_ids: [], link: "", source: "apk", uninstall_old: false, order: 0, ...body });
        toast.success(`${v.name} adicionado`);
      }
      onSaved(); onClose();
    } catch (e) { toast.error(errMsg(e)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent data-testid="lb-apk-wizard" className="max-w-lg bg-[#0b1020] border-white/10 text-slate-100">
        <DialogHeader><DialogTitle>{item ? `Trocar APK: ${item.name}` : "Adicionar aplicativo"}</DialogTitle></DialogHeader>
        {item && step === 0 && <p data-testid="lb-wiz-current" className="text-xs text-slate-400 -mt-2">Versão atual: <b>{item.version || "—"}</b> · pacote {item.package || "—"}. O app continua nos mesmos layouts e as TVs recebem a atualização.</p>}
        <Stepper step={step} />
        {step === 0 && <FileStep onDone={(r) => {
          if (!r.package) toast.warning("Não consegui ler todos os dados do APK: confira o nome e a versão.");
          if (item?.package && r.package && r.package !== item.package) toast.warning(`Este APK é de outro app (${r.package}). Confira antes de salvar.`);
          setV({ apk_file_id: r.apk_file_id, name: item?.name || r.name || "", package: r.package || item?.package || "", version: r.version || "", version_code: r.version_code || 0,
            extracted_icon: r.icon_file_id || item?.file_id || null, use_icon: !!(r.icon_file_id || item?.file_id), custom_icon: null, ...(item ? { old_version: item.version || "" } : {}) });
          setStep(1);
        }} />}
        {step === 1 && v && <DataStep v={v} set={setV} onNext={() => setStep(2)} />}
        {step === 2 && v && <ConfirmStep v={v} saving={saving} onBack={() => setStep(1)} onSave={save} />}
      </DialogContent>
    </Dialog>
  );
}
