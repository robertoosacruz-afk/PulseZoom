import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

// Shared, fetched-once data per signed-in user: team members (with photo) and last month's champion.
// Keyed by user id so switching account/company in the same tab never shows the previous company's data.
const shared = (url, map) => {
  let key = null, cache = null, pending = null;
  const subs = new Set();
  const load = (k) => {
    if (key !== k) { key = k; cache = null; pending = null; }
    if (!pending) pending = api.get(url).then((r) => { if (key === k) { cache = map(r.data); subs.forEach((f) => f(cache)); } })
      .catch(() => { if (key === k) pending = null; });
  };
  return (empty) => {
    const { user } = useAuth() || {};
    const k = user ? `${user.id}:${user.company_id || ""}` : null;
    const [v, setV] = useState(k && key === k && cache ? cache : empty);
    useEffect(() => {
      if (!k) return undefined;
      subs.add(setV);
      if (key === k && cache) setV(cache); else { setV(empty); load(k); }
      return () => { subs.delete(setV); };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [k]);
    return v;
  };
};

const teamHook = shared("/team", (d) => Object.fromEntries(d.map((u) => [u.id, u])));
const championHook = shared("/metrics/champion", (d) => d);

export const useTeamMap = () => teamHook({});
export const useChampion = () => championHook({});
