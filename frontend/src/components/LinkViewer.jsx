import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ExternalLink, RotateCw, ShieldAlert } from "lucide-react";

export const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

export function LinkViewer({ link, onBack }) {
  const [force, setForce] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const blocked = link.embeddable === false && !force;

  return (
    <div data-testid="link-viewer" className="flex-1 min-w-0 flex flex-col bg-[#0A0D14]">
      <div className="h-12 px-3 flex items-center gap-2 border-b border-white/[0.06] bg-[#111622]/80">
        <Button data-testid="link-viewer-back" size="icon" variant="ghost" onClick={onBack} className="h-8 w-8 md:hidden"><ArrowLeft className="h-4 w-4" /></Button>
        <div className="min-w-0 flex-1">
          <p data-testid="link-viewer-title" className="text-sm font-semibold truncate">{link.name}</p>
          <p className="text-[11px] text-slate-500 truncate">{hostOf(link.url)}</p>
        </div>
        {!blocked && (
          <Button data-testid="link-viewer-reload" size="icon" variant="ghost" title="Recarregar" onClick={() => setReloadKey((k) => k + 1)} className="h-8 w-8 text-slate-300">
            <RotateCw className="h-4 w-4" />
          </Button>
        )}
        <Button data-testid="link-viewer-external" size="sm" variant="outline" onClick={() => window.open(link.url, "_blank", "noopener")} className="bg-transparent border-white/[0.12] h-8">
          <ExternalLink className="h-3.5 w-3.5 sm:mr-1.5" /><span className="hidden sm:inline">Abrir em nova guia</span>
        </Button>
      </div>
      {blocked ? (
        <div data-testid="link-viewer-blocked" className="flex-1 grid place-items-center p-6">
          <div className="max-w-sm text-center">
            <ShieldAlert className="h-8 w-8 text-amber-400 mx-auto" />
            <p className="mt-3 font-semibold">Este site não permite ser aberto dentro do sistema</p>
            <p className="mt-1 text-sm text-slate-400">É uma proteção do próprio site. Abra em uma nova guia.</p>
            <div className="mt-5 flex flex-col gap-2 items-center">
              <Button data-testid="link-viewer-blocked-open" onClick={() => window.open(link.url, "_blank", "noopener")} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
                <ExternalLink className="h-4 w-4 mr-2" /> Abrir em nova guia
              </Button>
              <button data-testid="link-viewer-force" onClick={() => setForce(true)} className="text-xs text-slate-500 underline hover:text-slate-300">Tentar abrir aqui mesmo assim</button>
            </div>
          </div>
        </div>
      ) : (
        <iframe key={`${link.id}-${reloadKey}`} data-testid="link-viewer-frame" title={link.name} src={link.url}
          className="flex-1 w-full bg-white" referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals" />
      )}
    </div>
  );
}
