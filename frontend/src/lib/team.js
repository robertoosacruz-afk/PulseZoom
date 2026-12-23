import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// Team members (with photo) fetched once and shared by every chat bubble / list row.
let cache = null;
let pending = null;
const subs = new Set();

const load = () => {
  if (!pending) pending = api.get("/team").then((r) => {
    cache = Object.fromEntries(r.data.map((u) => [u.id, u]));
    subs.forEach((f) => f(cache));
  }).catch(() => { pending = null; });
  return pending;
};

export function useTeamMap() {
  const [map, setMap] = useState(cache || {});
  useEffect(() => {
    subs.add(setMap);
    if (cache) setMap(cache); else load();
    return () => { subs.delete(setMap); };
  }, []);
  return map;
}
