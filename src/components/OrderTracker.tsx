'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Bike,
  XCircle,
  FastForward,
  Ban,
  PackageCheck,
  RotateCcw,
} from 'lucide-react';
import { ORDER_LIFECYCLE, OrderDTO, OrderStatus } from '@/lib/types';
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';

const LABELS: Record<OrderStatus, { label: string; icon: React.ReactNode }> = {
  PLACED: { label: 'Placed', icon: <PackageCheck className="w-3.5 h-3.5" /> },
  ACCEPTED: { label: 'Accepted', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  PREPARING: { label: 'Preparing', icon: <ChefHat className="w-3.5 h-3.5" /> },
  OUT_FOR_DELIVERY: { label: 'On the way', icon: <Bike className="w-3.5 h-3.5" /> },
  DELIVERED: { label: 'Delivered', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  CANCELLED: { label: 'Cancelled', icon: <XCircle className="w-3.5 h-3.5" /> },
};

export function OrderTracker({
  initialOrder,
  token,
  onUpdate,
  onReorder,
  compact = false,
}: {
  initialOrder: OrderDTO;
  token: string | null;
  onUpdate?: (order: OrderDTO) => void;
  onReorder?: (order: OrderDTO) => Promise<void> | void;
  compact?: boolean;
}) {
  const [order, setOrder] = useState<OrderDTO>(initialOrder);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trackerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  // G3: Live order status pushed via SSE
  useEffect(() => {
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;
    const ctrl = new AbortController();
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isTerminal = false;

    async function connect() {
      try {
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/stream`, {
          headers,
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          if (!ctrl.signal.aborted && res.status !== 401 && res.status !== 404) {
            reconnectTimer = setTimeout(connect, 3000);
          }
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split('\n');
            const eventLine = lines.find((l) => l.startsWith('event:'));
            const dataLine = lines.find((l) => l.startsWith('data:'));
            if (eventLine?.slice(6).trim() === 'status' && dataLine) {
              try {
                const parsed = JSON.parse(dataLine.slice(5).trim()) as { order: OrderDTO };
                if (parsed.order) {
                  setOrder(parsed.order);
                  onUpdate?.(parsed.order);
                  if (parsed.order.status === 'DELIVERED' || parsed.order.status === 'CANCELLED') {
                    isTerminal = true;
                  }
                }
              } catch {
                // ignore malformed chunk
              }
            }
          }
        }
        if (!ctrl.signal.aborted && !isTerminal) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      } catch {
        if (!ctrl.signal.aborted && !isTerminal) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      }
    }

    connect();
    return () => {
      ctrl.abort();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id, order.status === 'DELIVERED' || order.status === 'CANCELLED', token]);

  async function handleCancel() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reason: 'Cancelled from Genie live tracker' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Cancel failed');
      setOrder(json.order);
      onUpdate?.(json.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvance() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/advance`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Advance failed');
      setOrder(json.order);
      onUpdate?.(json.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to advance');
    } finally {
      setBusy(false);
    }
  }

  const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
  const isCancelled = order.status === 'CANCELLED';

  useGSAP(
    () => {
      if (isCancelled || prefersReducedMotion()) return;
      const bars = trackerRef.current?.querySelectorAll('[data-gsap-stage="done"]');
      if (bars && bars.length > 0) {
        gsap.fromTo(
          bars,
          { scaleX: 0, transformOrigin: 'left center' },
          { scaleX: 1, duration: 0.4, stagger: 0.06, ease: 'power2.out', clearProps: 'transform' }
        );
      }
      if (order.status === 'DELIVERED' && trackerRef.current) {
        gsap.fromTo(
          trackerRef.current,
          { scale: 0.985 },
          { scale: 1, duration: 0.35, ease: 'back.out(2)', clearProps: 'transform' }
        );
      }
    },
    { scope: trackerRef, dependencies: [order.status] }
  );

  return (
    <div
      ref={trackerRef}
      className={`rounded-2xl aura-card shadow-xs ${compact ? 'p-3.5' : 'p-4'}`}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[11.5px] font-semibold text-[var(--tg-accent-text)] bg-[var(--tg-accent-soft)] px-2 py-0.5 rounded-full">
              {order.id}
            </span>
            <span
              className={`text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                isCancelled
                  ? 'bg-red-500/10 text-red-500 border border-red-500/25'
                  : order.status === 'DELIVERED'
                    ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/25'
                    : 'bg-amber-500/10 text-amber-600 border border-amber-500/25'
              }`}
            >
              {!isCancelled && order.status !== 'DELIVERED' && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
              )}
              {order.status.replace(/_/g, ' ')}
            </span>
          </div>
          <p className="text-[13.5px] font-semibold text-[var(--tg-text)] mt-1.5">
            {order.restaurant_name}
          </p>
          <p className="text-[12px] text-[var(--tg-text-muted)]">
            {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} ·{' '}
            <span className="font-mono font-semibold text-[var(--tg-text)]">₹{order.total}</span>
          </p>
        </div>
        {!isCancelled && order.status !== 'DELIVERED' && (
          <div className="flex items-center gap-1 text-[11.5px] font-mono font-semibold text-emerald-600 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full shrink-0">
            <Clock className="w-3.5 h-3.5" />
            ~{order.eta_remaining_minutes}m
          </div>
        )}
      </div>

      {!isCancelled && (
        <div className="grid grid-cols-5 gap-1.5 my-3">
          {ORDER_LIFECYCLE.map((stage, idx) => {
            const done = idx <= currentIdx;
            const active = idx === currentIdx && order.status !== 'DELIVERED';
            return (
              <div key={stage} className="flex flex-col items-center gap-1">
                <div
                  data-gsap-stage={done ? 'done' : 'pending'}
                  className={`w-full h-1.5 rounded-full transition-colors duration-300 ${
                    done ? 'bg-[var(--tg-accent-bright)]' : 'bg-[var(--tg-surface-subtle)]'
                  } ${active ? 'ring-2 ring-[#F97316]/30' : ''}`}
                />
                <span
                  className={`text-[10px] font-medium flex items-center gap-0.5 truncate max-w-full ${
                    done ? 'text-[var(--tg-text)]' : 'text-[var(--tg-text-soft)]'
                  }`}
                >
                  {LABELS[stage].label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {order.cancel_reason && (
        <p className="text-[12px] text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5 mb-2">
          Reason: {order.cancel_reason}
        </p>
      )}
      {error && (
        <p className="text-[12px] text-red-500 bg-red-500/10 rounded-lg px-2.5 py-1 mb-2">{error}</p>
      )}

      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--tg-border)]">
        <span className="text-[11px] text-[var(--tg-text-soft)] truncate">
          📍 {order.delivery_address}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {!isCancelled && order.status !== 'DELIVERED' && (
            <button
              onClick={handleAdvance}
              disabled={busy}
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--tg-surface-subtle)] border border-[var(--tg-border)] hover:border-[var(--tg-accent)] text-[var(--tg-text)] disabled:opacity-50 cursor-pointer"
              title="Advance simulator stage"
            >
              <FastForward className="w-3 h-3" /> Next
            </button>
          )}
          {(isCancelled || order.status === 'DELIVERED') && onReorder && (
            <button
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onReorder(order);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Reorder failed');
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy}
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--tg-accent-soft)] hover:bg-[var(--tg-accent)] hover:text-white text-[var(--tg-accent-text)] border border-[var(--tg-accent)]/30 disabled:opacity-50 cursor-pointer transition-colors"
              title="Re-add dishes cleanly with current diet & allergen guardrails"
            >
              <RotateCcw className="w-3 h-3" /> Reorder
            </button>
          )}
          {order.can_cancel && (
            <button
              onClick={handleCancel}
              disabled={busy}
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/25 disabled:opacity-50 cursor-pointer"
            >
              <Ban className="w-3 h-3" /> Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
