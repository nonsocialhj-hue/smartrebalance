import { useEffect, useState } from 'react';
import { FlaskConical, Pencil, Plus, RefreshCw, Scale, Settings as Gear } from 'lucide-react';
import type { PortfolioState } from '../types';
import { relativeTime } from '../utils/format';

export function Header({
  state,
  onPrices,
  onRegister,
  onSettings,
}: {
  state: PortfolioState;
  onPrices: () => void;
  onRegister: () => void;
  onSettings: () => void;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const ps = state.priceStatus;
  const last = state.assets.reduce<string | null>((m, a) => (a.price_updated_at && (!m || a.price_updated_at > m) ? a.price_updated_at : m), null);
  const loading = ps.state === 'loading';

  return (
    <header className="px-[max(4vw,16px)] py-4">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-bandink">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-bandink/10">
            <Scale size={20} />
          </span>
          <span className="font-display text-xl font-semibold tracking-tight">SmartRebalance</span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onPrices}
            title='Atualizar cotações'
            className="flex h-11 items-center gap-2 rounded-lg bg-bandink/10 px-3 text-[14px] text-bandink transition hover:bg-bandink/20"
          >
            {state.simulation ? <FlaskConical size={17} /> : ps.state === 'error' ? <Pencil size={17} /> : <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />}
            <span className="hidden text-left leading-tight sm:block">
              <span className="block font-medium">{state.simulation ? 'Preços simulados' : ps.state === 'error' ? 'Atualizar cotações' : 'Cotações'}</span>
              <span className="block text-[12px] opacity-80">atualizadas {relativeTime(last)}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={onSettings}
            className="flex h-11 items-center gap-2 rounded-lg bg-bandink/10 px-3 text-[15px] font-medium text-bandink transition hover:bg-bandink/20"
          >
            <Gear size={18} /> <span className="hidden sm:inline">Configurações</span>
          </button>
          <button
            type="button"
            onClick={onRegister}
            className="flex h-11 items-center gap-2 rounded-lg bg-accent px-4 text-[15px] font-semibold text-[#10223a] shadow-sm transition hover:brightness-105"
          >
            <Plus size={18} /> Registrar
          </button>
        </div>
      </div>
    </header>
  );
}
