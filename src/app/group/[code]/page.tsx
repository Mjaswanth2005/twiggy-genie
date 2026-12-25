'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  Copy,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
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

  const pageRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3800);
  }, []);

  const loadGroup = useCallback(async () => {
    if (!code) return;
    try {
      const res = await fetch(`/api/group/${code}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? `Group order ${code} not found.`);
        return;
      }
      setGroup(json.group);
      setMenu(json.menu ?? []);
      setError(null);
    } catch {
      setError('Could not load group order. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup]);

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
      const token = typeof window !== 'undefined' ? localStorage.getItem('twiggy_token') : null;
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
    <div ref={pageRef} className="min-h-screen bg-[#FAF7F2] text-[#1C1613]">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-[13px] font-semibold flex items-center gap-2 max-w-sm ${
            toast.type === 'ok'
              ? 'bg-[#1C1613] text-white border-[#3A2E27]'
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

      <header className="sticky top-0 z-30 bg-[#FAF7F2]/92 backdrop-blur-md border-b border-[#E8DFD3]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E2D6C7] hover:border-[#E85D04] text-[12.5px] font-semibold"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Genie
            </Link>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#E85D04] text-white flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h1 className="font-extrabold text-[15px] leading-tight">Group Order</h1>
                <p className="font-mono text-[11px] text-[#7D6E62]">Code: {code}</p>
              </div>
            </div>
          </div>

          <button
            onClick={copyShareLink}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1C1613] hover:bg-[#322822] text-white text-[12px] font-semibold cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Link Copied' : 'Copy Share Link'}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">
        {loading ? (
          <div className="rounded-2xl bg-white border border-[#E8DFD3] p-10 text-center text-[#6B5D52]">
            Loading group order...
          </div>
        ) : error || !group ? (
          <div className="rounded-2xl bg-white border border-red-200 p-8 text-center">
            <ShieldAlert className="w-8 h-8 text-red-500 mx-auto mb-2" />
            <h2 className="font-bold text-[17px] text-[#1C1613]">Group order unavailable</h2>
            <p className="text-[13.5px] text-[#6B5D52] mt-1">{error ?? 'Not found.'}</p>
            <Link
              href="/"
              className="inline-block mt-4 px-4 py-2 rounded-xl bg-[#E85D04] text-white text-[13px] font-semibold"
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
                className="rounded-2xl bg-white border border-[#E8DFD3] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="inline-block text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 mb-1">
                      {group.status}
                    </span>
                    <h2 className="font-extrabold text-[20px]">{group.title}</h2>
                    <p className="text-[13px] text-[#6B5D52] flex items-center gap-1.5 mt-0.5">
                      <UtensilsCrossed className="w-3.5 h-3.5 text-[#E85D04]" />
                      {group.restaurant_name} · {group.restaurant_city}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#7D6E62]">Members</p>
                    <p className="font-extrabold text-[18px] text-[#E85D04]">{group.member_count}</p>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#F2EAE0] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[#5C4E44]">Your Name</span>
                    <input
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      placeholder="e.g. Priya"
                      className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-semibold text-[#5C4E44]">
                      Your Diet (enforced on server)
                    </span>
                    <select
                      value={memberDiet}
                      onChange={(e) => setMemberDiet(e.target.value as Diet)}
                      className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] bg-white focus:outline-none focus:border-[#E85D04]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain-friendly</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-veg</option>
                    </select>
                  </label>
                </div>

                <div>
                  <span className="text-[12px] font-semibold text-[#5C4E44]">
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
                          className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium border cursor-pointer ${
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
              </div>

              <div
                data-gsap-group-card
                className="rounded-2xl bg-white border border-[#E8DFD3] p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-[15px]">Restaurant Menu</h3>
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter dishes..."
                    className="w-48 px-3 py-1.5 rounded-xl border border-[#DDD0C0] text-[12.5px] focus:outline-none focus:border-[#E85D04]"
                  />
                </div>
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {filteredMenu.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-[#EFE6DA] bg-[#FCF9F4] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[13.5px] truncate">{d.name}</p>
                        <p className="text-[11.5px] text-[#6B5D52]">
                          ₹{d.price} · {d.veg_type}
                          {d.jain_friendly ? ' · Jain' : ''} · Spice {d.spice_level}/5
                          {d.allergens.length > 0 ? ` · Contains: ${d.allergens.join(', ')}` : ''}
                        </p>
                      </div>
                      <button
                        disabled={busyId === d.id || group.status !== 'OPEN'}
                        onClick={() => handleAddDish(d)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#E85D04] hover:bg-[#D04F00] text-white text-[12px] font-semibold shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {busyId === d.id ? 'Adding...' : 'Add'}
                      </button>
                    </div>
                  ))}
                  {filteredMenu.length === 0 && (
                    <p className="text-center text-[13px] text-[#7D6E62] py-6">No matching dishes.</p>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT: Shared group cart */}
            <aside className="lg:col-span-5">
              <div
                data-gsap-group-card
                className="rounded-2xl bg-white border border-[#E8DFD3] p-5 sticky top-20 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-[16px]">Shared Basket</h3>
                  <span className="text-[12px] text-[#6B5D52]">{group.items.length} line items</span>
                </div>

                {group.items.length === 0 ? (
                  <p className="text-[13px] text-[#7D6E62] py-6 text-center bg-[#FAF7F2] rounded-xl border border-dashed border-[#DDD0C0]">
                    No items yet. Enter your name and add a safe dish from the menu!
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {group.items.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#EFE6DA] bg-[#FCF9F4] p-3 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[13px] truncate">{item.dish_name}</p>
                          <p className="text-[11.5px] text-[#6B5D52]">
                            For <strong>{item.member_name}</strong> ({item.member_diet}
                            {item.member_allergens.length > 0
                              ? `, no ${item.member_allergens.join(', ')}`
                              : ''}
                            )
                          </p>
                          <p className="text-[11.5px] font-semibold text-[#1C1613] mt-0.5">
                            {item.quantity} × ₹{item.unit_price} = ₹{item.line_total}
                          </p>
                        </div>
                        <button
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`Remove ${item.dish_name}`}
                          className="p-1.5 rounded-lg text-[#8D7D6F] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-xl bg-[#FAF7F2] border border-[#E8DFD3] p-3.5 flex items-center justify-between">
                  <span className="font-semibold text-[13px] text-[#5C4E44]">Group Subtotal</span>
                  <span className="font-extrabold text-[18px] text-[#1C1613]">₹{group.subtotal}</span>
                </div>

                {group.items.length > 0 && group.status === 'OPEN' && (
                  <button
                    type="button"
                    disabled={checkingOut}
                    onClick={handleHostCheckout}
                    className="w-full py-2.5 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold text-[13.5px] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {checkingOut ? 'Importing to Host Cart...' : 'Import to Host Cart & Checkout'}
                  </button>
                )}

                {group.status === 'LOCKED' && (
                  <Link
                    href="/"
                    className="block w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[13.5px] text-center"
                  >
                    Locked — Open Cart on Genie to Confirm Order
                  </Link>
                )}

                <p className="text-[11.5px] text-[#6B5D52] leading-snug">
                  Per-member guardrails are enforced on the server: every friend&apos;s dish is checked
                  against <strong>their own</strong> diet and blocked allergens before being added.
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
