import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ReleaseNotes } from "@/components/VersionCard";

const SEEN_KEY = "pz_seen_version";

// Shown once to admins of a self-hosted install after it updates to a version that has notes.
export function WhatsNew() {
  const [v, setV] = useState(null);
  useEffect(() => {
    api.get("/system/version").then((r) => {
      if (r.data.version && r.data.notes && localStorage.getItem(SEEN_KEY) !== r.data.version) setV(r.data);
    }).catch(() => {});
  }, []);
  const close = () => { localStorage.setItem(SEEN_KEY, v.version); setV(null); };
  return (
    <Dialog open={!!v} onOpenChange={(o) => !o && close()}>
      <DialogContent data-testid="whats-new-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-emerald-400" /> Sistema atualizado</DialogTitle>
          <DialogDescription className="text-slate-400 text-xs">Versão {v?.version}. Veja o que mudou:</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-white/[0.06] bg-[#0A0D14]/60 p-4">
          {v && <ReleaseNotes text={v.notes} testId="whats-new-notes" />}
        </div>
        <Button data-testid="whats-new-close" onClick={close} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Entendi</Button>
      </DialogContent>
    </Dialog>
  );
}
