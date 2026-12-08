import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Upload, Loader2, Undo2, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { GPage, Confirm } from "@/components/gestao/shared";
import { KINDS, guessKind, guessMapping } from "@/components/gestao/importConfig";
import { MappingStep } from "@/components/gestao/ImportMapping";

const BATCH = 500;
const time = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

function KindPicker({ value, onChange }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {Object.entries(KINDS).map(([k, v], i) => (
        <button key={k} type="button" data-testid={`gimport-kind-${k}`} onClick={() => onChange(k)}
          className={`text-left rounded-xl border p-4 transition-colors ${value === k ? "border-emerald-500 bg-emerald-500/10" : "border-white/[0.07] bg-[#111622]/90 hover:border-white/[0.16]"}`}>
          <p className="text-[10px] text-slate-500 font-mono">{i + 1}</p>
          <p className="font-semibold text-sm">{v.label}</p>
          <p className="text-[11px] text-slate-400 mt-1">{v.hint}</p>
        </button>
      ))}
    </div>
  );
}

function History({ items, onUndo }) {
  if (!items.length) return null;
  return (
    <div className="mt-10">
      <p className="text-sm font-semibold mb-2">Importações feitas</p>
      <div className="rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {items.map((h) => (
          <div key={h.id} data-testid={`gimport-history-${h.id}`} className="px-4 py-3 flex items-center gap-3 text-sm">
            <div className="flex-1 min-w-0">
              <p className="truncate">{KINDS[h.kind]?.label} · {h.filename || "planilha"}</p>
              <p className="text-[11px] text-slate-500">{time(h.created_at)} · {h.created} novos · {h.updated} atualizados{h.clients_created ? ` · ${h.clients_created} clientes criados` : ""} · {h.error_count} ignorados · {h.by_name}</p>
            </div>
            {h.status === "undone" ? <span className="text-[11px] text-slate-500">Desfeita</span>
              : <Button data-testid={`gimport-undo-${h.id}`} size="sm" variant="ghost" onClick={() => onUndo(h)} className="h-8 text-slate-400 hover:text-rose-300"><Undo2 className="h-3.5 w-3.5 mr-1" /> Desfazer</Button>}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function GImport() {
  const fileRef = useRef(null);
  const [kind, setKind] = useState("clients");
  const [file, setFile] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mapping, setMapping] = useState({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [undo, setUndo] = useState(null);
  const sheet = sheets[sheetIdx];
  const loadHistory = () => api.get("/gestao/import").then((r) => setHistory(r.data)).catch(() => {});
  useEffect(() => { loadHistory(); }, []);
  useEffect(() => { if (sheet) setMapping(guessMapping(kind, sheet.headers)); }, [kind, sheet]);

  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true); setResult(null);
    const form = new FormData(); form.append("file", f);
    try {
      const r = await api.post("/gestao/import/parse", form);
      setFile(f.name); setSheets(r.data.sheets); setSheetIdx(0);
      const k = guessKind(r.data.sheets[0].name); if (k) setKind(k);
    } catch (err) { toast.error(err.response?.data?.detail || "Não consegui ler a planilha"); }
    finally { setBusy(false); }
  };

  const run = async () => {
    const missing = KINDS[kind].fields.filter((f) => f.required && mapping[f.key] === undefined);
    if (missing.length) return toast.error(`Escolha a coluna de: ${missing.map((f) => f.label).join(", ")}`);
    const rows = sheet.rows.map((r, i) => ({ _line: String(i + 2), ...Object.fromEntries(Object.entries(mapping).map(([k, idx]) => [k, r[idx] ?? ""])) }));
    setBusy(true); setProgress(0);
    const total = { created: 0, updated: 0, clients_created: 0, errors: [] };
    let batchId = null;
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const r = (await api.post(`/gestao/import/${kind}`, { batch_id: batchId, filename: `${file} · ${sheet.name}`, rows: rows.slice(i, i + BATCH), final: i + BATCH >= rows.length })).data;
        batchId = r.batch_id;
        total.created += r.created; total.updated += r.updated; total.clients_created += r.clients_created; total.errors.push(...r.errors);
        setProgress(Math.round(((i + BATCH) / rows.length) * 100));
      }
      setResult(total); setSheets([]); setFile(null);
      toast.success(`Importação concluída: ${total.created} novos, ${total.updated} atualizados`);
    } catch { toast.error("A importação parou no meio. O que já entrou aparece no histórico e pode ser desfeito."); setResult(total); }
    finally { setBusy(false); setProgress(null); loadHistory(); }
  };

  const doUndo = async () => {
    try { const r = await api.post(`/gestao/import/${undo.id}/undo`); toast(`Importação desfeita: ${r.data.removed} registros removidos`); loadHistory(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível desfazer"); }
    setUndo(null);
  };

  return (
    <GPage testId="gimport-page" title="Importar backup" subtitle="Traga clientes, produtos, vendas e parcelas de outro sistema (Excel ou CSV), uma planilha por vez.">
      <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold mb-2">1 · O que vai importar</p>
      <KindPicker value={kind} onChange={setKind} />
      <p className="text-[11px] text-slate-500 mt-2">Dica: importe primeiro Clientes e Produtos; depois Vendas e Parcelas se ligam a eles pelo nome, CPF/CNPJ ou telefone.</p>

      <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold mt-7 mb-2">2 · Planilha</p>
      <input ref={fileRef} type="file" accept=".xlsx,.xls,.xlsm,.csv,.txt" className="hidden" data-testid="gimport-file-input" onChange={pick} />
      <div className="flex items-center gap-3 flex-wrap">
        <Button data-testid="gimport-file-btn" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()} className="bg-transparent border-white/[0.1]">
          {busy && !progress ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />} {file ? "Trocar planilha" : "Escolher planilha (.xlsx, .xls ou .csv)"}
        </Button>
        {file && <span data-testid="gimport-file-name" className="text-sm text-slate-300 flex items-center gap-1.5"><FileSpreadsheet className="h-4 w-4 text-emerald-400" />{file} · {sheet?.rows.length} linhas</span>}
      </div>
      {sheets.length > 1 && (
        <div className="flex gap-2 flex-wrap mt-3">
          {sheets.map((s, i) => (
            <button key={s.name + i} type="button" data-testid={`gimport-sheet-${i}`} onClick={() => { setSheetIdx(i); const k = guessKind(s.name); if (k) setKind(k); }}
              className={`rounded-full border px-3 py-1 text-xs ${i === sheetIdx ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400"}`}>{s.name} ({s.rows.length})</button>
          ))}
        </div>
      )}

      {sheet && <MappingStep kind={kind} sheet={sheet} mapping={mapping} onChange={setMapping} />}
      {sheet && (
        <div className="mt-5">
          {progress !== null && <Progress data-testid="gimport-progress" value={Math.min(progress, 100)} className="mb-3 h-2" />}
          <Button data-testid="gimport-run" disabled={busy} onClick={run} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />} Importar {sheet.rows.length} linhas de {KINDS[kind].label.toLowerCase()}
          </Button>
        </div>
      )}

      {result && (
        <div data-testid="gimport-result" className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
          <p className="font-semibold text-emerald-300">{result.created} novos · {result.updated} atualizados{result.clients_created ? ` · ${result.clients_created} clientes criados pelo nome` : ""}</p>
          {result.errors.length > 0 && (
            <div className="mt-2">
              <p className="text-xs text-amber-300 flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5" /> {result.errors.length} linhas ignoradas:</p>
              <div className="mt-1 max-h-40 overflow-y-auto text-[11px] text-slate-400 space-y-0.5">
                {result.errors.slice(0, 100).map((e, i) => <p key={i}>Linha {e.row}: {e.reason}</p>)}
              </div>
            </div>
          )}
        </div>
      )}
      <History items={history} onUndo={setUndo} />
      <Confirm open={!!undo} onOpenChange={(o) => !o && setUndo(null)} title="Desfazer esta importação?" confirmLabel="Desfazer"
        description="Remove o que esta importação criou. Cadastros que já existiam e foram atualizados continuam com os dados novos." onConfirm={doUndo} />
    </GPage>
  );
}
