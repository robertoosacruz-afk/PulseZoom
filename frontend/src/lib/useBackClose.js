import { useEffect } from "react";
import { toast } from "sonner";

let openCount = 0;

// Full-screen overlays: adds a history entry so the phone's back button (also in the installed app) closes them.
export function useBackClose(onClose) {
  useEffect(() => {
    openCount += 1;
    toast.dismiss();
    if (!window.history.state?.overlay) window.history.pushState({ overlay: true }, "");
    const onPop = () => onClose();
    const onKey = (e) => e.key === "Escape" && window.history.back();
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      openCount -= 1;
      setTimeout(() => { if (!openCount && window.history.state?.overlay) window.history.back(); }, 0);
    };
  }, [onClose]);
  return () => window.history.back();
}
