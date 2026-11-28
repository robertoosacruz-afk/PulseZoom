import { lazy, Suspense, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Laugh, Loader2 } from "lucide-react";

const EmojiMart = lazy(() => import("@/components/EmojiMart"));

// Composer button: opens the full emoji picker and inserts at the cursor.
export const EmojiButton = ({ onPick, disabled, className = "", testId = "emoji-btn", keepOpen = true }) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button data-testid={testId} type="button" variant="ghost" size="icon" disabled={disabled} title="Emoji"
          className={`h-11 w-11 shrink-0 text-slate-300 hover:text-amber-300 hover:bg-amber-500/10 ${className}`}><Laugh className="h-4 w-4" /></Button>
      </PopoverTrigger>
      <PopoverContent data-testid={`${testId}-picker`} side="top" align="start" collisionPadding={8} className="w-auto p-0 border-0 bg-transparent shadow-none">
        <Suspense fallback={<div className="h-80 w-80 grid place-items-center bg-[#151821] rounded-xl"><Loader2 className="h-5 w-5 animate-spin text-emerald-400" /></div>}>
          <EmojiMart onPick={(e) => { onPick(e); if (!keepOpen) setOpen(false); }} />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
};
