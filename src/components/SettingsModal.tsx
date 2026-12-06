import { useState } from 'react';
import type { Asset, PortfolioState, Settings } from '../types';
import { Modal, Segmented } from './ui';
import { RulesPanel, TargetsEditor } from './settings/RulesPanel';
import { PricesPanel, SimulatorPanel } from './settings/PricesPanel';
import { BackupPanel } from './settings/BackupPanel';

type Tab = 'RULES' | 'PRICES' | 'SIM' | 'BACKUP';

export interface SettingsHandlers {
  saveSettings: (p: Partial<Settings>) => void;
  saveTargets: (assets: Asset[]) => void;
  removeAsset: (id: string) => void;
  refresh: () => void;
  manualPrice: (id: string, p: number) => void;
  simulate: (ids: string[], pct: number) => void;
  undoSim: () => void;
  keepSim: () => void;
  importState: (s: PortfolioState) => void;
  resetSample: () => void;
  clearAll: () => void;
}

export function SettingsModal({ open, onClose, state, h }: { open: boolean; onClose: () => void; state: PortfolioState; h: SettingsHandlers }) {
  const [tab, setTab] = useState<Tab>('RULES');
  return (
    <Modal open={open} title="Configurações" onClose={onClose} size="xl">
      <div className="mb-5 max-w-2xl">
        <Segmented
          ariaLabel="Seção"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'RULES', label: 'Regras' },
            { value: 'PRICES', label: 'Cotações' },
            { value: 'SIM', label: 'Simulador' },
            { value: 'BACKUP', label: 'Backup' },
          ]}
        />
      </div>
      <div className="grid gap-5">
        {tab === 'RULES' && (
          <>
            <RulesPanel settings={state.settings} onSave={h.saveSettings} />
            <TargetsEditor state={state} onSave={h.saveTargets} onRemove={h.removeAsset} />
          </>
        )}
        {tab === 'PRICES' && <PricesPanel state={state} onRefresh={h.refresh} onManualPrice={h.manualPrice} onSettings={h.saveSettings} />}
        {tab === 'SIM' && <SimulatorPanel state={state} onSimulate={h.simulate} onUndo={h.undoSim} onKeep={h.keepSim} />}
        {tab === 'BACKUP' && <BackupPanel state={state} onImport={h.importState} onResetSample={h.resetSample} onClearAll={h.clearAll} />}
      </div>
    </Modal>
  );
}
