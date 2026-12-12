import { Link } from "react-router-dom";
import { ArrowLeft, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export const brl = (cents) => ((cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const toCents = (txt) => {
  let t = String(txt || "").replace(/[^\d.,]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (!/^\d*\.\d{1,2}$/.test(t)) t = t.replace(/\./g, "");
  return Math.round(parseFloat(t) * 100) || 0;
};
export const centsInput = (cents) => ((cents || 0) / 100).toFixed(2).replace(".", ",");
export const fmtDate = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
export const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const PAYMENT_LABELS = { dinheiro: "Dinheiro", pix: "Pix", cartao: "Cartão", prazo: "A prazo", assinatura: "Assinatura", outro: "Outro" };
export const payLabel = (s) => s.payment_label || PAYMENT_LABELS[s.payment] || s.payment;
export const methodCode = (label) => {
  const n = String(label || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const rules = [["assinatura", ["assinat", "mensalid", "recorr"]], ["pix", ["pix"]], ["cartao", ["cart", "credito", "debito"]], ["dinheiro", ["dinheiro", "especie"]], ["prazo", ["parcel", "prazo", "crediario", "boleto", "fiado", "carne"]]];
  return (rules.find(([, w]) => w.some((x) => n.includes(x))) || ["outro"])[0];
};
export const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export const addMonths = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(y, m - 1 + n + 1, 0).getDate();
  const dt = new Date(y, m - 1 + n, Math.min(d, last), 12);
  return dt.toISOString().slice(0, 10);
};
export const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
export const fieldCls = "bg-[#1A2130] border-white/[0.08]";

export function GPage({ title, subtitle, action, children, testId }) {
  return (
    <div data-testid={testId} className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
        <Link to="/gestao" data-testid="gestao-back" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-emerald-300">
          <ArrowLeft className="h-3.5 w-3.5" /> Gestão
        </Link>
        <div className="mt-2 flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{title}</h1>
            {subtitle && <p className="text-sm text-slate-400 mt-1.5">{subtitle}</p>}
          </div>
          {action}
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

export const SearchBox = ({ value, onChange, placeholder, testId }) => (
  <div className="relative">
    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
    <Input data-testid={testId} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9 bg-[#111622] border-white/[0.08]" />
  </div>
);

export function Confirm({ open, onOpenChange, title, description, confirmLabel = "Excluir", onConfirm }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="gestao-confirm" className="bg-[#111622] border-white/[0.08] text-slate-100">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-400">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="gestao-confirm-cancel" className="bg-transparent border-white/[0.1]">Voltar</AlertDialogCancel>
          <AlertDialogAction data-testid="gestao-confirm-ok" onClick={onConfirm} className="bg-rose-500 hover:bg-rose-400 text-white">{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const Empty = ({ children, testId }) => (
  <div data-testid={testId} className="text-center text-slate-500 text-sm py-14 border border-dashed border-white/[0.08] rounded-xl">{children}</div>
);

// who created / last edited / cancelled an item, e.g. "Cadastrado por Ana em 10/12/2026 · Editado por Beto em 12/12/2026"
export const Author = ({ d, made = "Cadastrado", testId, className = "" }) => {
  const parts = [
    d.created_by_name && `${made} por ${d.created_by_name}${d.created_at ? ` em ${fmtDate(d.created_at)}` : ""}`,
    d.updated_by_name && `Editado por ${d.updated_by_name}${d.updated_at ? ` em ${fmtDate(d.updated_at)}` : ""}`,
    d.cancelled_by_name && `Cancelado por ${d.cancelled_by_name}`,
    d.rejected_by_name && `Recusado por ${d.rejected_by_name}`,
  ].filter(Boolean);
  return parts.length ? <p data-testid={testId} className={`text-[10px] text-slate-500 truncate ${className}`}>{parts.join(" · ")}</p> : null;
};
