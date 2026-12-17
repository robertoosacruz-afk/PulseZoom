import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Same fields each panel asks for (Sigma/Uniplay: URL + login, Warez: login, FastPlay: token + secret).
export const PANEL_FIELDS = {
  sigma: [["url", "URL do painel", "https://azonixplay.sigma.st"], ["token", "Token da Reseller API (recomendado)", "Token criado em Integrações > Reseller API", true, "Marque os escopos me.read, customers.read e customers.renew. Renova e mostra o saldo."],
    ["username", "Usuário (opcional)", "Só para bloquear/desbloquear"], ["password", "Senha (opcional)", "Senha do painel Sigma", true],
    ["proxy", "Proxy (opcional)", "http://usuario:senha@host:porta", true, "Só se o painel bloquear o acesso do servidor (aviso de Cloudflare)."]],
  warez: [["token", "API Key", "wz_...", true, "Crie em Integrações no painel Warez (a chave só aparece uma vez)."]],
  uniplay: [["url", "URL da franquia", "https://warpwanted.com"], ["username", "Usuário", "Usuário do painel Uniplay"], ["password", "Senha", "Senha do painel Uniplay", true]],
  fastplay: [["token", "Token de acesso", "Token obtido no painel Fast", true], ["secret", "Secret de acesso", "Secret obtido no painel Fast", true]],
};

function SecretInput({ id, value, onChange, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input data-testid={`integration-field-${id}`} type={show ? "text" : "password"} value={value} onChange={onChange} placeholder={placeholder}
        autoComplete="new-password" className="bg-[#0A0D14] border-white/[0.08] pr-10" />
      <button type="button" data-testid={`integration-field-${id}-toggle`} onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function IntegrationDialog({ draft, kinds, onClose, onSaved }) {
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (draft) setF({ name: "", url: "", username: "", password: "", token: "", secret: "", block_late: false, ...draft, password: "", token: "", secret: "", proxy: "" }); }, [draft]);
  if (!draft) return null;
  const editing = !!draft.id;
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { kind: draft.kind, name: f.name, url: f.url || "", username: f.username || "", password: f.password, token: f.token, secret: f.secret, proxy: f.proxy || "", block_late: !!f.block_late };
      const r = editing ? await api.put(`/integrations/${draft.id}`, body) : await api.post("/integrations", body);
      toast.success(r.data.status?.ok === false ? `Salvo, mas o painel respondeu: ${r.data.status.error}` : "Integração salva");
      onSaved();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="integration-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader><DialogTitle>{editing ? "Editar" : "Adicionar"} integração {kinds[draft.kind]}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <label className="block text-xs text-slate-400">Nome da integração
            <Input data-testid="integration-field-name" value={f.name || ""} onChange={set("name")} placeholder={`Ex.: ${kinds[draft.kind]} principal`} className="mt-1 bg-[#0A0D14] border-white/[0.08]" />
          </label>
          {PANEL_FIELDS[draft.kind].map(([k, label, ph, secret, hint]) => (
            <label key={k} className="block text-xs text-slate-400">{label}{hint && <span className="block text-[10px] text-slate-600">{hint}</span>}
              <div className="mt-1">{secret ? <SecretInput id={k} value={f[k] || ""} onChange={set(k)} placeholder={editing && (k !== "proxy" || draft.has_proxy) ? "Deixe em branco para manter" : ph} />
                : <Input data-testid={`integration-field-${k}`} value={f[k] || ""} onChange={set(k)} placeholder={ph} className="bg-[#0A0D14] border-white/[0.08]" />}</div>
            </label>
          ))}
          <label className="flex items-start justify-between gap-3 rounded-lg border border-white/[0.07] p-3">
            <span className="text-sm">Bloquear quem venceu<span className="block text-[11px] text-slate-500">Bloqueia no painel o cliente com mensalidade vencida. Dá para liberar mesmo vencido na ficha do cliente.</span></span>
            <Switch data-testid="integration-field-block-late" checked={!!f.block_late} onCheckedChange={(v) => setF((x) => ({ ...x, block_late: v }))} />
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button data-testid="integration-cancel-btn" variant="ghost" onClick={onClose}>Fechar</Button>
            <Button data-testid="integration-save-btn" disabled={busy} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">{busy ? "Conectando…" : editing ? "Salvar" : "Adicionar integração"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
