import { boolean, index, pgTable, serial, smallint, text, timestamp } from "drizzle-orm/pg-core";

export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    rating: smallint("rating").notNull(),
    comment: text("comment").notNull(),
    approved: boolean("approved").notNull().default(false),
    ipHash: text("ip_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("reviews_approved_created_at_idx").on(table.approved, table.createdAt),
  ],
);
