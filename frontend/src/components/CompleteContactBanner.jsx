import { PhoneIncoming } from "lucide-react";
import { Button } from "@/components/ui/button";

// Shown in chats whose customer was saved automatically from an incoming call.
export const CompleteContactBanner = ({ onComplete }) => (
  <div data-testid="complete-contact-banner" className="shrink-0 px-3 sm:px-4 py-2 flex items-center gap-3 bg-amber-400/10 border-b border-amber-400/25 text-amber-200">
    <PhoneIncoming className="h-4 w-4 shrink-0 text-amber-300" />
    <p className="text-xs flex-1 min-w-0">Cliente salvo por uma ligação. Complete o nome e os dados do cadastro.</p>
    <Button data-testid="complete-contact-btn" size="sm" onClick={onComplete}
      className="h-8 shrink-0 bg-amber-400 hover:bg-amber-300 text-amber-950 font-semibold text-xs">Completar cadastro</Button>
  </div>
);
