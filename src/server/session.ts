import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

/**
 * The signed-in user for a page, from the session cookie. Pages call this
 * inside a <Suspense> boundary: with Cache Components a cookie read can't be
 * part of the prerendered shell.
 */
export async function currentUser(): Promise<SessionUser | null> {
  const h = await headers();
  try {
    const auth = await getAuth();
    const s = await auth.api.getSession({ headers: h });
    return s ? { id: s.user.id, name: s.user.name, email: s.user.email } : null;
  } catch (e) {
    // A broken auth setup shouldn't take public pages down with it; treat it as signed out.
    console.error("Session lookup failed:", e);
    return null;
  }
}

export async function requireUser(next: string): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}
