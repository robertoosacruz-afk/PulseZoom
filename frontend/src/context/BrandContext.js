import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { API } from "@/lib/api";

const DEFAULT = { name: "Pulse Zoom", logo_url: null };
const BrandContext = createContext({ ...DEFAULT, logo: "/pulse-zoom-logo.jpg", custom: false, reload: () => {} });

export function BrandProvider({ children }) {
  const [brand, setBrand] = useState(DEFAULT);
  const reload = useCallback(async () => {
    try { setBrand(await (await fetch(`${API}/branding`)).json()); } catch {}
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { document.title = `${brand.name} | Multi-Atendimento`; }, [brand.name]);
  const logo = brand.logo_url ? `${process.env.REACT_APP_BACKEND_URL}${brand.logo_url}` : "/pulse-zoom-logo.jpg";
  return <BrandContext.Provider value={{ ...brand, logo, custom: !!brand.logo_url, reload }}>{children}</BrandContext.Provider>;
}

export const useBrand = () => useContext(BrandContext);
