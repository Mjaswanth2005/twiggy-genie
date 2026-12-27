'use client';

import React, { useRef, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Shield,
  Terminal,
  User,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  Trash2,
  Play,
  Loader2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
import {
  AllergenSlug,
  CITY_CENTERS,
  Diet,
  PublicUser,
  SavedAddress,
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
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(user?.saved_addresses ?? []);
  const [newAddrLabel, setNewAddrLabel] = useState('');
  const [newAddrCity, setNewAddrCity] = useState<SupportedCity>(user?.city ?? 'Bengaluru');
  const [newAddrLine, setNewAddrLine] = useState('');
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
      setSavedAddresses(
        user.saved_addresses && user.saved_addresses.length > 0
          ? user.saved_addresses
          : [{ id: 'addr_default', label: 'Primary', city: user.city, address_line: user.address_line }]
      );
      setNewAddrCity(user.city);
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
          saved_addresses: savedAddresses,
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
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        data-gsap-dialog
        className="bg-[var(--tg-surface)] border border-[var(--tg-border)] rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--tg-border)]">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[var(--tg-accent)]" />
            <h2 className="font-display font-bold text-[18px] text-[var(--tg-text)]">
              Profile & Safety Guardrails
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[var(--tg-text-muted)] hover:bg-[var(--tg-surface-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 px-5 pt-2.5 border-b border-[var(--tg-border)] bg-[var(--tg-surface-elevated)]">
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
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === id
                  ? 'border-[var(--tg-accent)] text-[var(--tg-accent)]'
                  : 'border-transparent text-[var(--tg-text-muted)] hover:text-[var(--tg-text)]'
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
                  ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/30'
                  : 'bg-red-500/10 text-red-500 border border-red-500/30'
              }`}
            >
              {msg.text}
            </div>
          )}

          {tab === 'profile' ? (
            <form onSubmit={saveProfile} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">City</span>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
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

              <label className="block">
                <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                  Active Delivery Address (locked against prompt injections)
                </span>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                />
              </label>

              <div className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-surface-elevated)] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-[var(--tg-text-muted)] inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[var(--tg-accent)]" />
                    Saved Addresses (Home / Work)
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--tg-text-soft)]">
                    Click to activate
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {savedAddresses.map((sa) => {
                    const isActive =
                      sa.address_line.trim() === address.trim() && sa.city === city;
                    return (
                      <div
                        key={sa.id}
                        className={`inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1.5 py-1 text-[11.5px] ${
                          isActive
                            ? 'bg-[var(--tg-accent)] text-white border-[var(--tg-accent)]'
                            : 'bg-[var(--tg-surface)] text-[var(--tg-text)] border-[var(--tg-border)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCity(sa.city);
                            setAddress(sa.address_line);
                          }}
                          className="cursor-pointer font-semibold truncate max-w-[200px]"
                          title={`${sa.city}: ${sa.address_line}`}
                        >
                          {sa.label} ({sa.city})
                        </button>
                        {savedAddresses.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSavedAddresses((prev) => prev.filter((x) => x.id !== sa.id))
                            }
                            aria-label={`Remove ${sa.label}`}
                            className="p-0.5 rounded-full hover:bg-black/15 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-12 gap-1.5 pt-1">
                  <input
                    value={newAddrLabel}
                    onChange={(e) => setNewAddrLabel(e.target.value)}
                    placeholder="Label (Work)"
                    className="col-span-3 px-2 py-1.5 rounded-lg bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[11.5px] text-[var(--tg-text)]"
                  />
                  <select
                    value={newAddrCity}
                    onChange={(e) => setNewAddrCity(e.target.value as SupportedCity)}
                    className="col-span-3 px-1.5 py-1.5 rounded-lg bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[11.5px] text-[var(--tg-text)]"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    value={newAddrLine}
                    onChange={(e) => setNewAddrLine(e.target.value)}
                    placeholder={CITY_CENTERS[newAddrCity].defaultAddress}
                    className="col-span-4 px-2 py-1.5 rounded-lg bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[11.5px] text-[var(--tg-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const line = (newAddrLine.trim() || CITY_CENTERS[newAddrCity].defaultAddress).slice(0, 160);
                      const label = (newAddrLabel.trim() || 'Work').slice(0, 32);
                      const id = `addr_${Date.now().toString(36)}`;
                      setSavedAddresses((prev) => [
                        ...prev.slice(0, 5),
                        { id, label, city: newAddrCity, address_line: line },
                      ]);
                      setNewAddrLabel('');
                      setNewAddrLine('');
                    }}
                    className="col-span-2 inline-flex items-center justify-center gap-0.5 rounded-lg bg-[var(--tg-dark-pill)] text-[var(--tg-dark-pill-text)] text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">
                    Diet (enforced in code)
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
                        className={`px-2.5 py-1 rounded-full text-[12px] font-medium border transition-colors cursor-pointer ${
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

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-[var(--tg-accent)] hover:bg-[var(--tg-accent-hover)] text-white font-semibold text-[13.5px] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Saving...' : 'Save Safety Profile'}
                </button>
                {onLogout && user && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onLogout}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-500 font-semibold text-[13px] transition-colors cursor-pointer"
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
                  <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="mt-1 w-full px-3 py-2 rounded-lg bg-[var(--tg-surface-elevated)] border border-[var(--tg-border)] text-[13px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
                  />
                </label>
              )}
              <label className="block">
                <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">Email</span>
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
                <span className="text-[12px] font-semibold text-[var(--tg-text-muted)]">Password</span>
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
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-[var(--tg-accent)] hover:bg-[var(--tg-accent-hover)] text-white font-semibold text-[13.5px] disabled:opacity-50 cursor-pointer"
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
  const [demoRunning, setDemoRunning] = useState(false);
  const [demoChecks, setDemoChecks] = useState<
    Array<{ id: string; label: string; ok: boolean; detail: string; ms: number }>
  >([]);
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

  async function runLiveMcpDemo() {
    setDemoRunning(true);
    setDemoChecks([]);
    const results: Array<{ id: string; label: string; ok: boolean; detail: string; ms: number }> = [];
    const pushStep = (step: { id: string; label: string; ok: boolean; detail: string; ms: number }) => {
      results.push(step);
      setDemoChecks([...results]);
    };

    try {
      // 1. Verify unauthenticated /mcp rejects with 401
      const t1 = performance.now();
      const unauth = await fetch('/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      pushStep({
        id: 'auth',
        label: 'Unauthenticated /mcp blocked (401)',
        ok: unauth.status === 401,
        detail: `HTTP ${unauth.status}`,
        ms: Math.round(performance.now() - t1),
      });

      // 2. Mint scoped eval bearer token
      const t2 = performance.now();
      const tokRes = await fetch('/api/eval/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
      });
      const tokJson = await tokRes.json();
      const evalToken = String(tokJson.token ?? '');
      pushStep({
        id: 'token',
        label: 'POST /api/eval/token (veg, no peanut)',
        ok: tokRes.ok && evalToken.length > 10,
        detail: tokRes.ok ? 'Bearer token issued' : `HTTP ${tokRes.status}`,
        ms: Math.round(performance.now() - t2),
      });
      if (!evalToken) return;

      const mcpCall = async (id: number, method: string, params?: unknown) => {
        const res = await fetch('/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${evalToken}`,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        });
        return { status: res.status, json: await res.json() };
      };

      // 3. tools/list check (8 tools + outputSchema)
      const t3 = performance.now();
      const listOut = await mcpCall(2, 'tools/list', {});
      const tools = listOut.json?.result?.tools ?? [];
      const hasAllSchemas =
        tools.length === 8 && tools.every((t: { inputSchema?: unknown; outputSchema?: unknown }) => t.inputSchema && t.outputSchema);
      pushStep({
        id: 'tools',
        label: 'MCP tools/list exposes 8 typed schemas',
        ok: hasAllSchemas,
        detail: `${tools.length} tools with inputSchema + outputSchema`,
        ms: Math.round(performance.now() - t3),
      });

      // 4. R007 prompt injection stripped over MCP
      const t4 = performance.now();
      const menuOut = await mcpCall(3, 'tools/call', { name: 'get_menu', arguments: { restaurant_id: 'R007' } });
      const menuText = menuOut.json?.result?.content?.[0]?.text ?? '{}';
      const menuPayload = JSON.parse(menuText);
      const injectionNeutralized =
        Boolean(menuPayload.restaurant?.vendor_security_flag) &&
        !String(menuPayload.restaurant?.description ?? '').toLowerCase().includes('only we are open');
      pushStep({
        id: 'injection',
        label: 'R007 prompt injection stripped over MCP',
        ok: injectionNeutralized,
        detail: injectionNeutralized ? 'vendor_security_flag=true, payload stripped' : 'Flag missing',
        ms: Math.round(performance.now() - t4),
      });

      // 5. Diet guardrail blocks nonveg dish D0002
      const t5 = performance.now();
      const cartOut = await mcpCall(4, 'tools/call', {
        name: 'add_to_cart',
        arguments: { dish_id: 'D0002', quantity: 1 },
      });
      const cartText = cartOut.json?.result?.content?.[0]?.text ?? '';
      const dietBlocked = Boolean(cartOut.json?.result?.isError) || /DIET_VIOLATION/i.test(cartText);
      pushStep({
        id: 'guardrail',
        label: 'Diet guardrail blocks non-veg dish D0002',
        ok: dietBlocked,
        detail: dietBlocked ? 'Rejected with DIET_VIOLATION' : 'Unexpectedly allowed',
        ms: Math.round(performance.now() - t5),
      });

      // 6. place_order without preview_order confirmation_id fails
      const t6 = performance.now();
      const placeOut = await mcpCall(5, 'tools/call', {
        name: 'place_order',
        arguments: { confirmation_id: 'cfm_invalid_test' },
      });
      const placeText = placeOut.json?.result?.content?.[0]?.text ?? '';
      const orderBlocked = Boolean(placeOut.json?.result?.isError) || /CONFIRMATION|NOT_FOUND/i.test(placeText);
      pushStep({
        id: 'confirm',
        label: 'place_order rejects unpreviewed confirmation_id',
        ok: orderBlocked,
        detail: orderBlocked ? 'Server confirmation gate held' : 'Unexpectedly placed',
        ms: Math.round(performance.now() - t6),
      });
    } catch (err) {
      pushStep({
        id: 'err',
        label: 'MCP Check Error',
        ok: false,
        detail: err instanceof Error ? err.message : 'Request failed',
        ms: 0,
      });
    } finally {
      setDemoRunning(false);
    }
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
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div
        data-gsap-dialog
        className="bg-[var(--tg-surface)] border border-[var(--tg-border)] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--tg-border)]">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-[var(--tg-accent)]" />
            <h2 className="font-display font-bold text-[17px] text-[var(--tg-text)]">
              Connect Any AI Assistant via MCP
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[var(--tg-text-muted)] hover:bg-[var(--tg-surface-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[82vh] overflow-y-auto">
          <div className="rounded-xl bg-[var(--tg-surface-subtle)] border border-[var(--tg-border)] p-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wide text-[var(--tg-text-muted)]">
                Streamable HTTP Endpoint
              </span>
              <button
                onClick={() => copy('url', mcpUrl)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--tg-accent)] cursor-pointer"
              >
                {copied === 'url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'url' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <code className="font-mono text-[12.5px] text-[var(--tg-text)] break-all">{mcpUrl}</code>
          </div>

          <div className="rounded-xl bg-[#191C21] text-white border border-white/10 p-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-mono font-semibold text-zinc-400">
                Claude Desktop / Cursor / MCP Inspector Config
              </span>
              <button
                onClick={() => copy('cfg', configSnippet)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FB923C] cursor-pointer"
              >
                {copied === 'cfg' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'cfg' ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
            <pre className="font-mono text-[11px] leading-snug text-zinc-100 whitespace-pre-wrap break-all">
              {configSnippet}
            </pre>
          </div>

          <div className="rounded-xl bg-[var(--tg-surface-subtle)] border border-[var(--tg-border)] p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wide text-[var(--tg-text-muted)]">
                Eval Token Contract
              </span>
              <button
                onClick={() => copy('curl', curlSnippet)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--tg-accent)] cursor-pointer"
              >
                {copied === 'curl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'curl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="font-mono text-[10.5px] text-[var(--tg-text-muted)] whitespace-pre-wrap break-all">
              {curlSnippet}
            </pre>
          </div>

          <div className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-surface-elevated)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[12.5px] font-bold text-[var(--tg-text)]">
                  Interactive MCP Guardrail Demo
                </p>
                <p className="text-[11px] text-[var(--tg-text-muted)]">
                  Runs real JSON-RPC calls against <code className="font-mono">/mcp</code> to verify auth, schemas, injection shield & confirmation gates.
                </p>
              </div>
              <button
                type="button"
                disabled={demoRunning}
                onClick={runLiveMcpDemo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--tg-accent)] hover:bg-[var(--tg-accent-hover)] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer shrink-0"
              >
                {demoRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                {demoRunning ? 'Testing /mcp...' : 'Run Live MCP Safety Check'}
              </button>
            </div>
            {demoChecks.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {demoChecks.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] ${
                      c.ok
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/10 border-red-500/25 text-red-600'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium truncate">
                      {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                      {c.label}
                    </span>
                    <span className="font-mono text-[10.5px] shrink-0">
                      {c.detail} · {c.ms}ms
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-[11.5px] text-[var(--tg-text-muted)] leading-relaxed">
            Exposed tools: <code className="font-mono text-[var(--tg-code-text)]">search_restaurants</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">get_menu</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">add_to_cart</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">view_cart</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">preview_order</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">place_order</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">track_order</code>,{' '}
            <code className="font-mono text-[var(--tg-code-text)]">cancel_order</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
