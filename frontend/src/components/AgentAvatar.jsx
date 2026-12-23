import { Trophy } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { avatarSrc } from "@/lib/avatar";
import { useTeamMap, useChampion } from "@/lib/team";

const initials = (n) => (n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

// Attendant photo by user id (initials fallback); last month's 1º place gets the "Atendente do mês" trophy.
export function AgentAvatar({ userId, name, picture, className = "h-6 w-6", testId, champion }) {
  const team = useTeamMap();
  const champ = useChampion();
  const u = userId ? team[userId] : null;
  const src = picture || u?.picture;
  const label = u?.name || name || u?.email;
  const star = champion ?? (userId && champ.user_id === userId);
  return (
    <span className="relative inline-flex shrink-0" title={star ? `${label} · Atendente do mês` : label}>
      <Avatar data-testid={testId} className={`${className} ${star ? "ring-2 ring-amber-400" : "ring-1 ring-white/10"}`}>
        {src && <AvatarImage src={avatarSrc(src)} className="object-cover" />}
        <AvatarFallback className="bg-emerald-900 text-emerald-200 text-[9px] font-semibold">{initials(label)}</AvatarFallback>
      </Avatar>
      {star && <span data-testid={testId ? `${testId}-champion` : "agent-champion"} className="absolute -bottom-1 -right-1 h-3.5 w-3.5 min-h-[14px] rounded-full bg-amber-400 grid place-items-center ring-1 ring-[#0B0E14]"><Trophy className="h-2.5 w-2.5 text-amber-950" /></span>}
    </span>
  );
}
