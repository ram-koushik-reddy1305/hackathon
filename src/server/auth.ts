import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/db/client";
import { account, session, user, verification } from "@/db/schema";

/** The site's public URL: explicit setting, else Vercel's production domain, else localhost. */
export function siteUrl(): string {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

function createAuth(db: Awaited<ReturnType<typeof getDb>>) {
  const extraOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter((h): h is string => Boolean(h))
    .map((h) => `https://${h}`);
  return betterAuth({
    baseURL: siteUrl(),
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: [siteUrl(), ...extraOrigins],
    // Postgres via Drizzle. No transactions needed, which suits Neon's HTTP driver.
    database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
    // Email + password; Better Auth hashes passwords with scrypt and keeps sessions in
    // the database behind an httpOnly cookie.
    emailAndPassword: { enabled: true, minPasswordLength: 8, autoSignIn: true },
    session: { expiresIn: 60 * 60 * 24 * 7 },
    databaseHooks: {
      session: {
        create: {
          // The shared demo account starts each sign-in with an empty cart (see resetDemoCartOnSignIn).
          // Never blocks a sign-in: a failure here is logged and ignored.
          after: async (s) => {
            try {
              const { resetDemoCartOnSignIn } = await import("./users");
              await resetDemoCartOnSignIn(db, s.userId);
            } catch (e) {
              console.error("[auth] demo reset failed:", e instanceof Error ? e.message : e);
            }
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
let authPromise: Promise<Auth> | null = null;

/** Created lazily because the database connection is set up lazily. */
export function getAuth(): Promise<Auth> {
  authPromise ??= getDb().then(createAuth);
  return authPromise;
}

/** The signed-in user id from the session cookie, or null. */
export async function sessionUserId(headers: Headers): Promise<string | null> {
  const auth = await getAuth();
  const s = await auth.api.getSession({ headers });
  return s?.user.id ?? null;
}
