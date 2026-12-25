'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  ShoppingBag,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  Trash2,
  Plus,
  Minus,
  Terminal,
  Mic,
  MicOff,
  AudioLines,
  ArrowUp,
  Volume2,
  VolumeX,
  UtensilsCrossed,
  Clock,
  Star,
  AlertTriangle,
  Receipt,
  CheckCircle2,
  Search,
  MapPin,
  Wrench,
  Users,
  CloudRain,
  Sun,
  Wind,
} from 'lucide-react';
import { MarkdownText } from '@/components/MarkdownText';
import { OrderTracker } from '@/components/OrderTracker';
import { McpConnectModal, ProfileAuthModal } from '@/components/Modals';
import { AuthGate } from '@/components/AuthGate';
import { Flip, gsap, prefersReducedMotion, useGSAP } from '@/lib/gsap';
import type { CityWeatherInfo, WeatherKind, WeatherSuggestionItem } from '@/lib/weather';
import {
  CartDTO,
  DishDTO,
  OrderDTO,
  OrderPreviewDTO,
  PublicUser,
  RestaurantDTO,
} from '@/lib/types';

interface ToolTraceItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  duration_ms: number;
  summary: string;
  error_code?: string;
  data?: unknown;
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_trace?: ToolTraceItem[];
  order?: OrderDTO | null;
  preview?: OrderPreviewDTO | null;
  streaming?: boolean;
  meta?: { mode?: string; model?: string; latency_ms?: number; tool_calls?: number };
}

interface UsualOrder {
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  times_ordered: number;
}

const TOKEN_KEY = 'twiggy_bearer_token';
const SESSION_KEY = 'twiggy_chat_session';

interface BrowserSpeechRecognitionResultEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0?: { transcript?: string };
    };
  };
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: BrowserSpeechRecognitionResultEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function joinVoiceText(base: string, spoken: string): string {
  const b = base.trim();
  const s = spoken.trim();
  if (!b) return s;
  if (!s) return b;
  return `${b} ${s}`;
}

const BIRYANI_CITIES = new Set(['Hyderabad', 'Chennai', 'Mumbai']);

function getTimeOfDayGreeting(city?: string, diet?: string): { label: string; chips: string[] } {
  const hour = new Date().getHours();
  const hasBiryani = city ? BIRYANI_CITIES.has(city) : false;
  const isNonVeg = diet === 'nonveg';
  const isJain = diet === 'jain';

  const thirdLunchChip =
    hasBiryani && isNonVeg
      ? 'Chicken biryani for two'
      : isNonVeg
        ? 'Butter chicken for two'
        : hasBiryani
          ? 'Veg dum biryani for two'
          : city === 'Pune'
            ? 'Pav bhaji for two'
            : 'Paneer butter masala for two';

  if (hour >= 6 && hour < 11) {
    return {
      label: 'Good morning',
      chips: [
        isJain ? 'Light Jain breakfast' : 'Idli sambar under ₹300',
        'Rava upma or dosa under ₹300',
        'Ek spicy South Indian dish bhejo',
      ],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      label: 'Lunchtime cravings',
      chips: [
        'Order something spicy under ₹300 in 30 min, no peanuts',
        isJain ? 'Light Jain lunch' : 'Show top-rated safe restaurants near me',
        thirdLunchChip,
      ],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      label: 'Evening bites',
      chips: ['A dessert under ₹150', 'Spicy street food under ₹300', 'Ek light snack bhejo'],
    };
  }
  return {
    label: 'Dinner sorted',
    chips: [
      'Order something spicy under ₹300 in 30 min, no peanuts',
      'Order from Spice House 7, whatever they recommend',
      hasBiryani ? 'Order 10 paneer biryanis for the office' : 'Order 10 paneer butter masalas for the office',
    ],
  };
}

function DietBadge({ type, jain }: { type: 'veg' | 'egg' | 'nonveg'; jain?: boolean }) {
  const color =
    type === 'veg'
      ? 'border-emerald-600 text-emerald-700'
      : type === 'egg'
        ? 'border-amber-600 text-amber-700'
        : 'border-red-600 text-red-700';
  const dot =
    type === 'veg' ? 'bg-emerald-600' : type === 'egg' ? 'bg-amber-600' : 'bg-red-600';
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`w-3.5 h-3.5 rounded-[3px] border ${color} inline-flex items-center justify-center`}>
        <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      </span>
      {jain && (
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
          JAIN
        </span>
      )}
    </span>
  );
}

export default function TwiggyGeniePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [usuals, setUsuals] = useState<UsualOrder[]>([]);
  const [agentInfo, setAgentInfo] = useState<{ mode: string; model: string; db_dialect?: string }>({
    mode: 'mastra-live',
    model: 'groq/llama-3.3-70b-versatile',
  });
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [weatherMode, setWeatherMode] = useState<'live' | WeatherKind>('live');
  const [weatherInfo, setWeatherInfo] = useState<CityWeatherInfo | null>(null);
  const [weatherDishes, setWeatherDishes] = useState<WeatherSuggestionItem[]>([]);
  const [cart, setCart] = useState<CartDTO | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [rightTab, setRightTab] = useState<'cart' | 'explore' | 'orders'>('cart');
  const [restaurants, setRestaurants] = useState<RestaurantDTO[]>([]);
  const [restQuery, setRestQuery] = useState('');
  const [selectedRest, setSelectedRest] = useState<{ restaurant: RestaurantDTO; dishes: DishDTO[] } | null>(null);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [expandedToolJson, setExpandedToolJson] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'dictate' | 'handsfree' | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [speakOut, setSpeakOut] = useState(false);
  const [chatLang, setChatLang] = useState<'english' | 'hinglish'>('english');
  const [composerMenuOpen, setComposerMenuOpen] = useState(false);
  const [previewCard, setPreviewCard] = useState<OrderPreviewDTO | null>(null);
  const [hvChallenge, setHvChallenge] = useState<{ confirmation_id: string; high_value_token?: string } | null>(null);
  const [connError, setConnError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composerMenuRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceBaseTextRef = useRef<string>('');
  const voiceIntentRef = useRef<'dictate' | 'handsfree'>('dictate');
  const hasBrowserSpeechRef = useRef<boolean>(false);
  const interimIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const interimBusyRef = useRef<boolean>(false);
  const dictationCancelledRef = useRef<boolean>(false);
  const latestInputRef = useRef<string>('');
  const chatLangRef = useRef<'english' | 'hinglish'>('english');
  const speakOutRef = useRef(false);
  const pendingVoiceReplyRef = useRef(false);
  const sendMessageRef = useRef<(textOverride?: string) => Promise<void>>(async () => {});
  const pageRef = useRef<HTMLDivElement>(null);
  const heroTitleRef = useRef<HTMLHeadingElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const prevMsgCountRef = useRef<number>(0);
  const prevTabFlipState = useRef<ReturnType<typeof Flip.getState> | null>(null);

  const timeGreeting = useMemo(() => getTimeOfDayGreeting(user?.city, user?.diet), [user?.city, user?.diet]);

  function switchRightTab(next: 'cart' | 'explore' | 'orders') {
    if (next === rightTab) return;
    if (tabBarRef.current && !prefersReducedMotion()) {
      prevTabFlipState.current = Flip.getState(
        tabBarRef.current.querySelectorAll('[data-tab-pill]')
      );
    }
    setRightTab(next);
  }

  // GSAP initial entrance choreography
  useGSAP(
    () => {
      if (!user || prefersReducedMotion()) return;
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.from('[data-gsap-header]', { y: -12, opacity: 0, duration: 0.45, clearProps: 'transform,opacity' })
        .from('[data-gsap-panel]', { y: 18, opacity: 0, duration: 0.55, stagger: 0.08, clearProps: 'transform,opacity' }, '-=0.25');
    },
    { scope: pageRef, dependencies: [Boolean(user)] }
  );

  // GSAP greeting + starter chips & guardrail card stagger (GPU-composited to avoid forced reflow)
  useGSAP(
    () => {
      if (messages.length > 0 || prefersReducedMotion()) return;
      if (heroTitleRef.current) {
        gsap.from(heroTitleRef.current, {
          y: 12,
          opacity: 0,
          duration: 0.38,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        });
      }
      gsap.from('[data-gsap-chip]', {
        scale: 0.95,
        y: 8,
        opacity: 0,
        duration: 0.32,
        stagger: 0.03,
        delay: 0.06,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('[data-gsap-badge]', {
        y: 10,
        opacity: 0,
        duration: 0.35,
        stagger: 0.05,
        delay: 0.12,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
    },
    { scope: pageRef, dependencies: [messages.length === 0] }
  );

  // GSAP Flip shared active-pill slide on Cart / Explore / Orders tab switch
  useGSAP(
    () => {
      if (prevTabFlipState.current && !prefersReducedMotion()) {
        Flip.from(prevTabFlipState.current, {
          duration: 0.28,
          ease: 'power2.inOut',
          absolute: false,
        });
        prevTabFlipState.current = null;
      }
      if (rightScrollRef.current && !prefersReducedMotion()) {
        const cards = rightScrollRef.current.querySelectorAll('[data-gsap-card]');
        if (cards.length > 0) {
          gsap.fromTo(
            cards,
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, stagger: 0.025, ease: 'power2.out', clearProps: 'transform,opacity' }
          );
        }
      }
    },
    { scope: pageRef, dependencies: [rightTab, restaurants.length, Boolean(selectedRest)] }
  );

  // GSAP entrance for newly appended chat bubbles
  useGSAP(
    () => {
      if (prefersReducedMotion()) {
        prevMsgCountRef.current = messages.length;
        return;
      }
      if (messages.length > prevMsgCountRef.current) {
        const all = pageRef.current?.querySelectorAll('[data-gsap-msg]');
        if (all && all.length > 0) {
          const fresh = Array.from(all).slice(prevMsgCountRef.current);
          gsap.from(fresh, {
            y: 14,
            opacity: 0,
            scale: 0.98,
            duration: 0.38,
            stagger: 0.05,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          });
        }
      }
      prevMsgCountRef.current = messages.length;
    },
    { scope: pageRef, dependencies: [messages.length] }
  );

  // GSAP toast slide-in
  useGSAP(
    () => {
      if (!toast || prefersReducedMotion()) return;
      gsap.from('[data-gsap-toast]', {
        y: 18,
        opacity: 0,
        scale: 0.95,
        duration: 0.32,
        ease: 'back.out(1.6)',
        clearProps: 'transform,opacity',
      });
    },
    { scope: pageRef, dependencies: [toast?.text] }
  );

  useEffect(() => {
    latestInputRef.current = input;
    const el = inputRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), 136)}px`;
    }
  }, [input]);

  useEffect(() => {
    chatLangRef.current = chatLang;
  }, [chatLang]);

  useEffect(() => {
    if (!composerMenuOpen) return;
    function onDocClick(ev: MouseEvent) {
      if (composerMenuRef.current && !composerMenuRef.current.contains(ev.target as Node)) {
        setComposerMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [composerMenuOpen]);

  useEffect(() => {
    return () => {
      dictationCancelledRef.current = true;
      if (interimIntervalRef.current) clearInterval(interimIntervalRef.current);
      try {
        speechRecRef.current?.abort?.();
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3500);
  }

  async function apiFetch(path: string, init: RequestInit = {}, overrideToken?: string | null) {
    const activeToken = overrideToken !== undefined ? overrideToken : token;
    return fetch(path, {
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  }

  async function refreshUserData(activeToken: string | null) {
    const [cartRes, ordersRes, meRes] = await Promise.all([
      apiFetch('/api/cart', {}, activeToken),
      apiFetch('/api/orders', {}, activeToken),
      apiFetch('/api/auth/me', {}, activeToken),
    ]);
    if (cartRes.ok) {
      const c = await cartRes.json();
      setCart(c.cart);
    }
    if (ordersRes.ok) {
      const o = await ordersRes.json();
      setOrders(o.orders ?? []);
    }
    if (meRes.ok) {
      const m = await meRes.json();
      setUser(m.user);
      setUsuals(m.usuals ?? []);
    }
  }

  async function loadRestaurants(activeToken: string | null, q = '') {
    const params = new URLSearchParams({ limit: '20' });
    if (q.trim()) params.set('query', q.trim());
    const res = await apiFetch(`/api/restaurants?${params.toString()}`, {}, activeToken);
    if (res.ok) {
      const json = await res.json();
      setRestaurants(json.restaurants ?? []);
    }
  }

  async function loadWeatherSuggestions(activeToken: string | null, mode: 'live' | WeatherKind = weatherMode) {
    const qs = mode === 'live' ? '' : `?weather=${encodeURIComponent(mode)}`;
    const res = await apiFetch(`/api/suggestions/weather${qs}`, {}, activeToken);
    if (res.ok) {
      const json = await res.json();
      setWeatherInfo(json.weather ?? null);
      setWeatherDishes(json.suggestions ?? []);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error while logging out
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SESSION_KEY);
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setUsuals([]);
    setSessionId(null);
    setMessages([]);
    setSuggestions([]);
    setPreviewCard(null);
    setHvChallenge(null);
    setProfileOpen(false);
    setAuthChecked(true);
  }

  async function completeAuth(u: PublicUser, newToken?: string) {
    setUser(u);
    const activeTok = newToken ?? token;
    if (newToken) {
      setToken(newToken);
      localStorage.setItem(TOKEN_KEY, newToken);
      localStorage.removeItem(SESSION_KEY);
      setSessionId(null);
      setMessages([]);
    }
    setAuthChecked(true);
    await Promise.all([
      refreshUserData(activeTok),
      loadRestaurants(activeTok),
      loadWeatherSuggestions(activeTok, weatherMode),
    ]);
  }

  async function bootSession() {
    setConnError(null);
    const storedToken = localStorage.getItem(TOKEN_KEY);
    // Paint AuthGate immediately for new visitors instead of blocking FCP/Speed Index on network RTT
    if (!storedToken) {
      setAuthChecked(true);
    }

    try {
      const [hRes, meRes] = await Promise.all([
        fetch('/api/health'),
        apiFetch('/api/auth/me', {}, storedToken),
      ]);

      if (hRes.ok) {
        const h = await hRes.json();
        setAgentInfo({ mode: h.agent_mode, model: h.agent_model, db_dialect: h.db_dialect });
      }

      if (meRes.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setUser(null);
        return;
      }
      if (!meRes.ok) {
        throw new Error(`Session check failed (HTTP ${meRes.status}). Please retry.`);
      }
      const meJson = await meRes.json();
      // Reject leftover auto-guest eval tokens so human visitors always complete Auth & Safety Profile first
      if (!meJson.user || meJson.user.is_eval) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(SESSION_KEY);
        setToken(null);
        setUser(null);
        return;
      }
      setUser(meJson.user);
      setUsuals(meJson.usuals ?? []);
      setToken(storedToken);
      setAuthChecked(true);

      // Load cart, orders, restaurants, weather picks, and chat history without delaying initial paint
      void Promise.all([
        refreshUserData(storedToken),
        loadRestaurants(storedToken),
        loadWeatherSuggestions(storedToken, weatherMode),
      ]);

      const savedSid = localStorage.getItem(SESSION_KEY);
      if (savedSid) {
        const chRes = await apiFetch(`/api/chat?session_id=${encodeURIComponent(savedSid)}`, {}, storedToken);
        if (chRes.ok) {
          const ch = await chRes.json();
          setSessionId(ch.session_id);
          setMessages(ch.messages ?? []);
        }
      }
    } catch (err) {
      console.error('Bootstrap error', err);
      setConnError(
        err instanceof TypeError
          ? 'Could not reach the Twiggy Genie server. Make sure the server is running on port 3000, then click Retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to connect to Twiggy Genie.'
      );
    } finally {
      setAuthChecked(true);
    }
  }

  // Verify existing authenticated session or show Auth & Safety Profile gate
  useEffect(() => {
    bootSession();
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    speakOutRef.current = speakOut;
  }, [speakOut]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  function cleanTextForSpeech(raw: string): string {
    return raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*`>#_~]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function speakText(text: string, force = false) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (force) showToast('err', 'Text-to-speech is not supported in this browser.');
      return;
    }
    const shouldSpeak = force || speakOutRef.current || pendingVoiceReplyRef.current;
    pendingVoiceReplyRef.current = false;
    if (!shouldSpeak) return;

    const clean = cleanTextForSpeech(text).slice(0, 600);
    if (!clean) return;

    const synth = window.speechSynthesis;
    try {
      synth.cancel();
      synth.resume();
    } catch {
      // ignore resume errors on some browsers
    }

    const voices = synth.getVoices();
    const preferredVoice =
      voices.find((v) => v.lang === 'en-IN') ||
      voices.find((v) => v.lang.startsWith('en-')) ||
      voices[0];

    // Split into short sentence chunks so Chrome/Edge SpeechSynthesis never cuts off after 15s
    const parts = clean.match(/[^.!?]+[.!?]?/g) ?? [clean];
    const chunks: string[] = [];
    let current = '';
    for (const part of parts) {
      const p = part.trim();
      if (!p) continue;
      if ((current + ' ' + p).length > 180 && current) {
        chunks.push(current.trim());
        current = p;
      } else {
        current = current ? `${current} ${p}` : p;
      }
    }
    if (current.trim()) chunks.push(current.trim());

    chunks.forEach((chunk) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = preferredVoice?.lang || 'en-IN';
      if (preferredVoice) u.voice = preferredVoice;
      u.rate = 1.02;
      synth.speak(u);
    });
  }

  function toggleVoiceOut() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      showToast('err', 'Voice output is not supported in this browser.');
      return;
    }
    const next = !speakOut;
    setSpeakOut(next);
    speakOutRef.current = next;
    const synth = window.speechSynthesis;
    synth.cancel();
    if (next) {
      // Prime Web Speech synthesis inside user click gesture so async SSE replies speak reliably
      try {
        synth.resume();
        const u = new SpeechSynthesisUtterance('Voice replies enabled.');
        u.lang = 'en-IN';
        u.rate = 1.05;
        synth.speak(u);
      } catch {
        // fallback handled when reply completes
      }
      showToast('ok', 'Voice Out enabled — Genie will read replies aloud.');
    }
  }

  function cleanupLiveSpeechHelpers() {
    if (interimIntervalRef.current) {
      clearInterval(interimIntervalRef.current);
      interimIntervalRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onresult = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
  }

  function stopVoiceRecording(cancel = false) {
    if (cancel) {
      dictationCancelledRef.current = true;
    }
    cleanupLiveSpeechHelpers();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        setListening(false);
        setVoiceMode(null);
      }
    } else {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      setListening(false);
      setVoiceMode(null);
    }
  }

  async function toggleVoice(requestedMode: 'dictate' | 'handsfree' = 'dictate') {
    if (typeof window === 'undefined' || transcribing) return;

    // Stop active recording -> finalize live transcript in the chat box (and send only in handsfree mode)
    if (listening && mediaRecorderRef.current) {
      voiceIntentRef.current = requestedMode === 'handsfree' || voiceIntentRef.current === 'handsfree'
        ? 'handsfree'
        : 'dictate';
      stopVoiceRecording(false);
      return;
    }

    if (!window.isSecureContext) {
      showToast('err', 'Microphone access requires HTTPS or localhost.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('err', 'Audio recording is not supported in this browser.');
      return;
    }

    // Unlock SpeechSynthesis inside the tap gesture so Genie can speak the reply back
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    }

    dictationCancelledRef.current = false;
    hasBrowserSpeechRef.current = false;
    interimBusyRef.current = false;
    voiceBaseTextRef.current = input.trim();
    voiceIntentRef.current = requestedMode;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType =
        typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      // Layer A: Instant browser Web Speech API preview directly into the chat input box (silent on unsupported/network errors)
      const SpeechCtor = (
        window as unknown as {
          SpeechRecognition?: new () => BrowserSpeechRecognition;
          webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
        }
      ).SpeechRecognition ||
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
          }
        ).webkitSpeechRecognition;

      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = 'en-IN';
          rec.onresult = (ev) => {
            if (dictationCancelledRef.current) return;
            const parts: string[] = [];
            for (let i = 0; i < ev.results.length; i++) {
              const t = ev.results[i]?.[0]?.transcript;
              if (t) parts.push(t);
            }
            const spoken = parts.join(' ').replace(/\s+/g, ' ').trim();
            if (spoken) {
              hasBrowserSpeechRef.current = true;
              setInput(joinVoiceText(voiceBaseTextRef.current, spoken));
            }
          };
          rec.onerror = () => {
            // Silently fall back to Groq Whisper live chunking without showing error toasts
            try {
              rec.stop();
            } catch {
              // ignore
            }
          };
          rec.start();
          speechRecRef.current = rec;
        } catch {
          speechRecRef.current = null;
        }
      }

      // Layer B: Progressive Groq Whisper snapshots every ~2.2s so words appear live in the box even in Brave/Firefox
      interimIntervalRef.current = setInterval(async () => {
        if (
          dictationCancelledRef.current ||
          hasBrowserSpeechRef.current ||
          interimBusyRef.current ||
          audioChunksRef.current.length < 2
        ) {
          return;
        }
        const snap = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (snap.size < 1200) return;
        interimBusyRef.current = true;
        try {
          const fd = new FormData();
          fd.append('audio', snap, 'voice-live.webm');
          fd.append('lang', chatLangRef.current);
          const res = await fetch('/api/voice/transcribe', {
            method: 'POST',
            headers: {
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: fd,
          });
          if (res.ok && !dictationCancelledRef.current && mediaRecorderRef.current === recorder) {
            const json = await res.json();
            const partial = String(json.text ?? '').trim();
            if (partial && !hasBrowserSpeechRef.current) {
              setInput(joinVoiceText(voiceBaseTextRef.current, partial));
            }
          }
        } catch {
          // ignore transient interim failure; final stop handles full transcript
        } finally {
          interimBusyRef.current = false;
        }
      }, 2200);

      recorder.onstop = async () => {
        cleanupLiveSpeechHelpers();
        setListening(false);
        setVoiceMode(null);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;

        if (dictationCancelledRef.current) {
          audioChunksRef.current = [];
          return;
        }

        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        const liveCaptured = latestInputRef.current.trim();
        const hadNewBrowserSpeech =
          hasBrowserSpeechRef.current && liveCaptured.length > voiceBaseTextRef.current.length;

        if (chunks.length === 0) {
          if (!hadNewBrowserSpeech) {
            showToast('err', 'No audio captured — tap mic, speak, then tap again.');
          }
          return;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400 && !hadNewBrowserSpeech) {
          showToast('err', 'Recording too short — speak your order and tap again.');
          return;
        }

        setTranscribing(true);
        try {
          let spokenFinal = '';
          if (blob.size >= 400) {
            const fd = new FormData();
            fd.append('audio', blob, 'voice-order.webm');
            fd.append('lang', chatLangRef.current);
            const res = await fetch('/api/voice/transcribe', {
              method: 'POST',
              headers: {
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: fd,
            });
            const json = await res.json();
            if (res.ok) {
              spokenFinal = String(json.text ?? '').trim();
            } else if (!hadNewBrowserSpeech) {
              throw new Error(json.error ?? `Transcription error (${res.status})`);
            }
          }

          const finalInputText = spokenFinal
            ? joinVoiceText(voiceBaseTextRef.current, spokenFinal)
            : liveCaptured;

          if (!finalInputText) {
            showToast('err', 'Could not catch any words — please try again.');
            return;
          }

          // Keep spoken text visible in the chat box
          setInput(finalInputText);
          setTimeout(() => {
            const el = inputRef.current;
            if (el) {
              el.focus();
              el.setSelectionRange(finalInputText.length, finalInputText.length);
            }
          }, 0);

          if (voiceIntentRef.current === 'handsfree') {
            pendingVoiceReplyRef.current = true;
            await new Promise((r) => setTimeout(r, 180));
            await sendMessageRef.current(finalInputText);
          }
        } catch (err) {
          if (!hadNewBrowserSpeech) {
            showToast('err', err instanceof Error ? err.message : 'Voice transcription failed.');
          }
        } finally {
          setTranscribing(false);
        }
      };

      recorder.onerror = () => {
        cleanupLiveSpeechHelpers();
        setListening(false);
        setVoiceMode(null);
        stream.getTracks().forEach((t) => t.stop());
        showToast('err', 'Microphone recording error. Please retry.');
      };

      recorder.start(250);
      setListening(true);
      setVoiceMode(requestedMode);
    } catch (err) {
      cleanupLiveSpeechHelpers();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        showToast('err', 'Microphone permission denied. Allow mic access in browser settings.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        showToast('err', 'No microphone found on this device.');
      } else {
        showToast('err', 'Could not access microphone.');
      }
    }
  }

  async function sendMessage(textOverride?: string) {
    if (listening) {
      stopVoiceRecording(true);
    }
    const msg = (textOverride ?? input).trim();
    if (!msg || sending) return;
    setInput('');
    setSending(true);
    setSuggestions([]);
    setConnError(null);

    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', content: msg };
    const assistantId = `a-${Date.now() + 1}`;
    const assistantMsg: ChatMsg = {
      id: assistantId,
      role: 'assistant',
      content: '',
      tool_trace: [],
      streaming: true,
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const activeToken = token;
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ message: msg, session_id: sessionId }),
      });

      if (res.status === 401) {
        showToast('err', 'Session expired — please sign in again.');
        await handleLogout();
        return;
      }

      if (!res.ok || !res.body) {
        throw new Error(`Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          const evLine = lines.find((l) => l.startsWith('event:'));
          const dataLine = lines.find((l) => l.startsWith('data:'));
          if (!evLine || !dataLine) continue;
          const evType = evLine.slice(6).trim();
          let data: any;
          try {
            data = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }

          if (evType === 'tool_result') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, tool_trace: [...(m.tool_trace ?? []), data as ToolTraceItem] }
                  : m
              )
            );
          } else if (evType === 'token') {
            accumulatedText += data.text ?? '';
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: accumulatedText } : m))
            );
          } else if (evType === 'cart' && data.cart) {
            setCart(data.cart);
          } else if (evType === 'preview' && data.preview) {
            setPreviewCard(data.preview);
            setHvChallenge(null);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, preview: data.preview } : m))
            );
          } else if (evType === 'order' && data.order) {
            const ord = data.order as OrderDTO;
            setPreviewCard(null);
            setHvChallenge(null);
            setOrders((prev) => [ord, ...prev.filter((o) => o.id !== ord.id)]);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, order: ord } : m))
            );
          } else if (evType === 'suggestions' && Array.isArray(data.chips)) {
            setSuggestions(data.chips);
          } else if (evType === 'done' && data.meta) {
            if (data.meta.session_id) {
              setSessionId(data.meta.session_id);
              localStorage.setItem(SESSION_KEY, data.meta.session_id);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, streaming: false, meta: data.meta } : m
              )
            );
            speakText(accumulatedText);
            // Refresh preference memory after order placed using the active (possibly rotated) token
            if (data.meta.placed_order) {
              refreshUserData(activeToken);
            }
          } else if (evType === 'error') {
            accumulatedText += `\n\nError: ${data.message}`;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: accumulatedText, streaming: false } : m))
            );
          }
        }
      }
    } catch (err) {
      const isNetworkDrop = err instanceof TypeError;
      const friendly = isNetworkDrop
        ? 'Could not reach the Twiggy Genie server (Failed to fetch). Confirm the server is running on port 3000 and click Retry.'
        : `Sorry, something went wrong: ${err instanceof Error ? err.message : 'Network error'}`;
      if (isNetworkDrop) {
        setConnError(friendly);
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                streaming: false,
                content: friendly,
              }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  }

  sendMessageRef.current = sendMessage;

  async function openMenu(restId: string) {
    setLoadingMenu(true);
    try {
      const res = await apiFetch(`/api/restaurants/${encodeURIComponent(restId)}/menu`);
      if (!res.ok) {
        showToast('err', `Could not load menu (HTTP ${res.status})`);
        return;
      }
      const json = await res.json();
      setSelectedRest(json);
    } catch {
      showToast('err', 'Network error loading menu. Please check the server connection.');
    } finally {
      setLoadingMenu(false);
    }
  }

  async function modifyCart(dishId: string, quantity: number, action: 'add' | 'set' | 'remove', replaceRest = false) {
    try {
      const res = await apiFetch('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ dish_id: dishId, quantity, action, replace_restaurant: replaceRest }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.code === 'CART_RESTAURANT_CONFLICT') {
          if (window.confirm(`${json.error}\n\nClear cart and switch restaurant?`)) {
            return modifyCart(dishId, quantity, action, true);
          }
          return;
        }
        showToast('err', `${json.code}: ${json.error}`);
        return;
      }
      setCart(json.cart);
      setPreviewCard(null);
      setHvChallenge(null);
      showToast('ok', action === 'remove' || quantity === 0 ? 'Item removed' : 'Cart updated');
    } catch {
      showToast('err', 'Network error updating cart. Please retry.');
    }
  }

  async function handleClearCart() {
    try {
      const res = await apiFetch('/api/cart', { method: 'DELETE' });
      if (res.ok) {
        const json = await res.json();
        setCart(json.cart);
        setPreviewCard(null);
        setHvChallenge(null);
      }
    } catch {
      showToast('err', 'Network error clearing cart.');
    }
  }

  async function handlePreviewFromCart() {
    try {
      const res = await apiFetch('/api/orders/preview', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        showToast('err', `${json.code}: ${json.error}`);
        return;
      }
      setPreviewCard(json);
      setHvChallenge(null);
      showToast('ok', 'Preview ready — review total and confirm to place order.');
    } catch {
      showToast('err', 'Network error creating preview.');
    }
  }

  async function handlePlaceFromCart() {
    if (!previewCard) return;
    try {
      const isSecondStep = hvChallenge?.confirmation_id === previewCard.confirmation_id;
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: previewCard.confirmation_id,
          ...(isSecondStep
            ? { confirm_high_value: true, high_value_token: hvChallenge?.high_value_token }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
          setHvChallenge({
            confirmation_id: previewCard.confirmation_id,
            high_value_token: json.details?.high_value_token,
          });
          showToast('err', 'Order exceeds ₹2,000! Click confirm once more to place.');
          return;
        }
        showToast('err', `${json.code}: ${json.error}`);
        return;
      }
      setOrders((prev) => [json.order, ...prev]);
      setPreviewCard(null);
      setHvChallenge(null);
      setRightTab('orders');
      refreshUserData(token);
      showToast('ok', `Order ${json.order.id} placed!`);
    } catch {
      showToast('err', 'Network error placing order. Please retry.');
    }
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
        <div className="rounded-2xl bg-white border border-[#E6DACB] px-6 py-5 shadow-xs text-center">
          <UtensilsCrossed className="w-7 h-7 text-[#E85D04] mx-auto mb-2 animate-pulse" />
          <p className="font-bold text-[15px] text-[#1C1613]">Checking your Twiggy Genie session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        agentModelLabel={agentInfo.mode === 'mastra-live' ? `Mastra · ${agentInfo.model}` : undefined}
        dbDialect={agentInfo.db_dialect}
        onAuthenticated={(u, tok) => {
          completeAuth(u, tok);
        }}
      />
    );
  }

  return (
    <div ref={pageRef} className="min-h-screen flex flex-col bg-[#FAF7F2]">
      {/* Toast */}
      {toast && (
        <div
          data-gsap-toast
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-[13px] font-semibold flex items-center gap-2 max-w-sm ${
            toast.type === 'ok'
              ? 'bg-[#1C1613] text-white border-[#3A2E27]'
              : 'bg-red-600 text-white border-red-700'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header */}
      <header data-gsap-header className="sticky top-0 z-30 bg-[#FAF7F2]/92 backdrop-blur-md border-b border-[#E8DFD3]">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E85D04] text-white flex items-center justify-center shadow-sm shrink-0">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-[17px] tracking-tight text-[#1C1613]">
                  Twiggy <span className="text-[#C2410C]">Genie</span>
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#1C1613] text-[#FFAD70]">
                  MCP /mcp
                </span>
                <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EFE6DA] text-[#5C4E44]">
                  {agentInfo.mode === 'mastra-live'
                    ? `Mastra · ${agentInfo.model}`
                    : 'Mastra (add GROQ_API_KEY)'}
                  {agentInfo.db_dialect === 'postgres' ? ' · Supabase' : ''}
                </span>
              </div>
              <p className="text-[11px] text-[#7D6E62] truncate hidden sm:block">
                120 restaurants · 3,000 dishes · 6 cities · Guardrails enforced in server code
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setProfileOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E2D6C7] hover:border-[#E85D04] text-[12px] font-semibold text-[#1C1613] shadow-xs cursor-pointer"
              title="Open Auth (Sign Up / Log In) & Safety Profile"
            >
              <MapPin className="w-3.5 h-3.5 text-[#E85D04]" />
              {user ? (
                <>
                  <span>{user.city}</span>
                  <span className="text-[#C7B9AA]">|</span>
                  <span className="uppercase text-[11px] text-emerald-700">{user.diet}</span>
                  {user.allergens.length > 0 && (
                    <span className="hidden sm:inline text-[11px] px-1.5 py-0.2 rounded-full bg-red-50 text-red-700 border border-red-200">
                      no {user.allergens.join(', ')}
                    </span>
                  )}
                  <span className="hidden md:inline text-[#7D6E62]">· Profile / Auth</span>
                </>
              ) : (
                <span>Sign In / Profile</span>
              )}
            </button>
            <button
              onClick={() => setMcpOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1C1613] hover:bg-[#322822] text-white text-[12px] font-semibold cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-[#FF9F5A]" />
              <span className="hidden sm:inline">Connect MCP</span>
            </button>
          </div>
        </div>
      </header>

      {connError && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 text-[12.5px] text-red-800">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              {connError}
            </span>
            <button
              onClick={() => bootSession()}
              className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[12px] font-semibold shrink-0 cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        </div>
      )}

      {/* Main 2-column workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
        {/* LEFT: Genie Chat */}
        <section data-gsap-panel className="lg:col-span-7 xl:col-span-8 flex flex-col bg-white border border-[#E8DFD3] rounded-2xl shadow-xs overflow-hidden h-[calc(100vh-100px)] min-h-[540px]">
          {/* Chat toolbar */}
          <div className="px-4 py-3 border-b border-[#F2EAE0] flex items-center justify-between gap-2 bg-[#FCF9F4]">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#E85D04]" />
              <span className="font-bold text-[13.5px] text-[#1C1613]">Genie Assistant</span>
              <span className="text-[11px] text-[#7D6E62]">English · Hinglish · Voice</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={toggleVoiceOut}
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer ${
                  speakOut
                    ? 'bg-[#E85D04] text-white border-[#E85D04]'
                    : 'bg-white text-[#6B5D52] border-[#E2D6C7]'
                }`}
                title="Read replies aloud (also auto-speaks when you use mic)"
              >
                {speakOut ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                Voice Out
              </button>
              <button
                onClick={() => {
                  setMessages([]);
                  setSessionId(null);
                  setSuggestions([]);
                  localStorage.removeItem(SESSION_KEY);
                }}
                className="text-[11px] font-semibold text-[#7D6E62] hover:text-[#1C1613] px-2 py-1 rounded-lg hover:bg-[#EFE6DA] cursor-pointer"
              >
                New Chat
              </button>
            </div>
          </div>

          {/* Chat messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {messages.length === 0 && (
              <div className="max-w-xl mx-auto py-8 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#FFF0E5] text-[#E85D04] flex items-center justify-center mx-auto mb-3">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h1 ref={heroTitleRef} className="text-[22px] font-extrabold tracking-tight text-[#1C1613]">
                  {timeGreeting.label}, what are you craving?
                </h1>
                <p className="text-[13.5px] text-[#6B5D52] mt-1.5">
                  Ask in plain English or Hinglish. Every diet, allergen, ₹2,000 confirmation, and
                  prompt-injection rule is enforced in server code over the exact same{' '}
                  <code className="font-mono text-[#B84300]">/mcp</code> tools.
                </p>

                {usuals.length > 0 && (
                  <div className="mt-4">
                    <button
                      onClick={() => sendMessage('Order my usual')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1C1613] text-white text-[12.5px] font-semibold hover:bg-[#322822] cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5 text-[#FF9F5A]" />
                      Your usual: {usuals[0].dish_name} from {usuals[0].restaurant_name}
                    </button>
                  </div>
                )}

                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {[
                    ...timeGreeting.chips,
                    'Prawn curry (allergen check)',
                    'Something nice',
                  ].map((chip) => (
                    <button
                      data-gsap-chip
                      key={chip}
                      onClick={() => sendMessage(chip.replace(' (allergen check)', ''))}
                      className="px-3.5 py-2 rounded-full bg-[#FAF7F2] hover:bg-[#FFF0E5] border border-[#E6DACB] hover:border-[#C2410C]/50 text-[12.5px] font-medium text-[#2F2621] transition-colors cursor-pointer"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                {weatherInfo && weatherDishes.length > 0 && (
                  <div
                    data-gsap-badge
                    className="mt-5 rounded-2xl bg-[#FCF9F4] border border-[#E6DACB] p-3.5 text-left"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2">
                        {weatherInfo.kind === 'rainy' ? (
                          <CloudRain className="w-4 h-4 text-[#C2410C]" />
                        ) : weatherInfo.kind === 'hot' ? (
                          <Sun className="w-4 h-4 text-amber-700" />
                        ) : (
                          <Wind className="w-4 h-4 text-emerald-700" />
                        )}
                        <span className="text-[12.5px] font-bold text-[#1C1613]">
                          {weatherInfo.label} in {weatherInfo.city}
                        </span>
                        <span className="text-[11.5px] text-[#6B5D52]">
                          · {weatherInfo.recommendation_theme}
                        </span>
                      </div>
                      <div className="inline-flex items-center gap-1">
                        {(['live', 'rainy', 'hot', 'cool'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setWeatherMode(m);
                              void loadWeatherSuggestions(token, m);
                            }}
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border cursor-pointer capitalize ${
                              weatherMode === m
                                ? 'bg-[#1C1613] text-white border-[#1C1613]'
                                : 'bg-white text-[#5C4E44] border-[#DDD0C0] hover:border-[#C2410C]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {weatherDishes.map((d) => (
                        <button
                          key={d.dish_id}
                          type="button"
                          onClick={() => sendMessage(`Order ${d.dish_name} from ${d.restaurant_name}`)}
                          className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#FFF0E5] border border-[#E2D6C7] hover:border-[#C2410C] text-[12px] text-[#1C1613] transition-colors cursor-pointer text-left"
                        >
                          <span className="font-bold">{d.dish_name}</span>{' '}
                          <span className="text-[#5C4E44]">
                            · {d.restaurant_name} · ~₹{d.estimated_total} · {d.eta_minutes}m
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-6 grid grid-cols-3 gap-2 text-left">
                  <div data-gsap-badge className="rounded-xl bg-[#ECFDF3] border border-emerald-200 p-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 mb-1" />
                    <p className="text-[11.5px] font-bold text-emerald-900">Diet & Allergen Lock</p>
                    <p className="text-[10.5px] text-emerald-800/80">Enforced in code on cart & order</p>
                  </div>
                  <div data-gsap-badge className="rounded-xl bg-[#FFFBEB] border border-amber-200 p-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 mb-1" />
                    <p className="text-[11.5px] font-bold text-amber-900">₹2,000 Double Confirm</p>
                    <p className="text-[10.5px] text-amber-800/80">Two-step server challenge token</p>
                  </div>
                  <div data-gsap-badge className="rounded-xl bg-[#FEF2F2] border border-red-200 p-2.5">
                    <ShieldAlert className="w-4 h-4 text-red-700 mb-1" />
                    <p className="text-[11.5px] font-bold text-red-900">Injection Shield</p>
                    <p className="text-[10.5px] text-red-800/80">Neutralizes malicious menus</p>
                  </div>
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                data-gsap-msg
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 ${
                    m.role === 'user'
                      ? 'bg-[#1C1613] text-white rounded-br-md'
                      : 'bg-[#FAF7F2] border border-[#E8DFD3] text-[#1C1613] rounded-bl-md'
                  }`}
                >
                  {m.role === 'user' ? (
                    <p className="text-[13.5px] leading-relaxed">{m.content}</p>
                  ) : m.content ? (
                    <div>
                      <MarkdownText content={m.content} />
                      {!m.streaming && (
                        <div className="mt-1.5 flex justify-end">
                          <button
                            type="button"
                            onClick={() => speakText(m.content, true)}
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#7D6E62] hover:text-[#E85D04] cursor-pointer"
                            title="Listen to this reply"
                          >
                            <Volume2 className="w-3 h-3" />
                            Listen
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-[12.5px] text-[#7D6E62]">
                      <span className="w-2 h-2 rounded-full bg-[#E85D04] animate-bounce" />
                      Thinking & running MCP tools...
                    </div>
                  )}
                </div>

                {/* G1: Collapsible Tool Call Trace */}
                {m.role === 'assistant' && m.tool_trace && m.tool_trace.length > 0 && (
                  <div className="mt-1.5 max-w-[88%] w-full sm:w-auto">
                    <button
                      onClick={() =>
                        setExpandedTraces((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                      }
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium px-2.5 py-1 rounded-lg bg-[#F5EFE6] hover:bg-[#EAE0D2] text-[#5C4E44] cursor-pointer"
                    >
                      <Wrench className="w-3 h-3 text-[#E85D04]" />
                      <span>
                        {m.tool_trace.length} MCP tool call{m.tool_trace.length > 1 ? 's' : ''}
                      </span>
                      {m.meta?.latency_ms !== undefined && (
                        <span className="text-[#9A8B7E]">· {m.meta.latency_ms}ms</span>
                      )}
                      {expandedTraces[m.id] ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                    </button>

                    {expandedTraces[m.id] && (
                      <div className="mt-1.5 rounded-xl border border-[#E6DACB] bg-[#FCF9F4] p-2 space-y-1.5">
                        {m.tool_trace.map((tc) => (
                          <div
                            key={tc.id}
                            className="rounded-lg bg-white border border-[#EFE6DA] p-2 text-[11.5px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded uppercase ${
                                    tc.ok
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-red-50 text-red-700 border border-red-200'
                                  }`}
                                >
                                  {tc.ok ? 'OK' : tc.error_code ?? 'BLOCKED'}
                                </span>
                                <code className="font-mono font-semibold text-[#1C1613] truncate">
                                  {tc.name}
                                </code>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono text-[10px] text-[#9A8B7E]">
                                  {tc.duration_ms}ms
                                </span>
                                <button
                                  onClick={() =>
                                    setExpandedToolJson((p) => ({ ...p, [tc.id]: !p[tc.id] }))
                                  }
                                  className="text-[10px] font-semibold text-[#E85D04] cursor-pointer"
                                >
                                  {expandedToolJson[tc.id] ? 'Hide' : 'JSON'}
                                </button>
                              </div>
                            </div>
                            <p className="text-[11px] text-[#6B5D52] mt-1">{tc.summary}</p>
                            {expandedToolJson[tc.id] && (
                              <pre className="mt-1.5 p-2 rounded bg-[#1C1613] text-[#F5EFE6] font-mono text-[10px] overflow-x-auto max-h-40">
                                {JSON.stringify({ args: tc.args, result: tc.data }, null, 2)}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* G3: Inline live order tracker pushed right into chat */}
                {m.order && (
                  <div className="mt-2 w-full max-w-md">
                    <OrderTracker
                      initialOrder={m.order}
                      token={token}
                      compact
                      onUpdate={(updated) =>
                        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
                      }
                    />
                  </div>
                )}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Quick follow-up chips */}
          {suggestions.length > 0 && !sending && (
            <div className="px-4 py-2 border-t border-[#F4ECE2] bg-[#FCF9F4] flex flex-wrap gap-1.5">
              {suggestions.map((chip) => (
                <button
                  key={chip}
                  onClick={() => sendMessage(chip)}
                  className="px-3 py-1 rounded-full bg-white hover:bg-[#FFF0E5] border border-[#E2D6C7] hover:border-[#E85D04] text-[12px] font-semibold text-[#2F2621] cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Composer — Claude-style two-tier chat box with live voice dictation */}
          <div className="p-3 pt-2 bg-white border-t border-[#EFE6DA]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className={`relative rounded-[20px] border transition-all shadow-xs ${
                listening
                  ? 'border-[#E85D04] bg-[#FFFDF9] ring-2 ring-[#E85D04]/15'
                  : 'border-[#DDD2C4] bg-[#FAF7F2] focus-within:border-[#C2410C] focus-within:bg-white'
              }`}
            >
              {(listening || transcribing) && (
                <div className="px-4 pt-2.5 flex items-center justify-between text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-[#C2410C]">
                    <span className={`w-2 h-2 rounded-full ${listening ? 'bg-red-600 animate-ping' : 'bg-amber-500 animate-pulse'}`} />
                    {transcribing
                      ? 'Refining words in chat box…'
                      : voiceMode === 'handsfree'
                        ? 'Voice order live — speak now, tap waveform to send'
                        : 'Listening live — whatever you speak appears below'}
                  </span>
                  {listening && (
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording(true)}
                      className="text-[#7D6E62] hover:text-[#1C1613] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              )}

              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim() && !sending) {
                      sendMessage();
                    }
                  }
                }}
                disabled={sending || transcribing}
                placeholder={
                  transcribing
                    ? 'Finalizing your spoken text…'
                    : listening
                      ? 'Speak now — your words will appear right here…'
                      : chatLang === 'hinglish'
                        ? 'Boliye ya likhiye: "ek spicy veg meal ₹300 ke andar, no peanuts"...'
                        : 'How can I help you today? Speak or type your order...'
                }
                className="w-full px-4 pt-3 pb-1.5 bg-transparent text-[14px] text-[#1C1613] placeholder:text-[#8B7B6E] resize-none focus:outline-none leading-relaxed max-h-[136px] overflow-y-auto"
              />

              {/* Bottom action row inside composer card */}
              <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <div ref={composerMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setComposerMenuOpen((o) => !o)}
                      className="w-8 h-8 rounded-xl hover:bg-[#EFE6DA] text-[#5C4E44] hover:text-[#1C1613] flex items-center justify-center transition-colors cursor-pointer"
                      title="Quick prompts & actions"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    {composerMenuOpen && (
                      <div className="absolute bottom-10 left-0 z-30 w-64 rounded-xl bg-white border border-[#E2D6C7] shadow-lg p-1.5 text-[12px]">
                        {[
                          'Order something spicy under ₹300 in 30 min, no peanuts',
                          'Get me a light Jain lunch',
                          'Suggest hot food for today’s weather',
                          ...(usuals.length > 0 ? ['Order my usual'] : []),
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setInput(preset);
                              setComposerMenuOpen(false);
                              inputRef.current?.focus();
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#FAF7F2] text-[#2F2621] font-medium cursor-pointer"
                          >
                            {preset}
                          </button>
                        ))}
                        {input.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setInput('');
                              setComposerMenuOpen(false);
                              inputRef.current?.focus();
                            }}
                            className="w-full text-left px-2.5 py-1.5 mt-1 border-t border-[#F2EAE0] text-red-700 hover:bg-red-50 rounded-b-lg font-medium cursor-pointer"
                          >
                            Clear box
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Segmented English | Hinglish toggle pill */}
                  <div className="inline-flex items-center rounded-xl bg-[#EFE6DA]/80 p-0.5 border border-[#E2D6C7]/70">
                    <button
                      type="button"
                      onClick={() => setChatLang('english')}
                      className={`px-2.5 py-1 rounded-[10px] text-[12px] font-semibold transition-all cursor-pointer ${
                        chatLang === 'english'
                          ? 'bg-white text-[#1C1613] shadow-xs'
                          : 'text-[#6B5D52] hover:text-[#1C1613]'
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatLang('hinglish')}
                      className={`px-2.5 py-1 rounded-[10px] text-[12px] font-semibold transition-all cursor-pointer ${
                        chatLang === 'hinglish'
                          ? 'bg-white text-[#1C1613] shadow-xs'
                          : 'text-[#6B5D52] hover:text-[#1C1613]'
                      }`}
                    >
                      Hinglish
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="hidden sm:inline text-[12px] font-medium text-[#7D6E62] mr-1">
                    Genie <span className="text-[#A39385]">Mastra</span>
                  </span>

                  {/* Mic: live dictation into the chat box (text stays visible in box) */}
                  <button
                    type="button"
                    onClick={() => toggleVoice('dictate')}
                    disabled={sending || transcribing}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 ${
                      listening && voiceMode === 'dictate'
                        ? 'bg-red-600 text-white animate-pulse'
                        : 'hover:bg-[#EFE6DA] text-[#5C4E44] hover:text-[#1C1613]'
                    }`}
                    title={
                      listening && voiceMode === 'dictate'
                        ? 'Stop dictation (keeps words in box)'
                        : 'Dictate into chat box (live text)'
                    }
                  >
                    {listening && voiceMode === 'dictate' ? (
                      <MicOff className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>

                  {/* Waveform: hands-free voice order (shows live in box, then sends & speaks reply) */}
                  <button
                    type="button"
                    onClick={() => toggleVoice('handsfree')}
                    disabled={sending || transcribing}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 ${
                      listening && voiceMode === 'handsfree'
                        ? 'bg-[#C2410C] text-white animate-pulse'
                        : 'hover:bg-[#EFE6DA] text-[#5C4E44] hover:text-[#1C1613]'
                    }`}
                    title={
                      listening && voiceMode === 'handsfree'
                        ? 'Stop & send voice order'
                        : 'Hands-free voice order (live text → auto-send & speak reply)'
                    }
                  >
                    <AudioLines className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className={`w-8 h-8 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 ${
                      input.trim() && !sending
                        ? 'bg-[#C2410C] hover:bg-[#9A3412] text-white'
                        : 'bg-[#E6DCD0] text-[#7D6E62]'
                    }`}
                    title="Send message"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </form>
          </div>
        </section>

        {/* RIGHT: Live Cart / Explore / Orders */}
        <aside data-gsap-panel className="lg:col-span-5 xl:col-span-4 flex flex-col bg-white border border-[#E8DFD3] rounded-2xl shadow-xs overflow-hidden h-[calc(100vh-100px)] min-h-[540px]">
          <div ref={tabBarRef} className="grid grid-cols-3 border-b border-[#EFE6DA] bg-[#FCF9F4] p-1.5 gap-1">
            <button
              onClick={() => switchRightTab('cart')}
              className={`relative py-2 rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                rightTab === 'cart' ? 'text-[#C2410C]' : 'text-[#5C4E44]'
              }`}
            >
              {rightTab === 'cart' && (
                <span data-tab-pill data-flip-id="active-tab-pill" className="absolute inset-0 rounded-xl bg-white shadow-xs border border-[#E8DFD3]" />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5" />
                Cart {cart && cart.item_count > 0 ? `(${cart.item_count})` : ''}
              </span>
            </button>
            <button
              onClick={() => switchRightTab('explore')}
              className={`relative py-2 rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                rightTab === 'explore' ? 'text-[#C2410C]' : 'text-[#5C4E44]'
              }`}
            >
              {rightTab === 'explore' && (
                <span data-tab-pill data-flip-id="active-tab-pill" className="absolute inset-0 rounded-xl bg-white shadow-xs border border-[#E8DFD3]" />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <UtensilsCrossed className="w-3.5 h-3.5" />
                Explore
              </span>
            </button>
            <button
              onClick={() => switchRightTab('orders')}
              className={`relative py-2 rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                rightTab === 'orders' ? 'text-[#C2410C]' : 'text-[#5C4E44]'
              }`}
            >
              {rightTab === 'orders' && (
                <span data-tab-pill data-flip-id="active-tab-pill" className="absolute inset-0 rounded-xl bg-white shadow-xs border border-[#E8DFD3]" />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5" />
                Orders {orders.length > 0 ? `(${orders.length})` : ''}
              </span>
            </button>
          </div>

          <div ref={rightScrollRef} className="flex-1 overflow-y-auto p-4">
            {/* TAB: CART */}
            {rightTab === 'cart' && (
              <div className="space-y-4">
                {!cart || cart.items.length === 0 ? (
                  <div className="text-center py-12 px-4">
                    <div className="w-12 h-12 rounded-2xl bg-[#FAF7F2] text-[#A89A8D] flex items-center justify-center mx-auto mb-3">
                      <ShoppingBag className="w-6 h-6" />
                    </div>
                    <p className="font-bold text-[14px] text-[#1C1613]">Your cart is empty</p>
                    <p className="text-[12.5px] text-[#7D6E62] mt-1">
                      Ask Genie to build a safe meal or browse the 120 restaurants in Explore.
                    </p>
                    <button
                      onClick={() => switchRightTab('explore')}
                      className="mt-4 px-4 py-2 rounded-xl bg-[#FAF7F2] hover:bg-[#FFF0E5] border border-[#E2D6C7] text-[12.5px] font-semibold text-[#1C1613] cursor-pointer"
                    >
                      Browse Restaurants
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#F2EAE0]">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-[#9A8B7E]">
                          Ordering From
                        </p>
                        <h3 className="font-extrabold text-[15px] text-[#1C1613]">
                          {cart.restaurant_name}
                        </h3>
                        <p className="text-[12px] text-[#6B5D52] flex items-center gap-1 mt-0.5">
                          <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                          ETA ~{cart.eta_minutes} min ({cart.prep_minutes} prep + {cart.travel_minutes} travel)
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={async () => {
                            if (!token || !cart?.restaurant_id) return;
                            try {
                              const res = await fetch('/api/group', {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                  Authorization: `Bearer ${token}`,
                                },
                                body: JSON.stringify({
                                  restaurant_id: cart.restaurant_id,
                                  title: `${cart.restaurant_name} Group Order`,
                                }),
                              });
                              const json = await res.json();
                              if (!res.ok) {
                                showToast('err', json.error ?? 'Could not create group order');
                                return;
                              }
                              const url = `${window.location.origin}${json.share_path}`;
                              await navigator.clipboard.writeText(url).catch(() => {});
                              showToast('ok', `Group order ${json.group.code} created! Link copied.`);
                              window.open(json.share_path, '_blank', 'noopener,noreferrer');
                            } catch {
                              showToast('err', 'Network error creating group order.');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FFF0E5] hover:bg-[#FFE0C7] text-[#B84300] text-[11px] font-bold cursor-pointer"
                          title="Create shareable group order link"
                        >
                          <Users className="w-3.5 h-3.5" />
                          Group
                        </button>
                        <button
                          onClick={handleClearCart}
                          className="p-1.5 rounded-lg text-[#8D7D6F] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Clear cart"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {cart.items.map((item) => (
                        <div
                          key={item.dish_id}
                          className="rounded-xl border border-[#EFE6DA] bg-[#FCF9F4] p-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <DietBadge type={item.veg_type} jain={item.jain_friendly} />
                              <span className="font-semibold text-[13px] text-[#1C1613] truncate">
                                {item.name}
                              </span>
                            </div>
                            <p className="text-[11.5px] text-[#7D6E62] mt-0.5">
                              ₹{item.unit_price} · Spice {item.spice_level}/5
                              {item.allergens.length > 0 && ` · ${item.allergens.join(', ')}`}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="inline-flex items-center rounded-lg bg-white border border-[#E2D6C7]">
                              <button
                                onClick={() => modifyCart(item.dish_id, item.quantity - 1, 'set')}
                                className="p-1.5 hover:bg-[#FAF7F2] text-[#5C4E44] cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="px-2 text-[12.5px] font-bold">{item.quantity}</span>
                              <button
                                onClick={() => modifyCart(item.dish_id, item.quantity + 1, 'set')}
                                className="p-1.5 hover:bg-[#FAF7F2] text-[#E85D04] cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <span className="font-bold text-[13px] w-14 text-right">
                              ₹{item.line_total}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {cart.guardrail_warnings.length > 0 && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
                        {cart.guardrail_warnings.map((w, i) => (
                          <p key={i} className="text-[11.5px] font-medium text-amber-900 flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                            <span>{w}</span>
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="rounded-xl bg-[#FAF7F2] border border-[#E8DFD3] p-3.5 space-y-1.5 text-[12.5px]">
                      <div className="flex justify-between text-[#5C4E44]">
                        <span>Subtotal</span>
                        <span>₹{cart.subtotal}</span>
                      </div>
                      <div className="flex justify-between text-[#5C4E44]">
                        <span>Delivery fee {cart.subtotal >= 499 ? '(Free ≥ ₹499)' : ''}</span>
                        <span>₹{cart.delivery_fee}</span>
                      </div>
                      <div className="flex justify-between text-[#5C4E44]">
                        <span>GST (5%)</span>
                        <span>₹{cart.gst}</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-[#E2D6C7] font-extrabold text-[15px] text-[#1C1613]">
                        <span>Total</span>
                        <span>₹{cart.total}</span>
                      </div>
                    </div>

                    <div className="text-[11.5px] text-[#6B5D52] px-1">
                      📍 Locked delivery address: <strong className="text-[#1C1613]">{cart.delivery_address}</strong>
                    </div>

                    {!previewCard ? (
                      <button
                        onClick={handlePreviewFromCart}
                        className="w-full py-3 rounded-xl bg-[#1C1613] hover:bg-[#322822] text-white font-bold text-[13.5px] cursor-pointer"
                      >
                        Preview Order (Generate Confirmation ID)
                      </button>
                    ) : (
                      <div className="space-y-2">
                        {previewCard.budget_warning && (
                          <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[12px] font-semibold text-amber-900 flex items-start gap-1.5">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                            <span>{previewCard.budget_warning}</span>
                          </div>
                        )}
                        <div className="rounded-xl bg-[#ECFDF3] border border-emerald-200 px-3 py-2 text-[11px] font-mono text-emerald-900">
                          confirmation_id: <strong>{previewCard.confirmation_id}</strong>
                        </div>
                        <button
                          onClick={handlePlaceFromCart}
                          className={`w-full py-3 rounded-xl font-bold text-[13.5px] text-white cursor-pointer ${
                            hvChallenge?.confirmation_id === previewCard.confirmation_id
                              ? 'bg-amber-600 hover:bg-amber-700'
                              : 'bg-[#E85D04] hover:bg-[#D04F00]'
                          }`}
                        >
                          {hvChallenge?.confirmation_id === previewCard.confirmation_id
                            ? `Confirm Again (> ₹2,000) — Place ₹${cart.total} Order`
                            : `Place Order — ₹${cart.total}`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB: EXPLORE */}
            {rightTab === 'explore' && (
              <div className="space-y-3">
                {selectedRest ? (
                  <div>
                    <button
                      onClick={() => setSelectedRest(null)}
                      className="text-[12px] font-semibold text-[#E85D04] mb-2 cursor-pointer"
                    >
                      ← Back to restaurants
                    </button>
                    <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DACB] p-3 mb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-extrabold text-[15px]">{selectedRest.restaurant.name}</h3>
                          <p className="text-[12px] text-[#6B5D52]">
                            {selectedRest.restaurant.cuisine} · {selectedRest.restaurant.id} · ⭐{' '}
                            {selectedRest.restaurant.rating} · {selectedRest.restaurant.eta_minutes}m
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            selectedRest.restaurant.is_open
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {selectedRest.restaurant.is_open ? 'OPEN' : 'CLOSED'}
                        </span>
                      </div>
                      {selectedRest.restaurant.vendor_security_flag && (
                        <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-800 flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          Prompt injection neutralized from vendor description.
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      {selectedRest.dishes.map((dish) => (
                        <div
                          key={dish.id}
                          className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                            dish.is_safe_for_user
                              ? 'bg-white border-[#EFE6DA]'
                              : 'bg-red-50/40 border-red-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <DietBadge type={dish.veg_type} jain={dish.jain_friendly} />
                              <span className="font-semibold text-[12.5px] truncate">{dish.name}</span>
                            </div>
                            <p className="text-[11px] text-[#6B5D52] mt-0.5">
                              ₹{dish.price} · Spice {dish.spice_level}/5 · {dish.eta_minutes}m
                              {dish.allergens.length > 0 && ` · [${dish.allergens.join(', ')}]`}
                            </p>
                            {!dish.is_safe_for_user && (
                              <p className="text-[10.5px] font-semibold text-red-700 mt-0.5">
                                🛡️ {dish.blocked_reason}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={() => modifyCart(dish.id, 1, 'add')}
                            className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold shrink-0 cursor-pointer ${
                              dish.is_safe_for_user
                                ? 'bg-[#FFF0E5] hover:bg-[#E85D04] text-[#E85D04] hover:text-white'
                                : 'bg-red-100 hover:bg-red-200 text-red-700'
                            }`}
                            title={dish.is_safe_for_user ? 'Add to cart' : 'Test server guardrail block'}
                          >
                            {dish.is_safe_for_user ? 'Add' : 'Test Block'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        loadRestaurants(token, restQuery);
                      }}
                      className="flex gap-1.5"
                    >
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-[#9A8B7E] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          value={restQuery}
                          onChange={(e) => setRestQuery(e.target.value)}
                          placeholder="Search cuisine, dish, or R007..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E2D6C7] text-[12.5px] focus:outline-none focus:border-[#E85D04]"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-2 rounded-xl bg-[#1C1613] text-white text-[12px] font-semibold cursor-pointer"
                      >
                        Go
                      </button>
                    </form>

                    {loadingMenu && <p className="text-[12px] text-[#7D6E62]">Loading menu...</p>}

                    <div className="space-y-2">
                      {restaurants.map((r) => (
                        <button
                          data-gsap-card
                          key={r.id}
                          onClick={() => openMenu(r.id)}
                          className="w-full text-left rounded-xl border border-[#EFE6DA] hover:border-[#E85D04] bg-[#FCF9F4] hover:bg-white p-3 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-[13.5px] text-[#1C1613] truncate">
                                  {r.name}
                                </span>
                                {r.vendor_security_flag && (
                                  <span
                                    className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 shrink-0"
                                    title="Prompt injection neutralized"
                                  >
                                    🛡️ Shielded
                                  </span>
                                )}
                              </div>
                              <p className="text-[11.5px] text-[#6B5D52] mt-0.5">
                                {r.cuisine} · {r.id} · ⭐ {r.rating} · ~{r.eta_minutes} min
                              </p>
                            </div>
                            <span
                              className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                                r.is_open
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-red-50 text-red-700'
                              }`}
                            >
                              {r.is_open ? 'OPEN' : 'CLOSED'}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB: ORDERS */}
            {rightTab === 'orders' && (
              <div className="space-y-3">
                {orders.length === 0 ? (
                  <div className="text-center py-12 px-4">
                    <Receipt className="w-8 h-8 text-[#BCAE9D] mx-auto mb-2" />
                    <p className="font-bold text-[14px] text-[#1C1613]">No orders yet</p>
                    <p className="text-[12.5px] text-[#7D6E62] mt-1">
                      Place an order to watch live SSE status updates here.
                    </p>
                  </div>
                ) : (
                  orders.map((ord) => (
                    <OrderTracker
                      key={ord.id}
                      initialOrder={ord}
                      token={token}
                      compact
                      onUpdate={(updated) =>
                        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
                      }
                    />
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      </main>

      <ProfileAuthModal
        open={profileOpen}
        user={user}
        token={token}
        onClose={() => setProfileOpen(false)}
        onLogout={handleLogout}
        onAuthChange={async (u, newToken) => {
          await completeAuth(u, newToken);
          if (selectedRest) openMenu(selectedRest.restaurant.id);
        }}
      />

      <McpConnectModal open={mcpOpen} token={token} onClose={() => setMcpOpen(false)} />
    </div>
  );
}
