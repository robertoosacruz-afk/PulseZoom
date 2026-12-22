import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Copy, Download, Loader2 } from "lucide-react";
import { API } from "@/lib/api";
import axios from "axios";
import { Card, CrudSection, Field, useLb, errMsg, btnMain, btnGhost, inputCls, fmtD } from "@/components/launcher/shared";
import { ApkUpload } from "@/components/launcher/Catalog";

export function Notifications({ data, onChanged }) {
  const [rows, setRows] = useState([]);
  const { client } = useLb();
  const load = useCallback(() => client.get("/notifications").then((r) => setRows(r.data)).catch(() => {}), [client]);
  useEffect(() => { load(); }, [load]);
  return (
    <CrudSection testId="lb-notifications" title="Notificações" path="/notifications" rows={rows} noEdit onChanged={() => { load(); onChanged(); }}
      defaults={{ target: "all", media: "", text: "" }}
      fields={[{ k: "subject", label: "Assunto" }, { k: "text", label: "Texto", t: "textarea" },
        { k: "media", label: "Mídia", t: "select", opts: [["", "Sem mídia"], ["image", "Imagem"], ["video", "Vídeo MP4"]] },
        { k: "file_id", label: "Arquivo", t: "media", when: (v) => v.media },
        { k: "target", label: "Enviar para", t: "select", opts: [["all", "Todos os clientes"], ["layout", "Clientes de um layout"]] },
        { k: "target_id", label: "Layout", t: "select", when: (v) => v.target === "layout", opts: [["", "Escolha"], ...data.layouts.map((l) => [l.id, l.name])] }]}
      render={(n) => <><p className="text-sm font-medium truncate">{n.subject}</p><p className="text-[11px] text-slate-500">{new Date(n.at).toLocaleString("pt-BR")} · {({ all: "todos", layout: "layout", device: "um cliente" })[n.target]} · {n.by}</p></>} />
  );
}

const LOG_TABS = [["", "Gerais (90 dias)"], ["credit_in", "Créditos recebidos (1 ano)"], ["credit_out", "Créditos enviados"], ["recharge", "Recargas"]];
export function Logs({ fixed }) {
  const { client } = useLb();
  const [kind, setKind] = useState(fixed ?? "");
  const [find, setFind] = useState("");
  useEffect(() => { if (fixed !== undefined) { setKind(fixed); setPage(1); } }, [fixed]);
  const [by, setBy] = useState("");
  const [plan, setPlan] = useState("");
  const [page, setPage] = useState(1);
  const [res, setRes] = useState({ items: [], pages: 1, total: 0 });
  useEffect(() => { client.get("/logs", { params: { kind, by, plan, page } }).then((r) => setRes(r.data)).catch(() => {}); }, [client, kind, by, plan, page]);
  return (
    <Card data-testid="lb-logs">
      <input data-testid="lb-logs-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Buscar nos logs" className={`${inputCls} !w-full sm:!w-80 mb-3`} />
      {fixed === undefined && <div className="flex flex-wrap gap-1.5 mb-3">{LOG_TABS.map(([k, l]) => (
        <button key={k} data-testid={`lb-logs-tab-${k || "general"}`} onClick={() => { setKind(k); setPage(1); }}
          className={`px-3 py-1 rounded-full text-xs border ${kind === k ? "border-emerald-500/50 text-emerald-200 bg-emerald-500/10" : "border-white/[0.08] text-slate-400"}`}>{l}</button>))}</div>}
      {kind === "credit_in" && <div className="flex gap-2 mb-3">
        <select data-testid="lb-logs-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className={`${inputCls} w-40`}><option value="">Todos os tipos</option><option value="annual">ANUAL</option><option value="two_years">2 ANOS</option></select>
        <input data-testid="lb-logs-by" value={by} onChange={(e) => setBy(e.target.value)} placeholder="Responsável" className={`${inputCls} w-48`} /></div>}
      <div className="divide-y divide-white/[0.05]">
        {res.items.length === 0 && <p className="text-xs text-slate-500 py-2">Sem registros.</p>}
        {res.items.filter((l) => !find || `${l.by} ${l.action} ${l.detail}`.toLowerCase().includes(find.toLowerCase())).map((l) => <p key={l.id} className="py-1.5 text-xs"><span className="text-slate-500">{new Date(l.at).toLocaleString("pt-BR")} · {l.by}</span> · <b className="text-slate-300">{l.action}</b> {l.detail}</p>)}
      </div>
      <div className="flex items-center justify-end gap-2 mt-3 text-xs text-slate-400">
        <button data-testid="lb-logs-prev" disabled={page <= 1} onClick={() => setPage(page - 1)} className={btnGhost}><ChevronLeft className="h-4 w-4" /></button>
        {page} / {res.pages} · {res.total} registro(s)
        <button data-testid="lb-logs-next" disabled={page >= res.pages} onClick={() => setPage(page + 1)} className={btnGhost}><ChevronRight className="h-4 w-4" /></button>
      </div>
    </Card>
  );
}

const SET_FIELDS = {
  profile: ["Perfil da empresa (aparece nas telas de cobrança da TV)", [["store", "Nome da loja (aparece no Pix)"], ["phone", "Telefone / WhatsApp"], ["pix", "Chave Pix"], ["city", "Cidade (aparece no Pix)"], ["hours", "Horário de atendimento"]]],
  billing: ["Cobranças na TV", [["tv_mode", "Como o cliente paga na TV", "select", [["auto", "Pix automático (Mercado Pago/Asaas, libera na hora)"], ["pix_key", "Pix pela minha chave (eu dou baixa manual)"], ["both", "Os dois: o cliente escolhe"]]], ["mp_on", "Mercado Pago ligado", "switch"], ["mp_token", "Access Token do Mercado Pago", "password"], ["asaas_on", "Asaas ligado", "switch"], ["asaas_key", "Chave de API do Asaas", "password"]]],
  notices: ["Avisos no WhatsApp (pela conexão do Pulse Zoom)", [["charge24", "Cobrança 24 h antes do vencimento", "switch"], ["paid", "Pagamento recebido", "switch"], ["new_reseller", "Nova revenda", "switch"],
    ["credits", "Alteração de créditos", "switch"], ["admin_phone", "Seu WhatsApp para avisos"]]],
  branding: ["Branding", [["name", "Nome"], ["logo_file_id", "Logomarca", "image"], ["color", "Cor principal", "color"]]],
};

// The launcher APK the TV Boxes update themselves to (newer version code than the installed one).
function LauncherUpdate({ value, set }) {
  return (
    <div data-testid="lb-launcher-update" className="rounded-xl border border-sky-400/20 bg-sky-400/[0.03] p-3 space-y-2">
      <p className="text-sm font-semibold text-sky-200">Atualização automática da launcher</p>
      <p className="text-[11px] text-slate-400">Envie o APK novo da launcher (mesma chave de assinatura e código de versão maior). As TV Boxes atualizam sozinhas ao ligar e a cada 6 horas.</p>
      <ApkUpload testId="lb-launcher-apk" label="Enviar APK da launcher" v={value} setMany={(p) => set({ ...value, apk_file_id: p.apk_file_id, version: p.version || value.version, version_code: p.version_code || value.version_code })} />
      {value.apk_file_id ? <p data-testid="lb-launcher-version" className="text-xs">Versão publicada: <b className="text-emerald-300">{value.version || "?"}</b> (código {value.version_code || 0}){value.updated_at && ` · desde ${fmtD(value.updated_at)}`}</p>
        : <p className="text-xs text-slate-500">Nenhuma versão publicada.</p>}
      {value.apk_file_id && !value.version_code && <p data-testid="lb-launcher-code-warn" className="text-xs text-rose-300">Não consegui ler o código da versão do APK: preencha o versionCode abaixo antes de salvar, senão as TVs não atualizam.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field f={{ k: "adm-launcher-code", label: "Código da versão (versionCode)", t: "number" }} v={value.version_code} set={(v) => set({ ...value, version_code: v })} />
        <Field f={{ k: "adm-launcher-notes", label: "O que mudou" }} v={value.notes} set={(v) => set({ ...value, notes: v })} />
      </div>
      <p className="text-[11px] text-amber-300/80">Clique em "Salvar administração" para publicar.</p>
    </div>
  );
}

// Owner-only: limits, credit prices, launcher update, download link and tutorials.
export function AdminPanel({ me }) {
  const { client } = useLb();
  const [adm, setAdm] = useState(null);
  useEffect(() => { if (me.kind === "root" && me.is_admin) client.get("/admin").then((r) => setAdm(r.data)).catch(() => {}); }, [client, me]);
  if (!adm) return null;
  const saveAdm = async () => { try { setAdm((await client.put("/admin", adm)).data); toast.success("Administração salva"); } catch (e) { toast.error(errMsg(e)); } };
  const setA = (sec, k, v) => setAdm((o) => ({ ...o, [sec]: k ? { ...o[sec], [k]: v } : v }));
  return (
        <Card data-testid="lb-admin" className="space-y-3">
          <h3 className="text-lg font-bold">Administração (só o dono)</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field f={{ k: "adm-layouts", label: "Limite de layouts por painel", t: "number" }} v={adm.limits.layouts} set={(v) => setA("limits", "layouts", v)} />
            <Field f={{ k: "adm-apps", label: "Limite de apps por painel", t: "number" }} v={adm.limits.apps} set={(v) => setA("limits", "apps", v)} />
            <Field f={{ k: "adm-price-annual", label: "Preço do crédito ANUAL (R$)", t: "money" }} v={adm.prices.annual} set={(v) => setA("prices", "annual", v)} />
            <Field f={{ k: "adm-price-2y", label: "Preço do crédito 2 ANOS (R$)", t: "money" }} v={adm.prices.two_years} set={(v) => setA("prices", "two_years", v)} />
            <Field f={{ k: "adm-credit-days", label: "Validade dos créditos (dias)", t: "number" }} v={adm.credit_days} set={(v) => setA("credit_days", null, v)} />
            <label className="block text-xs text-slate-400">Validade do branding (opcional)
              <input data-testid="lb-f-adm-branding-until" type="date" value={adm.branding_until || ""} onChange={(e) => setA("branding_until", null, e.target.value)} className={`${inputCls} mt-1`} /></label>
            <Field f={{ k: "adm-trial", label: "Botão Liberar teste na tela azul (1 vez por aparelho)", t: "switch" }} v={adm.trial_enabled} set={(v) => setA("trial_enabled", null, v)} />
            <Field f={{ k: "adm-trial-hours", label: "Duração do teste (horas)", t: "number" }} v={adm.trial_hours} set={(v) => setA("trial_hours", null, v)} />
            <Field f={{ k: "adm-buy", label: "Revendas compram créditos pelo Mercado Pago", t: "switch" }} v={adm.buy_enabled} set={(v) => setA("buy_enabled", null, v)} />
            <Field f={{ k: "adm-buy-asaas", label: "Revendas compram créditos pelo Asaas (Pix ou boleto, com a sua chave Asaas)", t: "switch" }} v={adm.buy_asaas} set={(v) => setA("buy_asaas", null, v)} />
          </div>
          <LauncherUpdate value={adm.launcher} set={(v) => setA("launcher", null, v)} />
          <Field f={{ k: "adm-terms", label: "Termos de uso (aparecem no rodapé do painel)", t: "textarea" }} v={adm.terms} set={(v) => setA("terms", null, v)} />
          <Field f={{ k: "adm-keymap", label: "Botões do controle (um por linha: TECLA | pacote do app). Teclas: VERMELHO, VERDE, AMARELO, AZUL, APPS, SETUP", t: "textarea" }}
            v={(adm.keymap || []).map((k) => `${k.key} | ${k.package}`).join("\n")}
            set={(v) => setA("keymap", null, v.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p[0]).map(([key, pkg]) => ({ key: key.toUpperCase(), package: pkg || "", action: pkg ? "app" : "guard" })))} />
          <Field f={{ k: "adm-dl-url", label: "Link para baixar a launcher (APK)" }} v={adm.download.url} set={(v) => setA("download", "url", v)} />
          <Field f={{ k: "adm-dl-code", label: "Código do Downloader" }} v={adm.download.downloader_code} set={(v) => setA("download", "downloader_code", v)} />
          <Field f={{ k: "adm-tutorials", label: "Vídeos tutoriais (um por linha: tema | título | link)", t: "textarea" }}
            v={adm.tutorials.map((t) => `${t.topic} | ${t.title} | ${t.url}`).join("\n")}
            set={(v) => setA("tutorials", null, v.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p[2]).map(([topic, title, url]) => ({ topic, title, url })))} />
          <div className="flex flex-wrap gap-2">
            <button data-testid="lb-admin-save" className={btnMain} onClick={saveAdm}>Salvar administração</button>
            <button data-testid="lb-seed-default" className={btnGhost} onClick={async () => {
              if (!window.confirm("Criar os dados padrão (6 apps + YouTube e PremiumTube, 4 banners, 4 planos e o layout Padrao)? O que já existe com o mesmo nome não é alterado.")) return;
              try { const r = await client.post("/seed-default"); toast.success(r.data.created.length ? `Criados: ${r.data.created.join(", ")}` : "Tudo já estava criado"); } catch (e) { toast.error(errMsg(e)); }
            }}>Instalar dados padrão</button>
            <button data-testid="lb-android-project" className={btnGhost} onClick={async () => {
              const r = await client.get("/android-project", { responseType: "blob" });
              const u = URL.createObjectURL(r.data); const el = document.createElement("a"); el.href = u; el.download = "PulseZoomLauncher-android.zip"; el.click(); URL.revokeObjectURL(u);
            }}><Download className="h-4 w-4" /> Baixar projeto do APK (Android Studio)</button>
          </div>
        </Card>
  );
}

const GUIDE = [
  ["Instalar pelo Downloader", "Instale o app Downloader na TV Box, abra, digite o código do Downloader acima e confirme a instalação."],
  ["Definir como launcher padrão", "Ao apertar o botão Home, escolha Pulse Zoom Launcher e marque Sempre. Em Android 13+: Configurações > Apps > Apps padrão > App de início."],
  ["Android 13 ou mais novo", "Permita Instalar apps desconhecidos para a launcher em Configurações > Apps > Acesso especial."],
  ["Aparelho com root", "A launcher pode ser instalada como app de sistema para não ser trocada; use um gerenciador root de sua confiança."],
  ["Android TV sem root", "Use o Downloader e defina a launcher padrão pelo botão Home. Em algumas TVs é preciso desativar a launcher original via ADB."],
  ["MXQ e modelos antigos", "Em Android 7 ou menor, ative Fontes desconhecidas em Segurança antes de instalar."],
  ["Remapear o controle", "Use um app de remapear botões para que o botão Home do controle abra a launcher."],
];

export function DownloadGuide({ company, part = "download" }) {
  const [info, setInfo] = useState(null);
  const [prefix, setPrefix] = useState("");
  const [answer, setAnswer] = useState("");
  const [pw, setPw] = useState(null);
  const [busy, setBusy] = useState(false);
  const fresh = useCallback(() => axios.get(`${API}/launcher/${company}/download`).then((r) => { setInfo(r.data); setAnswer(""); }), [company]);
  useEffect(() => { fresh(); }, [fresh]);
  if (!info) return null;
  const consult = async () => {
    setBusy(true);
    try { setPw((await axios.post(`${API}/launcher/${company}/default-password`, { prefix, ...info.captcha, answer: Number(answer) })).data.password); }
    catch (e) { toast.error(errMsg(e)); fresh(); } finally { setBusy(false); }
  };
  const tvUrl = `${window.location.origin}/tv/${company}`;
  const topics = [...new Set(info.tutorials.map((t) => t.topic || "Geral"))];
  return (
    <div className="space-y-4">
      {part === "download" && <Card data-testid="lb-download" className="space-y-2">
        <h3 className="font-semibold">Baixar a launcher</h3>
        {info.download.url ? <a data-testid="lb-download-btn" href={info.download.url} className={btnMain}><Download className="h-4 w-4" /> Baixar APK</a> : <p className="text-xs text-slate-500">O link do APK ainda não foi configurado.</p>}
        {info.download.downloader_code && <p className="text-sm">Código Downloader: <b data-testid="lb-downloader-code" className="text-emerald-300">{info.download.downloader_code}</b></p>}
        <div className="flex gap-2 items-center text-xs"><code className="flex-1 truncate rounded bg-black/30 px-2 py-1.5">{tvUrl}</code>
          <button data-testid="lb-tv-url-copy" onClick={() => { navigator.clipboard.writeText(tvUrl); toast.success("Endereço copiado"); }} className="p-1.5 text-slate-400"><Copy className="h-4 w-4" /></button></div>
        <p className="text-[11px] text-slate-500">Esse é o endereço da tela da TV (o app Android abre ele sozinho). Para testar no navegador, abra e digite um ID cadastrado.</p>
      </Card>}
      {part === "password" && <Card data-testid="lb-default-password" className="space-y-2 max-w-xl">
        <h3 className="font-semibold">Consultar a senha padrão</h3>
        <p className="text-xs text-slate-400">Digite os 3 primeiros caracteres do ID do dispositivo e resolva a conta.</p>
        <div className="flex flex-wrap gap-2 items-center">
          <input data-testid="lb-pw-prefix" maxLength={3} value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} placeholder="ABC" className="h-9 w-24 rounded-md bg-[#0A0D14] border border-white/[0.08] px-3 text-sm outline-none" />
          <span className="text-sm">{info.captcha.a} + {info.captcha.b} =</span>
          <input data-testid="lb-pw-answer" value={answer} onChange={(e) => setAnswer(e.target.value)} className="h-9 w-20 rounded-md bg-[#0A0D14] border border-white/[0.08] px-3 text-sm outline-none" />
          <button data-testid="lb-pw-new-sum" className={btnGhost} onClick={fresh}>Nova Soma</button>
          <button data-testid="lb-pw-consult" disabled={busy || prefix.length !== 3 || !answer} className={btnMain} onClick={consult}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Consultar senha</button>
        </div>
        {pw && <p data-testid="lb-pw-result" className="text-lg">Senha padrão: <b className="text-emerald-300 tracking-widest">{pw}</b></p>}
      </Card>}
      {part === "videos" && info.tutorials.length === 0 && <Card><p className="text-sm text-[var(--lb-muted)]">Nenhum vídeo cadastrado ainda.</p></Card>}
      {part === "videos" && info.tutorials.length > 0 && <Card data-testid="lb-tutorials" className="space-y-2"><h3 className="font-semibold">Vídeos tutoriais</h3>
        {topics.map((tp) => <div key={tp}><p className="text-xs text-emerald-300 mt-2">{tp}</p>{info.tutorials.filter((t) => (t.topic || "Geral") === tp).map((t) => (
          <a key={t.url} href={t.url} target="_blank" rel="noreferrer" className="block text-sm text-sky-300 hover:underline py-0.5">{t.title || t.url}</a>))}</div>)}</Card>}
      {part === "download" && <Card data-testid="lb-guide" className="space-y-2"><h3 className="font-semibold">Guia de instalação na TV Box</h3>
        {GUIDE.map(([t, d]) => <details key={t} className="rounded-lg bg-white/[0.03] px-3 py-2"><summary className="text-sm cursor-pointer">{t}</summary><p className="text-xs text-slate-400 mt-1">{d}</p></details>)}</Card>}
    </div>
  );
}
