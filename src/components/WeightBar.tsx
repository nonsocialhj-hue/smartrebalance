import { pct } from '../utils/format';

/**
 * Régua de peso: trilho de 0 a `scale` %, faixa de tolerância sombreada,
 * marca do alvo e barra do peso atual (laranja quando fora da banda).
 */
export function WeightBar({
  current,
  target,
  tolerance,
  scale,
  outOfBand,
  label,
}: {
  current: number;
  target: number;
  tolerance: number;
  scale: number;
  outOfBand: boolean;
  label: string;
}) {
  const x = (v: number) => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`;
  const lo = Math.max(0, target - tolerance);
  const hi = target + tolerance;
  return (
    <div
      className="relative h-3 w-full rounded-full bg-ink/[0.06]"
      role="img"
      aria-label={`${label}: atual ${pct(current)}, alvo ${pct(target)}, banda de ${pct(lo)} a ${pct(hi)}`}
    >
      <div className="absolute inset-y-0 rounded-full bg-sky/30" style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} />
      <div
        className={`absolute inset-y-[3px] left-0 rounded-full transition-[width] duration-500 ${outOfBand ? 'bg-accent' : 'bg-ink/80'}`}
        style={{ width: x(current) }}
      />
      <div className="absolute -inset-y-1 w-[2px] rounded bg-ink" style={{ left: `calc(${x(target)} - 1px)` }} />
    </div>
  );
}
