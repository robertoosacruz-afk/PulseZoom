import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KINDS } from "@/components/gestao/importConfig";
import { fieldCls } from "@/components/gestao/shared";

const NONE = "__none";

// Step 3: which spreadsheet column feeds each field, plus a preview of the first rows.
export function MappingStep({ kind, sheet, mapping, onChange }) {
  const fields = KINDS[kind].fields;
  const set = (key, v) => {
    const next = { ...mapping };
    if (v === NONE) delete next[key]; else next[key] = Number(v);
    onChange(next);
  };
  const preview = sheet.rows.slice(0, 5);
  const shown = fields.filter((f) => mapping[f.key] !== undefined);
  return (
    <div className="mt-7">
      <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold mb-2">3 · Colunas</p>
      <p className="text-[11px] text-slate-500 mb-3">Já liguei as colunas que reconheci. Confira e ajuste; o que ficar em "Não importar" é ignorado.</p>
      <div data-testid="gimport-mapping" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {fields.map((f) => (
          <div key={f.key} className="rounded-lg border border-white/[0.06] bg-[#111622]/90 p-3">
            <p className="text-xs mb-1.5">{f.label}{f.required && <span className="text-rose-300"> *</span>}</p>
            <Select value={mapping[f.key] !== undefined ? String(mapping[f.key]) : NONE} onValueChange={(v) => set(f.key, v)}>
              <SelectTrigger data-testid={`gimport-map-${f.key}`} className={`${fieldCls} h-9 text-xs`}><SelectValue /></SelectTrigger>
              <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
                <SelectItem value={NONE}>Não importar</SelectItem>
                {sheet.headers.map((h, i) => <SelectItem key={i} value={String(i)}>{h}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>
      {shown.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-slate-400 mb-1.5">Prévia (primeiras {preview.length} linhas)</p>
          <div data-testid="gimport-preview" className="overflow-x-auto rounded-lg border border-white/[0.06]">
            <table className="w-full text-xs">
              <thead className="bg-white/[0.03] text-slate-400"><tr>{shown.map((f) => <th key={f.key} className="text-left font-medium px-3 py-2 whitespace-nowrap">{f.label}</th>)}</tr></thead>
              <tbody>{preview.map((r, i) => <tr key={i} className="border-t border-white/[0.04]">{shown.map((f) => <td key={f.key} className="px-3 py-1.5 whitespace-nowrap max-w-[220px] truncate">{r[mapping[f.key]]}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
