import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useLiveEvents } from "@/lib/realtime";

// Announces my presence in a conversation and returns colleagues currently there.
export function usePresence(conversationId) {
  const [others, setOthers] = useState([]);
  const state = useRef("viewing");
  const lastSent = useRef(0);
  const idleTimer = useRef(null);

  const post = (s) => conversationId && api.post(`/conversations/${conversationId}/presence`, { state: s }).catch(() => {});
  const refresh = useCallback(() => {
    if (conversationId) api.get(`/conversations/${conversationId}/presence`).then((r) => setOthers(r.data)).catch(() => {});
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    setOthers([]);
    state.current = "viewing";
    post("viewing"); refresh();
    const beat = setInterval(() => post(state.current), 15000);
    const poll = setInterval(refresh, 4000);
    return () => { clearInterval(beat); clearInterval(poll); clearTimeout(idleTimer.current); post("left"); };
    /* eslint-disable-next-line */
  }, [conversationId]);

  useLiveEvents((ev) => { if (ev.kind === "presence" && ev.conv_id === conversationId) refresh(); });

  const signal = (s) => {
    clearTimeout(idleTimer.current);
    if (s === "viewing") { if (state.current !== "viewing") { state.current = "viewing"; post("viewing"); } return; }
    if (state.current !== s || Date.now() - lastSent.current > 4000) { state.current = s; lastSent.current = Date.now(); post(s); }
    if (s === "typing") idleTimer.current = setTimeout(() => signal("viewing"), 4000);
  };
  return { others, signal };
}
