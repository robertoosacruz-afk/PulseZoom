import { useEffect } from "react";
import { api } from "@/lib/api";

// Unread customer messages on the installed app's icon (Android/desktop Chrome, iPhone home-screen app).
export function AppBadge() {
  useEffect(() => {
    if (!("setAppBadge" in navigator)) return undefined;
    const run = () => api.get("/conversations/unread-count").then(({ data }) => (data.unread ? navigator.setAppBadge(data.unread) : navigator.clearAppBadge())).catch(() => {});
    run();
    const i = setInterval(run, 20000);
    window.addEventListener("focus", run);
    return () => { clearInterval(i); window.removeEventListener("focus", run); };
  }, []);
  return null;
}
