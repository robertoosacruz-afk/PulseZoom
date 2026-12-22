import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Search, Pencil, MoreVertical, MessageCircle, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, FormDialog, useLb, STATE, fmtD, errMsg, inputCls, btnMain, btnGhost } from "@/components/launcher/shared";

const BASE = { block_apps: true, wifi_lock: false, allow_datetime: false, credit: "annual", notes: "", whatsapp: "", cpf: "", name: "" };

function fields(layouts, plans, isNew) {
  return [
    { k: "code", label: "ID do dispositivo (aparece na TV)", hint: "Atenção: o ID não tem a letra O, só o número 0." },
    { k: "name", label: "Nome do cliente" }, { k: "whatsapp", label: "WhatsApp" }, { k: "cpf", label: "CPF (necessário para cobrar pelo Asaas)" },
    { k: "layout_id", label: "Layout", t: "select", opts: [["", "Sem layout"], ...layouts.map((l) => [l.id, l.name])] },
    { k: "plan_id", label: "Plano", t: "select", opts: [["", "Sem plano"], ...plans.map((p) => [p.id, p.name])] },
    ...(isNew ? [{ k: "credit", label: "Crédito usado", t: "select", opts: [["annual", "1 crédito ANUAL (1 ano)"], ["two_years", "1 crédito 2 ANOS"]] }] : [{ k: "expires_at", label: "Vencimento", t: "date" }]),
    { k: "block_apps", label: "Bloquear os apps ao vencer", t: "switch" }, { k: "wifi_lock", label: "Bloquear o Wi-Fi com senha", t: "switch" },
    { k: "allow_datetime", label: "Permitir abrir data e hora", t: "switch" }, { k: "notes", label: "Observação rápida", t: "textarea" }, { k: "client_password", label: "Senha do cliente para o portal (deixe em branco para manter)", t: "password" },
  ];
}
const STEPS = [{ title: "ID", keys: ["code"] }, { title: "Cliente", keys: ["name", "whatsapp", "cpf"] }, { title: "Layout", keys: ["layout_id", "plan_id"] },
  { title: "Crédito", keys: ["credit", "expires_at", "block_apps", "wifi_lock", "allow_datetime", "notes"] }];

function DeviceLogs({ d, onClose }) {
  const { client } = useLb();
  const [rows, setRows] = useState([]);
  useEffect(() => { client.get(`/devices/${d.id}/logs`).then((r) => setRows(r.data)).catch((e) => toast.error(errMsg(e, "Não foi possível carregar os logs"))); }, [client, d.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="lb-device-logs" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Logs de {d.code}</DialogTitle></DialogHeader>
        {rows.length === 0 ? <p className="text-xs text-slate-500">Sem registros.</p> : rows.map((r) => (
          <p key={r.id} className="text-xs border-b border-white/[0.05] py-1.5"><span className="text-slate-500">{new Date(r.at).toLocaleString("pt-BR")} · {r.by}</span><br />{r.action}: {r.detail}</p>))}
      </DialogContent>
    </Dialog>
  );
}

function InfoDialog({ d, onClose }) {
  const rows = [["ID do dispositivo", d.code], ["Cliente", d.name || "—"], ["Ativação", fmtD(d.created_at)], ["Vencimento do plano", fmtD(d.expires_at)], ["Validade da licença", fmtD(d.license_until)],
    ["Situação", d.trial ? "Em teste" : ({ active: "Ativo", expired: "Expirado", blocked: "Bloqueado", inactive: "Inativo" }[d.state] || d.state)], ["Último acesso", d.last_seen ? new Date(d.last_seen).toLocaleString("pt-BR") : "—"], ["Revenda", d.owner_name || "—"],
    ...(d.box ? [["Launcher", `v${d.box.launcher_version}`], ["Android", d.box.android], ["Modelo", d.box.model], ["Apps instalados", String(d.box.apps?.length || 0)]] : [])];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="lb-info-dialog" className="max-w-md bg-[var(--lb-card,#111A2E)] border-[var(--lb-line,#1E2A44)] text-[var(--lb-text,#E2E8F0)]">
        <DialogHeader><DialogTitle>Dados do aparelho</DialogTitle></DialogHeader>
        <dl className="text-sm divide-y divide-white/10">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 py-1.5"><dt className="text-[var(--lb-muted,#94A3B8)]">{k}</dt><dd className="font-medium text-right">{v}</dd></div>)}</dl>
      </DialogContent>
    </Dialog>
  );
}

function NotesDialog({ d, onClose }) {
  const { client } = useLb();
  const [res, setRes] = useState({ total: 0, items: [] });
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [n, setN] = useState({ subject: "", text: "" });
  const load = useCallback(() => client.get(`/devices/${d.id}/notes`, { params: { q, page } }).then((r) => setRes(r.data)).catch(() => {}), [client, d.id, q, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const add = async () => { try { await client.post(`/devices/${d.id}/notes`, n); setN({ subject: "", text: "" }); setPage(1); load(); toast.success("Anotação salva"); } catch (e) { toast.error(errMsg(e)); } };
  const del = async (x) => { if (window.confirm(`Excluir a anotação "${x.subject}"?`)) { await client.delete(`/devices/${d.id}/notes/${x.id}`).catch(() => {}); load(); } };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="lb-notes-dialog" className="max-w-lg max-h-[90vh] overflow-y-auto bg-[var(--lb-card,#111A2E)] border-[var(--lb-line,#1E2A44)] text-[var(--lb-text,#E2E8F0)]">
        <DialogHeader><DialogTitle>Anotações · {d.name || d.code}</DialogTitle></DialogHeader>
        <input data-testid="lb-note-subject" value={n.subject} onChange={(e) => setN({ ...n, subject: e.target.value })} placeholder="Assunto" className={inputCls} />
        <textarea data-testid="lb-note-text" value={n.text} onChange={(e) => setN({ ...n, text: e.target.value })} placeholder="Anotação" rows={3} className={`${inputCls} !h-auto py-2`} />
        <button data-testid="lb-note-add" className={btnMain} onClick={add}>Salvar anotação</button>
        <input data-testid="lb-note-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Buscar nas anotações" className={inputCls} />
        <div className="space-y-2">{res.items.map((x) => (
          <div key={x.id} data-testid={`lb-note-${x.id}`} className="rounded-lg bg-white/5 p-2.5 text-sm">
            <div className="flex justify-between gap-2"><b>{x.subject}</b><button data-testid={`lb-note-del-${x.id}`} onClick={() => del(x)} className="text-xs text-rose-400">Excluir</button></div>
            <p className="whitespace-pre-line">{x.text}</p><p className="text-[11px] text-[var(--lb-muted,#94A3B8)]">{x.by} · {new Date(x.at).toLocaleString("pt-BR")}</p></div>))}
          {!res.items.length && <p className="text-xs text-[var(--lb-muted,#94A3B8)]">Nenhuma anotação.</p>}</div>
        {res.total > 10 && <div className="flex justify-between text-xs"><button disabled={page < 2} onClick={() => setPage(page - 1)}>‹ Anterior</button><span>Página {page} de {Math.ceil(res.total / 10)}</span><button disabled={page * 10 >= res.total} onClick={() => setPage(page + 1)}>Próxima ›</button></div>}
      </DialogContent>
    </Dialog>
  );
}

// TV Boxes showing the blue screen right now (last 24 h): one tap opens ADD DISPOSITIVO with the code filled in.
function Waiting({ onPick }) {
  const { client } = useLb();
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const get = () => client.get("/waiting-devices").then((r) => setRows(r.data)).catch(() => {});
    get(); const t = setInterval(get, 15000); return () => clearInterval(t);
  }, [client]);
  if (!rows.length) return null;
  return (
    <div data-testid="lb-waiting" className="mb-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
      <p className="text-sm font-semibold text-amber-300">Launcher bloqueada esperando ativação — toque no código para ativar (consome 1 crédito)</p>
      <div className="mt-2 flex flex-wrap gap-2">{rows.map((w) => (
        <span key={w.code} className="inline-flex items-center rounded-lg bg-[var(--lb-accent,#22D3EE)] text-[#05202a]">
          <button data-testid={`lb-waiting-${w.code}`} onClick={() => onPick(w.code)} className="px-3 py-1.5 font-mono text-sm font-bold">{w.code}</button>
          <button data-testid={`lb-waiting-hide-${w.code}`} title="Ocultar" onClick={async () => { await client.post(`/waiting-devices/${w.code}/hide`).catch(() => {}); setRows((r) => r.filter((x) => x.code !== w.code)); }}
            className="px-2 py-1.5 text-xs opacity-70 hover:opacity-100">✕</button></span>))}</div>
    </div>
  );
}

// Moves the activation (license, plan, due date, layout) of a client to another TV Box ID, without spending a credit.
function SwapDialog({ d, onClose, onDone }) {
  const { client } = useLb();
  const [code, setCode] = useState("");
  const [name, setName] = useState(d.name || "");
  const [waiting, setWaiting] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { client.get("/waiting-devices").then((r) => setWaiting(r.data)).catch(() => {}); }, [client]);
  const go = async () => {
    const c = code.trim().toUpperCase();
    if (c.length < 3) return toast.error("Informe o ID da TV Box nova");
    if (!window.confirm(`Passar a ativação de ${d.code} para ${c}? A TV Box antiga deixa de funcionar com esta ativação.`)) return;
    setBusy(true);
    try { await client.post(`/devices/${d.id}/action`, { action: "swap", code: c, name }); toast.success(`Ativação passada para ${c} (sem gastar crédito)`); onDone(); onClose(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="lb-swap-dialog" className="max-w-md bg-[var(--lb-card,#111A2E)] border-[var(--lb-line,#1E2A44)] text-[var(--lb-text,#E2E8F0)]">
        <DialogHeader><DialogTitle>Trocar dispositivo</DialogTitle></DialogHeader>
        <p className="text-xs text-[var(--lb-muted,#94A3B8)]">A ativação (licença, plano, vencimento e layout) vai para a TV Box nova. Não gasta crédito.</p>
        <label className="block text-xs text-[var(--lb-muted,#94A3B8)]">ID antigo
          <input data-testid="lb-swap-old" value={d.code} readOnly className={`${inputCls} mt-1 opacity-70`} /></label>
        <label className="block text-xs text-[var(--lb-muted,#94A3B8)]">ID novo (aparece na tela da TV Box nova)
          <input data-testid="lb-swap-new" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Ex.: 6Q3683KYPX" className={`${inputCls} mt-1 font-mono`} /></label>
        <p className="text-[11px] text-amber-500">Atenção à letra O: o ID usa o número zero (0).</p>
        {waiting.length > 0 && <div data-testid="lb-swap-waiting" className="space-y-1">
          <p className="text-xs text-[var(--lb-muted,#94A3B8)]">TV Boxes aguardando ativação (últimas 24 h) — toque para usar:</p>
          <div className="flex flex-wrap gap-1.5">{waiting.map((w) => (
            <button key={w.code} data-testid={`lb-swap-pick-${w.code}`} onClick={() => setCode(w.code)}
              className={`rounded-full border px-2.5 py-1 text-xs font-mono transition-colors ${code === w.code ? "border-[var(--lb-accent,#22D3EE)] text-[var(--lb-accent,#22D3EE)]" : "border-[var(--lb-line,#1E2A44)]"}`}>{w.code}</button>))}</div></div>}
        <label className="block text-xs text-[var(--lb-muted,#94A3B8)]">Nome do cliente
          <input data-testid="lb-swap-name" value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1`} /></label>
        {d.swaps?.length > 0 && <p className="text-[11px] text-[var(--lb-muted,#94A3B8)]">Trocas anteriores: {d.swaps.map((x) => `${x.from} → ${x.to} (${fmtD(x.at)})`).join(" · ")}</p>}
        <button data-testid="lb-swap-submit" disabled={busy} onClick={go} className={btnMain}>Trocar dispositivo</button>
      </DialogContent>
    </Dialog>
  );
}

export function Devices({ layouts, plans, onChanged }) {
  const { client } = useLb();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [res, setRes] = useState({ items: [], total: 0, pages: 1 });
  const [edit, setEdit] = useState(null);
  const [logs, setLogs] = useState(null);
  const [sel, setSel] = useState([]);
  const [expiry, setExpiry] = useState(null);
  const [swap, setSwap] = useState(null);
  const [state, setState] = useState("");
  const [sort, setSort] = useState("recent");
  const [info, setInfo] = useState(null);
  const [notes, setNotes] = useState(null);
  const load = useCallback(() => client.get("/devices", { params: { q, page, state, sort } }).then((r) => setRes(r.data)).catch((e) => toast.error(errMsg(e, "Não foi possível buscar"))), [client, q, page, state, sort]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const done = () => { load(); onChanged(); };
  const act = async (d, action, extra = {}, msg = "Feito") => {
    try { await client.post(`/devices/${d.id}/action`, { action, ...extra }); toast.success(msg); done(); } catch (e) { toast.error(errMsg(e)); }
  };
  const renew = async (d) => {
    if (!window.confirm(`Recarregar ${d.code}? Gasta 1 crédito ANUAL e soma 1 ano.`)) return;
    try { const r = await client.post(`/devices/${d.id}/renew`, { credit: "annual" }); toast.success(`Renovado até ${fmtD(r.data.expires_at)}`); done(); } catch (e) { toast.error(errMsg(e)); }
  };
  const bulk = async () => {
    if (!window.confirm(`Renovar ${sel.length} dispositivo(s)? Gasta ${sel.length} crédito(s) ANUAL.`)) return;
    try { const r = await client.post("/devices/renew-bulk", { ids: sel, credit: "annual" }); toast.success(`${r.data.renewed} renovado(s)`); if (r.data.errors.length) toast.error(r.data.errors[0]); setSel([]); done(); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const notify = async (d) => {
    const subject = window.prompt("Assunto da notificação:");
    if (subject) try { await client.post("/notifications", { subject, text: window.prompt("Texto:") || "", target: "device", target_id: d.id }); toast.success("Notificação enviada"); } catch (e) { toast.error(errMsg(e)); }
  };
  const save = async (v) => {
    const { id, state: _st, warn, owner, owner_name, created_at, license_until, last_seen, reload_at, blocked, keep_unlocked, pw_off_until, no_cache_until, reminded, box, swaps, ...body } = v;
    if (edit.id) await client.put(`/devices/${edit.id}`, body); else await client.post("/devices", body);
    toast.success(edit.id ? "Dispositivo salvo" : "Dispositivo cadastrado (1 crédito usado)"); done();
  };
  return (
    <Card data-testid="lb-devices">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h3 className="font-semibold mr-auto">Clientes e dispositivos <span className="text-xs text-slate-500">({res.total})</span></h3>
        <div className="relative"><Search className="h-4 w-4 absolute left-2.5 top-2.5 text-slate-500" />
          <input data-testid="lb-devices-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Buscar ID, nome ou WhatsApp" className={`${inputCls} pl-8 w-56`} /></div>
        <select data-testid="lb-devices-filter" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }} className={`${inputCls} !w-40`}>
          {[["", "Todos"], ["active", "Ativos"], ["soon", "Expirando (5 dias)"], ["expired", "Expirados"], ["blocked", "Bloqueados"], ["trial", "Em teste"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select data-testid="lb-devices-sort" value={sort} onChange={(e) => setSort(e.target.value)} className={`${inputCls} !w-44`}>
          {[["recent", "Mais recentes"], ["old", "Mais antigos"], ["name", "Nome (A-Z)"], ["expires", "Vencimento"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {sel.length > 0 && <button data-testid="lb-devices-bulk-renew" className={btnGhost} onClick={bulk}><RefreshCw className="h-4 w-4" /> Renovar {sel.length}</button>}
        <button data-testid="lb-device-add" className={btnMain} onClick={() => setEdit({ ...BASE })}><Plus className="h-4 w-4" /> ADD DISPOSITIVO</button>
      </div>
      <div className="divide-y divide-white/[0.05]">
        {res.items.length === 0 && <p className="text-xs text-slate-500 py-2">Nenhum dispositivo.</p>}
        <Waiting onPick={(code) => setEdit({ ...BASE, code })} />
        {res.items.map((d) => { const [label, cls] = STATE[d.warn ? "warn" : d.state] || STATE.inactive; return (
          <div key={d.id} data-testid={`lb-device-${d.code}`} className="flex items-center gap-3 py-2">
            <input type="checkbox" data-testid={`lb-device-select-${d.code}`} checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${d.state === "active" ? (d.warn ? "bg-orange-400" : "bg-emerald-400") : d.state === "inactive" ? "bg-slate-500" : "bg-rose-500"}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{d.code} {d.name && <span className="text-slate-400 font-normal">· {d.name}</span>}</p>
              {d.trial && <span data-testid={`lb-device-trial-${d.code}`} className="mr-1 rounded bg-amber-400 px-1.5 text-[10px] font-bold text-amber-950">TESTE</span>}
              <p className="text-[11px] text-slate-500 truncate">vence {fmtD(d.expires_at)} · licença {fmtD(d.license_until)} · {d.owner_name}</p>
              {d.box && <p data-testid={`lb-device-box-${d.code}`} className="text-[11px] text-sky-300/80 truncate">Launcher v{d.box.launcher_version} · Android {d.box.android} · {d.box.model} · {d.box.apps?.length || 0} app(s) · visto {new Date(d.box.at).toLocaleString("pt-BR")}</p>}
            </div>
            <span data-testid={`lb-device-state-${d.code}`} className={`text-[10px] rounded-full border px-2 py-0.5 ${cls}`}>{label}</span>
            {d.whatsapp && <a data-testid={`lb-device-wa-${d.code}`} href={`https://wa.me/${d.whatsapp.replace(/\D/g, "").replace(/^(?!55)/, "55")}`} target="_blank" rel="noreferrer" className="p-1.5 text-emerald-300"><MessageCircle className="h-4 w-4" /></a>}
            <button data-testid={`lb-device-edit-${d.code}`} onClick={() => setEdit(d)} className="p-1.5 text-slate-400 hover:text-slate-100"><Pencil className="h-4 w-4" /></button>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger data-testid={`lb-device-menu-${d.code}`} className="p-1.5 text-slate-400"><MoreVertical className="h-4 w-4" /></DropdownMenuTrigger>
              <DropdownMenuContent className="bg-[#111622] border-white/[0.08] text-slate-200">
                <DropdownMenuItem data-testid="lb-act-renew" onClick={() => renew(d)}>Recarregar (1 crédito anual)</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-paid" onClick={async () => {
                  if (!d.plan_id) return toast.error("Escolha um plano para o cliente antes de dar baixa");
                  if (!window.confirm(`Confirmar o pagamento do plano de ${d.code}? Soma os dias do plano e libera a TV (não gasta crédito).`)) return;
                  try { const r = await client.post(`/devices/${d.id}/action`, { action: "paid" }); toast.success(`Pago · vence ${fmtD(r.data.expires_at)}`); done(); } catch (e) { toast.error(errMsg(e)); }
                }}>Confirmar pagamento (baixa manual)</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-reload" onClick={() => act(d, "reload", {}, "A TV recarrega a launcher")}>Recarregar a launcher</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-expiry" onClick={() => setExpiry({ d, v: d.expires_at || "" })}>Alterar vencimento</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-block" onClick={() => act(d, d.state === "blocked" ? "unblock" : "block", {}, d.state === "blocked" ? "Desbloqueado" : "Bloqueado")}>{d.state === "blocked" ? "Desbloquear" : "Bloquear"}</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-pw-off" onClick={() => act(d, "passwords_off", {}, "Senhas desativadas por 15 minutos")}>Desativar senhas (15 min)</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-no-cache" onClick={() => act(d, "no_cache", {}, "Cache desativado por 15 minutos")}>Desabilitar cache temporário</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-info" onClick={() => setInfo(d)}>Dados do aparelho</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-notes" onClick={() => setNotes(d)}>Anotações</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-swap" onClick={() => setSwap(d)}>Trocar dispositivo</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-notify" onClick={() => notify(d)}>Enviar notificação</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-logs" onClick={() => setLogs(d)}>Ver logs</DropdownMenuItem>
                <DropdownMenuItem data-testid="lb-act-delete" className="text-rose-300" onClick={async () => { if (window.confirm(`Excluir ${d.code}?`)) try { await client.delete(`/devices/${d.id}`); toast.success("Excluído"); done(); } catch (e) { toast.error(errMsg(e)); } }}>Excluir</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>); })}
      </div>
      {res.pages > 1 && (
        <div className="flex items-center justify-end gap-2 mt-3 text-xs text-slate-400">
          <button data-testid="lb-devices-prev" disabled={page <= 1} onClick={() => setPage(page - 1)} className={btnGhost}><ChevronLeft className="h-4 w-4" /></button>
          {page} / {res.pages}
          <button data-testid="lb-devices-next" disabled={page >= res.pages} onClick={() => setPage(page + 1)} className={btnGhost}><ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
      {edit && <FormDialog open testId="lb-device-form" title={edit.id ? `Editar ${edit.code}` : "Cadastrar dispositivo"} fields={fields(layouts, plans, !edit.id)}
        steps={edit.id ? undefined : STEPS} initial={edit} onClose={() => setEdit(null)} onSubmit={save} />}
      {logs && <DeviceLogs d={logs} onClose={() => setLogs(null)} />}
      {info && <InfoDialog d={info} onClose={() => setInfo(null)} />}
      {notes && <NotesDialog d={notes} onClose={() => setNotes(null)} />}
      {swap && <SwapDialog d={swap} onClose={() => setSwap(null)} onDone={done} />}
      <Dialog open={!!expiry} onOpenChange={(o) => !o && setExpiry(null)}>
        <DialogContent data-testid="lb-expiry-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-xs">
          <DialogHeader><DialogTitle>Alterar vencimento {expiry?.d.code}</DialogTitle></DialogHeader>
          <input data-testid="lb-expiry-input" type="date" value={expiry?.v || ""} onChange={(e) => setExpiry({ ...expiry, v: e.target.value })} className={inputCls} />
          <button data-testid="lb-expiry-save" disabled={!expiry?.v} className={btnMain} onClick={() => { act(expiry.d, "expiry", { expires_at: expiry.v }, "Vencimento alterado"); setExpiry(null); }}>Salvar</button>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
