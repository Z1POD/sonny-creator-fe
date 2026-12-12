// Payouts overview — GET /store/earnings/ : payout readiness (platform min/max) and the escrow clearance timeline
// (when held money becomes withdrawable). Period earnings, trends and charts live in Analytics, not here.

"use client";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPrice } from "@/lib/format";
import { storeEarningsQuery } from "@/features/store/queries";
import type { EscrowRow } from "@/features/store/storeApi";
import { Section } from "@/features/store/components/StatBits";

/** "Sunrise Tee ×2 · Night Hoodie" — the listings in the order (a creator only sees their own). */
const productLine = (r: EscrowRow) =>
  r.products.length === 0
    ? (r.order_number ? `Order ${r.order_number}` : `Order ${r.order_id.slice(0, 8)}`)
    : r.products.map((p) => (p.quantity > 1 ? `${p.title} ×${p.quantity}` : p.title)).join(" · ");

function ProductStack({ products }: { products: EscrowRow["products"] }) {
  const shown = products.filter((p) => p.thumbnail_url).slice(0, 2);
  return (
    <span className="relative mt-0.5 flex h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-surface-overlay">
      {shown.length === 0 ? null : shown.map((p, i) => (
        <img key={p.design_id ?? p.product_id ?? i} src={p.thumbnail_url} alt="" loading="lazy" className={`h-full object-cover ${shown.length > 1 ? "w-1/2" : "w-full"}`} />
      ))}
    </span>
  );
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null;

export function EarningsOverview() {
  const { data, isLoading, isError, error, refetch } = useQuery(storeEarningsQuery("30d"));
  const cur = data?.currency;
  const money = (v?: string | null) => (v == null ? "—" : formatPrice(v, cur));
  // Clearing rows first (closest to withdrawable), then what is still in escrow.
  const rows = [...(data?.pending_releases ?? []), ...(data?.escrow_holds ?? [])];

  return (
    <section className="mt-8 space-y-4">
      <h2 className="text-lg font-semibold tracking-tight">Payouts</h2>

      {isError && (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="text-destructive">{error instanceof Error ? error.message : "Couldn't load payout info."}</p>
          <button onClick={() => refetch()} className="mt-2 text-xs font-medium text-primary hover:underline">Try again</button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Payout readiness" subtitle="Withdrawal limits come from the platform settings">
          {isLoading || !data ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : (
            <div className="space-y-3 text-sm">
              <div className={`flex items-start gap-2 rounded-xl p-3 ${data.payout.can_withdraw ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-600"}`}>
                {data.payout.can_withdraw ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <Clock className="mt-0.5 h-4 w-4 shrink-0" />}
                <p className="text-xs font-medium">
                  {data.payout.can_withdraw
                    ? `You can withdraw now — ${money(data.balances.available)} available.`
                    : data.payout.min_withdrawal
                    ? `Reach ${money(data.payout.min_withdrawal)} available to withdraw (you have ${money(data.balances.available)}).`
                    : "Nothing available to withdraw yet."}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div><p className="text-muted-foreground">Minimum</p><p className="mt-0.5 font-semibold">{data.payout.min_withdrawal ? money(data.payout.min_withdrawal) : "No minimum"}</p></div>
                <div><p className="text-muted-foreground">Maximum</p><p className="mt-0.5 font-semibold">{data.payout.max_withdrawal ? money(data.payout.max_withdrawal) : "No limit"}</p></div>
              </div>
              {data.payout.next_estimated_release_amount && (
                <p className="text-xs text-muted-foreground">
                  Next release: <b className="text-foreground">{money(data.payout.next_estimated_release_amount)}</b>
                  {data.payout.next_estimated_release_at ? ` around ${when(data.payout.next_estimated_release_at)}` : ""}
                </p>
              )}
            </div>
          )}
        </Section>

        <Section title="On the way" subtitle="Orders in escrow or clearing, and what's in them">
          {isLoading ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing waiting to clear.</p>
          ) : (
            <ul className="max-h-[21.5rem] divide-y divide-border overflow-y-auto pr-1">
              {rows.map((r) => (
                <li key={`${r.state}-${r.order_id}`} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <ProductStack products={r.products} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{productLine(r)}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {r.state === "in_escrow" ? "In escrow" : "Clearing"}
                        {r.expected_available_at ? ` · available ${when(r.expected_available_at)}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">{formatPrice(r.amount, { symbol: r.currency_symbol })}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </section>
  );
}
