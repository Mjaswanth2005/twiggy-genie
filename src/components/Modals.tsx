'use client';

import React, { useRef, useState } from 'react';
import { X, Copy, Check, Shield, Terminal, User, LogIn, LogOut } from 'lucide-react';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
import {
  AllergenSlug,
  Diet,
  PublicUser,
  SUPPORTED_CITIES,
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

export function ProfileAuthModal({
  open,
  user,
  token,
  onClose,
  onAuthChange,
  onLogout,
}: {
  open: boolean;
  user: PublicUser | null;
  token: string | null;
  onClose: () => void;
  onAuthChange: (user: PublicUser, token?: string) => void;
  onLogout?: () => void;
}) {
  const [tab, setTab] = useState<'profile' | 'login' | 'signup'>('profile');
  const [name, setName] = useState(user?.name ?? '');
  const [city, setCity] = useState<string>(user?.city ?? 'Bengaluru');
  const [address, setAddress] = useState(user?.address_line ?? '');
  const [diet, setDiet] = useState<Diet>(user?.diet ?? 'veg');
  const [allergens, setAllergens] = useState<AllergenSlug[]>(user?.allergens ?? []);
  const [budget, setBudget] = useState(String(user?.default_budget ?? 500));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!open || prefersReducedMotion()) return;
      gsap.from('[data-gsap-backdrop]', { opacity: 0, duration: 0.2, ease: 'power1.out' });
      gsap.from('[data-gsap-dialog]', {
        scale: 0.94,
        y: 16,
        opacity: 0,
        duration: 0.32,
        ease: 'back.out(1.4)',
        clearProps: 'transform,opacity',
      });
    },
    { scope: modalRef, dependencies: [open] }
  );

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  React.useEffect(() => {
    if (user && open) {
      setName(user.name);
      setCity(user.city);
      setAddress(user.address_line);
      setDiet(user.diet);
      setAllergens(user.allergens);
      setBudget(String(user.default_budget));
      setMsg(null);
    }
  }, [user, open]);

  if (!open) return null;

  function toggleAllergen(slug: AllergenSlug) {
    setAllergens((prev) =>
      prev.includes(slug) ? prev.filter((a) => a !== slug) : [...prev, slug]
    );
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name,
          city,
          address_line: address,
          diet,
          allergens,
          budget: Number(budget) || 500,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to update profile');
      onAuthChange(json.user);
      setMsg({ type: 'ok', text: 'Safety profile saved! Guardrails updated immediately.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Error' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAuth(mode: 'login' | 'signup', e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'login'
            ? { email, password }
            : { email, password, name: name || undefined, city, diet, allergens, budget: Number(budget) || 500 }
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Auth failed');
      onAuthChange(json.user, json.token);
      setMsg({ type: 'ok', text: mode === 'login' ? 'Signed in!' : 'Account created!' });
      setTab('profile');
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={modalRef}
      data-gsap-backdrop
      role="dialog"
      aria-modal="true"
      aria-label="Profile and Safety Guardrails"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#1C1613]/45 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div data-gsap-dialog className="bg-white border border-[#E6DACB] rounded-2xl shadow-xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EFE6DA]">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#E85D04]" />
            <h2 className="font-bold text-[16px] text-[#1C1613]">Profile & Safety Guardrails</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-[#F5EFE6] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 px-5 pt-3 border-b border-[#EFE6DA] bg-[#FCF9F4]">
          {(
            [
              ['profile', 'Safety Profile', User],
              ['login', 'Log In', LogIn],
              ['signup', 'Sign Up', User],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => {
                setTab(id);
                setMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === id
                  ? 'border-[#E85D04] text-[#E85D04]'
                  : 'border-transparent text-[#6B5D52] hover:text-[#1C1613]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto">
          {msg && (
            <div
              className={`mb-3 px-3 py-2 rounded-xl text-[12.5px] font-medium ${
                msg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              {msg.text}
            </div>
          )}

          {tab === 'profile' ? (
            <form onSubmit={saveProfile} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">City</span>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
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

              <label className="block">
                <span className="text-[12px] font-semibold text-[#5C4E44]">
                  Delivery Address (locked against prompt injections)
                </span>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">Diet (enforced in code)</span>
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
                  <span className="text-[12px] font-semibold text-[#5C4E44]">Default Budget (₹)</span>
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

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-[#E85D04] hover:bg-[#D04F00] text-white font-semibold text-[13.5px] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Saving...' : 'Save Safety Profile'}
                </button>
                {onLogout && user && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onLogout}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-[13px] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Log Out
                  </button>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => handleAuth(tab, e)} className="space-y-3">
              {tab === 'signup' && (
                <label className="block">
                  <span className="text-[12px] font-semibold text-[#5C4E44]">Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-[#DDD0C0] text-[13px] focus:outline-none focus:border-[#E85D04]"
                  />
                </label>
              )}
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
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-[#E85D04] hover:bg-[#D04F00] text-white font-semibold text-[13.5px] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Working...' : tab === 'login' ? 'Log In' : 'Create Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function McpConnectModal({
  open,
  token,
  onClose,
}: {
  open: boolean;
  token: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const mcpModalRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!open || prefersReducedMotion()) return;
      gsap.from('[data-gsap-backdrop]', { opacity: 0, duration: 0.2, ease: 'power1.out' });
      gsap.from('[data-gsap-dialog]', {
        scale: 0.94,
        y: 16,
        opacity: 0,
        duration: 0.32,
        ease: 'back.out(1.4)',
        clearProps: 'transform,opacity',
      });
    },
    { scope: mcpModalRef, dependencies: [open] }
  );
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const mcpUrl = `${origin}/mcp`;
  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token ?? '<YOUR_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );
  const curlSnippet = `curl -s -X POST ${origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div
      ref={mcpModalRef}
      data-gsap-backdrop
      role="dialog"
      aria-modal="true"
      aria-label="Connect Any AI Assistant via MCP"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#1C1613]/45 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div data-gsap-dialog className="bg-white border border-[#E6DACB] rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#EFE6DA]">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-[#E85D04]" />
            <h2 className="font-bold text-[15.5px] text-[#1C1613]">Connect Any AI Assistant via MCP</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-[#F5EFE6] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[82vh] overflow-y-auto">
          <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DACB] p-2.5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#6B5D52]">
                Streamable HTTP Endpoint
              </span>
              <button
                onClick={() => copy('url', mcpUrl)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E85D04] cursor-pointer"
              >
                {copied === 'url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'url' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <code className="font-mono text-[12.5px] text-[#1C1613] break-all">{mcpUrl}</code>
          </div>

          <div className="rounded-xl bg-[#1C1613] text-[#FAF7F2] p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-[#D6C8B8]">
                Claude Desktop / Cursor / MCP Inspector Config
              </span>
              <button
                onClick={() => copy('cfg', configSnippet)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF9F5A] cursor-pointer"
              >
                {copied === 'cfg' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'cfg' ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
            <pre className="font-mono text-[11px] leading-snug whitespace-pre-wrap break-all">{configSnippet}</pre>
          </div>

          <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DACB] p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#6B5D52]">
                Eval Token Contract
              </span>
              <button
                onClick={() => copy('curl', curlSnippet)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E85D04] cursor-pointer"
              >
                {copied === 'curl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'curl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="font-mono text-[10.5px] text-[#3A2F27] whitespace-pre-wrap break-all">{curlSnippet}</pre>
          </div>

          <p className="text-[11.5px] text-[#6B5D52] leading-snug">
            Exposed tools: <code className="font-mono text-[#B84300]">search_restaurants</code>,{' '}
            <code className="font-mono text-[#B84300]">get_menu</code>,{' '}
            <code className="font-mono text-[#B84300]">add_to_cart</code>,{' '}
            <code className="font-mono text-[#B84300]">view_cart</code>,{' '}
            <code className="font-mono text-[#B84300]">preview_order</code>,{' '}
            <code className="font-mono text-[#B84300]">place_order</code>,{' '}
            <code className="font-mono text-[#B84300]">track_order</code>,{' '}
            <code className="font-mono text-[#B84300]">cancel_order</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
