const usdFmt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Formata em dólar com separadores brasileiros: "$ 1.234,56". */
export function usd(value: number, opts: { signed?: boolean } = {}): string {
  const v = Number.isFinite(value) ? value : 0;
  const sign = v < 0 ? '−' : opts.signed && v > 0 ? '+' : '';
  return `${sign}$\u00a0${usdFmt.format(Math.abs(v))}`;
}

/** Preço unitário: mais casas para ativos baratos. */
export function price(value: number): string {
  if (!Number.isFinite(value)) return '$\u00a00,00';
  const digits = value >= 1 ? 2 : value >= 0.01 ? 4 : 8;
  return `$\u00a0${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value)}`;
}

export function pct(value: number, opts: { signed?: boolean; digits?: number } = {}): string {
  const d = opts.digits ?? 1;
  const v = Number.isFinite(value) ? value : 0;
  const sign = v < 0 ? '−' : opts.signed && v > 0 ? '+' : '';
  return `${sign}${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(v))}%`;
}

export function qty(value: number): string {
  const v = Number.isFinite(value) ? value : 0;
  const digits = Math.abs(v) >= 1000 ? 2 : Math.abs(v) >= 1 ? 4 : 8;
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(v);
}

export function dateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return 'nunca';
  const diff = Math.max(0, now - new Date(iso).getTime());
  const s = Math.round(diff / 1000);
  if (s < 60) return 'agora mesmo';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} d`;
}

/** Converte texto digitado em pt-BR ou en ("1.234,5" / "1234.5") para número. */
export function parseNumber(input: string): number {
  const s = input.trim().replace(/\s|\$/g, '');
  if (!s) return NaN;
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  return Number(s);
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** ISO → valor de <input type="datetime-local"> no fuso do navegador. */
export function toLocalInput(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Valor de <input type="datetime-local"> → ISO. Data vazia ou inválida: agora. */
export function fromLocalInput(value: string): string {
  if (!value || value === toLocalInput()) return new Date().toISOString(); // "agora" mantém os segundos
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

/** Número → texto editável em pt-BR, sem separador de milhar ("1234,5"). */
export function toInput(n: number | null | undefined): string {
  return n != null && Number.isFinite(n) && n !== 0 ? String(+n.toPrecision(12)).replace('.', ',') : n === 0 ? '0' : '';
}
