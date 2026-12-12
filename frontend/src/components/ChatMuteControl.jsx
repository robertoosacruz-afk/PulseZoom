import { useEffect, useState } from "react";
import { BellOff, Bell } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const fmt = (d) => d.split("-").reverse().join("/");
const cls = "h-8 bg-[#111622] border-white/[0.08] text-sm [color-scheme:dark]";

// Same as the ficha's "não receber mensagem até": pause automatic messages until a date (and time), for good, or resume.
export function ChatMuteControl({ mute = {}, onSave, busy }) {
  const [until, setUntil] = useState("");
  const [time, setTime] = useState("");
  useEffect(() => { setUntil(mute.no_messages_until || ""); setTime(mute.no_messages_until_time || ""); }, [mute.no_messages_until, mute.no_messages_until_time]);
  const status = mute.no_messages ? "Não recebe mensagens automáticas"
    : mute.no_messages_until ? `Sem mensagens até ${fmt(mute.no_messages_until)}${mute.no_messages_until_time ? ` às ${mute.no_messages_until_time}` : ""}` : null;
  return (
    <div data-testid="due-mute" className="space-y-1.5">
      <p className="text-[11px] uppercase tracking-wider text-slate-500">Não receber mensagem até</p>
      {status && <p data-testid="due-mute-status" className="text-[11px] text-amber-300 flex items-center gap-1"><BellOff className="h-3 w-3" /> {status}</p>}
      <div className="flex gap-2">
        <Input data-testid="due-mute-date" type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={cls} />
        <Input data-testid="due-mute-time" type="time" value={time} disabled={!until} onChange={(e) => setTime(e.target.value)} className={`${cls} w-24`} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button data-testid="due-mute-save" size="sm" disabled={!until || busy} onClick={() => onSave({ until, time: time || null })} className="h-8 bg-white/10 hover:bg-white/15 text-slate-100">Salvar</Button>
        {!mute.no_messages && <Button data-testid="due-mute-forever" size="sm" variant="ghost" disabled={busy} onClick={() => onSave({ forever: true })} className="h-8 text-xs text-slate-400 hover:text-rose-300">Nunca receber</Button>}
        {status && <Button data-testid="due-mute-off" size="sm" variant="ghost" disabled={busy} onClick={() => onSave({})} className="h-8 text-xs text-emerald-300"><Bell className="h-3 w-3 mr-1" /> Voltar a receber</Button>}
      </div>
    </div>
  );
}
