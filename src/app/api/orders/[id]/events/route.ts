import { createContext } from "@/server/context";
import { authenticate, errorResponse } from "@/server/http";
import { orderEventStream, SSE_HEADERS } from "@/server/order-events";
import { trackOrder } from "@/server/orders";

// Each response ends after about 50 s; EventSource reconnects on its own.
export const maxDuration = 60;

/** Live order status as server-sent events: GET /api/orders/{id}/events */
export async function GET(req: Request, { params }: RouteContext<"/api/orders/[id]/events">) {
  try {
    const userId = await authenticate(req);
    const { id } = await params;
    const load = async () => trackOrder(await createContext(userId), id);
    // Read once before streaming, so a wrong id or a missing login is a normal 404 or 401.
    const first = await load();
    return new Response(orderEventStream(load, first, { signal: req.signal }), { headers: SSE_HEADERS });
  } catch (e) {
    return errorResponse(e);
  }
}
