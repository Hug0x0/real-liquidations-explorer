import { ORDERS_CANCELLED } from "./liquidations";
import type { Liquidation, Market } from "./types";
type PositionState = { direction?: string | null; size?: string; revision?: number };
/** Current flat shape of `/api/v1/liquidations`: one row per market. Older rows carry a `positions` array instead. */
export type IndexerLiquidation = Omit<Liquidation, "liquidator_id" | "positions"> & {
  liquidator_id?: string;
  positions?: Liquidation["positions"];
  market_id?: string;
  margin_group?: string | null;
  trigger?: string;
  requested_by?: string | null;
  mark_price?: string | null;
  outcome?: string;
  position_before?: PositionState | null;
  position_after?: PositionState | null;
  /** Varies with `outcome`: takeovers have `size` and `price`, on-book fills have `filled`. */
  outcome_detail?: { liquidator_id?: string; size?: string; price?: string; filled?: string } | null;
  trades?: { trade_id: number; size: string; price: string }[];
  average_price?: string | null;
  filled_value?: string | null;
};

/** The part of the position that was closed. An on-book liquidation can leave the rest open. */
function liquidatedSize({ position_before: before, position_after: after, outcome_detail: detail }: IndexerLiquidation) {
  if (before?.size == null || after?.size == null) return detail?.size ?? detail?.filled ?? before?.size;
  // Rounding drops binary subtraction noise, such as 0.3 - 0.1 = 0.19999999999999998.
  return String(Number(Math.abs(Number(before.size) - Number(after.size)).toFixed(10)));
}

export function normalizeLiquidation(item: IndexerLiquidation): Liquidation {
  if (Array.isArray(item.positions)) return item as Liquidation;

  // Cancelling orders closes no position, so it must not be valued from a mark or market price.
  const details = item.outcome === "OrdersCancelled"
    ? { status: ORDERS_CANCELLED, size: "0", notional: "0" }
    : {
        direction: item.position_before?.direction ?? item.outcome,
        size: liquidatedSize(item),
        price: item.average_price ?? item.outcome_detail?.price ?? item.mark_price ?? undefined,
        notional: item.filled_value ?? undefined,
      };

  return {
    liquidation_id: item.liquidation_id,
    account_id: item.account_id,
    liquidator_id: item.liquidator_id ?? item.outcome_detail?.liquidator_id ?? "",
    created_at_ms: item.created_at_ms,
    positions: item.market_id ? [{ market_id: item.market_id, ...details }] : [],
  };
}

export class RealIndexer {
  constructor(private readonly baseUrl = import.meta.env.VITE_REAL_API_URL || "https://indexer.api.real.xyz") {}
  private async list<T>(path: string): Promise<T[]> { const response = await fetch(`${this.baseUrl}${path}`); if (!response.ok) throw new Error(`REAL API ${response.status}`); const body = await response.json(); return Array.isArray(body) ? body : body.data ?? []; }
  markets() { return this.list<Market>("/api/v1/markets?p[s]=200"); }
  async liquidations() { return (await this.list<IndexerLiquidation>("/api/v1/liquidations?p[s]=250")).map(normalizeLiquidation); }
}
