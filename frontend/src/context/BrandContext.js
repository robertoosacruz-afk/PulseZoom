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
  useEffect(() => {
    document.title = `${brand.name} | Multi-Atendimento`;
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", brand.name);
  }, [brand.name]);
  useEffect(() => {
    if (!brand.icon_url) return;
    const icon = `${process.env.REACT_APP_BACKEND_URL}${brand.icon_url}`;
    document.querySelectorAll('link[rel="icon"]').forEach((l) => l.setAttribute("href", icon));
    document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute("href", icon.replace("/192.png", "/180.png"));
  }, [brand.icon_url]);
  const logo = brand.logo_url ? `${process.env.REACT_APP_BACKEND_URL}${brand.logo_url}` : "/pulse-zoom-logo.jpg";
  return <BrandContext.Provider value={{ ...brand, logo, custom: !!brand.logo_url, reload }}>{children}</BrandContext.Provider>;
}

export const useBrand = () => useContext(BrandContext);
