export * from "./constants.js";
export * from "./money.js";
export * from "./geo.js";
export * from "./schemas.js";

export interface SafeRestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  openHours: string;
  isOpen: boolean;
  isOpenNow: boolean;
  priceBand: number;
  etaMinutes: number;
  distanceKm: number | null;
  distanceSource: "haversine" | "city_center_fallback" | "default_fallback";
}

export interface SafeDishDTO {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  restaurantCuisine: string;
  restaurantRating: number;
  restaurantIsOpen: boolean;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  pricePaise: number;
  priceRupees: number;
  prepMinutes: number;
  etaMinutes: number;
  rating: number;
  whyRecommended?: string;
}

export interface CartItemDTO {
  id: string;
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  prepMinutes: number;
}

export interface CartDTO {
  id: string;
  revision: number;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItemDTO[];
  itemCount: number;
  subtotalPaise: number;
  deliveryFeePaise: number;
  platformFeePaise: number;
  totalPaise: number;
  etaMinutes: number | null;
  budgetPaise: number | null;
  withinBudget: boolean;
  dietSafe: boolean;
  allergenSafe: boolean;
  issues: Array<{ code: string; message: string; dishId?: string }>;
}

export interface OrderStatusEventDTO {
  id: string;
  status: string;
  message: string;
  timestamp: string;
}

export interface OrderDTO {
  id: string;
  status: string;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  city: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  etaMinutes: number;
  estimatedDeliveryAt: string;
  isSimulated: boolean;
  canCancel: boolean;
  cancelReason?: string | null;
  createdAt: string;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
    vegType: string;
  }>;
  events: OrderStatusEventDTO[];
}
