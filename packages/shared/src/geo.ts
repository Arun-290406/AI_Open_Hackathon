import {
  AVG_DELIVERY_SPEED_KMPH,
  CITY_DEFAULT_COORDS,
  RIDER_DISPATCH_MINUTES,
  normalizeCity,
} from "./constants.js";

export interface Coordinates {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Haversine great-circle distance in kilometers. */
export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_KM * c;
}

export interface EtaResult {
  distanceKm: number | null;
  travelMinutes: number;
  prepMinutes: number;
  etaMinutes: number;
  distanceSource: "haversine" | "city_center_fallback" | "default_fallback";
}

export function calculateDeliveryEta(params: {
  prepMinutes: number;
  restaurantCoords?: Coordinates | null;
  userCoords?: Coordinates | null;
  userCity?: string | null;
  restaurantCity?: string | null;
}): EtaResult {
  const prepMinutes = Math.max(1, Math.round(params.prepMinutes));

  if (
    params.restaurantCoords &&
    params.userCoords &&
    Number.isFinite(params.restaurantCoords.lat) &&
    Number.isFinite(params.restaurantCoords.lng) &&
    Number.isFinite(params.userCoords.lat) &&
    Number.isFinite(params.userCoords.lng)
  ) {
    const distanceKm = Math.round(haversineDistanceKm(params.restaurantCoords, params.userCoords) * 100) / 100;
    const travelMinutes = Math.max(
      5,
      Math.min(45, Math.ceil((distanceKm / AVG_DELIVERY_SPEED_KMPH) * 60) + RIDER_DISPATCH_MINUTES),
    );
    return {
      distanceKm,
      travelMinutes,
      prepMinutes,
      etaMinutes: prepMinutes + travelMinutes,
      distanceSource: "haversine",
    };
  }

  const city = normalizeCity(params.userCity) ?? normalizeCity(params.restaurantCity);
  if (params.restaurantCoords && city) {
    const fallbackCoords = CITY_DEFAULT_COORDS[city];
    const distanceKm = Math.round(haversineDistanceKm(params.restaurantCoords, fallbackCoords) * 100) / 100;
    const travelMinutes = Math.max(
      5,
      Math.min(45, Math.ceil((distanceKm / AVG_DELIVERY_SPEED_KMPH) * 60) + RIDER_DISPATCH_MINUTES),
    );
    return {
      distanceKm,
      travelMinutes,
      prepMinutes,
      etaMinutes: prepMinutes + travelMinutes,
      distanceSource: "city_center_fallback",
    };
  }

  const travelMinutes = 12;
  return {
    distanceKm: null,
    travelMinutes,
    prepMinutes,
    etaMinutes: prepMinutes + travelMinutes,
    distanceSource: "default_fallback",
  };
}

/**
 * Checks whether an open-hours string like "10:00-23:00" or "18:00-02:00"
 * is open at the given instant in Asia/Kolkata timezone.
 */
export function isWithinOpenHoursIST(openHours: string, now: Date = new Date()): boolean {
  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(openHours.trim());
  if (!match) return false;

  const openMinutes = Number(match[1]) * 60 + Number(match[2]);
  const closeMinutes = Number(match[3]) * 60 + Number(match[4]);

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const currentMinutes = hour * 60 + minute;

  if (openMinutes <= closeMinutes) {
    return currentMinutes >= openMinutes && currentMinutes < closeMinutes;
  }
  // Spans midnight (e.g. 18:00-02:00)
  return currentMinutes >= openMinutes || currentMinutes < closeMinutes;
}
