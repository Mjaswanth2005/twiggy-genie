'use client';

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  LogIn,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  UserPlus,
  UtensilsCrossed,
} from 'lucide-react';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
import { ThemeToggle } from '@/components/ThemeToggle';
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
        stagger: 0.08,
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
    <div ref={gateRef} className="min-h-screen bg-[var(--tg-bg)] text-[var(--tg-text)] flex flex-col">
      {/* Aura progressive-blur sticky navbar */}
      <header className="sticky top-0 z-30 border-b border-[var(--tg-border)] aura-header-blur">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--tg-accent)] text-white flex items-center justify-center shadow-xs shrink-0">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-[19px] leading-none text-[var(--tg-text)]">
                  Twiggy <span className="text-[var(--tg-accent)]">Genie</span>
                </span>
                <span className="hidden sm:inline-flex items-center text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[var(--tg-dark-pill)] text-[var(--tg-dark-pill-text)]">
                  MCP /mcp
                </span>
                {agentModelLabel && (
                  <span className="hidden md:inline-flex items-center text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-[var(--tg-surface-subtle)] border border-[var(--tg-border)] text-[var(--tg-text-muted)]">
                    {agentModelLabel}
                    {dbDialect === 'postgres' ? ' · Supabase' : ''}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--tg-text-soft)] truncate">
                Code-enforced diet, allergen & budget safety across 6 Indian cities
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto aura-rail-container px-4 sm:px-6 py-8 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Aura Showcase & Pulse Guardrails Card */}
          <section data-gsap-gate className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl aura-card p-6 space-y-5">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[var(--tg-accent-soft)] text-[var(--tg-accent-text)]">
                  <Sparkles className="w-3 h-3" />
                  AI Commerce + MCP Guardrails
                </span>
                <h2 className="font-display text-[30px] leading-tight font-bold text-[var(--tg-text)] mt-3">
                  Order dinner safely, by chat or voice.
                </h2>
                <p className="text-[13.5px] leading-relaxed text-[var(--tg-text-muted)] mt-2">
                  Browse 120 restaurants and 3,000 dishes across Bengaluru, Mumbai, Delhi,
                  Hyderabad, Chennai & Pune. Your profile locks safety rules in server code before
                  any cart mutation or order confirmation.
                </p>
              </div>

              {/* Aura Pulse-style hairline metric rows */}
              <div className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-surface-elevated)] divide-y divide-[var(--tg-border)] overflow-hidden">
                <div className="p-3.5 flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[var(--tg-text)]">
                        Diet & Allergen Lock
                      </span>
                      <span className="font-mono text-[10.5px] text-emerald-600 font-semibold">
                        SERVER CODE
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[var(--tg-text-muted)] mt-0.5">
                      Blocks veg/Jain/egg violations and allergens on cart, preview & checkout.
                    </p>
                  </div>
                </div>
                <div className="p-3.5 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[var(--tg-text)]">
                        ₹2,000 Two-Step Confirm
                      </span>
                      <span className="font-mono text-[10.5px] text-amber-600 font-semibold">
                        TOKEN GATE
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[var(--tg-text-muted)] mt-0.5">
                      Requires explicit second confirmation + one-time challenge token.
                    </p>
                  </div>
                </div>
                <div className="p-3.5 flex items-start gap-3">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[var(--tg-text)]">
                        Injection Shield
                      </span>
                      <span className="font-mono text-[10.5px] text-red-600 font-semibold">
                        SANITIZED
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[var(--tg-text-muted)] mt-0.5">
                      Neutralizes malicious menu instructions and locks your delivery address.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#191C21] text-white p-3.5 border border-white/10">
                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-zinc-200 font-semibold">
                    <Terminal className="w-3.5 h-3.5 text-[#F97316]" />
                    Remote MCP Ready
                  </span>
                  <span>8 Typed Tools</span>
                </div>
                <code className="font-mono text-[11px] text-orange-300 block leading-relaxed">
                  search_restaurants · get_menu · add_to_cart · preview_order · place_order
                </code>
              </div>
            </div>
          </section>

          {/* RIGHT: Aura Secure Login / Profile Card */}
          <section data-gsap-gate className="lg:col-span-7">
            <div className="aura-border-glow rounded-2xl shadow-lg overflow-hidden">
              <div className="px-6 py-5 bg-[var(--tg-surface-elevated)] border-b border-[var(--tg-border)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-[var(--tg-accent)] text-[11px] font-mono font-semibold uppercase tracking-wider mb-1">
                      <Shield className="w-3.5 h-3.5" />
                      Step 1 Required Before Ordering
                    </div>
                    <h1 className="font-display text-[24px] font-bold text-[var(--tg-text)]">
                      {mode === 'signup'
                        ? 'Create Account & Safety Profile'
                        : 'Welcome back to Twiggy Genie'}
                    </h1>
                  </div>

                  {/* Aura segmented selector */}
                  <div className="inline-flex rounded-full bg-[var(--tg-surface-subtle)] p-1 border border-[var(--tg-border)] gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer ${
                        mode === 'signup'
                          ? 'bg-[var(--tg-surface)] text-[var(--tg-accent)] shadow-xs'
                          : 'text-[var(--tg-text-muted)] hover:text-[var(--tg-text)]'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Sign Up
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer ${
                        mode === 'login'
                          ? 'bg-[var(--tg-surface)] text-[var(--tg-accent)] shadow-xs'
                          : 'text-[var(--tg-text-muted)] hover:text-[var(--tg-text)]'
                      }`}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Log In
                    </button>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="p-6 space-y-4 bg-[var(--tg-surface)]">
                {error && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-[13px] font-medium">
                    {error}
                  </div>
                )}

                {mode === 'signup' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                        Full Name
                      </span>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                        City
                      </span>
                      <select
                        value={city}
                        onChange={(e) => handleCityChange(e.target.value)}
                        className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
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
                    <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                      Email
                    </span>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                      Password
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                    />
                  </label>
                </div>

                {mode === 'signup' && (
                  <>
                    <label className="block">
                      <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                        Delivery Address (locked against prompt injections)
                      </span>
                      <input
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="100 Feet Road, Indiranagar, Bengaluru"
                        className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                          Diet Preference
                        </span>
                        <select
                          value={diet}
                          onChange={(e) => setDiet(e.target.value as Diet)}
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                        >
                          <option value="veg">Vegetarian</option>
                          <option value="jain">Jain-friendly</option>
                          <option value="eggetarian">Eggetarian</option>
                          <option value="nonveg">Non-veg</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                          Default Budget (₹)
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={budget}
                          onChange={(e) => setBudget(e.target.value)}
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] font-mono text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                        />
                      </label>
                    </div>

                    <div>
                      <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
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
                              className={`px-3 py-1 rounded-full text-[12px] font-medium border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-red-600 text-white border-red-600'
                                  : 'bg-[var(--tg-surface-subtle)] text-[var(--tg-text-muted)] border-[var(--tg-border)] hover:border-[var(--tg-accent)] hover:text-[var(--tg-text)]'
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
                  className="w-full py-3 rounded-xl bg-[var(--tg-accent)] hover:bg-[var(--tg-accent-hover)] text-white font-bold text-[14px] flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  <Sparkles className="w-4 h-4" />
                  {busy
                    ? 'Setting up your safe workspace...'
                    : mode === 'signup'
                      ? 'Save Safety Profile & Enter Twiggy Genie'
                      : 'Sign In & Enter Twiggy Genie'}
                </button>

                <p className="text-[11.5px] text-[var(--tg-text-soft)] flex items-center justify-center gap-1.5 pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Update diet, allergens, address, theme, or log out anytime from the top bar.
                </p>
              </form>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
