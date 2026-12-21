import type { Address, City, LatLng } from "./types";

const EARTH_RADIUS_KM = 6371;

/** Straight-line ("as the crow flies") distance between two points, in km. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Roads are not straight lines: real routes are roughly 30% longer. */
export const ROAD_FACTOR = 1.3;
/** Average two-wheeler speed in Indian city traffic. */
export const RIDER_SPEED_KMPH = 24;

export function travelMinutes(distanceKm: number): number {
  return Math.ceil(((distanceKm * ROAD_FACTOR) / RIDER_SPEED_KMPH) * 60);
}

/**
 * The brief's formula: delivery ETA = prep time + distance-based travel.
 * For a cart, prep time is the slowest dish (the kitchen cooks in parallel).
 */
export function deliveryEta(prepMinutes: number, from: LatLng, to: LatLng) {
  const distanceKm = haversineKm(from, to);
  const travel = travelMinutes(distanceKm);
  return { distanceKm: Math.round(distanceKm * 10) / 10, prepMinutes, travelMinutes: travel, etaMinutes: prepMinutes + travel };
}

/**
 * Default delivery point per city, used when a profile only gives a city
 * (for example, users created by POST /api/eval/token).
 */
export const CITY_CENTRES: Record<City, Address> = {
  Bengaluru: { label: "Bengaluru city centre", lat: 12.9716, lng: 77.5946 },
  Mumbai: { label: "Mumbai city centre", lat: 19.076, lng: 72.8777 },
  Delhi: { label: "Delhi city centre (Connaught Place)", lat: 28.6139, lng: 77.209 },
  Hyderabad: { label: "Hyderabad city centre", lat: 17.385, lng: 78.4867 },
  Chennai: { label: "Chennai city centre", lat: 13.0827, lng: 80.2707 },
  Pune: { label: "Pune city centre", lat: 18.5204, lng: 73.8567 },
};
