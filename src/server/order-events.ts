import type { orderView } from "./orders";

type OrderView = ReturnType<typeof orderView>;

const FINAL = new Set(["DELIVERED", "CANCELLED"]);

export const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  "x-accel-buffering": "no",
};

export interface OrderStreamOptions {
  /** How often to re-read the order. */
  tickMs?: number;
  /** Send a comment line when nothing changed for this long, so proxies keep the connection open. */
  heartbeatMs?: number;
  /** End the response before the platform's function limit; the browser reconnects by itself. */
  maxMs?: number;
  signal?: AbortSignal;
}

/** What counts as a change worth sending: a new status, a new arrival estimate, or cancellability. */
function signature(o: OrderView): string {
  return [o.status, "minutes_remaining" in o ? o.minutes_remaining : "", o.can_cancel].join(":");
}

/**
 * Server-sent events for one order: the order right away, then again whenever
 * it changes, until it's delivered or cancelled. Status is a function of time
 * (see lifecycle.ts), so this re-reads rather than waiting for a write.
 */
export function orderEventStream(load: () => Promise<OrderView>, first: OrderView, opts: OrderStreamOptions = {}): ReadableStream<Uint8Array> {
  const { tickMs = 2000, heartbeatMs = 15_000, maxMs = 50_000, signal } = opts;
  const encoder = new TextEncoder();
  let stopped = false;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (s: string) => {
        if (!stopped) controller.enqueue(encoder.encode(s));
      };
      const send = (o: OrderView) => write(`event: order\ndata: ${JSON.stringify(o)}\n\n`);
      signal?.addEventListener("abort", () => (stopped = true));

      write("retry: 3000\n\n");
      send(first);
      let current = first;
      let last = signature(first);
      const started = Date.now();
      let quietSince = started;
      while (!stopped && !FINAL.has(current.status) && Date.now() - started < maxMs) {
        await new Promise((r) => setTimeout(r, tickMs));
        if (stopped) break;
        try {
          current = await load();
        } catch {
          break; // the client reconnects and gets a fresh read
        }
        const sig = signature(current);
        if (sig !== last) {
          send(current);
          last = sig;
          quietSince = Date.now();
        } else if (Date.now() - quietSince >= heartbeatMs) {
          write(": still here\n\n");
          quietSince = Date.now();
        }
      }
      if (!stopped) {
        stopped = true;
        controller.close();
      }
    },
    cancel() {
      stopped = true;
    },
  });
}
