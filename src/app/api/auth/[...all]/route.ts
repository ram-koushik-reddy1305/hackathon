import { getAuth } from "@/server/auth";

/** Sign-up, sign-in, sign-out and session endpoints, handled by Better Auth. */
async function handler(req: Request) {
  const auth = await getAuth();
  return auth.handler(req);
}

export { handler as GET, handler as POST };
