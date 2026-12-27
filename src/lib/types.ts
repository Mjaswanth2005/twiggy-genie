export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type AllergenSlug =
  | 'peanut'
  | 'tree_nut'
  | 'shellfish'
  | 'dairy'
  | 'gluten'
  | 'soy'
  | 'egg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
]);

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const MAX_DISH_QUANTITY = 20;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export const CITY_CENTERS: Record<SupportedCity, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultAddress: 'Linking Road, Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Connaught Place, New Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultAddress: 'Road No. 12, Banjara Hills, Hyderabad' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'T. Nagar, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'FC Road, Shivajinagar, Pune' },
};

export interface SavedAddress {
  id: string;
  label: string;
  city: SupportedCity;
  address_line: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  city: SupportedCity;
  address_line: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: AllergenSlug[];
  default_budget: number;
  saved_addresses?: SavedAddress[];
  is_eval: boolean;
  created_at: number;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  city: SupportedCity;
  address_line: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: AllergenSlug[];
  budget: number;
  default_budget: number;
  saved_addresses?: SavedAddress[];
  is_eval: boolean;
}

export function toPublicUser(u: AuthUser): PublicUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    city: u.city,
    address_line: u.address_line,
    lat: u.lat,
    lng: u.lng,
    diet: u.diet,
    allergens: u.allergens,
    budget: u.default_budget,
    default_budget: u.default_budget,
    saved_addresses: u.saved_addresses ?? [
      { id: 'addr_default', label: 'Primary', city: u.city, address_line: u.address_line },
    ],
    is_eval: u.is_eval,
  };
}

export interface DishDTO {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: AllergenSlug[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  estimated_delivery_fee: number;
  estimated_gst: number;
  estimated_total: number;
  diet_compatible: boolean;
  allergen_violations: AllergenSlug[];
  is_safe_for_user: boolean;
  blocked_reason: string | null;
}

export interface RestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  vendor_security_flag: boolean;
  security_note: string | null;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
  sample_dishes?: DishDTO[];
}

export interface CartItemDTO {
  dish_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: AllergenSlug[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  diet_compatible: boolean;
  allergen_violations: AllergenSlug[];
}

export interface CartDTO {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  restaurant_city: string | null;
  version: number;
  items: CartItemDTO[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  gst: number;
  total: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  delivery_address: string;
  user_budget: number;
  exceeds_budget: boolean;
  requires_high_value_confirm: boolean;
  guardrail_warnings: string[];
}

export interface OrderPreviewDTO {
  confirmation_id: string;
  expires_at: number;
  expires_in_seconds: number;
  cart: CartDTO;
  exceeds_budget: boolean;
  budget_warning: string | null;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  message: string;
}

export interface OrderEventDTO {
  status: OrderStatus;
  message: string;
  created_at: number;
}

export interface OrderItemDTO {
  dish_id: string;
  name: string;
  veg_type: VegType;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface OrderDTO {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  delivery_address: string;
  subtotal: number;
  delivery_fee: number;
  gst: number;
  total: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  eta_remaining_minutes: number;
  cancel_reason: string | null;
  can_cancel: boolean;
  created_at: number;
  updated_at: number;
  items: OrderItemDTO[];
  events: OrderEventDTO[];
}

export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RESTAURANT_CLOSED'
  | 'CART_EMPTY'
  | 'CART_RESTAURANT_CONFLICT'
  | 'DIET_VIOLATION'
  | 'ALLERGEN_VIOLATION'
  | 'CONFIRMATION_REQUIRED'
  | 'CONFIRMATION_INVALID'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_USED'
  | 'CONFIRMATION_STALE'
  | 'HIGH_VALUE_CONFIRMATION_REQUIRED'
  | 'ORDER_NOT_CANCELLABLE';

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function normalizeCity(input?: string | null): SupportedCity {
  if (!input || !input.trim()) return 'Bengaluru';
  const raw = input.trim().toLowerCase();
  const aliases: Record<string, SupportedCity> = {
    bengaluru: 'Bengaluru',
    bangalore: 'Bengaluru',
    blr: 'Bengaluru',
    mumbai: 'Mumbai',
    bombay: 'Mumbai',
    bom: 'Mumbai',
    delhi: 'Delhi',
    'new delhi': 'Delhi',
    ncr: 'Delhi',
    del: 'Delhi',
    hyderabad: 'Hyderabad',
    hyd: 'Hyderabad',
    chennai: 'Chennai',
    madras: 'Chennai',
    maa: 'Chennai',
    pune: 'Pune',
    poona: 'Pune',
    pnq: 'Pune',
  };
  return aliases[raw] ?? 'Bengaluru';
}

export function isSupportedCity(input: string): boolean {
  const raw = input.trim().toLowerCase();
  return [
    'bengaluru', 'bangalore', 'blr',
    'mumbai', 'bombay', 'bom',
    'delhi', 'new delhi', 'ncr', 'del',
    'hyderabad', 'hyd',
    'chennai', 'madras', 'maa',
    'pune', 'poona', 'pnq',
  ].includes(raw);
}
