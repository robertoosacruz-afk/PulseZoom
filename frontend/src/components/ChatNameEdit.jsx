import { useState } from "react";
import { Check, X, Pencil } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

// Tap the name in the chat header to edit only the name.
export function ChatNameEdit({ conv, onSaved }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const open = () => { setName(conv.customer_name || ""); setEdit(true); };
  const save = async () => {
    if (!name.trim()) return toast.error("Escreva o nome");
    setBusy(true);
    try { await api.put(`/contacts/rename-chat/${conv.id}`, { name: name.trim() }); toast.success("Nome atualizado"); setEdit(false); onSaved?.(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar o nome"); }
    setBusy(false);
  };
  if (!edit) return (
    <button type="button" data-testid="chat-name-edit-btn" onClick={open} title="Editar nome" className="group flex items-center gap-1.5 max-w-full text-left">
      <span data-testid="chat-header-name" className="font-semibold truncate">{conv.customer_name}</span>
      <Pencil className="h-3 w-3 text-slate-500 opacity-60 group-hover:opacity-100 shrink-0" />
    </button>
  );
  return (
    <div className="flex items-center gap-1">
      <input data-testid="chat-name-input" autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEdit(false); }}
        className="h-8 min-w-0 w-44 sm:w-60 rounded-md bg-[#1A2130] border border-emerald-500/40 px-2 text-sm font-semibold outline-none" />
      <button type="button" data-testid="chat-name-save" disabled={busy} onClick={save} className="h-8 w-8 grid place-items-center rounded-md text-emerald-300 hover:bg-emerald-500/10"><Check className="h-4 w-4" /></button>
      <button type="button" data-testid="chat-name-cancel" onClick={() => setEdit(false)} className="h-8 w-8 grid place-items-center rounded-md text-slate-400 hover:bg-white/[0.06]"><X className="h-4 w-4" /></button>
    </div>
  );
}
