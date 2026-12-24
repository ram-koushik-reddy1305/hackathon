import { getDb } from "@/db/client";
import { sessionUserId } from "@/server/auth";
import { checkAuthorizeRequest, deniedRedirect, issueCode } from "@/server/oauth";
import { originOf } from "@/server/origin";
import { getProfile } from "@/server/profiles";

/**
 * The consent form's answer. Only our own page may post here (checked by
 * Origin and Fetch Metadata, on top of the SameSite session cookie), and the
 * request is validated again from scratch: hidden fields are user input.
 */
export async function POST(req: Request) {
  const origin = originOf(req);
  const from = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if ((from && from !== origin) || (site && site !== "same-origin")) {
    return new Response("This form can only be sent from Twiggy's own page.", { status: 403 });
  }
  const form = new URLSearchParams(await req.text());
  const db = await getDb();
  const check = await checkAuthorizeRequest(db, form, origin);
  if (!check.ok) {
    return check.redirectTo ? Response.redirect(check.redirectTo, 303) : new Response(check.description, { status: 400 });
  }
  const userId = await sessionUserId(req.headers);
  if (!userId) {
    const again = new URLSearchParams(form);
    again.delete("decision");
    return Response.redirect(`${origin}/login?next=${encodeURIComponent(`/oauth/authorize?${again}`)}`, 303);
  }
  if (form.get("decision") !== "allow") return Response.redirect(deniedRedirect(check.request, origin), 303);
  if (!(await getProfile(db, userId))) return Response.redirect(`${origin}/profile?welcome=1`, 303);
  return Response.redirect(await issueCode(db, userId, check.request, origin), 303);
}
