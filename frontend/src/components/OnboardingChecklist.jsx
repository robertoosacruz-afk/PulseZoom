import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CheckCircle2, Circle, Rocket, X, ChevronDown, ChevronUp } from "lucide-react";
import { api } from "@/lib/api";

// First-steps checklist for a new subscriber, shown on the home screen until dismissed.
export const OnboardingChecklist = () => {
  const { pathname } = useLocation();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (pathname !== "/") return;
    api.get("/onboarding").then((r) => setData(r.data)).catch(() => {});
  }, [pathname]);

  if (pathname !== "/" || !data?.show) return null;
  const done = data.steps.filter((s) => s.done).length;
  const dismiss = () => api.post("/onboarding/dismiss").then(() => setData({ ...data, show: false }));

  return (
    <div data-testid="onboarding-checklist"
      className="fixed bottom-4 right-4 z-40 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-emerald-500/25 bg-[#111622]/95 backdrop-blur-xl shadow-2xl animate-in fade-in slide-in-from-bottom-4">
      <div className="flex items-center gap-3 p-4">
        <div className="h-9 w-9 shrink-0 rounded-xl bg-emerald-500/15 grid place-items-center"><Rocket className="h-4 w-4 text-emerald-400" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-100">Primeiros passos</p>
          <p data-testid="onboarding-progress" className="text-xs text-slate-400">{done} de {data.steps.length} concluídos</p>
        </div>
        <button data-testid="onboarding-toggle" onClick={() => setOpen(!open)} className="p-1.5 rounded-md text-slate-400 hover:bg-white/[0.06]">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
        <button data-testid="onboarding-dismiss" onClick={dismiss} title="Não mostrar mais" className="p-1.5 rounded-md text-slate-400 hover:bg-white/[0.06]">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mx-4 h-1 rounded-full bg-white/[0.06] overflow-hidden">
        <div className="h-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${(done / data.steps.length) * 100}%` }} />
      </div>
      {open && (
        <ul className="p-2 pt-3">
          {data.steps.map((s) => (
            <li key={s.key}>
              <Link to={s.to} data-testid={`onboarding-step-${s.key}`}
                className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm hover:bg-white/[0.04] transition-colors">
                {s.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <Circle className="h-4 w-4 shrink-0 text-slate-500" />}
                <span className={s.done ? "text-slate-500 line-through" : "text-slate-200"}>{s.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
