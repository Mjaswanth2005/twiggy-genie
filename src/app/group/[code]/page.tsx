'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  Copy,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
import { ThemeToggle } from '@/components/ThemeToggle';
import { getCuisineVisual } from '@/lib/cuisine-visuals';
import type { GroupOrderDTO } from '@/lib/group-orders';
import type { AllergenSlug, Diet, DishDTO } from '@/lib/types';

const ALL_ALLERGENS: AllergenSlug[] = [
  'peanut',
  'tree_nut',
  'shellfish',
  'dairy',
  'gluten',
  'soy',
  'egg',
];

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const code = (params?.code ?? '').toUpperCase();

  const [group, setGroup] = useState<GroupOrderDTO | null>(null);
  const [menu, setMenu] = useState<DishDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [memberName, setMemberName] = useState('');
  const [memberDiet, setMemberDiet] = useState<Diet>('veg');
  const [memberAllergens, setMemberAllergens] = useState<AllergenSlug[]>([]);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [liveSync, setLiveSync] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const pageRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3800);
  }, []);

  const loadGroup = useCallback(async (silent = false) => {
    if (!code) return;
    if (silent) setRefreshing(true);
    try {
      const res = await fetch(`/api/group/${code}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        if (!silent) setError(json.error ?? `Group order ${code} not found.`);
        return;
      }
      setGroup(json.group);
      setMenu(json.menu ?? []);
      setError(null);
      setLastSyncedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    } catch {
      if (!silent) setError('Could not load group order. Please retry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [code]);

  useEffect(() => {
    loadGroup(false);
  }, [loadGroup]);

  // Live 4s auto-sync while group order is OPEN (pauses when tab is hidden)
  useEffect(() => {
    if (!code || !liveSync || group?.status !== 'OPEN') return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadGroup(true);
    }, 4000);
    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        void loadGroup(true);
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [code, liveSync, group?.status, loadGroup]);

  useGSAP(
    () => {
      if (loading || prefersReducedMotion()) return;
      gsap.from('[data-gsap-group-card]', {
        y: 16,
        opacity: 0,
        duration: 0.45,
        stagger: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
    },
    { scope: pageRef, dependencies: [loading] }
  );

  function toggleAllergen(slug: AllergenSlug) {
    setMemberAllergens((prev) =>
      prev.includes(slug) ? prev.filter((a) => a !== slug) : [...prev, slug]
    );
  }

  async function handleAddDish(dish: DishDTO) {
    if (!memberName.trim()) {
      showToast('err', 'Enter your name first so we know whose item this is.');
      return;
    }
    setBusyId(dish.id);
    try {
      const res = await fetch(`/api/group/${code}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          member_name: memberName.trim(),
          member_diet: memberDiet,
          member_allergens: memberAllergens,
          dish_id: dish.id,
          quantity: 1,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast('err', json.error ?? 'Blocked by safety guardrail.');
        return;
      }
      setGroup(json.group);
      showToast('ok', `Added ${dish.name} for ${memberName.trim()}!`);
    } catch {
      showToast('err', 'Network error while adding item.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveItem(itemId: string) {
    try {
      const res = await fetch(`/api/group/${code}/items?item_id=${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) {
        showToast('err', json.error ?? 'Could not remove item.');
        return;
      }
      setGroup(json.group);
    } catch {
      showToast('err', 'Network error removing item.');
    }
  }

  async function handleHostCheckout() {
    setCheckingOut(true);
    try {
      const token =
        typeof window !== 'undefined'
          ? localStorage.getItem('twiggy_bearer_token') || localStorage.getItem('twiggy_token')
          : null;
      const res = await fetch(`/api/group/${code}/checkout`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (!res.ok) {
        showToast('err', json.error ?? 'Only the signed-in host can send this basket to checkout.');
        return;
      }
      setGroup(json.group);
      showToast('ok', 'Group items imported into your cart! Returning to Genie to preview & place.');
      setTimeout(() => {
        if (typeof window !== 'undefined') window.location.href = '/';
      }, 900);
    } catch {
      showToast('err', 'Network error checking out group order.');
    } finally {
      setCheckingOut(false);
    }
  }

  async function copyShareLink() {
    if (typeof window === 'undefined') return;
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const filteredMenu = menu.filter((d) =>
    d.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div ref={pageRef} className="min-h-screen bg-[var(--tg-bg)] text-[var(--tg-text)]">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-[13px] font-semibold flex items-center gap-2 max-w-sm ${
            toast.type === 'ok'
              ? 'bg-[#191C21] text-white border-white/15'
              : 'bg-red-600 text-white border-red-700'
          }`}
        >
          {toast.type === 'ok' ? (
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <header className="sticky top-0 z-30 aura-header-blur border-b border-[var(--tg-border)]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--tg-surface)] border border-[var(--tg-border)] hover:border-[var(--tg-accent)] text-[12.5px] font-semibold"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Genie
            </Link>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[var(--tg-accent)] text-white flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h1 className="font-display font-bold text-[17px] leading-tight">Group Order</h1>
                <p className="font-mono text-[11px] text-[var(--tg-text-soft)]">Code: {code}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {group?.status === 'OPEN' && (
              <button
                type="button"
                onClick={() => setLiveSync((v) => !v)}
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono font-semibold cursor-pointer ${
                  liveSync
                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/25'
                    : 'bg-[var(--tg-surface)] text-[var(--tg-text-muted)] border-[var(--tg-border)]'
                }`}
                title="Toggle 4-second live group basket sync"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    liveSync ? 'bg-emerald-500 animate-ping' : 'bg-zinc-400'
                  }`}
                />
                {liveSync ? 'Live 4s' : 'Paused'}
              </button>
            )}
            <ThemeToggle />
            <button
              onClick={copyShareLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--tg-dark-pill)] hover:bg-[var(--tg-dark-pill-hover)] text-[var(--tg-dark-pill-text)] text-[12px] font-semibold cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Link Copied' : 'Copy Share Link'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto aura-rail-container px-4 py-6">
        {loading ? (
          <div className="rounded-2xl aura-card p-10 text-center text-[var(--tg-text-muted)]">
            Loading group order...
          </div>
        ) : error || !group ? (
          <div className="rounded-2xl aura-card border-red-500/30 p-8 text-center">
            <ShieldAlert className="w-8 h-8 text-red-500 mx-auto mb-2" />
            <h2 className="font-display font-bold text-[19px] text-[var(--tg-text)]">
              Group order unavailable
            </h2>
            <p className="text-[13.5px] text-[var(--tg-text-muted)] mt-1">{error ?? 'Not found.'}</p>
            <Link
              href="/"
              className="inline-block mt-4 px-4 py-2 rounded-xl bg-[var(--tg-accent)] text-white text-[13px] font-semibold"
            >
              Return Home
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* LEFT: Member safety profile & menu */}
            <div className="lg:col-span-7 space-y-4">
              <div
                data-gsap-group-card
                className="rounded-2xl aura-border-glow p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="inline-block font-mono text-[10.5px] font-bold uppercase tracking-wide px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/25 mb-1.5">
                      {group.status}
                    </span>
                    <h2 className="font-display font-bold text-[22px] text-[var(--tg-text)]">
                      {group.title}
                    </h2>
                    <p className="text-[13px] text-[var(--tg-text-muted)] flex items-center gap-1.5 mt-0.5">
                      <UtensilsCrossed className="w-3.5 h-3.5 text-[var(--tg-accent)]" />
                      {group.restaurant_name} · {group.restaurant_city}
                    </p>
                  </div>
                  <div className="text-right rounded-xl px-3 py-1.5 bg-[var(--tg-surface-subtle)] border border-[var(--tg-border)]">
                    <p className="text-[10px] font-mono uppercase text-[var(--tg-text-soft)]">Members</p>
                    <p className="font-mono font-extrabold text-[18px] text-[var(--tg-accent)]">
                      {group.member_count}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--tg-border)] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">Your Name</span>
                    <input
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      placeholder="e.g. Priya"
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                      Your Diet (enforced on server)
                    </span>
                    <select
                      value={memberDiet}
                      onChange={(e) => setMemberDiet(e.target.value as Diet)}
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain-friendly</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-veg</option>
                    </select>
                  </label>
                </div>

                <div>
                  <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                    Your Blocked Allergens
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {ALL_ALLERGENS.map((a) => {
                      const active = memberAllergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium border cursor-pointer transition-colors ${
                            active
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-[var(--tg-surface-subtle)] text-[var(--tg-text-muted)] border-[var(--tg-border)] hover:border-[var(--tg-accent)]'
                          }`}
                        >
                          {active ? '✕ ' : '+ '}
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div data-gsap-group-card className="rounded-2xl aura-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-[15px] text-[var(--tg-text)]">Restaurant Menu</h3>
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter dishes..."
                    className="w-48 px-3 py-1.5 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[12.5px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                  />
                </div>
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {filteredMenu.map((d) => {
                    const visual = getCuisineVisual(d.veg_type === 'veg' ? 'South Indian' : 'North Indian');
                    return (
                      <div
                        key={d.id}
                        className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-surface-elevated)] p-3 flex items-center justify-between gap-3 hover:border-[var(--tg-border-strong)] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[13.5px] text-[var(--tg-text)] truncate">
                            <span className="mr-1.5">{visual.emoji}</span>
                            {d.name}
                          </p>
                          <p className="text-[11.5px] font-mono text-[var(--tg-text-muted)] mt-0.5">
                            ₹{d.price} · {d.veg_type}
                            {d.jain_friendly ? ' · jain' : ''} · spice {d.spice_level}/5
                            {d.allergens.length > 0 ? ` · [${d.allergens.join(', ')}]` : ''}
                          </p>
                        </div>
                        <button
                          disabled={busyId === d.id || group.status !== 'OPEN'}
                          onClick={() => handleAddDish(d)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--tg-accent)] hover:bg-[var(--tg-accent-hover)] text-white text-[12px] font-semibold shrink-0 disabled:opacity-50 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {busyId === d.id ? 'Adding...' : 'Add'}
                        </button>
                      </div>
                    );
                  })}
                  {filteredMenu.length === 0 && (
                    <p className="text-center text-[13px] text-[var(--tg-text-soft)] py-6">
                      No matching dishes.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT: Shared group cart */}
            <aside className="lg:col-span-5">
              <div
                data-gsap-group-card
                className="rounded-2xl aura-card p-5 sticky top-20 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-[18px] text-[var(--tg-text)]">
                    Shared Basket
                  </h3>
                  <div className="flex items-center gap-2">
                    {lastSyncedAt && (
                      <span className="font-mono text-[10.5px] text-[var(--tg-text-soft)]">
                        {lastSyncedAt}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => loadGroup(true)}
                      disabled={refreshing}
                      className="p-1 rounded-lg hover:bg-[var(--tg-surface-subtle)] text-[var(--tg-text-muted)] cursor-pointer disabled:opacity-40"
                      title="Refresh group basket now"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    </button>
                    <span className="font-mono text-[11.5px] text-[var(--tg-text-muted)]">
                      {group.items.length} items
                    </span>
                  </div>
                </div>

                {group.items.length === 0 ? (
                  <p className="text-[13px] text-[var(--tg-text-soft)] py-6 text-center bg-[var(--tg-surface-elevated)] rounded-xl border border-dashed border-[var(--tg-border)]">
                    No items yet. Enter your name and add a safe dish from the menu!
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {group.items.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-surface-elevated)] p-3 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[13px] text-[var(--tg-text)] truncate">
                            {item.dish_name}
                          </p>
                          <p className="text-[11.5px] text-[var(--tg-text-muted)]">
                            For <strong className="text-[var(--tg-text)]">{item.member_name}</strong> ({item.member_diet}
                            {item.member_allergens.length > 0
                              ? `, no ${item.member_allergens.join(', ')}`
                              : ''}
                            )
                          </p>
                          <p className="font-mono text-[11.5px] font-semibold text-[var(--tg-text)] mt-0.5">
                            {item.quantity} × ₹{item.unit_price} = ₹{item.line_total}
                          </p>
                        </div>
                        <button
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`Remove ${item.dish_name}`}
                          className="p-1.5 rounded-lg text-[var(--tg-text-soft)] hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-xl bg-[var(--tg-surface-subtle)] border border-[var(--tg-border)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[12px] text-[var(--tg-text-muted)]">
                    <span>Items Subtotal</span>
                    <span className="font-mono font-semibold text-[var(--tg-text)]">₹{group.subtotal}</span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-[var(--tg-text-muted)]">
                    <span>Delivery {group.subtotal >= 499 ? '(Free ≥ ₹499)' : ''}</span>
                    <span className="font-mono font-semibold text-[var(--tg-text)]">₹{group.delivery_fee}</span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-[var(--tg-text-muted)]">
                    <span>GST (5%)</span>
                    <span className="font-mono font-semibold text-[var(--tg-text)]">₹{group.gst}</span>
                  </div>
                  <div className="pt-2 border-t border-[var(--tg-border)] flex items-center justify-between">
                    <span className="font-semibold text-[13px] text-[var(--tg-text)]">Estimated Total</span>
                    <span className="font-mono font-extrabold text-[18px] text-[var(--tg-text)]">
                      ₹{group.total}
                    </span>
                  </div>
                </div>

                {group.member_splits.length > 0 && (
                  <div className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-surface-elevated)] p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-mono font-bold uppercase tracking-wide text-[var(--tg-text-muted)]">
                        Per-Person Bill Split
                      </span>
                      <span className="text-[10.5px] font-mono text-[var(--tg-text-soft)]">
                        incl. fee & GST
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {group.member_splits.map((ms) => (
                        <div
                          key={ms.member_name}
                          className="flex items-center justify-between gap-2 text-[12.5px] py-1 border-b last:border-b-0 border-[var(--tg-border)]"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[var(--tg-text)]">{ms.member_name}</span>
                            <span className="text-[11px] font-mono text-[var(--tg-text-soft)] ml-1.5">
                              ({ms.item_count} item{ms.item_count > 1 ? 's' : ''} · ₹{ms.subtotal} + ₹
                              {ms.delivery_share + ms.gst_share} fee/GST)
                            </span>
                          </div>
                          <span className="font-mono font-bold text-[var(--tg-accent)] shrink-0">
                            ₹{ms.total_share}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {group.items.length > 0 && (
                  <div
                    className={`rounded-xl border p-3 text-[12px] ${
                      group.host_ready
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {group.host_ready ? (
                        <>
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>Host Safety Pre-Check Passed — ready for checkout</span>
                        </>
                      ) : (
                        <>
                          <ShieldAlert className="w-4 h-4 shrink-0" />
                          <span>Host Checkout Blocked Until Resolved:</span>
                        </>
                      )}
                    </div>
                    {!group.host_ready && (
                      <ul className="mt-1.5 space-y-0.5 pl-5 list-disc text-[11.5px]">
                        {group.host_warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {group.items.length > 0 && group.status === 'OPEN' && (
                  <button
                    type="button"
                    disabled={checkingOut || !group.host_ready}
                    onClick={handleHostCheckout}
                    className="w-full py-2.5 rounded-xl bg-[var(--tg-accent)] hover:bg-[var(--tg-accent-hover)] text-white font-bold text-[13.5px] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {checkingOut ? 'Importing to Host Cart...' : 'Import to Host Cart & Checkout'}
                  </button>
                )}

                {group.status === 'LOCKED' && (
                  <Link
                    href="/"
                    className="block w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13.5px] text-center"
                  >
                    Locked — Open Cart on Genie to Confirm Order
                  </Link>
                )}

                <p className="text-[11.5px] text-[var(--tg-text-soft)] leading-relaxed">
                  Per-member guardrails are enforced on the server: every friend&apos;s dish is checked
                  against <strong className="text-[var(--tg-text)]">their own</strong> diet and blocked allergens before being added.
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
