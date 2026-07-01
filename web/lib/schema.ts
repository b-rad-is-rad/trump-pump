import { pgTable, serial, varchar, text, integer, bigint, timestamp, index, jsonb, boolean, uniqueIndex } from "drizzle-orm/pg-core";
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
