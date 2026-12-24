import type { Weather, WeatherKind } from "@/domain/suggest";
import type { Address } from "@/domain/types";

/**
 * Current weather at the delivery address, from Open-Meteo (free, no API
 * key). Suggestions must never wait on it or fail because of it: a short
 * timeout, a cache per area, and null when it can't answer.
 */
const OK_TTL_MS = 15 * 60_000;
const FAIL_TTL_MS = 2 * 60_000;
const cache = new Map<string, { at: number; ttl: number; value: Weather | null }>();

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);

function describeCode(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 3) return "Cloudy";
  if (code === 45 || code === 48) return "Foggy";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 95) return "Thunderstorm";
  return "Weather";
}

/** The kind of weather that changes what people feel like eating. */
export function weatherKind(temperatureC: number, precipitationMm: number, code: number): WeatherKind {
  if (RAIN_CODES.has(code) || precipitationMm >= 0.2) return "rainy";
  if (temperatureC >= 32) return "hot";
  if (temperatureC <= 17) return "cold";
  return "pleasant";
}

export async function currentWeather(at: Pick<Address, "lat" | "lng">): Promise<Weather | null> {
  if (process.env.TWIGGY_WEATHER === "off") return null;
  const key = `${at.lat.toFixed(1)},${at.lng.toFixed(1)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;

  let value: Weather | null = null;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lng}&current=temperature_2m,precipitation,weather_code`;
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      const body = (await res.json()) as { current?: { temperature_2m?: number; precipitation?: number; weather_code?: number } };
      const c = body.current;
      if (c && typeof c.temperature_2m === "number") {
        const code = c.weather_code ?? 0;
        const t = Math.round(c.temperature_2m);
        value = { kind: weatherKind(c.temperature_2m, c.precipitation ?? 0, code), temperatureC: t, summary: `${describeCode(code)}, ${t}°C` };
      }
    }
  } catch {
    value = null; // timeout or network: suggest by time of day alone
  }
  cache.set(key, { at: Date.now(), ttl: value ? OK_TTL_MS : FAIL_TTL_MS, value });
  return value;
}
