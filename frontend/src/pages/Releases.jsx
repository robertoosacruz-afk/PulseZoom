import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { Loader2, Save, Server, FileText, RefreshCw, Terminal, Copy } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { fmtDate } from "@/components/VersionCard";

const stale = (d) => !d || dayjs().diff(dayjs(d), "hour") > 48;

function NotesEditor({ latest, notes, onSaved }) {
  const current = notes.find((n) => n.version === latest);
  const [text, setText] = useState(current?.text || "");
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(current?.text || ""), [current?.text]);
  const save = async () => {
    setBusy(true);
    try { await api.put(`/releases/admin/notes/${encodeURIComponent(latest)}`, { text }); toast.success("Notas salvas"); onSaved(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); } finally { setBusy(false); }
  };
  return (
    <section data-testid="release-notes-editor" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <h2 className="text-base font-semibold flex items-center gap-2"><FileText className="h-4 w-4 text-emerald-400" /> Notas da versão {latest}</h2>
      <p className="text-xs text-slate-400 mt-1">Os administradores dos clientes veem este texto depois que o sistema deles atualizar.</p>
      <Textarea data-testid="release-notes-input" rows={6} value={text} onChange={(e) => setText(e.target.value)} maxLength={5000}
        placeholder={"Ex.:\n• Reações com qualquer emoji\n• Atalho \"/\" para respostas rápidas"} className="mt-4 bg-[#1A2130] border-white/[0.08]" />
      <Button data-testid="release-notes-save" onClick={save} disabled={busy} className="mt-3 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
        {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Salvar notas
      </Button>
      {notes.filter((n) => n.version !== latest && n.text).length > 0 && (
        <details className="mt-5 text-sm">
          <summary className="cursor-pointer text-slate-400 text-xs">Versões anteriores</summary>
          {notes.filter((n) => n.version !== latest && n.text).map((n) => (
            <div key={n.version} className="mt-3 border-l-2 border-white/[0.08] pl-3">
              <p className="font-mono text-xs text-slate-500">{n.version}</p>
              <p className="whitespace-pre-line text-slate-300">{n.text}</p>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function InstallRow({ i, latest }) {
  const current = i.version === latest;
  return (
    <tr data-testid={`install-row-${i.id}`} className="border-t border-white/[0.05]">
      <td className="px-4 py-3"><p className="font-semibold">{i.brand || "—"}</p><p className="text-xs text-slate-400">{(i.domain || "").replace(/^https?:\/\//, "")}</p></td>
      <td className="px-4 py-3 font-mono text-xs">{i.version || "—"}</td>
      <td className="px-4 py-3">
        <Badge variant="outline" className={current ? "border-emerald-500/40 text-emerald-300" : "border-amber-500/40 text-amber-300"}>
          {current ? "Atualizado" : "Desatualizado"}
        </Badge>
      </td>
      <td className="px-4 py-3 text-xs text-slate-300">{fmtDate(i.updated_at)}</td>
      <td className="px-4 py-3 text-xs">{i.users ?? 0}</td>
      <td className={`px-4 py-3 text-xs ${stale(i.last_seen) ? "text-rose-300" : "text-slate-400"}`}>{fmtDate(i.last_seen)}{stale(i.last_seen) ? " · sem contato" : ""}</td>
    </tr>
  );
}

function InstallCommand({ command }) {
  const copy = () => navigator.clipboard.writeText(command).then(() => toast.success("Comando copiado"));
  return (
    <section data-testid="install-command-card" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <h2 className="text-base font-semibold flex items-center gap-2"><Terminal className="h-4 w-4 text-emerald-400" /> Comando de instalação</h2>
      <p className="text-xs text-slate-400 mt-1">Envie para o cliente. Ele cola no servidor (VPS) e o sistema é baixado já pronto e instalado.</p>
      <div className="mt-4 flex gap-2 items-stretch">
        <code data-testid="install-command" className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded-lg bg-[#0A0D14] border border-white/[0.06] px-3 py-2.5 text-xs text-emerald-200 font-mono">{command}</code>
        <Button data-testid="install-command-copy" onClick={copy} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Copy className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Copiar</span></Button>
      </div>
    </section>
  );
}

// Seller's panel (hosted app only): published version, release notes and every client install.
export default function Releases() {
  const [data, setData] = useState(null);
  const load = () => api.get("/releases/admin").then((r) => setData(r.data)).catch(() => toast.error("Não foi possível carregar"));
  useEffect(() => { load(); }, []);
  if (!data) return <div className="p-10 text-slate-400 text-sm">Carregando…</div>;
  const upToDate = data.installs.filter((i) => i.version === data.latest).length;
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-3 sm:px-10 py-10 space-y-6">
        <div className="flex items-end justify-between flex-wrap gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Revenda</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Versões e clientes</h1>
            <p className="text-sm text-slate-400 mt-2">Versão publicada: <span data-testid="releases-latest" className="font-mono text-slate-200">{data.latest || "nenhuma"}</span></p>
          </div>
          <Button data-testid="releases-refresh" variant="outline" onClick={load} className="bg-transparent border-white/[0.08]"><RefreshCw className="h-4 w-4 mr-2" /> Atualizar</Button>
        </div>
        {data.install_command && <InstallCommand command={data.install_command} />}
        {data.latest && <NotesEditor latest={data.latest} notes={data.notes} onSaved={load} />}
        <section data-testid="installs-list" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl overflow-hidden">
          <div className="px-4 py-4 flex items-center gap-2 border-b border-white/[0.06]">
            <Server className="h-4 w-4 text-emerald-400" />
            <h2 className="font-semibold">Instalações</h2>
            <span data-testid="installs-summary" className="ml-auto text-xs text-slate-400">{upToDate} de {data.installs.length} atualizadas</span>
          </div>
          {data.installs.length === 0 ? (
            <p data-testid="installs-empty" className="px-4 py-8 text-sm text-slate-500 text-center">Nenhum cliente instalou ainda. Cada servidor aparece aqui alguns minutos depois de instalado.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <tr><th className="px-4 py-2">Cliente</th><th className="px-4 py-2">Versão</th><th className="px-4 py-2">Situação</th><th className="px-4 py-2">Atualizou em</th><th className="px-4 py-2">Atendentes</th><th className="px-4 py-2">Último contato</th></tr>
                </thead>
                <tbody>{data.installs.map((i) => <InstallRow key={i.id} i={i} latest={data.latest} />)}</tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
