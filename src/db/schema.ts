import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const dietEnum = pgEnum("diet", ["veg", "eggetarian", "jain", "nonveg"]);

/* ---------------------------------------------------------------- catalog */

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(), // "R001", kept exactly as in the dataset
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    /** Exactly as received. Untrusted; never sent to a model. */
    descriptionRaw: text("description_raw").notNull(),
    /** Sanitized at seed time. The only description any API or tool returns. */
    description: text("description").notNull(),
    contentFlags: text("content_flags").array().notNull().default(sql`'{}'::text[]`),
    lat: real("lat").notNull(),
    lng: real("lng").notNull(),
    rating: real("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [index("restaurants_city_idx").on(t.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // "D0001"
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
  },
  (t) => [index("dishes_restaurant_idx").on(t.restaurantId)],
);

/* ------------------------------------------------------------- people */

const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/**
 * Login tables used by Better Auth. Property names (camelCase) must match
 * Better Auth's field names; the columns themselves are snake_case.
 */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    /** Password hash (scrypt), set by Better Auth. Never a plain password. */
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

const userRef = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const profiles = pgTable("profiles", {
  userId: userRef().primaryKey(),
  displayName: text("display_name").notNull(),
  city: text("city").notNull(),
  addressLabel: text("address_label").notNull(),
  addressLine: text("address_line").notNull().default(""),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  diet: dietEnum("diet").notNull(),
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  avoidTerms: text("avoid_terms").array().notNull().default(sql`'{}'::text[]`),
  budget: integer("budget").notNull().default(500),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Personal access tokens for MCP clients. Only a SHA-256 hash is stored. */
/* ---------------------------------------------- OAuth for connectors */

/** Apps that registered themselves to connect (RFC 7591 dynamic client registration), e.g. Claude or ChatGPT. */
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  /** Chosen by the client: untrusted text, shown to users as-is. */
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  /** Only for clients that asked for a secret (client_secret_post or _basic); public clients use PKCE alone. */
  secretHash: text("secret_hash"),
  createdAt: createdAt(),
});

/** One-time authorization codes, bound to the client, redirect URI and PKCE challenge. Only a hash is stored. */
export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: userRef(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope").notNull(),
  resource: text("resource"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** A user's permission for one connected app: holds the (rotating) refresh token. Revoking it disconnects the app. */
export const oauthGrants = pgTable(
  "oauth_grants",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    refreshHash: text("refresh_hash").notNull().unique(),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("oauth_grants_user_idx").on(t.userId)],
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** First characters, shown in the UI so users can tell tokens apart. */
    prefix: text("prefix").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Set for access tokens issued over OAuth to a connected app; null for personal tokens. */
    grantId: text("grant_id").references(() => oauthGrants.id, { onDelete: "cascade" }),
    /** OAuth access tokens expire; personal tokens don't. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [index("api_tokens_user_idx").on(t.userId)],
);

/** Tastes and habits the user asked an assistant to remember ("likes it extra spicy"). Never diet or allergies. */
export const preferences = pgTable(
  "preferences",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    note: text("note").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("preferences_user_idx").on(t.userId)],
);

/* ------------------------------------------------------- cart & orders */

/** One active cart per user, holding dishes from one restaurant. */
export const carts = pgTable("carts", {
  userId: userRef().primaryKey(),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: userRef(),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dishId] })],
);

/** "Order with friends": the host shares a link; friends add their own dishes from the same restaurant. */
export const groupOrders = pgTable(
  "group_orders",
  {
    code: text("code").primaryKey(),
    hostUserId: text("host_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when the host orders, stops sharing or switches restaurant. */
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** The order it became, if the host placed it: friends' pages follow its progress. */
    orderId: text("order_id").references(() => orders.id),
  },
  (t) => [index("group_orders_host_idx").on(t.hostUserId)],
);

/** A friend's dishes in a group order, checked against the friend's own diet and allergies. */
export const groupItems = pgTable(
  "group_items",
  {
    code: text("code")
      .notNull()
      .references(() => groupOrders.code, { onDelete: "cascade" }),
    userId: userRef(),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.code, t.userId, t.dishId] })],
);

export interface OrderLine {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
}

/** Everything the user saw in the preview. An order is created from this, never from the live cart. */
export interface PreviewSnapshot {
  restaurant: { id: string; name: string; city: string };
  lines: OrderLine[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  address: { label: string; line: string; lat: number; lng: number };
  prepMinutes: number;
  travelMinutes: number;
  waitMinutes: number;
  etaMinutes: number;
  scheduledFor: string | null; // ISO time if the restaurant opens later
  warnings: string[];
  /** Set when the restaurant is in another city: how far, and how long delivery takes. */
  deliveryNote?: string | null;
}

/** A preview_order result. Its id is the confirmation id that place_order requires. */
export const orderPreviews = pgTable(
  "order_previews",
  {
    id: text("id").primaryKey(), // "cnf_..."
    userId: userRef(),
    restaurantId: text("restaurant_id").notNull(),
    cartFingerprint: text("cart_fingerprint").notNull(),
    snapshot: jsonb("snapshot").$type<PreviewSnapshot>().notNull(),
    total: integer("total").notNull(),
    warnings: text("warnings").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    orderId: text("order_id"),
  },
  (t) => [index("order_previews_user_idx").on(t.userId)],
);

/**
 * Orders. There is no status column: status is computed from placed_at and the
 * prep/travel minutes by the simulator (src/domain/lifecycle.ts).
 */
export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(), // "ord_..."
    userId: userRef(),
    restaurantId: text("restaurant_id").notNull(),
    /** Unique: one confirmation id can produce at most one order. */
    previewId: text("preview_id").notNull().unique(),
    lines: jsonb("lines").$type<OrderLine[]>().notNull(),
    subtotal: integer("subtotal").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    total: integer("total").notNull(),
    address: jsonb("address").$type<PreviewSnapshot["address"]>().notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    travelMinutes: integer("travel_minutes").notNull(),
    waitMinutes: integer("wait_minutes").notNull().default(0),
    etaMinutes: integer("eta_minutes").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
  },
  (t) => [index("orders_user_idx").on(t.userId, t.placedAt)],
);

/* ------------------------------------------------------- observability */

/** Every tool call from MCP clients and Genie. Feeds the trace UI and the evals. */
export const toolCalls = pgTable(
  "tool_calls",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    source: text("source").notNull(), // "mcp" | "genie" | "rest"
    tool: text("tool").notNull(),
    input: jsonb("input"),
    ok: boolean("ok").notNull(),
    errorCode: text("error_code"),
    latencyMs: integer("latency_ms").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("tool_calls_user_idx").on(t.userId, t.createdAt)],
);

/**
 * Request counters for rate limits (server/rate-limit.ts): one row per key,
 * such as "chat:<user id>" or "eval-token:<ip>", counting the current fixed window.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});
