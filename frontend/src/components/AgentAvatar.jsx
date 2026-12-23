import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { avatarSrc } from "@/lib/avatar";
import { useTeamMap } from "@/lib/team";

const initials = (n) => (n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

// Attendant photo by user id (falls back to initials of the given name).
export function AgentAvatar({ userId, name, picture, className = "h-6 w-6", testId }) {
  const team = useTeamMap();
  const u = userId ? team[userId] : null;
  const src = picture || u?.picture;
  const label = u?.name || name || u?.email;
  return (
    <Avatar data-testid={testId} title={label} className={`${className} shrink-0 ring-1 ring-white/10`}>
      {src && <AvatarImage src={avatarSrc(src)} className="object-cover" />}
      <AvatarFallback className="bg-emerald-900 text-emerald-200 text-[9px] font-semibold">{initials(label)}</AvatarFallback>
    </Avatar>
  );
}
