import { pgTable, serial, varchar, text, integer, bigint, timestamp, index, jsonb, boolean, uniqueIndex, doublePrecision } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const signals = pgTable(
  "signals",
  {
    id: serial("id").primaryKey(),
    ticker: varchar("ticker", { length: 10 }).notNull(),
    trigger: varchar("trigger", { length: 50 }).notNull(), // endorsement, stock_purchase, stock_sell, executive_order, tariff_action, calendar_event, convergence
    lastEventDate: timestamp("last_event_date", { withTimezone: true }).notNull(),
    title: varchar("title", { length: 500 }).notNull(),
    details: text("details").notNull(),
    level: integer("level").notNull().default(0), // 0=feed only, 1=filing summary, 2=endorsement, 3=convergence
    sourceEventKeys: text("source_event_keys"), // JSON array of DynamoDB keys that generated this signal
    sourceEvents: jsonb("source_events"), // Structured array of event details for UI rendering
    companyName: varchar("company_name", { length: 200 }),
    hasStock: boolean("has_stock").notNull().default(false),
    hasEndorsement: boolean("has_endorsement").notNull().default(false),
    // Trump's net position in whole dollars (purchases − sales). Positive = net
    // buyer, negative = net seller, null/0 = no disclosed trades.
    netPosition: bigint("net_position", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_signals_ticker_unique").on(table.ticker),
    index("idx_signals_last_event_date").on(table.lastEventDate),
    index("idx_signals_level").on(table.level),
    index("idx_signals_net_position").on(table.netPosition),
    index("idx_signals_fts").using(
      "gin",
      sql`to_tsvector('english', ${table.title} || ' ' || ${table.details})`
    ),
  ]
);

export type Signal = typeof signals.$inferSelect;
export type NewSignal = typeof signals.$inferInsert;

// Outcome ledger: an immutable snapshot per alertable moment (new signal or
// level upgrade), written by the signal-emitter Lambda. Forward prices are
// filled by the nightly outcome-tracker Lambda as each window matures, so
// signal classes can be graded on excess return vs SPY. Rows with
// reconstructed = true were replayed from event history rather than recorded
// live, and must be kept distinguishable in any public scorecard.
// DDL is owned by scripts/backfill-signal-snapshots.ts; keep the two in sync.
export const signalSnapshots = pgTable(
  "signal_snapshots",
  {
    id: serial("id").primaryKey(),
    ticker: varchar("ticker", { length: 10 }).notNull(),
    level: integer("level").notNull(),
    trigger: varchar("trigger", { length: 50 }).notNull(),
    kind: varchar("kind", { length: 10 }).notNull(), // 'new' | 'upgrade' | 'event'
    reconstructed: boolean("reconstructed").notNull().default(false),
    emittedAt: timestamp("emitted_at", { withTimezone: true }).notNull(),
    sourceEventKeys: text("source_event_keys"), // JSON array of DynamoDB keys
    entryPrice: doublePrecision("entry_price"),
    spyEntryPrice: doublePrecision("spy_entry_price"),
    price1d: doublePrecision("price_1d"),
    price7d: doublePrecision("price_7d"),
    price30d: doublePrecision("price_30d"),
    // 60d matches the signal-emitter's SIGNAL_WINDOW_DAYS: grades the signal
    // over exactly the period the ranking considered it alive.
    price60d: doublePrecision("price_60d"),
    spyPrice1d: doublePrecision("spy_price_1d"),
    spyPrice7d: doublePrecision("spy_price_7d"),
    spyPrice30d: doublePrecision("spy_price_30d"),
    spyPrice60d: doublePrecision("spy_price_60d"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_snapshots_ticker").on(table.ticker),
    index("idx_snapshots_emitted_at").on(table.emittedAt),
  ]
);

export type SignalSnapshot = typeof signalSnapshots.$inferSelect;
