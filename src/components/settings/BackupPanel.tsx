import { useRef, useState } from 'react';
import { Copy, Download, Eraser, RotateCcw, Upload } from 'lucide-react';
import type { PortfolioState } from '../../types';
import { parseBackup, toBackupJson } from '../../services/storage';
import { Button, Card, ConfirmDialog, Modal, SectionTitle, useToast } from '../ui';

export function BackupPanel({
  state,
  onImport,
  onResetSample,
  onClearAll,
}: {
  state: PortfolioState;
  onImport: (s: PortfolioState) => void;
  onResetSample: () => void;
  onClearAll: () => void;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | 'reset' | 'clear' | { imported: PortfolioState }>(null);
  const json = exportOpen ? toBackupJson(state) : '';

  const download = () => {
    try {
      const blob = new Blob([toBackupJson(state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartrebalance-backup-${new Date().toLocaleDateString('pt-BR').split('/').reverse().join('-')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('ok', 'Backup gerado. Se o download não começar, use “Copiar JSON”.');
    } catch {
      toast('error', 'O navegador bloqueou o download. Use “Copiar JSON”.');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toBackupJson(state));
      toast('ok', 'JSON copiado para a área de transferência.');
    } catch {
      toast('error', 'Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.');
    }
  };

  const tryImport = (raw: string): boolean => {
    try {
      const parsed = parseBackup(raw);
      setConfirm({ imported: parsed });
      return true;
    } catch (err) {
      const msg = (err as Error).message;
      setPasteError(msg);
      toast('error', `Backup inválido: ${msg}`);
      return false;
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    tryImport(await file.text());
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <Card className="p-4 sm:p-6">
      <SectionTitle title="Backup e dados" sub="Os dados ficam salvos neste navegador (localStorage). Exporte para guardar ou levar a outro aparelho." />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-line p-4">
          <h3 className="font-medium">Exportar</h3>
          <p className="mt-1 text-sm text-muted">Arquivo JSON com ativos, caixa, histórico e configurações.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={download}>
              <Download size={15} /> Baixar .json
            </Button>
            <Button size="sm" onClick={() => setExportOpen(true)}>
              <Copy size={15} /> Ver / copiar JSON
            </Button>
          </div>
        </div>
        <div className="rounded-xl border border-line p-4">
          <h3 className="font-medium">Importar</h3>
          <p className="mt-1 text-sm text-muted">Substitui os dados atuais pelos do backup.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> Escolher arquivo
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setPasted('');
                setPasteError(null);
                setPasteOpen(true);
              }}
            >
              Colar JSON
            </Button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
        </div>
        <div className="rounded-xl border border-line p-4">
          <h3 className="font-medium">Restaurar exemplo</h3>
          <p className="mt-1 text-sm text-muted">Volta à carteira de exemplo 80/20 (BTC, ETH, SOL, LINK + USDC).</p>
          <Button size="sm" className="mt-3" onClick={() => setConfirm('reset')}>
            <RotateCcw size={15} /> Resetar para exemplo
          </Button>
        </div>
        <div className="rounded-xl border border-loss/30 p-4">
          <h3 className="font-medium">Começar do zero</h3>
          <p className="mt-1 text-sm text-muted">Apaga ativos, caixa e histórico. Mantém a regra 80/20 padrão.</p>
          <Button size="sm" variant="danger" className="mt-3" onClick={() => setConfirm('clear')}>
            <Eraser size={15} /> Limpar tudo
          </Button>
        </div>
      </div>

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Backup em JSON"
        wide
        footer={
          <>
            <Button onClick={() => setExportOpen(false)}>Fechar</Button>
            <Button variant="primary" onClick={copy}>
              <Copy size={15} /> Copiar JSON
            </Button>
          </>
        }
      >
        <textarea readOnly value={json} className="h-[50vh] w-full rounded-lg border border-line bg-bg p-3 font-mono text-[13px]" onFocus={(e) => e.currentTarget.select()} aria-label="JSON do backup" />
      </Modal>

      <Modal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        title="Colar backup"
        wide
        footer={
          <>
            <Button onClick={() => setPasteOpen(false)}>Cancelar</Button>
            <Button
              variant="primary"
              onClick={() => {
                setPasteError(null);
                if (tryImport(pasted)) setPasteOpen(false);
              }}
              disabled={!pasted.trim()}
            >
              Importar
            </Button>
          </>
        }
      >
        <textarea
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder='{"app":"SmartRebalance", "state": { ... } }'
          className="h-[40vh] w-full rounded-lg border border-line bg-bg p-3 font-mono text-[13px]"
          aria-label="JSON para importar"
        />
        {pasteError && <p className="mt-2 text-sm text-loss">{pasteError}</p>}
      </Modal>

      <ConfirmDialog
        open={confirm === 'reset'}
        title="Restaurar dados de exemplo?"
        message="Os ativos, o caixa e o histórico atuais serão substituídos pela carteira de exemplo. Exporte um backup antes se quiser guardar."
        confirmLabel="Restaurar exemplo"
        onConfirm={onResetSample}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'clear'}
        title="Apagar tudo?"
        message="Todos os ativos, o caixa e o histórico serão apagados deste navegador. Esta ação não pode ser desfeita."
        confirmLabel="Apagar tudo"
        danger
        onConfirm={onClearAll}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={typeof confirm === 'object' && confirm !== null}
        title="Importar este backup?"
        message={
          typeof confirm === 'object' && confirm !== null ? (
            <>
              O backup tem <b>{confirm.imported.assets.length} ativos</b> e <b>{confirm.imported.transactions.length} transações</b>. Os dados atuais serão substituídos.
            </>
          ) : null
        }
        confirmLabel="Importar"
        onConfirm={() => typeof confirm === 'object' && confirm && onImport(confirm.imported)}
        onClose={() => setConfirm(null)}
      />
    </Card>
  );
}
