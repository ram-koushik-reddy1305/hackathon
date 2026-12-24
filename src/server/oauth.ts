import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { apiTokens, oauthClients, oauthCodes, oauthGrants } from "@/db/schema";
import { hashToken } from "./tokens";

/**
 * OAuth 2.1 for the MCP server, so Twiggy can be added as a connector in
 * Claude, ChatGPT and other MCP clients: the user logs in on Twiggy, says yes
 * on a consent page, and the app gets a token for their account. It's the
 * authorization flow the MCP spec asks for:
 *
 *   - dynamic client registration (RFC 7591): apps register themselves;
 *   - the authorization code grant with PKCE S256 only (RFC 7636);
 *   - short-lived access tokens, and refresh tokens that rotate on every use;
 *   - tokens bound to this server as the resource (RFC 8707).
 *
 * Codes and tokens are random 256-bit values, stored only as SHA-256 hashes.
 * Access tokens live in api_tokens beside personal tokens, so /mcp checks
 * both the same way. Personal tokens from the Connect page keep working.
 */

export const OAUTH_SCOPE = "twiggy";
export const ACCESS_PREFIX = "tgo_";
const REFRESH_PREFIX = "tgr_";
const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;

/** An OAuth error, with the code and HTTP status the spec gives it. */
export class OAuthFailure extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
  toJSON() {
    return { error: this.error, error_description: this.description };
  }
}

const random = (prefix: string) => `${prefix}${randomBytes(32).toString("base64url")}`;
const sha256url = (s: string) => createHash("sha256").update(s).digest("base64url");
const sameSecret = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/* ------------------------------------------------------ registration */

/** https anywhere; plain http only back to the user's own machine (desktop and CLI clients). */
export function isAllowedRedirect(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

export async function registerClient(db: Db, body: unknown) {
  const meta = (body ?? {}) as Record<string, unknown>;
  const uris = meta.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((u) => typeof u === "string" && isAllowedRedirect(u))) {
    throw new OAuthFailure("invalid_redirect_uri", "redirect_uris must be 1 to 10 https URLs (or http://localhost), without fragments.");
  }
  const method = typeof meta.token_endpoint_auth_method === "string" ? meta.token_endpoint_auth_method : "none";
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) {
    throw new OAuthFailure("invalid_client_metadata", "token_endpoint_auth_method must be none, client_secret_post or client_secret_basic.");
  }
  const grants = Array.isArray(meta.grant_types) ? meta.grant_types : ["authorization_code", "refresh_token"];
  if (!grants.every((g) => g === "authorization_code" || g === "refresh_token")) {
    throw new OAuthFailure("invalid_client_metadata", "Only the authorization_code and refresh_token grants are supported.");
  }
  const name = (typeof meta.client_name === "string" ? meta.client_name : "").replace(/\s+/g, " ").trim().slice(0, 80) || "An MCP app";
  const id = `tc_${randomBytes(12).toString("base64url")}`;
  const secret = method === "none" ? null : random("tcs_");
  await db.insert(oauthClients).values({ id, name, redirectUris: uris as string[], secretHash: secret ? hashToken(secret) : null });
  return {
    client_id: id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris as string[],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: method,
    scope: OAUTH_SCOPE,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
  };
}

/* ----------------------------------------------------- authorization */

export interface AuthorizeRequest {
  client: { id: string; name: string };
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scope: string;
  resource: string | null;
}

/**
 * Check an authorization request. Problems with the client or redirect URI
 * are shown on our page (never redirected, which would make us an open
 * redirector); the rest go back to the app as OAuth errors.
 */
export async function checkAuthorizeRequest(
  db: Db,
  params: URLSearchParams,
  origin: string,
): Promise<{ ok: true; request: AuthorizeRequest } | { ok: false; error: string; description: string; redirectTo?: string }> {
  const clientId = params.get("client_id") ?? "";
  const [client] = clientId ? await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1) : [];
  if (!client) return { ok: false, error: "invalid_client", description: "This app isn't registered with Twiggy. Try connecting again from the app." };
  const asked = params.get("redirect_uri");
  const redirectUri = asked ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null);
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return { ok: false, error: "invalid_request", description: "The app sent a return address it didn't register. Try connecting again from the app." };
  }
  const state = params.get("state");
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (state) u.searchParams.set("state", state);
    u.searchParams.set("iss", origin);
    return { ok: false as const, error, description, redirectTo: u.toString() };
  };
  if (params.get("response_type") !== "code") return back("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) {
    return back("invalid_request", "PKCE is required: code_challenge with code_challenge_method=S256.");
  }
  const resource = params.get("resource");
  if (resource && !isOurResource(resource, origin)) return back("invalid_target", `This server is ${origin}/mcp.`);
  return { ok: true, request: { client: { id: client.id, name: client.name }, redirectUri, state, codeChallenge: challenge, scope: OAUTH_SCOPE, resource } };
}

/** The MCP endpoint, with or without a trailing slash, or the bare origin. */
export function isOurResource(resource: string, origin: string): boolean {
  const r = resource.replace(/\/+$/, "");
  return r === `${origin}/mcp` || r === origin;
}

/** After the user says yes: a one-time code to send back to the app. */
export async function issueCode(db: Db, userId: string, req: AuthorizeRequest, origin: string): Promise<string> {
  const code = random("tga_");
  await db.insert(oauthCodes).values({
    codeHash: hashToken(code),
    clientId: req.client.id,
    userId,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    scope: req.scope,
    resource: req.resource,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  const u = new URL(req.redirectUri);
  u.searchParams.set("code", code);
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin); // RFC 9207: says which server answered
  return u.toString();
}

export function deniedRedirect(req: AuthorizeRequest, origin: string): string {
  const u = new URL(req.redirectUri);
  u.searchParams.set("error", "access_denied");
  u.searchParams.set("error_description", "The user said no.");
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin);
  return u.toString();
}

/* ------------------------------------------------------------- tokens */

async function authenticateClient(db: Db, form: URLSearchParams, basic: { id: string; secret: string } | null) {
  const clientId = basic?.id ?? form.get("client_id") ?? "";
  const [client] = clientId ? await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1) : [];
  if (!client) throw new OAuthFailure("invalid_client", "Unknown client.", 401);
  if (client.secretHash) {
    const secret = basic?.secret ?? form.get("client_secret") ?? "";
    if (!secret || !sameSecret(hashToken(secret), client.secretHash)) throw new OAuthFailure("invalid_client", "Wrong client secret.", 401);
  }
  return client;
}

async function issueTokens(db: Db, grant: { id: string; userId: string; clientName: string }, refreshToken: string) {
  const access = random(ACCESS_PREFIX);
  await db.insert(apiTokens).values({
    id: `tok_${randomBytes(8).toString("base64url")}`,
    userId: grant.userId,
    name: grant.clientName.slice(0, 60),
    tokenHash: hashToken(access),
    prefix: access.slice(0, 12),
    grantId: grant.id,
    expiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refreshToken, scope: OAUTH_SCOPE };
}

/** The token endpoint: trade a code (with its PKCE verifier) or a refresh token for tokens. */
export async function exchangeToken(db: Db, form: URLSearchParams, basic: { id: string; secret: string } | null, origin: string) {
  const client = await authenticateClient(db, form, basic);
  const grantType = form.get("grant_type");

  if (grantType === "authorization_code") {
    const code = form.get("code") ?? "";
    const verifier = form.get("code_verifier") ?? "";
    // Mark it used in the same statement that finds it, so a code works once even under a race.
    const [row] = code
      ? await db
          .update(oauthCodes)
          .set({ usedAt: new Date() })
          .where(and(eq(oauthCodes.codeHash, hashToken(code)), isNull(oauthCodes.usedAt), gt(oauthCodes.expiresAt, new Date())))
          .returning()
      : [];
    if (!row || row.clientId !== client.id) throw new OAuthFailure("invalid_grant", "The code is wrong, used or expired.");
    const redirect = form.get("redirect_uri");
    if (redirect && redirect !== row.redirectUri) throw new OAuthFailure("invalid_grant", "redirect_uri doesn't match the authorization request.");
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || sha256url(verifier) !== row.codeChallenge) {
      throw new OAuthFailure("invalid_grant", "The PKCE code_verifier doesn't match the code_challenge.");
    }
    const resource = form.get("resource");
    if (resource && !isOurResource(resource, origin)) throw new OAuthFailure("invalid_target", `This server is ${origin}/mcp.`);
    const refresh = random(REFRESH_PREFIX);
    const id = `grt_${randomBytes(10).toString("base64url")}`;
    await db.insert(oauthGrants).values({
      id,
      userId: row.userId,
      clientId: client.id,
      scope: row.scope,
      refreshHash: hashToken(refresh),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });
    return issueTokens(db, { id, userId: row.userId, clientName: client.name }, refresh);
  }

  if (grantType === "refresh_token") {
    const presented = form.get("refresh_token") ?? "";
    const next = random(REFRESH_PREFIX);
    // Rotate: the old refresh token stops working the moment it's used.
    const [grant] = presented
      ? await db
          .update(oauthGrants)
          .set({ refreshHash: hashToken(next), refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS), lastUsedAt: new Date() })
          .where(
            and(
              eq(oauthGrants.refreshHash, hashToken(presented)),
              eq(oauthGrants.clientId, client.id),
              isNull(oauthGrants.revokedAt),
              gt(oauthGrants.refreshExpiresAt, new Date()),
            ),
          )
          .returning()
      : [];
    if (!grant) throw new OAuthFailure("invalid_grant", "The refresh token is wrong, expired or revoked.");
    return issueTokens(db, { id: grant.id, userId: grant.userId, clientName: client.name }, next);
  }

  throw new OAuthFailure("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

/* --------------------------------------------- the user's connected apps */

export async function listConnectedApps(db: Db, userId: string) {
  const rows = await db
    .select({ id: oauthGrants.id, name: oauthClients.name, createdAt: oauthGrants.createdAt, lastUsedAt: oauthGrants.lastUsedAt })
    .from(oauthGrants)
    .innerJoin(oauthClients, eq(oauthClients.id, oauthGrants.clientId))
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
    .orderBy(desc(oauthGrants.createdAt));
  return rows.map((r) => ({ id: r.id, name: r.name, connected_at: r.createdAt.toISOString(), last_used_at: r.lastUsedAt?.toISOString() ?? null }));
}

/** Disconnect an app: its refresh token and every access token it holds stop working now. */
export async function disconnectApp(db: Db, userId: string, grantId: string): Promise<boolean> {
  const now = new Date();
  const [grant] = await db
    .update(oauthGrants)
    .set({ revokedAt: now })
    .where(and(eq(oauthGrants.id, grantId), eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
    .returning();
  if (!grant) return false;
  await db.update(apiTokens).set({ revokedAt: now }).where(and(eq(apiTokens.grantId, grantId), isNull(apiTokens.revokedAt)));
  return true;
}

/* ------------------------------------------------------------ metadata */

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    scopes_supported: [OAUTH_SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/connect`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Twiggy",
    resource_documentation: `${origin}/connect`,
  };
}

/** For browser-based MCP clients (like the MCP Inspector), which read these endpoints cross-origin. */
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
  "access-control-max-age": "86400",
};

/** Access tokens: unexpired, unrevoked, and from a grant that's still connected. */
export async function resolveAccessToken(db: Db, token: string): Promise<string | null> {
  if (!token.startsWith(ACCESS_PREFIX) || token.length < 40) return null;
  const [row] = await db
    .select({ userId: apiTokens.userId })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, new Date())))
    .limit(1);
  return row?.userId ?? null;
}
