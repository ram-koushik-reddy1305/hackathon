import { CITY_CENTRES } from "./geo";
import { CITIES, type Address, type City } from "./types";

/** Names people use for our six cities. */
const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru", bangalore: "Bengaluru", blr: "Bengaluru",
  mumbai: "Mumbai", bombay: "Mumbai",
  delhi: "Delhi", "new delhi": "Delhi", ncr: "Delhi",
  hyderabad: "Hyderabad", hyd: "Hyderabad", secunderabad: "Hyderabad",
  chennai: "Chennai", madras: "Chennai",
  pune: "Pune", poona: "Pune",
};

export function normalizeCity(input: string): City | null {
  return CITY_ALIASES[input.trim().toLowerCase().replace(/\s+/g, " ")] ?? null;
}

export function isCity(value: string): value is City {
  return (CITIES as readonly string[]).includes(value);
}

/**
 * Delivery areas offered in the profile form. Coordinates are approximate
 * neighbourhood centres, enough for distance-based ETAs.
 */
export const LOCALITIES: Record<City, Address[]> = {
  Bengaluru: [
    CITY_CENTRES.Bengaluru,
    { label: "Indiranagar", lat: 12.9719, lng: 77.6412 },
    { label: "Koramangala", lat: 12.9352, lng: 77.6245 },
    { label: "Jayanagar", lat: 12.9308, lng: 77.5838 },
    { label: "Malleshwaram", lat: 13.0031, lng: 77.5643 },
  ],
  Mumbai: [
    CITY_CENTRES.Mumbai,
    { label: "Bandra West", lat: 19.0596, lng: 72.8295 },
    { label: "Andheri East", lat: 19.1136, lng: 72.8697 },
    { label: "Lower Parel", lat: 18.998, lng: 72.8306 },
    { label: "Powai", lat: 19.1176, lng: 72.906 },
  ],
  Delhi: [
    CITY_CENTRES.Delhi,
    { label: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
    { label: "Karol Bagh", lat: 28.6519, lng: 77.1909 },
    { label: "Lajpat Nagar", lat: 28.5677, lng: 77.2433 },
    { label: "Rajouri Garden", lat: 28.6415, lng: 77.1209 },
  ],
  Hyderabad: [
    CITY_CENTRES.Hyderabad,
    { label: "Banjara Hills", lat: 17.4126, lng: 78.4482 },
    { label: "Jubilee Hills", lat: 17.4325, lng: 78.4071 },
    { label: "Secunderabad", lat: 17.4399, lng: 78.4983 },
    { label: "Kukatpally", lat: 17.4849, lng: 78.4138 },
  ],
  Chennai: [
    CITY_CENTRES.Chennai,
    { label: "T. Nagar", lat: 13.0418, lng: 80.2341 },
    { label: "Adyar", lat: 13.0012, lng: 80.2565 },
    { label: "Anna Nagar", lat: 13.085, lng: 80.2101 },
    { label: "Mylapore", lat: 13.0368, lng: 80.2676 },
  ],
  Pune: [
    CITY_CENTRES.Pune,
    { label: "Koregaon Park", lat: 18.5362, lng: 73.894 },
    { label: "Kothrud", lat: 18.5074, lng: 73.8077 },
    { label: "Baner", lat: 18.559, lng: 73.7868 },
    { label: "Viman Nagar", lat: 18.5679, lng: 73.9143 },
  ],
};

export function findLocality(city: City, label: string): Address | null {
  return LOCALITIES[city].find((l) => l.label.toLowerCase() === label.trim().toLowerCase()) ?? null;
}
