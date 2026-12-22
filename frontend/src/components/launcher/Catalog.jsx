import { useState } from "react";
import { toast } from "sonner";
import { Copy, Bell, Loader2, Upload, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { CrudSection, useLb, lbImg, brl, errMsg, btnMain, btnGhost } from "@/components/launcher/shared";
import { ApkWizard } from "@/components/launcher/ApkWizard";

const SIZES = [["sm", "Pequeno"], ["md", "Médio"], ["lg", "Grande"]];
const Thumb = ({ src }) => <div className="h-10 w-10 shrink-0 rounded-md bg-white/5 overflow-hidden">{src && <img src={src} alt="" className="h-full w-full object-cover" />}</div>;

// APK sent in 1 MB pieces; the server reads name, package, version and icon from the file.
export function ApkUpload({ setMany, v, testId = "lb-apk-upload", label = "Anexar APK (nome, ícone e versão automáticos)" }) {
  const { client } = useLb();
  const [pct, setPct] = useState(null);
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setPct(0);
    try {
      const { data } = await client.post("/apk-upload", { filename: f.name, size: f.size });
      const total = Math.ceil(f.size / data.chunk_size);
      for (let i = 0; i < total; i++) {
        await api.put(`/uploads/${data.upload_id}/chunks/${i}`, f.slice(i * data.chunk_size, (i + 1) * data.chunk_size), { headers: { "Content-Type": "application/octet-stream" } });
        setPct(Math.round(((i + 1) / total) * 90));
      }
      toast.info("Lendo o APK (pode levar até 10 minutos em arquivos grandes)…");
      const form = new FormData(); form.append("upload_id", data.upload_id);
      const r = (await client.post("/apk", form, { timeout: 660000 })).data;
      setMany({ apk_file_id: r.apk_file_id, name: v.name || r.name, package: r.package || v.package, version: r.version || v.version, version_code: r.version_code || 0,
        file_id: v.file_id || r.icon_file_id, source: v.source || "apk" });
      toast.success(r.package ? `APK lido: ${r.name} ${r.version}` : "APK enviado (não consegui ler os dados, preencha à mão)");
    } catch (err) { toast.error(errMsg(err, "Não foi possível enviar o APK")); } finally { setPct(null); }
  };
  return (
    <label data-testid={testId} className="flex items-center gap-2 rounded-md border border-dashed border-sky-400/40 bg-sky-400/[0.04] px-3 py-2 text-xs text-sky-200 cursor-pointer">
      {pct !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
      {pct !== null ? `Enviando ${pct}%` : v.apk_file_id ? "APK anexado · toque para atualizar o APK" : label}
      <input type="file" accept=".apk,application/vnd.android.package-archive" hidden onChange={pick} data-testid={`${testId}-input`} />
    </label>
  );
}

const PERIODS = [["monthly", "Mensal"], ["bimonthly", "Bimestral"], ["quarterly", "Trimestral"], ["semiannual", "Semestral"], ["annual", "Anual"], ["two_years", "2 ANOS"], ["three_years", "3 ANOS"], ["test", "TESTE"]];

function ThemePreview({ t }) {
  return (
    <div className="rounded-xl p-3 mb-2 bg-[#05070b] space-y-2" style={{ color: t.text }}>
      <p className="text-[11px] opacity-70">Prévia na TV</p>
      <div className="flex gap-2">{["BLADETV", "UNIPLAY", "UNITV"].map((n, i) => (
        <div key={n} className="flex-1 rounded-lg p-2 text-center text-[11px]" style={{ background: t.card, opacity: (t.opacity ?? 80) / 100, outline: i === 0 ? `3px solid ${t.select}` : "none" }}>
          <div className="mx-auto mb-1 h-6 w-6 rounded" style={{ background: t.icon, opacity: 0.85 }} />{n}</div>))}
        {t.extra_card && <div className="flex-1 rounded-lg p-2 text-center text-[11px] border border-dashed" style={{ borderColor: t.select }}>Card extra</div>}</div>
    </div>
  );
}

export function Catalog({ data, onChanged, section }) {
  const show = (k) => !section || section === k;
  const { company, client } = useLb();
  const by = (k) => data.items.filter((i) => i.kind === k);
  const opt = (ks) => data.items.filter((i) => ks.includes(i.kind)).map((i) => ({ id: i.id, name: `${i.name}${i.kind !== "app" ? ` (${i.kind === "drawer" ? "gaveta" : "link"})` : ""}` }));
  const img = (r) => lbImg(company, r.file_id);
  const notifyLayout = async (l) => {
    const subject = window.prompt(`Assunto da notificação para todos os clientes do layout ${l.name}:`);
    if (!subject) return;
    try { await client.post("/notifications", { subject, text: window.prompt("Texto (opcional):") || "", target: "layout", target_id: l.id }); toast.success("Notificação enviada"); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const copy = async (l) => { try { await client.post(`/layouts/${l.id}/copy`); toast.success("Layout copiado"); onChanged(); } catch (e) { toast.error(errMsg(e)); } };
  const [wizard, setWizard] = useState(false);
  const itemBase = (kind) => ({ kind, active: true, item_ids: [], link: "", package: "", version: "", source: "", uninstall_old: false, order: 0 });
  return (
    <div className="space-y-4">
      {show("layouts") && <CrudSection testId="lb-layouts" title="Layouts" path="/layouts" rows={data.layouts} onChanged={onChanged}
        defaults={{ logo_pos: "left", icon_size: "md", clock_size: "md", banner_pos: "right", main_ids: [], app_ids: [], banner_ids: [], release_ids: [], required_ids: [] }}
        steps={[{ title: "Dados", keys: ["name", "message", "theme_id", "logo_pos", "icon_size", "clock_size", "banner_pos"] }, { title: "Logomarca", keys: ["logo_file_id"] },
          { title: "Fundo", keys: ["background_id"] }, { title: "Apps", keys: ["main_ids", "app_ids", "banner_ids", "release_ids", "required_ids"] }]}
        fields={[{ k: "name", label: "Nome do layout" }, { k: "message", label: "Mensagem na tela (opcional)" },
          { k: "theme_id", label: "Tema", t: "select", opts: [["", "Tema padrão"], ...data.themes.map((t) => [t.id, t.name])] },
          { k: "logo_pos", label: "Posição do logo", t: "select", opts: [["left", "Esquerda"], ["center", "Centro"], ["right", "Direita"]] },
          { k: "icon_size", label: "Tamanho dos ícones", t: "select", opts: SIZES }, { k: "clock_size", label: "Tamanho da data/hora", t: "select", opts: SIZES },
          { k: "banner_pos", label: "Posição dos banners", t: "select", opts: [["right", "À direita (ao lado dos apps principais)"], ["top", "Em cima"], ["middle", "No meio"], ["bottom", "Embaixo"], ["hidden", "Sem banners"]] },
          { k: "logo_file_id", label: "Logomarca", t: "image", wide: true }, { k: "background_id", label: "Plano de fundo", t: "select", opts: [["", "Sem fundo"], ...by("background").map((b) => [b.id, b.name]), ...by("bgpack").map((b) => [b.id, `Pacote: ${b.name}`])] },
          { k: "main_ids", label: "Apps principais (até 3, na ordem)", t: "multi", max: 3, opts: opt(["app", "drawer", "link"]) },
          { k: "app_ids", label: "Apps secundários (até 10)", t: "multi", max: 10, opts: opt(["app", "drawer", "link"]) },
          { k: "banner_ids", label: "Banners (rodam sozinhos na TV)", t: "multi", opts: by("banner").map((b) => ({ id: b.id, name: b.name })) },
          { k: "release_ids", label: "Liberar após vencer", hint: "Estes apps continuam abrindo com a TV vencida", t: "multi", opts: opt(["app", "drawer", "link"]) },
          { k: "required_ids", label: "Apps obrigatórios", hint: "A TV instala e atualiza estes apps sozinha, sem precisar tocar", t: "multi", opts: opt(["app"]) }]}
        render={(l) => <><p className="text-sm font-medium truncate">{l.name}</p><p className="text-[11px] text-slate-500">{l.main_ids?.length || 0} principais · {l.app_ids?.length || 0} secundários · {l.devices} cliente(s)</p></>}
        extra={(l) => <>
          <button data-testid={`lb-layout-copy-${l.id}`} title="Copiar" onClick={() => copy(l)} className="p-1.5 text-slate-400 hover:text-sky-300"><Copy className="h-4 w-4" /></button>
          <button data-testid={`lb-layout-notify-${l.id}`} title="Notificar clientes do layout" onClick={() => notifyLayout(l)} className="p-1.5 text-slate-400 hover:text-amber-300"><Bell className="h-4 w-4" /></button></>} />}

      {wizard && <ApkWizard item={wizard === true ? null : wizard} onClose={() => setWizard(false)} onSaved={onChanged} />}
      {show("apps") && <CrudSection testId="lb-apps" title="Aplicativos" path="/items" rows={by("app")} onChanged={onChanged} defaults={itemBase("app")}
        actions={(open) => <>
          <button data-testid="lb-apps-add-auto" className={btnMain} onClick={() => setWizard(true)}>ADD APK AUTOMÁTICO</button>
          <button data-testid="lb-apps-add-manual" className={btnGhost} onClick={() => open({ source: "manual" })}>ADD APK MANUAL</button>
          <button data-testid="lb-apps-add-package" className={btnGhost} onClick={() => open({ source: "package" })}>ADD PACOTE</button></>}
        steps={[{ title: "Forma", keys: ["source"] }, { title: "Arquivo", keys: ["apk"] }, { title: "Dados", keys: ["name", "package", "version", "link"] }, { title: "Ícone", keys: ["file_id", "active", "uninstall_old"] }]}
        fields={[{ k: "source", label: "Como cadastrar", t: "select", opts: [["", "Escolha"], ["apk", "Automático pelo APK"], ["manual", "Manual (link de download)"], ["package", "Por pacote (app já instalado)"]] },
          { k: "apk", label: "APK", t: "custom", when: (v) => v.source === "apk" || v.apk_file_id, render: (p) => <ApkUpload setMany={p.setMany} v={p.all} /> },
          { k: "name", label: "Nome" }, { k: "package", label: "Pacote (ex.: com.app.tv)" }, { k: "version", label: "Versão" },
          { k: "link", label: "Link de download do APK (opcional)", when: (v) => v.source !== "package" }, { k: "file_id", label: "Ícone", t: "image" },
          { k: "active", label: "Ativo", t: "switch" }, { k: "uninstall_old", label: "Desinstalar a versão antiga antes de atualizar", t: "switch" }]}
        toBody={({ apk, layouts, id, owner, created_at, apk_updated_at, ...b }) => b}
        extra={(a) => <button data-testid={`lb-app-replace-${a.id}`} title="Trocar APK (versão nova)" onClick={() => setWizard(a)} className="p-1.5 text-slate-400 hover:text-sky-300 inline-flex items-center gap-1 text-[11px]"><RefreshCw className="h-4 w-4" /> Trocar APK</button>}
        render={(a) => <div className="flex items-center gap-3"><Thumb src={img(a)} /><div className="min-w-0"><p className="text-sm font-medium truncate">{a.name}
          {a.active ? <span data-testid={`lb-app-active-${a.id}`} className="ml-2 text-[10px] rounded bg-emerald-500/15 text-emerald-300 px-1.5">ATIVO</span> : <span className="ml-2 text-[10px] rounded bg-white/10 text-slate-400 px-1.5">INATIVO</span>}</p>
          <p className="text-[11px] text-slate-500 truncate">{a.package || "sem pacote"} {a.version && `· v${a.version}`} · {a.layouts} layout(s){a.apk_file_id ? " · APK" : ""}</p></div></div>} />}

      {show("drawers") && <CrudSection testId="lb-drawers" title="Gavetas (pastas)" path="/items" rows={by("drawer")} onChanged={onChanged} defaults={itemBase("drawer")}
        fields={[{ k: "name", label: "Nome da gaveta" }, { k: "file_id", label: "Ícone", t: "image" }, { k: "item_ids", label: "Apps e links dentro", t: "multi", opts: opt(["app", "link"]) }]}
        toBody={({ layouts, id, owner, created_at, ...b }) => b}
        render={(g) => <div className="flex items-center gap-3"><Thumb src={img(g)} /><div><p className="text-sm font-medium">{g.name}</p><p className="text-[11px] text-slate-500">{g.item_ids?.length || 0} item(ns)</p></div></div>} />}

      {show("links") && <CrudSection testId="lb-links" title="Links" path="/items" rows={by("link")} onChanged={onChanged} defaults={itemBase("link")}
        fields={[{ k: "name", label: "Nome" }, { k: "link", label: "Endereço (https://...)" }, { k: "file_id", label: "Ícone", t: "image" }]}
        toBody={({ layouts, id, owner, created_at, ...b }) => b}
        render={(g) => <div className="flex items-center gap-3"><Thumb src={img(g)} /><div className="min-w-0"><p className="text-sm font-medium">{g.name}</p><p className="text-[11px] text-slate-500 truncate">{g.link}</p></div></div>} />}

      {[["banner", "Banners", "lb-banners"], ["background", "Planos de fundo", "lb-backgrounds"]].filter(([k]) => show(k)).map(([k, t, tid]) => (
        <CrudSection key={k} testId={tid} title={t} path="/items" rows={by(k)} onChanged={onChanged} defaults={itemBase(k)}
          fields={[{ k: "name", label: "Nome" }, { k: "file_id", label: "Imagem (1920×1080 recomendado)", t: "image", wide: true }, ...(k === "banner" ? [{ k: "active", label: "Ativo", t: "switch" }] : [])]}
          toBody={({ layouts, id, owner, created_at, ...b }) => b}
          render={(g) => <div className="flex items-center gap-3"><div className="h-10 w-20 rounded bg-white/5 overflow-hidden">{img(g) && <img src={img(g)} alt="" className="h-full w-full object-cover" />}</div><p className="text-sm">{g.name}</p></div>} />
      ))}

      {show("themes") && <CrudSection testId="lb-themes" title="Temas" path="/themes" rows={data.themes} onChanged={onChanged}
        defaults={{ text: "#FFFFFF", card: "#1F2937", select: "#10B981", icon: "#FFFFFF", opacity: 80, card_size: "md", extra_card: false, default: false }}
        fields={[{ k: "name", label: "Nome" }, { k: "text", label: "Cor dos textos", t: "color" }, { k: "card", label: "Cor dos cards", t: "color" }, { k: "select", label: "Cor da seleção", t: "color" },
          { k: "icon", label: "Cor dos ícones", t: "color" }, { k: "opacity", label: "Transparência dos cards (0-100)", t: "number" }, { k: "card_size", label: "Tamanho dos cards", t: "select", opts: SIZES },
          { k: "extra_card", label: "Card extra", t: "switch" }, { k: "default", label: "Tema padrão", t: "switch" }]}
        toBody={({ id, owner, created_at, ...b }) => b}
        preview={(t) => <ThemePreview t={t} />}
        render={(t) => <div className="flex items-center gap-3">
          <div data-testid={`lb-theme-preview-${t.id}`} className="h-10 w-24 rounded-md grid grid-cols-3 gap-1 p-1" style={{ background: "#05070b" }}>
            {[0, 1, 2].map((i) => <div key={i} className="rounded-sm" style={{ background: t.card, opacity: t.opacity / 100, outline: i === 1 ? `2px solid ${t.select}` : "none" }} />)}</div>
          <p className="text-sm">{t.name}{t.default && <span className="ml-2 text-[10px] text-emerald-300">PADRÃO</span>}</p></div>} />}

      {show("bgpack") && <CrudSection testId="lb-bgpacks" title="Pacotes de planos de fundo" path="/items" rows={by("bgpack")} onChanged={onChanged}
        defaults={itemBase("bgpack")} fields={[{ k: "name", label: "Nome do pacote" }, { k: "item_ids", label: "Planos de fundo (trocam a cada 30 s na TV)", t: "multi", opts: by("background").map((b) => ({ id: b.id, name: b.name })) }]}
        toBody={({ apk, layouts, id, owner, created_at, apk_updated_at, ...b }) => b}
        render={(g) => <p className="text-sm">{g.name} <span className="text-[11px] text-slate-500">· {g.item_ids?.length || 0} fundo(s)</span></p>} />}
      {show("plans") && <CrudSection testId="lb-plans"
        confirmText={(p) => `Plano: ${p.name || "—"}\nTipo: ${(PERIODS.find((x) => x[0] === p.period) || [])[1] || p.period}\nValor: ${brl(p.price_cents || 0)}\nDias: ${p.days}\nAparelhos: ${p.devices}\nRenovação: ${p.charge_mode === "add_payment" ? "soma na data do pagamento" : "soma na validade atual"}`} title="Planos de cliente" path="/plans" rows={data.plans} onChanged={onChanged}
        defaults={{ price_cents: 0, days: 30, period: "monthly", charge_mode: "add_current", devices: 1 }}
        fields={[{ k: "name", label: "Nome" }, { k: "price_cents", label: "Valor (R$)", t: "money" }, { k: "days", label: "Dias", t: "number" },
          { k: "period", label: "Tipo", t: "select", opts: PERIODS },
          { k: "charge_mode", label: "Tipo de cobrança", t: "select", opts: [["add_current", "Somar na validade atual"], ["add_payment", "Somar na data do pagamento"]] },
          { k: "devices", label: "Dispositivos por plano", t: "number" }]}
        toBody={({ id, owner, created_at, ...b }) => b}
        render={(p) => <><p className="text-sm font-medium">{p.name} · {brl(p.price_cents)}</p><p className="text-[11px] text-slate-500">{p.days} dias · {p.charge_mode === "add_current" ? "soma na validade" : "soma na data do pagamento"} · {p.devices} disp.</p></>} />}
    </div>
  );
}
