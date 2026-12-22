import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { api } from "@/lib/api";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { brl, fmtDate } from "@/components/gestao/shared";

// Badge with how many clients this one referred; tap shows the list.
export function ReferralBadge({ clientId, testId = "referral-badge" }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let live = true;
    setD(null);
    if (clientId) api.get(`/gestao/clients/${clientId}/referrals`).then((r) => live && setD(r.data)).catch(() => {});
    return () => { live = false; };
  }, [clientId]);
  if (!d) return null;
  const total = d.items.reduce((s, x) => s + (x.discount_cents || 0), 0);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid={testId} disabled={!d.count}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${d.count ? "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20" : "border-white/[0.1] text-slate-500"}`}>
          <Gift className="h-3 w-3" /> <span data-testid={`${testId}-count`}>{d.count}</span> {d.count === 1 ? "indicação" : "indicações"}
        </button>
      </PopoverTrigger>
      <PopoverContent data-testid={`${testId}-list`} align="start" className="w-72 bg-[#111622] border-white/[0.08] text-slate-100 p-3">
        <p className="text-xs font-semibold">Indicados ({d.count})</p>
        {total > 0 && <p data-testid={`${testId}-total`} className="text-[11px] text-amber-300">Já ganhou {brl(total)} de desconto</p>}
        <ul className="mt-2 space-y-1 max-h-60 overflow-y-auto">
          {d.items.map((x) => (
            <li key={x.id} data-testid={`${testId}-item-${x.id}`} className="flex items-center gap-2 text-xs rounded-md bg-white/[0.03] px-2 py-1.5">
              <span className="flex-1 truncate">{x.name}{x.status === "cancelled" && <span className="text-slate-500"> · cancelado</span>}</span>
              <span className="text-[10px] text-slate-500">{fmtDate(x.created_at?.slice(0, 10))}</span>
              {x.discount_cents > 0 && <span className="text-[10px] text-amber-300 tabular-nums">{brl(x.discount_cents)}</span>}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
