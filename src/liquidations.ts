import type { EnrichedLiquidation, Liquidation, LiquidationPosition } from "./types";
const size = (position: LiquidationPosition) => Number(position.size ?? position.liquidated_position_size ?? position.volume ?? position.quantity ?? 0);
const market = (position: LiquidationPosition) => position.market_id ?? position.market ?? "unknown";
export function positionNotional(position: LiquidationPosition, prices: Map<string, number>): number {
  const explicit = Number(position.notional ?? 0);
  if (explicit) return explicit;
  const amount = size(position);
  // An empty position is worth 0 even when its market price is missing or malformed.
  return amount === 0 ? 0 : amount * Number(position.price ?? position.liquidation_price ?? prices.get(market(position)) ?? 0);
}
export function enrich(item: Liquidation, prices = new Map<string, number>()): EnrichedLiquidation { return { ...item, notional: item.positions.reduce((sum, position) => sum + positionNotional(position, prices), 0), marketIds: [...new Set(item.positions.map(market))], directions: [...new Set(item.positions.map((position) => position.direction ?? position.side ?? position.status ?? "unknown"))] }; }
/** Position status of a row that only cancelled orders, without closing anything. */
export const ORDERS_CANCELLED = "Orders cancelled";
export function positionLabel({ positions }: Pick<Liquidation, "positions">) {
  const closed = positions.filter((position) => position.status !== ORDERS_CANCELLED).length;
  if (positions.length && !closed) return "NO POSITION CLOSED";
  return `${closed} POSITION${closed === 1 ? "" : "S"}`;
}
/** Number of distinct liquidations, which can be lower than the number of cards. */
export const countLiquidations = (items: Pick<Liquidation, "liquidation_id">[]) => new Set(items.map((item) => item.liquidation_id)).size;
/** One liquidation can cover several markets, each in its own API row, so `liquidation_id` alone is not unique. */
export const eventKey = (item: EnrichedLiquidation) => `${item.liquidation_id}:${item.marketIds.join("+")}`;
export function filterLiquidations(items: EnrichedLiquidation[], marketId: string, minimum: number, account = "") { return items.filter((item) => (!marketId || item.marketIds.includes(marketId)) && item.notional >= minimum && (!account || item.account_id.toLowerCase().includes(account.toLowerCase()))); }
