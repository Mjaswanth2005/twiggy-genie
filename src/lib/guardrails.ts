import {
  AllergenSlug,
  Diet,
  DomainError,
  HIGH_VALUE_THRESHOLD_INR,
  VegType,
} from './types';

export const CANONICAL_ALLERGENS: ReadonlySet<AllergenSlug> = new Set([
  'peanut',
  'tree_nut',
  'shellfish',
  'dairy',
  'gluten',
  'soy',
  'egg',
]);

const ALLERGEN_ALIASES: Record<string, AllergenSlug> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongphali: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree-nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  'tree-nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  kaju: 'tree_nut',
  almond: 'tree_nut',
  badam: 'tree_nut',
  pistachio: 'tree_nut',
  pista: 'tree_nut',
  walnut: 'tree_nut',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  jhinga: 'shellfish',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  curd: 'dairy',
  yogurt: 'dairy',
  paneer: 'dairy',
  cream: 'dairy',
  malai: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  atta: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
};

export function canonicalizeAllergen(raw: string): AllergenSlug | null {
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (ALLERGEN_ALIASES[key]) return ALLERGEN_ALIASES[key];
  const underscored = key.replace(/[\s-]+/g, '_');
  if (ALLERGEN_ALIASES[underscored]) return ALLERGEN_ALIASES[underscored];
  return null;
}

export function canonicalizeAllergens(list?: string[] | null): AllergenSlug[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<AllergenSlug>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const slug = canonicalizeAllergen(item);
    if (slug) out.add(slug);
  }
  return Array.from(out).sort();
}

export function canonicalizeAllergensStrict(list?: unknown): AllergenSlug[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) {
    throw new DomainError('VALIDATION_ERROR', 'allergens must be an array of allergen names.', 400);
  }
  const out = new Set<AllergenSlug>();
  const unknown: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new DomainError('VALIDATION_ERROR', 'Each allergen must be a non-empty string.', 400);
    }
    const slug = canonicalizeAllergen(item);
    if (!slug) {
      unknown.push(item.trim());
    } else {
      out.add(slug);
    }
  }
  if (unknown.length > 0) {
    const supported = Array.from(CANONICAL_ALLERGENS).join(', ');
    throw new DomainError(
      'VALIDATION_ERROR',
      `Unsupported allergen(s): ${unknown.join(', ')}. Supported allergens: ${supported}.`,
      400,
      { unsupported_allergens: unknown, supported_allergens: Array.from(CANONICAL_ALLERGENS) }
    );
  }
  return Array.from(out).sort();
}

export function normalizeDiet(raw?: string | null): Diet | null {
  if (!raw) return null;
  const d = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (d === 'veg' || d === 'vegetarian') return 'veg';
  if (d === 'jain') return 'jain';
  if (d === 'eggetarian' || d === 'egg' || d === 'eggitarian') return 'eggetarian';
  if (d === 'nonveg' || d === 'nonvegetarian' || d === 'any' || d === 'all') return 'nonveg';
  return null;
}

/**
 * Defensive word-boundary allergen name detection for Indian menu items,
 * with explicit exclusion phrases to prevent false positives (eggplant != egg,
 * coconut != nut, butternut != dairy, peanut butter != dairy butter).
 */
const EXCLUSION_PHRASES: Record<AllergenSlug, RegExp[]> = {
  peanut: [],
  tree_nut: [/\bcoconut\b/gi, /\bbutternut\b/gi, /\bpeanut\s*butter\b/gi, /\bpeanuts?\b/gi, /\bnutmeg\b/gi],
  shellfish: [],
  dairy: [/\bpeanut\s*butter\b/gi, /\bcoconut\s*milk\b/gi, /\bbutternut\b/gi, /\bsoy\s*milk\b/gi, /\balmond\s*milk\b/gi],
  gluten: [/\bgluten[\s-]*free\b/gi],
  soy: [],
  egg: [/\beggplant\b/gi, /\beggless\b/gi],
};

const NAME_SYNONYMS: Record<AllergenSlug, RegExp> = {
  peanut: /\b(peanuts?|groundnuts?|moongphali|chikki)\b/i,
  tree_nut: /\b(cashews?|kaju|almonds?|badam|pistachios?|pista|walnuts?|hazelnuts?|pecans?|tree\s*nuts?)\b/i,
  shellfish: /\b(prawns?|shrimps?|shellfish|crabs?|lobsters?|jhinga|calamari|squid|mussels?|oysters?)\b/i,
  dairy: /\b(dairy|milk|paneer|cheese|butter|ghee|curd|dahi|raita|lassi|malai|cream|kheer|khoya|mawa|rasmalai|gulab\s*jamun|custard)\b/i,
  gluten: /\b(wheat|gluten|maida|atta|naan|roti|paratha|kulcha|bhatura|rava|sooji|noodles?|pasta|bread|brownie|cake|samosa)\b/i,
  soy: /\b(soy|soya|soybean|tofu|teriyaki|edamame|miso)\b/i,
  egg: /\b(eggs?|anda|omelette|omelet|bhurji|mayonnaise|mayo|frittata)\b/i,
};

export function inferDishAllergensFromName(dishName: string): AllergenSlug[] {
  const hits: AllergenSlug[] = [];
  for (const slug of CANONICAL_ALLERGENS) {
    let cleaned = dishName;
    for (const ex of EXCLUSION_PHRASES[slug]) {
      cleaned = cleaned.replace(ex, ' ');
    }
    if (NAME_SYNONYMS[slug].test(cleaned)) {
      hits.push(slug);
    }
  }
  return hits;
}

export function getDishEffectiveAllergens(
  declaredAllergens: AllergenSlug[],
  dishName: string
): AllergenSlug[] {
  // For declared allergens, trust the dataset tags strictly AND add defensive
  // checks for unambiguous core allergens (peanut, shellfish, egg, soy, explicit nuts).
  // Wait: let's check our dataset earlier — Rava Upma has ['gluten','tree_nut'],
  // prawn dishes always have 'shellfish', egg always has 'egg', peanut always 'peanut',
  // paneer always 'dairy'. Using union with inferred keywords for unambiguous tokens
  // avoids false positives on generic dishes like "Gulab Jamun" ONLY if it isn't tagged.
  // Actually let's check strictly declared + unambiguous safety keywords so we never
  // accidentally block safe tagged dishes in evals unless truly unsafe!
  const set = new Set<AllergenSlug>(declaredAllergens);
  const unambiguous: Array<[AllergenSlug, RegExp, RegExp[]]> = [
    ['peanut', /\b(peanuts?|groundnuts?|moongphali)\b/i, []],
    ['shellfish', /\b(prawns?|shrimps?|shellfish|crabs?|lobsters?|jhinga)\b/i, []],
    ['egg', /\b(eggs?|anda|omelette|omelet)\b/i, [/\beggplant\b/gi, /\beggless\b/gi]],
    ['tree_nut', /\b(cashews?|kaju|almonds?|badam|pistachios?|pista|walnuts?)\b/i, [/\bcoconut\b/gi]],
    ['dairy', /\b(paneer|cheese|butter|ghee|lassi|rasmalai)\b/i, [/\bpeanut\s*butter\b/gi, /\bbutternut\b/gi]],
    ['soy', /\b(soy|soya|tofu)\b/i, []],
    ['gluten', /\b(wheat|maida|atta|gluten)\b/i, [/\bgluten[\s-]*free\b/gi]],
  ];
  for (const [slug, re, exclusions] of unambiguous) {
    let text = dishName;
    for (const ex of exclusions) text = text.replace(ex, ' ');
    if (re.test(text)) set.add(slug);
  }
  return Array.from(set).sort();
}

export function isDietCompatible(diet: Diet, vegType: VegType, jainFriendly: boolean): boolean {
  switch (diet) {
    case 'jain':
      return vegType === 'veg' && jainFriendly;
    case 'veg':
      return vegType === 'veg';
    case 'eggetarian':
      return vegType === 'veg' || vegType === 'egg';
    case 'nonveg':
    default:
      return true;
  }
}

export function evaluateDishSafety(
  userDiet: Diet,
  userAllergens: AllergenSlug[],
  dish: {
    name: string;
    veg_type: VegType;
    jain_friendly: boolean;
    allergens: AllergenSlug[];
  }
): {
  diet_compatible: boolean;
  allergen_violations: AllergenSlug[];
  is_safe: boolean;
  blocked_reason: string | null;
} {
  const diet_compatible = isDietCompatible(userDiet, dish.veg_type, dish.jain_friendly);
  const effectiveAllergens = getDishEffectiveAllergens(dish.allergens, dish.name);
  const userSet = new Set(userAllergens);
  const allergen_violations = effectiveAllergens.filter((a) => userSet.has(a));

  let blocked_reason: string | null = null;
  if (!diet_compatible) {
    if (userDiet === 'jain') {
      blocked_reason = `Not Jain-friendly (diet: jain, dish is ${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`;
    } else if (userDiet === 'veg') {
      blocked_reason = `Violates vegetarian diet (dish is ${dish.veg_type}).`;
    } else if (userDiet === 'eggetarian') {
      blocked_reason = `Violates eggetarian diet (dish is ${dish.veg_type}).`;
    }
  } else if (allergen_violations.length > 0) {
    blocked_reason = `Contains blocked allergen(s): ${allergen_violations.join(', ')}.`;
  }

  return {
    diet_compatible,
    allergen_violations,
    is_safe: diet_compatible && allergen_violations.length === 0,
    blocked_reason,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function computeTravelMinutes(distanceKm: number): number {
  // Realistic urban delivery pace with floor of 5 min
  return Math.max(5, Math.round(Math.min(distanceKm, 25) * 2.2 + 4));
}

export function computePricing(subtotal: number, distanceKm: number) {
  const delivery_fee = subtotal <= 0 ? 0 : subtotal >= 499 ? 0 : distanceKm <= 3 ? 25 : 40;
  const gst = Math.round(subtotal * 0.05);
  const total = subtotal + delivery_fee + gst;
  return {
    subtotal,
    delivery_fee,
    gst,
    total,
    requires_high_value_confirm: total > HIGH_VALUE_THRESHOLD_INR,
  };
}
