'use client';

import React, { useRef, useState } from 'react';
import {
  LogIn,
  Shield,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UtensilsCrossed,
} from 'lucide-react';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
import {
  AllergenSlug,
  CITY_CENTERS,
  Diet,
  PublicUser,
  SUPPORTED_CITIES,
  SupportedCity,
} from '@/lib/types';

const ALL_ALLERGENS: AllergenSlug[] = [
  'peanut',
  'tree_nut',
  'shellfish',
  'dairy',
  'gluten',
  'soy',
  'egg',
];

export function AuthGate({
  onAuthenticated,
  agentModelLabel,
  dbDialect,
}: {
  onAuthenticated: (user: PublicUser, token: string) => void;
  agentModelLabel?: string;
  dbDialect?: string;
}) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState<SupportedCity>('Bengaluru');
  const [address, setAddress] = useState<string>(CITY_CENTERS.Bengaluru.defaultAddress);
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<AllergenSlug[]>([]);
  const [budget, setBudget] = useState('500');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const gateRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from('[data-gsap-gate]', {
        y: 18,
        opacity: 0,
        duration: 0.45,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    },
    { scope: gateRef }
  );

  function handleCityChange(nextCity: string) {
    const c = nextCity as SupportedCity;
    const prevDefault = CITY_CENTERS[city]?.defaultAddress;
    setCity(c);
    if (!address.trim() || address === prevDefault) {
      setAddress(CITY_CENTERS[c]?.defaultAddress ?? '');
    }
  }

  function toggleAllergen(slug: AllergenSlug) {
    setAllergens((prev) =>
      prev.includes(slug) ? prev.filter((a) => a !== slug) : [...prev, slug]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? {
              email: email.trim(),
              password,
              name: name.trim() || undefined,
              city,
              address_line: address.trim() || CITY_CENTERS[city].defaultAddress,
              diet,
              allergens,
              budget: Number(budget) || 500,
            }
          : {
              email: email.trim(),
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? 'Authentication failed');
      }
      onAuthenticated(json.user, json.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={gateRef} className="min-h-screen bg-[#FAF7F2] flex flex-col">
      <header className="border-b border-[#E8DFD3] bg-[#FAF7F2]/92 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#C2410C] text-white flex items-center justify-center shadow-sm">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-[17px] tracking-tight text-[#1C1613]">
                  Twiggy <span className="text-[#C2410C]">Genie</span>
                </span>
                {agentModelLabel && (
                  <span className="hidden sm:inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EFE6DA] text-[#5C4E44]">
                    {agentModelLabel}
                    {dbDialect === 'postgres' ? ' · Supabase' : ''}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#7D6E62]">
                Sign in & set your food safety profile to unlock ordering and Genie AI
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 py-8">
        <div
          data-gsap-gate
          className="w-full max-w-xl bg-white border border-[#E6DACB] rounded-2xl shadow-lg overflow-hidden"
        >
          <div className="px-6 py-5 bg-[#FCF9F4] border-b border-[#EFE6DA]">
            <div className="flex items-center gap-2 text-[#C2410C] text-[12px] font-bold uppercase tracking-wide mb-1">
              <Shield className="w-4 h-4" />
              Step 1 Required Before Ordering
            </div>
            <h1 className="text-[22px] font-extrabold text-[#1C1613]">
              {mode === 'signup'
                ? 'Create Your Account & Safety Profile'
                : 'Sign In to Twiggy Genie'}
            </h1>
            <p className="text-[13px] text-[#6B5D52] mt-1">
              Every cart, chat session, and order is isolated to your account and checked against
              your diet and blocked allergens in server code.
            </p>

            <div className="mt-4 inline-flex rounded-xl bg-[#EFE6DA] p-1 gap-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[13px] font-bold transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white text-[#C2410C] shadow-xs'
                    : 'text-[#5C4E44] hover:text-[#1C1613]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Sign Up & Profile
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[13px] font-bold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-[#C2410C] shadow-xs'
                    : 'text-[#5C4E44] hover:text-[#1C1613]'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Log In
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[13px] font-medium">
                {error}
              </div>
            )}

            {mode === 'signup' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">Full Name</span>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">City</span>
                  <select
                    value={city}
                    onChange={(e) => handleCityChange(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] bg-white focus:outline-none focus:border-[#E85D04]"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[12px] font-semibold text-[#5C4E44]">Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-semibold text-[#5C4E44]">Password</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                />
              </label>
            </div>

            {mode === 'signup' && (
              <>
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">
                    Delivery Address (locked against prompt injections)
                  </span>
                  <input
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="100 Feet Road, Indiranagar, Bengaluru"
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[#5C4E44]">
                      Diet Preference (enforced in code)
                    </span>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as Diet)}
                      className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] bg-white focus:outline-none focus:border-[#E85D04]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain-friendly</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-veg</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[#5C4E44]">
                      Default Budget (₹)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                    />
                  </label>
                </div>

                <div>
                  <span className="text-[12px] font-semibold text-[#5C4E44]">
                    Blocked Allergens (strictly rejected by server)
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {ALL_ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          type="button"
                          key={a}
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-[12px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-[#FAF7F2] text-[#4A3D34] border-[#DDD0C0] hover:border-[#E85D04]'
                          }`}
                        >
                          {active ? '✕ ' : '+ '}
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold text-[14px] flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {busy
                ? 'Setting up your safe workspace...'
                : mode === 'signup'
                  ? 'Save Safety Profile & Enter Twiggy Genie'
                  : 'Sign In & Enter Twiggy Genie'}
            </button>

            <p className="text-[11.5px] text-[#7D6E62] flex items-center justify-center gap-1.5 pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              You can update your diet, allergens, address, or sign out anytime from the header.
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
