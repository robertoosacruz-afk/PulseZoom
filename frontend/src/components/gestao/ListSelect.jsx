import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ListManager } from "@/components/gestao/ListManager";
import { fieldCls } from "@/components/gestao/shared";

const NONE = "__none", MANAGE = "__manage";

// Select fed by an editable list (servers, plans, devices…); the last option opens the list editor.
export function ListSelect({ value, onChange, items, onItems, endpoint, title, testId }) {
  const [manage, setManage] = useState(false);
  const opts = value && !items.includes(value) ? [value, ...items] : items;
  return (
    <>
      <Select value={value || NONE} onValueChange={(v) => (v === MANAGE ? setManage(true) : onChange(v === NONE ? "" : v))}>
        <SelectTrigger data-testid={testId} className={fieldCls}><SelectValue /></SelectTrigger>
        <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
          <SelectItem value={NONE}><span className="text-slate-500">— nenhum —</span></SelectItem>
          {opts.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
          <SelectSeparator className="bg-white/[0.08]" />
          <SelectItem value={MANAGE} data-testid={`${testId}-manage`}><span className="flex items-center gap-1.5"><Settings2 className="h-3.5 w-3.5" /> Editar lista</span></SelectItem>
        </SelectContent>
      </Select>
      <ListManager open={manage} onOpenChange={setManage} title={title} endpoint={endpoint} items={items} testId={`${testId}-list`}
        onItems={(list, old, next) => { onItems(list); if (old && old === value) onChange(next); }} />
    </>
  );
}
