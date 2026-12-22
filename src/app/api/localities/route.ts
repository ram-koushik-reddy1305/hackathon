import { LOCALITIES } from "@/domain/places";

/** Delivery areas per city, for the profile form. Static, so it can be prerendered. */
export async function GET() {
  return Response.json(LOCALITIES);
}
