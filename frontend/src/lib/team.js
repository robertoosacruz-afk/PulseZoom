import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// Shared, fetched-once data: team members (with photo) and last month's champion.
const shared = (url, map) => {
  let cache = null, pending = null;
  const subs = new Set();
  const load = () => {
    if (!pending) pending = api.get(url).then((r) => { cache = map(r.data); subs.forEach((f) => f(cache)); }).catch(() => { pending = null; });
  };
  return (empty) => {
    const [v, setV] = useState(cache || empty);
    useEffect(() => {
      subs.add(setV);
      if (cache) setV(cache); else load();
      return () => { subs.delete(setV); };
    }, []);
    return v;
  };
};

const teamHook = shared("/team", (d) => Object.fromEntries(d.map((u) => [u.id, u])));
const championHook = shared("/metrics/champion", (d) => d);

export const useTeamMap = () => teamHook({});
export const useChampion = () => championHook({});
