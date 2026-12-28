import { describe, expect, it } from "vitest";
import { normalizeLiquidation, type IndexerLiquidation } from "./api";
import { countLiquidations, enrich, eventKey, filterLiquidations, positionLabel } from "./liquidations";

describe("normalizeLiquidation", () => {
  it("maps the current indexer liquidation schema to a displayable position", () => {
    expect(normalizeLiquidation({
      liquidation_id: 116,
      account_id: "0xaccount",
      created_at_ms: 1794380616661,
      market_id: "zec",
      mark_price: "966.82",
      position_before: { direction: "Long", size: "0.032" },
      outcome: "Takeover",
      outcome_detail: { liquidator_id: "0xliquidator", size: "0.032", price: "966.82" },
    })).toEqual({
      liquidation_id: 116,
      account_id: "0xaccount",
      liquidator_id: "0xliquidator",
      created_at_ms: 1794380616661,
      positions: [{ market_id: "zec", direction: "Long", size: "0.032", price: "966.82" }],
    });
  });

  it("preserves the legacy nested positions schema", () => {
    const event = { liquidation_id: 1, account_id: "0xaccount", liquidator_id: "0xliquidator", created_at_ms: 1, positions: [{ market_id: "btc", size: "1" }] };
    expect(normalizeLiquidation(event)).toBe(event);
  });
});

// Rows follow the shape of real `/api/v1/liquidations` responses. All identifiers are fictional.
const row: IndexerLiquidation = {
  liquidation_id: 501,
  market_id: "0xmarket-zec",
  account_id: "0xfictional-account",
  margin_group: "Cross",
  trigger: "Requested",
  requested_by: null,
  mark_price: "407.926",
  position_before: { direction: "Short", size: "0.3", revision: 21 },
  position_after: { direction: "Short", size: "0.1", revision: 22 },
  outcome: "OnBook",
  outcome_detail: { filled: "0.2" },
  trades: [{ trade_id: 1, size: "0.2", price: "408.14" }],
  average_price: "408.14",
  filled_value: "81.628",
  created_at_ms: 1798235705822,
};
const takeover: IndexerLiquidation = {
  ...row,
  liquidation_id: 502,
  mark_price: "66.541",
  position_before: { direction: "Long", size: "103.37", revision: 6 },
  position_after: { direction: null, size: "0", revision: 7 },
  outcome: "Takeover",
  outcome_detail: { liquidator_id: "0xfictional-liquidator", size: "103.37", price: "66.541" },
  trades: [{ trade_id: 2, size: "103.37", price: "66.541" }],
  average_price: "66.541",
  filled_value: "6878.34317",
};
const cancelled: IndexerLiquidation = {
  ...row,
  liquidation_id: 503,
  trigger: "OwnOrder",
  position_before: { direction: "Long", size: "5", revision: 4 },
  position_after: { direction: "Long", size: "5", revision: 4 },
  outcome: "OrdersCancelled",
  outcome_detail: null,
  trades: [],
  average_price: null,
  filled_value: null,
};

describe("flat indexer rows", () => {
  it("counts only the filled part of a partial on-book liquidation", () => {
    const event = normalizeLiquidation(row);
    expect(event.positions).toEqual([{ market_id: "0xmarket-zec", direction: "Short", size: "0.2", price: "408.14", notional: "81.628" }]);
    expect(enrich(event, new Map([["0xmarket-zec", 9999]])).notional).toBe(81.628);
  });

  it("counts the whole position of a takeover", () => {
    const event = normalizeLiquidation(takeover);
    expect(event.liquidator_id).toBe("0xfictional-liquidator");
    expect(event.positions).toEqual([{ market_id: "0xmarket-zec", direction: "Long", size: "103.37", price: "66.541", notional: "6878.34317" }]);
    expect(enrich(event).notional).toBe(6878.34317);
    expect(positionLabel(event)).toBe("1 POSITION");
    expect(positionLabel({ positions: [...event.positions, ...event.positions] })).toBe("2 POSITIONS");
  });

  it.each([400, NaN])("values cancelled orders at 0 when the market price is %s", (price) => {
    expect(enrich(normalizeLiquidation(cancelled), new Map([["0xmarket-zec", price]])).notional).toBe(0);
  });

  it("accepts cancelled orders without any position state", () => {
    const event = enrich(normalizeLiquidation({ ...cancelled, mark_price: null, position_before: null, position_after: null }));
    expect(event.notional).toBe(0);
    expect(event.directions).toEqual(["Orders cancelled"]);
    expect(positionLabel(event)).toBe("NO POSITION CLOSED");
  });

  it("keeps two markets sharing one liquidation id as separate events with unique keys", () => {
    const events = [takeover, { ...takeover, market_id: "0xmarket-near", filled_value: "100" }].map((item) => enrich(normalizeLiquidation(item)));
    expect(new Set(events.map(eventKey)).size).toBe(2);
    expect(countLiquidations(events)).toBe(1);
    expect(filterLiquidations(events, "0xmarket-near", 0).map((event) => event.notional)).toEqual([100]);
  });
});
