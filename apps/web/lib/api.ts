export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
export const MCP_URL = (process.env.NEXT_PUBLIC_MCP_URL ?? `${API_URL}/mcp`).replace(/\/$/, "");

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("twiggy_token");
}

export function setStoredToken(token: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem("twiggy_token", token);
}

export function clearStoredToken() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem("twiggy_token");
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      (data as { error?: { message?: string } })?.error?.message ??
      `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = (data as { error?: { code?: string } })?.error?.code;
    throw err;
  }
  return data as T;
}

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  const hasDecimals = paise % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/** Deterministic curated food photography fallback by cuisine / dish name */
export function getDishImage(name: string, cuisine?: string): string {
  const lower = `${name} ${cuisine ?? ""}`.toLowerCase();
  if (/\bidli|vada|upma|uttapam\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bdosa|south indian\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bbiryani|pulao\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bchole|bhature|rajma|dal\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bpaneer|tikka|curry|masala|roti|naan|north indian\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bpav bhaji|vada pav\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1606491956689-2ea866880c84?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bchinese|noodle|fried rice|manchurian|momos\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=900&q=80";
  }
  if (/\b(rasmalai|gulab|jamun|kheer|halwa|ladoo|jalebi|custard|payasam)\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1666190092159-3171cf0fbb12?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bdessert|sweet|cake|ice cream|brownie\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bprawn|fish|seafood|crab\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=900&q=80";
  }
  if (/\bchaat|street|samosa\b/.test(lower)) {
    return "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=80";
  }
  return "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=900&q=80";
}
