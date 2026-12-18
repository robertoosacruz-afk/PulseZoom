import { useState } from "react";
import { Settings2, ChevronsUpDown, Check, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { ListManager } from "@/components/gestao/ListManager";
import { fieldCls } from "@/components/gestao/shared";

// Searchable select fed by an editable list (servers, plans, devices…); the last option opens the list editor.
export function ListSelect({ value, onChange, items, onItems, endpoint, title, testId, note }) {
  const [manage, setManage] = useState(false);
  const [open, setOpen] = useState(false);
  const opts = value && !items.includes(value) ? [value, ...items] : items;
  const pick = (v) => { onChange(v); setOpen(false); };
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" data-testid={testId} className={`${fieldCls} w-full h-9 rounded-md border px-3 text-sm flex items-center justify-between gap-2 text-left`}>
            <span className={`truncate ${value ? "" : "text-slate-500"}`}>{value || "— nenhum —"}</span><ChevronsUpDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="p-0 w-[--radix-popover-trigger-width] min-w-[220px] bg-[#111622] border-white/[0.08] text-slate-100">
          <Command className="bg-transparent" filter={(v, s) => (v.toLowerCase().includes(s.toLowerCase()) ? 1 : 0)}>
            <div className="flex items-center"><Search className="h-3.5 w-3.5 ml-3 text-slate-500" /><CommandInput data-testid={`${testId}-search`} placeholder="Pesquisar…" className="h-9" /></div>
            <CommandList className="max-h-64">
              <CommandEmpty className="py-3 text-center text-xs text-slate-500">Nada encontrado</CommandEmpty>
              <CommandGroup>
                <CommandItem value="— nenhum —" onSelect={() => pick("")}><span className="text-slate-500">— nenhum —</span></CommandItem>
                {opts.map((m, i) => (
                  <CommandItem key={m} value={m} data-testid={`${testId}-opt-${i}`} onSelect={() => pick(m)} className="flex items-center gap-2">
                    <Check className={`h-3.5 w-3.5 ${m === value ? "opacity-100 text-emerald-400" : "opacity-0"}`} /><span className="flex-1 truncate">{m}</span>
                    {note?.(m) && <span className="text-[10px] text-slate-500">{note(m)}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator className="bg-white/[0.08]" />
              <CommandGroup>
                <CommandItem value="__editar_lista" data-testid={`${testId}-manage`} onSelect={() => { setOpen(false); setManage(true); }}>
                  <span className="flex items-center gap-1.5"><Settings2 className="h-3.5 w-3.5" /> Editar lista</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <ListManager open={manage} onOpenChange={setManage} title={title} endpoint={endpoint} items={items} testId={`${testId}-list`}
        onItems={(list, old, next) => { onItems(list); if (old && old === value) onChange(next); }} />
    </>
  );
}
