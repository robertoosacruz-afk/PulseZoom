import { Tv } from "lucide-react";

// Placeholder until the owner sends the Launcher Box video/details.
export default function LauncherBox() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-4 sm:px-8 py-8">
        <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold">TV Box</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight flex items-center gap-3"><Tv className="h-8 w-8 text-emerald-400" /> Launcher Box</h1>
        <div data-testid="launcher-box-soon" className="mt-6 rounded-2xl border border-dashed border-emerald-500/30 bg-emerald-500/[0.04] p-6">
          <p className="text-sm font-semibold">Em preparação</p>
          <p className="text-sm text-slate-400 mt-1">Aqui vai ficar o painel da sua tela inicial para TV Box: apps, banners, logo, fundo e bloqueio de quem venceu.</p>
        </div>
      </div>
    </div>
  );
}
