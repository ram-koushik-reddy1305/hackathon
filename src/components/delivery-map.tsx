"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cx, istTime } from "@/lib/format";
import { waitingUntil, type OrderView } from "./genie/types";

/**
 * A live map of an order: the restaurant, the delivery address, the route between them, and the rider
 * moving along it. Not a street map: a drawn city grid with the two real points placed by their
 * coordinates, so it needs no map service, key or tiles. The rider's position comes from the order's
 * own timeline: waiting at the restaurant until it's out for delivery, then moving at a steady pace
 * to arrive at the promised time.
 */

interface MapData {
  restaurant: { name: string; lat: number; lng: number };
  home: { label: string; lat: number; lng: number };
  road_km: number;
}

const W = 320;
const H = 168;
const PAD = 34;

/** Place both points in the box, keeping real proportions (a degree of longitude is shorter than one of latitude). */
function project(d: MapData) {
  const k = Math.cos((((d.restaurant.lat + d.home.lat) / 2) * Math.PI) / 180);
  const xs = [d.restaurant.lng * k, d.home.lng * k];
  const ys = [-d.restaurant.lat, -d.home.lat];
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-4);
  const scale = Math.min(W - 2 * PAD, H - 2 * PAD) / span;
  const cx0 = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy0 = (Math.max(...ys) + Math.min(...ys)) / 2;
  const at = (x: number, y: number) => ({ x: W / 2 + (x - cx0) * scale, y: H / 2 + (y - cy0) * scale });
  return { from: at(xs[0], ys[0]), to: at(xs[1], ys[1]) };
}

/** A route along the drawn streets: across, down, across again, with rounded corners. */
function routePath(a: { x: number; y: number }, b: { x: number; y: number }) {
  const midX = (a.x + b.x) / 2;
  const r = Math.min(10, Math.abs(b.y - a.y) / 2, Math.abs(midX - a.x));
  const dx = Math.sign(b.x - a.x) || 1;
  const dy = Math.sign(b.y - a.y) || 1;
  if (Math.abs(b.y - a.y) < 2 || r < 1) return `M${a.x},${a.y} L${b.x},${b.y}`;
  return [
    `M${a.x},${a.y}`,
    `L${midX - dx * r},${a.y}`,
    `Q${midX},${a.y} ${midX},${a.y + dy * r}`,
    `L${midX},${b.y - dy * r}`,
    `Q${midX},${b.y} ${midX + dx * r},${b.y}`,
    `L${b.x},${b.y}`,
  ].join(" ");
}

/** Where the rider is, from 0 (at the restaurant) to 1 (at the door). */
function progressAt(order: OrderView, now: number): number {
  if (order.status === "DELIVERED") return 1;
  if (order.status === "CANCELLED") return 0;
  const step = (s: string) => order.timeline.find((t) => t.status === s);
  const out = step("OUT_FOR_DELIVERY");
  const done = step("DELIVERED");
  if (!out || !done || order.status !== "OUT_FOR_DELIVERY") return 0;
  const start = Date.parse(out.at);
  const end = Date.parse(done.at);
  return end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 0;
}

function caption(order: OrderView, data: MapData, now: number): string {
  const arrives = "arrives_at" in order && order.arrives_at ? order.arrives_at : null;
  const mins = arrives ? Math.max(0, Math.ceil((Date.parse(arrives) - now) / 60_000)) : null;
  switch (order.status) {
    case "CANCELLED":
      return "Cancelled. Nothing is on its way.";
    case "DELIVERED":
      return `Delivered to ${data.home.label}.`;
    case "OUT_FOR_DELIVERY":
      return mins != null ? `On the way, ${mins <= 1 ? "about a minute" : `${mins} min`} out.` : "On the way.";
    default: {
      const opensAt = waitingUntil(order);
      if (opensAt) return `Waiting for ${data.restaurant.name} to open at ${istTime(opensAt)}. The kitchen starts then.`;
      return arrives ? `${data.restaurant.name} has it. The rider sets off soon; it should arrive by ${istTime(arrives)}.` : `${data.restaurant.name} has it.`;
    }
  }
}

/** Faint blocks of a city, laid out the same way every time for the same order. */
function cityBlocks(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 1000) / 1000;
  const blocks: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (let x = 6; x < W; x += 40) {
    for (let y = 6; y < H; y += 34) {
      if (rand() < 0.18) continue; // a park or a gap
      blocks.push({ x: x + rand() * 3, y: y + rand() * 3, w: 30 + rand() * 4, h: 24 + rand() * 3 });
    }
  }
  return blocks;
}

export function DeliveryMap({ order, className }: { order: OrderView; className?: string }) {
  const [data, setData] = useState<MapData | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const path = useRef<SVGPathElement>(null);
  const [rider, setRider] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    api<MapData>(`/api/orders/${encodeURIComponent(order.order_id)}/map`).then(
      (d) => live && setData(d),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [order.order_id]);

  // The clock that moves the rider: a few times a second while it's on the way, otherwise every 15 s.
  const moving = order.status === "OUT_FOR_DELIVERY";
  useEffect(() => {
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setInterval(() => setNow(Date.now()), moving && !reduce ? 250 : 15_000);
    return () => clearInterval(timer);
  }, [moving]);

  const geo = useMemo(() => (data ? project(data) : null), [data]);
  const d = geo ? routePath(geo.from, geo.to) : "";
  const p = progressAt(order, now);

  useEffect(() => {
    const el = path.current;
    if (!el || !d) return;
    const len = el.getTotalLength();
    const pt = el.getPointAtLength(len * p);
    setRider({ x: pt.x, y: pt.y });
  }, [d, p]);

  const blocks = useMemo(() => cityBlocks(order.order_id), [order.order_id]);
  if (!data || !geo) return <div className={cx("h-[10.5rem] animate-pulse rounded-lg bg-steel/50", className)} aria-hidden />;

  const cancelled = order.status === "CANCELLED";
  const text = caption(order, data, now);
  return (
    <figure className={cx("overflow-hidden rounded-lg bg-paper ring-1 ring-steel", className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`Map: ${data.restaurant.name} to ${data.home.label}, ${data.road_km} km by road. ${text}`}>
        <rect width={W} height={H} className="fill-counter" />
        {blocks.map((b, i) => (
          <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={3} className="fill-steel/60" />
        ))}
        {/* The whole route, then the part already covered. */}
        <path ref={path} d={d} fill="none" strokeWidth={4} strokeLinecap="round" className={cancelled ? "stroke-muted/30" : "stroke-brand/25"} />
        {!cancelled && p > 0 && <path d={d} fill="none" strokeWidth={4} strokeLinecap="round" pathLength={1} strokeDasharray={`${p} 1`} className="stroke-brand" />}
        {/* The restaurant. */}
        <g transform={`translate(${geo.from.x} ${geo.from.y})`}>
          {order.status !== "OUT_FOR_DELIVERY" && order.status !== "DELIVERED" && !cancelled && (
            <circle r={14} className="fill-marigold/30 motion-safe:animate-ping" style={{ transformOrigin: "center", transformBox: "fill-box" }} />
          )}
          <circle r={7} className="fill-marigold stroke-paper" strokeWidth={2} />
        </g>
        {/* Home. */}
        <g transform={`translate(${geo.to.x} ${geo.to.y})`}>
          <circle r={7} className={cx("stroke-paper", order.status === "DELIVERED" ? "fill-sprout" : "fill-stamp")} strokeWidth={2} />
        </g>
        {/* The rider. */}
        {moving && rider && (
          <g transform={`translate(${rider.x} ${rider.y})`}>
            <circle r={9} className="fill-brand/20" />
            <circle r={5} className="fill-ink stroke-paper" strokeWidth={2} />
          </g>
        )}
        <text x={geo.from.x} y={geo.from.y - 13} textAnchor="middle" className="fill-ink text-[10px] font-semibold">
          {data.restaurant.name}
        </text>
        <text x={geo.to.x} y={geo.to.y + 20} textAnchor="middle" className="fill-ink text-[10px] font-semibold">
          {data.home.label}
        </text>
      </svg>
      <figcaption className="flex items-baseline justify-between gap-3 px-3 py-2 text-[0.85rem]" aria-live="polite">
        <span>{text}</span>
        <span className="shrink-0 tabular-nums text-muted">{data.road_km} km</span>
      </figcaption>
    </figure>
  );
}
