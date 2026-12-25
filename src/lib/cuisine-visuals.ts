export interface CuisineVisual {
  badge: string;
  gradientClass: string;
  emoji: string;
}

const CUISINE_VISUALS: Record<string, CuisineVisual> = {
  biryani: {
    badge: 'Slow-Dum Biryani',
    gradientClass: 'from-amber-500/20 via-orange-500/10 to-rose-500/10',
    emoji: '🍲',
  },
  'north indian': {
    badge: 'Tandoor & Curries',
    gradientClass: 'from-orange-500/20 via-amber-500/10 to-yellow-500/10',
    emoji: '🍛',
  },
  'south indian': {
    badge: 'Crisp Tiffin & Filter',
    gradientClass: 'from-emerald-500/20 via-lime-500/10 to-amber-500/10',
    emoji: '🥞',
  },
  chinese: {
    badge: 'Wok & Noodle Bar',
    gradientClass: 'from-red-500/20 via-orange-500/10 to-amber-500/10',
    emoji: '🍜',
  },
  'street food': {
    badge: 'Chaat & Express Bites',
    gradientClass: 'from-yellow-500/25 via-orange-500/15 to-red-500/10',
    emoji: '🥟',
  },
  desserts: {
    badge: 'Mithai & Bakehouse',
    gradientClass: 'from-pink-500/20 via-rose-500/10 to-amber-500/10',
    emoji: '🍨',
  },
};

export function getCuisineVisual(cuisine: string): CuisineVisual {
  const key = cuisine.trim().toLowerCase();
  return (
    CUISINE_VISUALS[key] ?? {
      badge: cuisine,
      gradientClass: 'from-orange-500/15 via-amber-500/10 to-stone-500/10',
      emoji: '🍽️',
    }
  );
}
