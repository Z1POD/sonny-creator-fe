// Small SVG charts for the Analytics page (no chart library): product sales share and earnings by weekday.

"use client";
import { useMemo } from "react";
import { formatPrice } from "@/lib/format";
import type { SeriesPoint, TopProduct } from "@/features/store/storeApi";

/** Monochrome ramp: the accent at decreasing strength, so slices stay distinguishable without extra hues. */
const SHADES = [1, 0.78, 0.6, 0.46, 0.34, 0.24, 0.16, 0.1];

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

/** Donut of each product's share of items sold, with a legend (title, units, share). */
export function ProductSalesPie({ products }: { products: TopProduct[] }) {
  const items = useMemo(() => products.filter((p) => p.sales > 0), [products]);
  const total = items.reduce((n, p) => n + p.sales, 0);
  const slices = useMemo(() => {
    let at = -Math.PI / 2;
    return items.map((p, i) => {
      const span = total > 0 ? (p.sales / total) * Math.PI * 2 : 0;
      const s = { p, i, a0: at, a1: at + Math.min(span, Math.PI * 2 - 0.0001) };
      at += span;
      return s;
    });
  }, [items, total]);
  if (total === 0) return <p className="py-6 text-center text-sm text-muted-foreground">No sales in this period yet.</p>;
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative h-40 w-40">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-0" role="img" aria-label="Share of items sold by product">
          {slices.map(({ p, i, a0, a1 }) => (
            <path key={p.id} d={arc(50, 50, 38, a0, a1)} fill="none" stroke="var(--color-primary, #C5A059)" strokeOpacity={SHADES[i % SHADES.length]} strokeWidth={16} />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums">{total}</span>
          <span className="text-[10px] uppercase tracking-widest text-muted-foreground">sold</span>
        </div>
      </div>
      <ul className="w-full space-y-2">
        {slices.map(({ p, i }) => (
          <li key={p.id} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" style={{ opacity: SHADES[i % SHADES.length] }} />
            <span className="min-w-0 flex-1 truncate">{p.title}</span>
            <span className="tabular-nums text-muted-foreground">{p.sales}</span>
            <span className="w-9 text-right font-medium tabular-nums">{Math.round((p.sales / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Earnings summed per day of the week over the selected range — shows which days sell best. */
export function WeekdayBars({ series, symbol }: { series: SeriesPoint[]; symbol: string }) {
  const totals = useMemo(() => {
    const t = Array.from({ length: 7 }, () => 0);
    for (const p of series) {
      const d = new Date(`${p.date.slice(0, 10)}T12:00:00`).getDay();
      if (!Number.isNaN(d)) t[d]! += parseFloat(p.earnings) || 0;
    }
    return t;
  }, [series]);
  const max = Math.max(...totals);
  if (max <= 0) return <p className="py-6 text-center text-sm text-muted-foreground">No earnings in this period yet.</p>;
  const best = totals.indexOf(max);
  return (
    <div>
      <div className="flex h-36 items-end gap-2">
        {totals.map((v, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${DAYS[i]}: ${formatPrice(v.toFixed(2), { symbol })}`}>
            <div className={`w-full rounded-t-md ${i === best ? "bg-primary" : "bg-primary/30"}`} style={{ height: `${Math.max(3, (v / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2 text-center text-[10px] text-muted-foreground">
        {DAYS.map((d, i) => <span key={d} className={`flex-1 ${i === best ? "font-semibold text-foreground" : ""}`}>{d}</span>)}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Best day: <b className="text-foreground">{DAYS[best]}</b> · {formatPrice(max.toFixed(2), { symbol })}</p>
    </div>
  );
}
