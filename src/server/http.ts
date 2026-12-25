import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { getDb } from "@/db/client";
import { isTwiggyError, TwiggyError } from "@/domain/errors";
import { recordCall } from "./audit";
import { sessionUserId } from "./auth";
import { createContext, type Ctx } from "./context";
import { resolveToken } from "./tokens";

/** Turn any thrown error into a JSON response with a stable shape. */
export function errorResponse(e: unknown): Response {
  // Next.js signals "render this route at request time" by throwing; let those through.
  unstable_rethrow(e);
  if (isTwiggyError(e)) {
    const retry = e.code === "RATE_LIMITED" ? e.details?.retry_after_s : undefined;
    return Response.json({ error: e.toJSON() }, { status: e.httpStatus, headers: typeof retry === "number" ? { "retry-after": String(retry) } : undefined });
  }
  if (e instanceof ZodError) {
    const err = new TwiggyError("VALIDATION_ERROR", "The request is invalid.", {
      issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return Response.json({ error: err.toJSON() }, { status: 400 });
  }
  console.error(e);
  return Response.json({ error: { code: "INTERNAL", message: "Something went wrong on our side." } }, { status: 500 });
}

/** Who is calling: a personal access token (MCP clients, scripts) or the browser session cookie. */
export async function authenticate(req: Request): Promise<string> {
  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    const userId = await resolveToken(await getDb(), header.slice(7).trim());
    if (userId) return userId;
    throw new TwiggyError("UNAUTHENTICATED", "That token is invalid or revoked.");
  }
  const userId = await sessionUserId(req.headers);
  if (userId) return userId;
  throw new TwiggyError("UNAUTHENTICATED", "Sign in, or send a Twiggy token as a bearer token.");
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new TwiggyError("VALIDATION_ERROR", "The request body must be JSON.");
  }
}

/**
 * Wrap a REST operation: authenticate, build the context, run it under the
 * audit log, and map errors to JSON.
 */
export function commerceRoute<P>(tool: string, run: (ctx: Ctx, req: Request, params: P) => unknown) {
  return async (req: Request, routeCtx?: { params: Promise<P> }) => {
    try {
      const userId = await authenticate(req);
      const ctx = await createContext(userId);
      const params = (routeCtx ? await routeCtx.params : {}) as P;
      const result = await recordCall(ctx.db, { userId, source: "rest", tool, input: params }, async () => run(ctx, req, params));
      return Response.json(result);
    } catch (e) {
      return errorResponse(e);
    }
  };
}
