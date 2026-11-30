import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Conventions: money is integer paise; quantities are numeric(14,3) in the ingredient's unit;
 * business dates are IST `date` strings (YYYY-MM-DD, after the day cut-off); instants are timestamptz.
 * Every table has RLS enabled with no policies, so Supabase's auto-generated Data API (anon /
 * authenticated roles) cannot read anything. The app connects as the database owner.
 */
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const qty = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" });

export const ROLES = ["owner", "manager", "captain", "cashier", "kitchen", "inventory"] as const;
export type Role = (typeof ROLES)[number];
export const FOOD_TYPES = ["veg", "nonveg", "egg"] as const;
export type FoodType = (typeof FOOD_TYPES)[number];
export const ORDER_TYPES = ["dine_in", "takeaway", "delivery", "online"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export const ORDER_SOURCES = ["pos", "captain", "qr", "swiggy", "zomato", "phone"] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];
export const PAY_MODES = ["cash", "upi", "card", "wallet", "online", "due"] as const;
export type PayMode = (typeof PAY_MODES)[number];
export const UNITS = ["kg", "l", "pc", "pack"] as const;
export type Unit = (typeof UNITS)[number];

export const outlets = pgTable("outlets", {
  id: id(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  fssai: text("fssai").notNull().default(""),
  fssaiExpiry: date("fssai_expiry"),
  billPrefix: text("bill_prefix").notNull(),
  stateCode: text("state_code").notNull().default("09"),
  upiId: text("upi_id").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("outlets_code_uq").on(t.code)]).enableRLS();

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const counters = pgTable("counters", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(0),
}).enableRLS();

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull(),
  outletId: uuid("outlet_id").references(() => outlets.id),
  active: boolean("active").notNull().default(true),
  sessionVersion: integer("session_version").notNull().default(1),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("users_email_uq").on(sql`lower(${t.email})`).where(sql`${t.email} is not null`),
  uniqueIndex("users_phone_uq").on(t.phone).where(sql`${t.phone} is not null`),
]).enableRLS();

export const userSessions = pgTable("user_sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  createdAt: createdAt(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [index("user_sessions_user_idx").on(t.userId)]).enableRLS();

// ---------- Floor ----------
export const floors = pgTable("floors", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
}, (t) => [index("floors_outlet_idx").on(t.outletId)]).enableRLS();

export const tables = pgTable("tables", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  floorId: uuid("floor_id").notNull().references(() => floors.id),
  name: text("name").notNull(),
  seats: integer("seats").notNull().default(4),
  sort: integer("sort").notNull().default(0),
  active: boolean("active").notNull().default(true),
  cleaningSince: timestamp("cleaning_since", { withTimezone: true }),
}, (t) => [index("tables_outlet_idx").on(t.outletId), uniqueIndex("tables_outlet_name_uq").on(t.outletId, t.name)]).enableRLS();

export const stations = pgTable("stations", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  printerName: text("printer_name").notNull().default(""),
  paperWidth: integer("paper_width").notNull().default(80),
  copies: integer("copies").notNull().default(1),
  isDefault: boolean("is_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("stations_outlet_code_uq").on(t.outletId, t.code)]).enableRLS();

// ---------- Menu ----------
export const menuCategories = pgTable("menu_categories", {
  id: id(),
  name: text("name").notNull(),
  stationCode: text("station_code").notNull().default("KITCHEN"),
  sort: integer("sort").notNull().default(0),
  active: boolean("active").notNull().default(true),
}).enableRLS();

export const menuItems = pgTable("menu_items", {
  id: id(),
  categoryId: uuid("category_id").notNull().references(() => menuCategories.id),
  name: text("name").notNull(),
  shortCode: text("short_code").notNull(),
  description: text("description").notNull().default(""),
  foodType: text("food_type", { enum: FOOD_TYPES }).notNull().default("veg"),
  price: integer("price").notNull(),
  taxGroupId: text("tax_group_id").notNull().default("gst5"),
  stationCode: text("station_code"),
  prepMinutes: integer("prep_minutes").notNull().default(15),
  packingCharge: integer("packing_charge").notNull().default(0),
  onAggregators: boolean("on_aggregators").notNull().default(true),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
  tags: text("tags").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("menu_items_code_uq").on(t.shortCode), index("menu_items_cat_idx").on(t.categoryId)]).enableRLS();

export const itemVariants = pgTable("item_variants", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => menuItems.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  price: integer("price").notNull(),
  recipeFactor: numeric("recipe_factor", { precision: 6, scale: 3, mode: "number" }).notNull().default(1),
  sort: integer("sort").notNull().default(0),
}, (t) => [index("item_variants_item_idx").on(t.itemId)]).enableRLS();

export const addonGroups = pgTable("addon_groups", {
  id: id(),
  name: text("name").notNull(),
  minSelect: integer("min_select").notNull().default(0),
  maxSelect: integer("max_select").notNull().default(3),
}).enableRLS();

export const addons = pgTable("addons", {
  id: id(),
  groupId: uuid("group_id").notNull().references(() => addonGroups.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  price: integer("price").notNull().default(0),
  foodType: text("food_type", { enum: FOOD_TYPES }).notNull().default("veg"),
  active: boolean("active").notNull().default(true),
}, (t) => [index("addons_group_idx").on(t.groupId)]).enableRLS();

export const itemAddonGroups = pgTable("item_addon_groups", {
  itemId: uuid("item_id").notNull().references(() => menuItems.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => addonGroups.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.itemId, t.groupId] })]).enableRLS();

export const itemOutlets = pgTable("item_outlets", {
  itemId: uuid("item_id").notNull().references(() => menuItems.id, { onDelete: "cascade" }),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  available: boolean("available").notNull().default(true),
  priceOverride: integer("price_override"),
}, (t) => [primaryKey({ columns: [t.itemId, t.outletId] })]).enableRLS();

// ---------- Customers ----------
export const customers = pgTable("customers", {
  id: id(),
  phone: text("phone").notNull(),
  name: text("name").notNull().default(""),
  email: text("email").notNull().default(""),
  birthday: date("birthday"),
  anniversary: date("anniversary"),
  tags: text("tags").notNull().default(""),
  notes: text("notes").notNull().default(""),
  marketingOk: boolean("marketing_ok").notNull().default(false),
  visits: integer("visits").notNull().default(0),
  spent: integer("spent").notNull().default(0),
  lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
  points: integer("points").notNull().default(0),
  due: integer("due").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("customers_phone_uq").on(t.phone)]).enableRLS();

export const loyaltyLedger = pgTable("loyalty_ledger", {
  id: id(),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  billId: uuid("bill_id"),
  points: integer("points").notNull(),
  kind: text("kind", { enum: ["earn", "redeem", "adjust"] }).notNull(),
  note: text("note").notNull().default(""),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("loyalty_customer_idx").on(t.customerId)]).enableRLS();

// ---------- Orders / KOT ----------
export const orders = pgTable("orders", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  number: integer("number").notNull(),
  businessDate: date("business_date").notNull(),
  type: text("type", { enum: ORDER_TYPES }).notNull(),
  source: text("source", { enum: ORDER_SOURCES }).notNull().default("pos"),
  tableId: uuid("table_id").references(() => tables.id),
  guests: integer("guests").notNull().default(0),
  captainId: uuid("captain_id").references(() => users.id),
  customerId: uuid("customer_id").references(() => customers.id),
  status: text("status", { enum: ["open", "billed", "settled", "cancelled", "merged"] }).notNull().default("open"),
  notes: text("notes").notNull().default(""),
  customerName: text("customer_name").notNull().default(""),
  customerPhone: text("customer_phone").notNull().default(""),
  deliveryAddress: text("delivery_address").notNull().default(""),
  mergedInto: uuid("merged_into"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("orders_table_running_uq").on(t.tableId).where(sql`${t.status} in ('open','billed') and ${t.tableId} is not null`),
  index("orders_outlet_date_idx").on(t.outletId, t.businessDate),
  index("orders_status_idx").on(t.outletId, t.status),
  index("orders_customer_idx").on(t.customerId),
]).enableRLS();

export const kots = pgTable("kots", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  businessDate: date("business_date").notNull(),
  number: integer("number").notNull(),
  stationCode: text("station_code").notNull(),
  kind: text("kind", { enum: ["new", "cancel"] }).notNull().default("new"),
  status: text("status", { enum: ["new", "preparing", "ready", "served", "cancelled"] }).notNull().default("new"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  readyAt: timestamp("ready_at", { withTimezone: true }),
  printedCount: integer("printed_count").notNull().default(0),
}, (t) => [
  uniqueIndex("kots_outlet_date_no_uq").on(t.outletId, t.businessDate, t.number),
  index("kots_order_idx").on(t.orderId),
  index("kots_station_status_idx").on(t.outletId, t.stationCode, t.status),
]).enableRLS();

export const orderItems = pgTable("order_items", {
  id: id(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  itemId: uuid("item_id").notNull().references(() => menuItems.id),
  variantId: uuid("variant_id"),
  name: text("name").notNull(),
  variantName: text("variant_name").notNull().default(""),
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull(),
  addons: jsonb("addons").$type<{ id: string; name: string; price: number }[]>().notNull().default([]),
  addonTotal: integer("addon_total").notNull().default(0),
  notes: text("notes").notNull().default(""),
  stationCode: text("station_code").notNull(),
  taxGroupId: text("tax_group_id").notNull().default("gst5"),
  kotId: uuid("kot_id").references(() => kots.id),
  cancelKotId: uuid("cancel_kot_id"),
  status: text("status", { enum: ["new", "sent", "ready", "served", "cancelled"] }).notNull().default("new"),
  complimentary: boolean("complimentary").notNull().default(false),
  ncReason: text("nc_reason").notNull().default(""),
  cancelReason: text("cancel_reason").notNull().default(""),
  cancelledBy: uuid("cancelled_by"),
  cancelledAfterKot: boolean("cancelled_after_kot").notNull().default(false),
  stockDeducted: boolean("stock_deducted").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_item_idx").on(t.itemId), index("order_items_kot_idx").on(t.kotId)]).enableRLS();

// ---------- Billing ----------
export type TaxSplit = { label: string; rateBp: number; amount: number }[];

export const bills = pgTable("bills", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  number: text("number").notNull(),
  businessDate: date("business_date").notNull(),
  customerId: uuid("customer_id").references(() => customers.id),
  splitLabel: text("split_label").notNull().default(""),
  customerGstin: text("customer_gstin").notNull().default(""),
  subtotal: integer("subtotal").notNull(),
  discount: integer("discount").notNull().default(0),
  discountReason: text("discount_reason").notNull().default(""),
  discountBy: uuid("discount_by"),
  loyaltyPoints: integer("loyalty_points").notNull().default(0),
  loyaltyValue: integer("loyalty_value").notNull().default(0),
  packing: integer("packing").notNull().default(0),
  delivery: integer("delivery").notNull().default(0),
  serviceOptIn: boolean("service_opt_in").notNull().default(false),
  serviceCharge: integer("service_charge").notNull().default(0),
  serviceTax: integer("service_tax").notNull().default(0),
  taxable: integer("taxable").notNull(),
  taxTotal: integer("tax_total").notNull(),
  taxes: jsonb("taxes").$type<TaxSplit>().notNull().default([]),
  roundOff: integer("round_off").notNull().default(0),
  total: integer("total").notNull(),
  paid: integer("paid").notNull().default(0),
  status: text("status", { enum: ["open", "settled", "void"] }).notNull().default("open"),
  taxMode: text("tax_mode", { enum: ["gst", "composition", "unregistered", "eco_9_5"] }).notNull().default("gst"),
  printedCount: integer("printed_count").notNull().default(0),
  modifiedCount: integer("modified_count").notNull().default(0),
  voidReason: text("void_reason").notNull().default(""),
  voidedBy: uuid("voided_by"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  settledAt: timestamp("settled_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("bills_number_uq").on(t.number),
  index("bills_outlet_date_idx").on(t.outletId, t.businessDate),
  index("bills_order_idx").on(t.orderId),
  index("bills_customer_idx").on(t.customerId),
]).enableRLS();

export const billItems = pgTable("bill_items", {
  id: id(),
  billId: uuid("bill_id").notNull().references(() => bills.id, { onDelete: "cascade" }),
  orderItemId: uuid("order_item_id").notNull(),
  name: text("name").notNull(),
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull(),
  amount: integer("amount").notNull(),
  taxGroupId: text("tax_group_id").notNull(),
}, (t) => [index("bill_items_bill_idx").on(t.billId)]).enableRLS();

export const payments = pgTable("payments", {
  id: id(),
  billId: uuid("bill_id").notNull().references(() => bills.id),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  businessDate: date("business_date").notNull(),
  mode: text("mode", { enum: PAY_MODES }).notNull(),
  amount: integer("amount").notNull(),
  reference: text("reference").notNull().default(""),
  kind: text("kind", { enum: ["payment", "refund"] }).notNull().default("payment"),
  createdBy: uuid("created_by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("payments_bill_idx").on(t.billId), index("payments_outlet_date_idx").on(t.outletId, t.businessDate)]).enableRLS();

export const dayCloses = pgTable("day_closes", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  businessDate: date("business_date").notNull(),
  totals: jsonb("totals").notNull().default({}),
  expectedCash: integer("expected_cash").notNull(),
  countedCash: integer("counted_cash").notNull(),
  variance: integer("variance").notNull(),
  note: text("note").notNull().default(""),
  closedBy: uuid("closed_by").references(() => users.id),
  closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
  reopenedAt: timestamp("reopened_at", { withTimezone: true }),
}, (t) => [uniqueIndex("day_closes_outlet_date_uq").on(t.outletId, t.businessDate)]).enableRLS();

export const cashMoves = pgTable("cash_moves", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  businessDate: date("business_date").notNull(),
  kind: text("kind", { enum: ["float", "in", "out"] }).notNull(),
  amount: integer("amount").notNull(),
  reason: text("reason").notNull().default(""),
  by: uuid("by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("cash_moves_outlet_date_idx").on(t.outletId, t.businessDate)]).enableRLS();

// ---------- Online / QR ----------
export type AggItem = { code: string; name: string; qty: number; price: number; variant?: string; notes?: string };

export const aggregatorOrders = pgTable("aggregator_orders", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  platform: text("platform", { enum: ["swiggy", "zomato"] }).notNull(),
  externalId: text("external_id").notNull(),
  status: text("status", { enum: ["placed", "accepted", "rejected", "auto_rejected", "ready", "picked_up", "delivered", "cancelled"] }).notNull().default("placed"),
  items: jsonb("items").$type<AggItem[]>().notNull(),
  customerName: text("customer_name").notNull().default(""),
  instructions: text("instructions").notNull().default(""),
  itemTotal: integer("item_total").notNull(),
  platformFee: integer("platform_fee").notNull().default(0),
  acceptBy: timestamp("accept_by", { withTimezone: true }).notNull(),
  prepMinutes: integer("prep_minutes").notNull().default(20),
  riderName: text("rider_name").notNull().default(""),
  orderId: uuid("order_id").references(() => orders.id),
  rejectReason: text("reject_reason").notNull().default(""),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  readyAt: timestamp("ready_at", { withTimezone: true }),
  pickedAt: timestamp("picked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("agg_platform_ext_uq").on(t.platform, t.externalId), index("agg_outlet_status_idx").on(t.outletId, t.status)]).enableRLS();

export type QrItem = { itemId: string; variantId?: string | null; addonIds?: string[]; qty: number; notes?: string };

export const qrOrders = pgTable("qr_orders", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  tableId: uuid("table_id").notNull().references(() => tables.id),
  items: jsonb("items").$type<QrItem[]>().notNull(),
  guestName: text("guest_name").notNull().default(""),
  guestPhone: text("guest_phone").notNull().default(""),
  status: text("status", { enum: ["pending", "accepted", "rejected"] }).notNull().default("pending"),
  orderId: uuid("order_id").references(() => orders.id),
  rejectReason: text("reject_reason").notNull().default(""),
  ipHash: text("ip_hash").notNull().default(""),
  createdAt: createdAt(),
  decidedBy: uuid("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (t) => [index("qr_orders_outlet_status_idx").on(t.outletId, t.status), index("qr_orders_table_idx").on(t.tableId)]).enableRLS();

export const tableRequests = pgTable("table_requests", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  tableId: uuid("table_id").notNull().references(() => tables.id),
  kind: text("kind", { enum: ["waiter", "bill", "water"] }).notNull(),
  status: text("status", { enum: ["open", "done"] }).notNull().default("open"),
  createdAt: createdAt(),
  doneBy: uuid("done_by"),
}, (t) => [index("table_requests_outlet_idx").on(t.outletId, t.status)]).enableRLS();

// ---------- Inventory ----------
export const suppliers = pgTable("suppliers", {
  id: id(),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  active: boolean("active").notNull().default(true),
}).enableRLS();

export const ingredients = pgTable("ingredients", {
  id: id(),
  name: text("name").notNull(),
  unit: text("unit", { enum: UNITS }).notNull(),
  category: text("category").notNull().default("General"),
  costPerUnit: integer("cost_per_unit").notNull().default(0),
  reorderLevel: qty("reorder_level").notNull().default(0),
  parLevel: qty("par_level").notNull().default(0),
  packSize: qty("pack_size").notNull().default(1),
  leadDays: integer("lead_days").notNull().default(1),
  supplierId: uuid("supplier_id").references(() => suppliers.id),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("ingredients_name_uq").on(t.name)]).enableRLS();

export const stock = pgTable("stock", {
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  ingredientId: uuid("ingredient_id").notNull().references(() => ingredients.id),
  qty: qty("qty").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.outletId, t.ingredientId] })]).enableRLS();

export const recipeLines = pgTable("recipe_lines", {
  id: id(),
  itemId: uuid("item_id").references(() => menuItems.id, { onDelete: "cascade" }),
  addonId: uuid("addon_id").references(() => addons.id, { onDelete: "cascade" }),
  ingredientId: uuid("ingredient_id").notNull().references(() => ingredients.id),
  qty: qty("qty").notNull(),
}, (t) => [index("recipe_item_idx").on(t.itemId), index("recipe_addon_idx").on(t.addonId)]).enableRLS();

export const STOCK_MOVE_KINDS = ["opening", "purchase", "sale", "reversal", "wastage", "count", "transfer_in", "transfer_out"] as const;
export const stockMoves = pgTable("stock_moves", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  ingredientId: uuid("ingredient_id").notNull().references(() => ingredients.id),
  qty: qty("qty").notNull(),
  kind: text("kind", { enum: STOCK_MOVE_KINDS }).notNull(),
  unitCost: integer("unit_cost").notNull().default(0),
  refType: text("ref_type").notNull().default(""),
  refId: text("ref_id").notNull().default(""),
  reason: text("reason").notNull().default(""),
  businessDate: date("business_date").notNull(),
  by: uuid("by"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("stock_moves_outlet_date_idx").on(t.outletId, t.businessDate), index("stock_moves_ing_idx").on(t.ingredientId)]).enableRLS();

export const purchases = pgTable("purchases", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  supplierId: uuid("supplier_id").references(() => suppliers.id),
  invoiceNo: text("invoice_no").notNull().default(""),
  date: date("date").notNull(),
  subtotal: integer("subtotal").notNull(),
  tax: integer("tax").notNull().default(0),
  total: integer("total").notNull(),
  note: text("note").notNull().default(""),
  by: uuid("by"),
  createdAt: createdAt(),
}, (t) => [index("purchases_outlet_date_idx").on(t.outletId, t.date)]).enableRLS();

export const purchaseLines = pgTable("purchase_lines", {
  id: id(),
  purchaseId: uuid("purchase_id").notNull().references(() => purchases.id, { onDelete: "cascade" }),
  ingredientId: uuid("ingredient_id").notNull().references(() => ingredients.id),
  qty: qty("qty").notNull(),
  unitCost: integer("unit_cost").notNull(),
  amount: integer("amount").notNull(),
}, (t) => [index("purchase_lines_purchase_idx").on(t.purchaseId)]).enableRLS();

// ---------- Guests ----------
export const reservations = pgTable("reservations", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  customerId: uuid("customer_id").references(() => customers.id),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  partySize: integer("party_size").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  tableId: uuid("table_id").references(() => tables.id),
  status: text("status", { enum: ["booked", "seated", "no_show", "cancelled"] }).notNull().default("booked"),
  notes: text("notes").notNull().default(""),
  source: text("source").notNull().default("phone"),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
}, (t) => [index("reservations_outlet_at_idx").on(t.outletId, t.at)]).enableRLS();

export const waitlist = pgTable("waitlist", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  partySize: integer("party_size").notNull(),
  quotedMin: integer("quoted_min").notNull().default(15),
  status: text("status", { enum: ["waiting", "notified", "seated", "left"] }).notNull().default("waiting"),
  tableId: uuid("table_id"),
  createdAt: createdAt(),
  seatedAt: timestamp("seated_at", { withTimezone: true }),
}, (t) => [index("waitlist_outlet_idx").on(t.outletId, t.status)]).enableRLS();

// ---------- Staff ----------
export const attendance = pgTable("attendance", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  outletId: uuid("outlet_id").references(() => outlets.id),
  date: date("date").notNull(),
  clockIn: timestamp("clock_in", { withTimezone: true }).notNull(),
  clockOut: timestamp("clock_out", { withTimezone: true }),
  lateMin: integer("late_min").notNull().default(0),
  note: text("note").notNull().default(""),
}, (t) => [uniqueIndex("attendance_user_date_uq").on(t.userId, t.date), index("attendance_date_idx").on(t.date)]).enableRLS();

export const roster = pgTable("roster", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  shiftId: text("shift_id").notNull(),
}, (t) => [uniqueIndex("roster_user_date_uq").on(t.userId, t.date)]).enableRLS();

export const reviews = pgTable("reviews", {
  id: id(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  platform: text("platform").notNull(),
  rating: integer("rating").notNull(),
  author: text("author").notNull().default(""),
  text: text("text").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  reply: text("reply").notNull().default(""),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  /** Set for in-house feedback left on the guest's e-bill (one per bill). */
  billId: uuid("bill_id"),
}, (t) => [index("reviews_outlet_idx").on(t.outletId), uniqueIndex("reviews_bill_uq").on(t.billId).where(sql`${t.billId} is not null`)]).enableRLS();

export const auditLog = pgTable("audit_log", {
  id: id(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: uuid("user_id"),
  userName: text("user_name").notNull().default(""),
  outletId: uuid("outlet_id"),
  action: text("action").notNull(),
  entity: text("entity").notNull().default(""),
  entityId: text("entity_id").notNull().default(""),
  details: jsonb("details").notNull().default({}),
  ip: text("ip").notNull().default(""),
}, (t) => [index("audit_at_idx").on(t.at), index("audit_action_idx").on(t.action), index("audit_user_idx").on(t.userId)]).enableRLS();

export const aiInteractions = pgTable("ai_interactions", {
  id: id(),
  feature: text("feature").notNull(),
  engine: text("engine", { enum: ["rules", "llm"] }).notNull(),
  inputRef: text("input_ref").notNull().default(""),
  output: text("output").notNull().default(""),
  latencyMs: integer("latency_ms").notNull().default(0),
  userId: uuid("user_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
