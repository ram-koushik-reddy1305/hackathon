import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { setDbForTests } from "@/db/client";
import { apiTokens } from "@/db/schema";
import { clearCatalogCache } from "@/server/catalog";
import {
  checkAuthorizeRequest,
  disconnectApp,
  exchangeToken,
  issueCode,
  listConnectedApps,
  OAuthFailure,
  registerClient,
  resolveAccessToken,
  type AuthorizeRequest,
} from "@/server/oauth";
import { createEvalUser } from "@/server/users";
import { testDb } from "../helpers";

const ORIGIN = "https://twiggy.test";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

async function setup() {
  const db = await testDb();
  const { userId } = await createEvalUser(db, { diet: "veg", city: "Bengaluru" });
  const client = await registerClient(db, { client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" });
  return { db, userId, client };
}

function authorizeParams(clientId: string, challenge: string, extra: Record<string, string> = {}) {
  return new URLSearchParams({
    client_id: clientId,
    redirect_uri: CALLBACK,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
    resource: `${ORIGIN}/mcp`,
    ...extra,
  });
}

async function codeFor(db: Awaited<ReturnType<typeof testDb>>, userId: string, clientId: string, challenge: string) {
  const check = await checkAuthorizeRequest(db, authorizeParams(clientId, challenge), ORIGIN);
  if (!check.ok) throw new Error(check.description);
  const url = new URL(await issueCode(db, userId, check.request as AuthorizeRequest, ORIGIN));
  expect(url.origin + url.pathname).toBe(CALLBACK);
  expect(url.searchParams.get("state")).toBe("xyz");
  expect(url.searchParams.get("iss")).toBe(ORIGIN);
  return url.searchParams.get("code")!;
}

const tokenForm = (fields: Record<string, string>) => new URLSearchParams(fields);
const fails = async (p: Promise<unknown>, error: string) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(OAuthFailure);
  expect((e as OAuthFailure).error).toBe(error);
};

beforeAll(async () => {
  setDbForTests(await testDb());
  clearCatalogCache();
});

describe("client registration", () => {
  it("accepts https return addresses and http only to localhost", async () => {
    const db = await testDb();
    await fails(registerClient(db, { redirect_uris: ["http://evil.example/cb"] }), "invalid_redirect_uri");
    await fails(registerClient(db, { redirect_uris: ["https://ok.example/cb#frag"] }), "invalid_redirect_uri");
    await fails(registerClient(db, { redirect_uris: ["javascript:alert(1)"] }), "invalid_redirect_uri");
    await fails(registerClient(db, { redirect_uris: [] }), "invalid_redirect_uri");
    const local = await registerClient(db, { redirect_uris: ["http://localhost:6274/oauth/callback"] });
    expect(local.token_endpoint_auth_method).toBe("none");
    expect(local).not.toHaveProperty("client_secret");
    const confidential = await registerClient(db, { redirect_uris: [CALLBACK], token_endpoint_auth_method: "client_secret_post" });
    expect(confidential.client_secret).toMatch(/^tcs_/);
  });
});

describe("authorization requests", () => {
  it("never redirects to an address the client didn't register", async () => {
    const { db, client } = await setup();
    const { challenge } = pkce();
    const unknown = await checkAuthorizeRequest(db, authorizeParams("tc_nope", challenge), ORIGIN);
    expect(unknown).toMatchObject({ ok: false, error: "invalid_client" });
    expect(unknown).not.toHaveProperty("redirectTo");
    const elsewhere = await checkAuthorizeRequest(db, authorizeParams(client.client_id, challenge, { redirect_uri: "https://evil.example/cb" }), ORIGIN);
    expect(elsewhere.ok).toBe(false);
    expect(elsewhere).not.toHaveProperty("redirectTo");
  });

  it("requires PKCE with S256, and this server as the resource", async () => {
    const { db, client } = await setup();
    const { challenge } = pkce();
    const plain = await checkAuthorizeRequest(db, authorizeParams(client.client_id, challenge, { code_challenge_method: "plain" }), ORIGIN);
    expect(plain).toMatchObject({ ok: false, error: "invalid_request" });
    expect((plain as { redirectTo: string }).redirectTo).toMatch(/^https:\/\/claude\.ai\/.*error=invalid_request.*state=xyz/);
    const other = await checkAuthorizeRequest(db, authorizeParams(client.client_id, challenge, { resource: "https://other.example/mcp" }), ORIGIN);
    expect(other).toMatchObject({ ok: false, error: "invalid_target" });
  });
});

describe("tokens", () => {
  it("trades a code and its PKCE verifier for tokens, once", async () => {
    const { db, userId, client } = await setup();
    const { verifier, challenge } = pkce();
    const code = await codeFor(db, userId, client.client_id, challenge);
    const form = { grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id, redirect_uri: CALLBACK, resource: `${ORIGIN}/mcp` };

    const tokens = await exchangeToken(db, tokenForm(form), null, ORIGIN);
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "twiggy" });
    expect(tokens.access_token).toMatch(/^tgo_/);
    expect(await resolveAccessToken(db, tokens.access_token)).toBe(userId);
    // A code works once.
    await fails(exchangeToken(db, tokenForm(form), null, ORIGIN), "invalid_grant");
  });

  it("refuses a wrong verifier, and the code is spent after that try", async () => {
    const { db, userId, client } = await setup();
    const { verifier, challenge } = pkce();
    const code = await codeFor(db, userId, client.client_id, challenge);
    const base = { grant_type: "authorization_code", code, client_id: client.client_id, redirect_uri: CALLBACK };
    await fails(exchangeToken(db, tokenForm({ ...base, code_verifier: pkce().verifier }), null, ORIGIN), "invalid_grant");
    await fails(exchangeToken(db, tokenForm({ ...base, code_verifier: verifier }), null, ORIGIN), "invalid_grant");
  });

  it("refuses a code sent by a different client or to a different address", async () => {
    const { db, userId, client } = await setup();
    const other = await registerClient(db, { client_name: "Other", redirect_uris: ["https://other.example/cb"] });
    const { verifier, challenge } = pkce();
    const code = await codeFor(db, userId, client.client_id, challenge);
    await fails(exchangeToken(db, tokenForm({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: other.client_id }), null, ORIGIN), "invalid_grant");
    const code2 = await codeFor(db, userId, client.client_id, challenge);
    await fails(
      exchangeToken(db, tokenForm({ grant_type: "authorization_code", code: code2, code_verifier: verifier, client_id: client.client_id, redirect_uri: "https://claude.ai/elsewhere" }), null, ORIGIN),
      "invalid_grant",
    );
  });

  it("rotates refresh tokens: each works once", async () => {
    const { db, userId, client } = await setup();
    const { verifier, challenge } = pkce();
    const code = await codeFor(db, userId, client.client_id, challenge);
    const first = await exchangeToken(db, tokenForm({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id }), null, ORIGIN);
    const second = await exchangeToken(db, tokenForm({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: client.client_id }), null, ORIGIN);
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(await resolveAccessToken(db, second.access_token)).toBe(userId);
    await fails(exchangeToken(db, tokenForm({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: client.client_id }), null, ORIGIN), "invalid_grant");
  });

  it("expires access tokens, and disconnecting an app revokes everything it holds", async () => {
    const { db, userId, client } = await setup();
    const { verifier, challenge } = pkce();
    const code = await codeFor(db, userId, client.client_id, challenge);
    const t = await exchangeToken(db, tokenForm({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id }), null, ORIGIN);
    const apps = await listConnectedApps(db, userId);
    expect(apps.map((a) => a.name)).toEqual(["Claude"]);

    expect(await disconnectApp(db, userId, apps[0].id)).toBe(true);
    expect(await resolveAccessToken(db, t.access_token)).toBeNull();
    await fails(exchangeToken(db, tokenForm({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: client.client_id }), null, ORIGIN), "invalid_grant");
    expect(await listConnectedApps(db, userId)).toEqual([]);

    // Expiry, with a fresh grant.
    const code2 = await codeFor(db, userId, client.client_id, challenge);
    const t2 = await exchangeToken(db, tokenForm({ grant_type: "authorization_code", code: code2, code_verifier: verifier, client_id: client.client_id }), null, ORIGIN);
    await db.update(apiTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(apiTokens.prefix, t2.access_token.slice(0, 12)));
    expect(await resolveAccessToken(db, t2.access_token)).toBeNull();
  });

  it("checks the secret of a confidential client", async () => {
    const { db, userId } = await setup();
    const c = await registerClient(db, { client_name: "Server app", redirect_uris: [CALLBACK], token_endpoint_auth_method: "client_secret_post" });
    const { verifier, challenge } = pkce();
    const code = await codeFor(db, userId, c.client_id, challenge);
    const form = { grant_type: "authorization_code", code, code_verifier: verifier, client_id: c.client_id };
    await fails(exchangeToken(db, tokenForm({ ...form, client_secret: "tcs_wrong" }), null, ORIGIN), "invalid_client");
    const code2 = await codeFor(db, userId, c.client_id, challenge);
    const ok = await exchangeToken(db, tokenForm({ ...form, code: code2 }), { id: c.client_id, secret: c.client_secret! }, ORIGIN);
    expect(ok.access_token).toMatch(/^tgo_/);
  });
});
