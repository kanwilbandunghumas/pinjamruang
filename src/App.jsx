import React, { useState, useEffect, useMemo, useRef } from 'react';

// ==========================================
// 0A. SUPABASE CONFIG & CLIENT (SINGLE-FILE OPTION 2)
// ==========================================
// Paste ONLY your base Project URL (https://YOUR_PROJECT_REF.supabase.co — NO /rest/v1/)
// and your Publishable Key (sb_publishable_...) below.
// Never paste your sb_secret_... / service_role key in client-side code!
// While placeholders are left as-is, the app runs safely in Mode Demo Lokal (localStorage).
const SUPABASE_URL = 'https://hvzauelnlylkkiyoirla.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Y-LJdQyTIKfP8tYGX6GxrQ_-pmXdrsw';

// Defensively strip any accidental trailing /rest/v1/ or slashes
const NORMALIZED_SUPABASE_URL = String(SUPABASE_URL || '')
  .trim()
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const NORMALIZED_SUPABASE_KEY = String(SUPABASE_PUBLISHABLE_KEY || '').trim();

const isSupabaseConfigured =
  Boolean(NORMALIZED_SUPABASE_URL) &&
  Boolean(NORMALIZED_SUPABASE_KEY) &&
  NORMALIZED_SUPABASE_URL.startsWith('https://') &&
  !NORMALIZED_SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
  !NORMALIZED_SUPABASE_KEY.includes('YOUR_KEY');

const PUBLIC_BOOKING_COLUMNS =
  'id, room_id, title, pic_name, pic_phone, division, start_at, end_at, created_at';

const SUPABASE_SDK_URL =
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';

// Build PostgREST headers (new sb_publishable_ keys are NOT JWTs: send them ONLY in `apikey`)
const buildRestHeaders = (extra = {}) => {
  const headers = {
    apikey: NORMALIZED_SUPABASE_KEY,
    Accept: 'application/json',
    ...extra,
  };
  if (NORMALIZED_SUPABASE_KEY && !NORMALIZED_SUPABASE_KEY.startsWith('sb_')) {
    headers.Authorization = `Bearer ${NORMALIZED_SUPABASE_KEY}`;
  }
  return headers;
};

// Lightweight HTTPS REST fallback (works even when external <script> CDNs are blocked by CSP)
const restSelectBookings = async () => {
  const endpoint =
    `${NORMALIZED_SUPABASE_URL}/rest/v1/bookings` +
    `?select=${encodeURIComponent(PUBLIC_BOOKING_COLUMNS)}&order=start_at.asc`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: buildRestHeaders(),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(
      payload?.message || payload?.error || `HTTP ${res.status} saat memuat data dari Supabase.`
    );
    err.code = payload?.code || String(res.status);
    throw err;
  }
  return Array.isArray(payload) ? payload : [];
};

const restRpcCall = async (fnName, params) => {
  const endpoint = `${NORMALIZED_SUPABASE_URL}/rest/v1/rpc/${encodeURIComponent(fnName)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildRestHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const text = await res.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch (e) {
      payload = text;
    }
  }
  if (!res.ok) {
    const err = new Error(
      (payload && typeof payload === 'object' ? payload.message || payload.error : null) ||
        `HTTP ${res.status} saat memanggil ${fnName}.`
    );
    err.code =
      payload && typeof payload === 'object'
        ? payload.code || String(res.status)
        : String(res.status);
    throw err;
  }
  return payload;
};

const formatSupabaseError = (err) => {
  const code = err?.code || '';
  const msg = err?.message || '';
  if (code === '42501') {
    return 'Akses ditolak (42501). Pastikan GRANT SELECT & EXECUTE sudah dijalankan di SQL Editor Supabase.';
  }
  if (code === 'PGRST205' || code === '42P01') {
    return 'Tabel public.bookings belum ditemukan. Jalankan SQL Setup pada supabase_guide.md di SQL Editor Supabase.';
  }
  if (code === 'PGRST202') {
    return 'Fungsi RPC pemesanan/pembatalan belum ditemukan. Jalankan Langkah 6 & 7 SQL pada supabase_guide.md.';
  }
  if (code === '401' || msg.toLowerCase().includes('invalid api key')) {
    return 'API Key Supabase tidak valid (401). Periksa kembali SUPABASE_PUBLISHABLE_KEY.';
  }
  if (msg.toLowerCase().includes('failed to fetch')) {
    return 'Koneksi ke Supabase diblokir atau jaringan terputus (Failed to fetch). Periksa SUPABASE_URL atau koneksi internet.';
  }
  return msg || 'Gagal terhubung ke database Supabase.';
};

// Safe runtime CDN loader for single-file previews (never injects duplicate scripts, uses
// crossOrigin='anonymous', and disables Auth localStorage/locks for sandboxed iframes).
// Returns null if CDN is unavailable so callers can cleanly fall back to REST fetch().
let supabaseInstancePromise = null;
let supabaseSdkFailed = false;

const loadSupabaseClient = async () => {
  if (!isSupabaseConfigured || typeof window === 'undefined') return null;

  // Reuse cached promise if already loading/created
  if (supabaseInstancePromise) return supabaseInstancePromise;

  // If a prior attempt timed out or failed, only retry if window.supabase eventually appeared
  if (supabaseSdkFailed && !window.supabase?.createClient) return null;

  supabaseInstancePromise = (async () => {
    try {
      if (!window.supabase?.createClient) {
        await new Promise((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            reject(new Error('CDN Supabase timeout.'));
          }, 6000);

          const finish = (fn, arg) => {
            clearTimeout(timeoutId);
            fn(arg);
          };

          const existing = document.querySelector('script[data-supabase-cdn="true"]');
          if (existing) {
            if (existing.dataset.loaded === 'true' && window.supabase?.createClient) {
              finish(resolve);
              return;
            }
            if (existing.dataset.failed === 'true' || existing.dataset.loaded === 'true') {
              finish(reject, new Error('SDK Supabase tidak tersedia.'));
              return;
            }
            existing.addEventListener('load', () => finish(resolve), { once: true });
            existing.addEventListener(
              'error',
              () => finish(reject, new Error('Gagal memuat SDK Supabase dari CDN.')),
              { once: true }
            );
            return;
          }

          const script = document.createElement('script');
          script.src = SUPABASE_SDK_URL;
          script.async = true;
          script.crossOrigin = 'anonymous';
          script.dataset.supabaseCdn = 'true';
          script.onload = () => {
            script.dataset.loaded = 'true';
            finish(resolve);
          };
          script.onerror = () => {
            script.dataset.failed = 'true';
            finish(reject, new Error('Gagal memuat SDK Supabase dari CDN.'));
          };
          document.head.appendChild(script);
        });
      }

      if (!window.supabase?.createClient) {
        throw new Error('Global window.supabase.createClient tidak tersedia.');
      }

      // PinjamRuang is open-access (no login), so disable Auth persistence/locks/URL detection
      // to avoid SecurityError in sandboxed iframes where localStorage or navigator.locks throw.
      return window.supabase.createClient(NORMALIZED_SUPABASE_URL, NORMALIZED_SUPABASE_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
    } catch (err) {
      supabaseSdkFailed = true;
      supabaseInstancePromise = null;
      return null;
    }
  })();

  return supabaseInstancePromise;
};

// ==========================================
// 0. INLINE SVG ICONS (AVOIDS REACT 18/19 MISMATCH)
// ==========================================
const SvgIcon = ({ children, className = 'w-4 h-4', ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
    {...props}
  >
    {children}
  </svg>
);

const Calendar = (props) => (
  <SvgIcon {...props}>
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M3 10h18" />
  </SvgIcon>
);

const CalendarDays = (props) => (
  <SvgIcon {...props}>
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M3 10h18" />
    <path d="M8 14h.01" />
    <path d="M12 14h.01" />
    <path d="M16 14h.01" />
    <path d="M8 18h.01" />
    <path d="M12 18h.01" />
    <path d="M16 18h.01" />
  </SvgIcon>
);

const LayoutDashboard = (props) => (
  <SvgIcon {...props}>
    <rect width="7" height="9" x="3" y="3" rx="1" />
    <rect width="7" height="5" x="14" y="3" rx="1" />
    <rect width="7" height="9" x="14" y="12" rx="1" />
    <rect width="7" height="5" x="3" y="16" rx="1" />
  </SvgIcon>
);

const DoorOpen = (props) => (
  <SvgIcon {...props}>
    <path d="M13 4h3a2 2 0 0 1 2 2v14" />
    <path d="M2 20h3" />
    <path d="M13 20h9" />
    <path d="M10 12v.01" />
    <path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z" />
  </SvgIcon>
);

const History = (props) => (
  <SvgIcon {...props}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l4 2" />
  </SvgIcon>
);

const BarChart3 = (props) => (
  <SvgIcon {...props}>
    <path d="M3 3v16a2 2 0 0 0 2 2h16" />
    <path d="M18 17V9" />
    <path d="M13 17V5" />
    <path d="M8 17v-3" />
  </SvgIcon>
);

const Plus = (props) => (
  <SvgIcon {...props}>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </SvgIcon>
);

const Search = (props) => (
  <SvgIcon {...props}>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </SvgIcon>
);

const Bell = (props) => (
  <SvgIcon {...props}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </SvgIcon>
);

const ChevronLeft = (props) => (
  <SvgIcon {...props}>
    <path d="m15 18-6-6 6-6" />
  </SvgIcon>
);

const ChevronRight = (props) => (
  <SvgIcon {...props}>
    <path d="m9 18 6-6-6-6" />
  </SvgIcon>
);

const ChevronDown = (props) => (
  <SvgIcon {...props}>
    <path d="m6 9 6 6 6-6" />
  </SvgIcon>
);

const X = (props) => (
  <SvgIcon {...props}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </SvgIcon>
);

const Lock = (props) => (
  <SvgIcon {...props}>
    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </SvgIcon>
);

const Clock = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </SvgIcon>
);

const Users = (props) => (
  <SvgIcon {...props}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </SvgIcon>
);

const MapPin = (props) => (
  <SvgIcon {...props}>
    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
    <circle cx="12" cy="10" r="3" />
  </SvgIcon>
);

const CheckCircle2 = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" />
  </SvgIcon>
);

const AlertCircle = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" x2="12" y1="8" y2="12" />
    <line x1="12" x2="12.01" y1="16" y2="16" />
  </SvgIcon>
);

const MessageCircle = (props) => (
  <SvgIcon {...props}>
    <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
  </SvgIcon>
);

const Trash2 = (props) => (
  <SvgIcon {...props}>
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    <line x1="10" x2="10" y1="11" y2="17" />
    <line x1="14" x2="14" y1="11" y2="17" />
  </SvgIcon>
);

const Download = (props) => (
  <SvgIcon {...props}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" x2="12" y1="15" y2="3" />
  </SvgIcon>
);

const Filter = (props) => (
  <SvgIcon {...props}>
    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
  </SvgIcon>
);

const Menu = (props) => (
  <SvgIcon {...props}>
    <line x1="4" x2="20" y1="12" y2="12" />
    <line x1="4" x2="20" y1="6" y2="6" />
    <line x1="4" x2="20" y1="18" y2="18" />
  </SvgIcon>
);

const RotateCcw = (props) => (
  <SvgIcon {...props}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </SvgIcon>
);

const Wifi = (props) => (
  <SvgIcon {...props}>
    <path d="M12 20h.01" />
    <path d="M2 8.82a15 15 0 0 1 20 0" />
    <path d="M5 12.859a10 10 0 0 1 14 0" />
    <path d="M8.5 16.429a5 5 0 0 1 7 0" />
  </SvgIcon>
);

const Tv = (props) => (
  <SvgIcon {...props}>
    <rect width="20" height="15" x="2" y="7" rx="2" ry="2" />
    <polyline points="17 2 12 7 7 2" />
  </SvgIcon>
);

const Video = (props) => (
  <SvgIcon {...props}>
    <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
    <rect x="2" y="6" width="14" height="12" rx="2" />
  </SvgIcon>
);

const Presentation = (props) => (
  <SvgIcon {...props}>
    <path d="M2 3h20" />
    <path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3" />
    <path d="m7 21 5-5 5 5" />
  </SvgIcon>
);

const Wind = (props) => (
  <SvgIcon {...props}>
    <path d="M12.8 19.6A2 2 0 1 0 14 16H2" />
    <path d="M17.5 8a2.5 2.5 0 1 1 2 4H2" />
    <path d="M9.8 4.4A2 2 0 1 1 11 8H2" />
  </SvgIcon>
);

const Volume2 = (props) => (
  <SvgIcon {...props}>
    <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
    <path d="M16 9a5 5 0 0 1 0 6" />
    <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
  </SvgIcon>
);

const Check = (props) => (
  <SvgIcon {...props}>
    <path d="M20 6 9 17l-5-5" />
  </SvgIcon>
);

const List = (props) => (
  <SvgIcon {...props}>
    <line x1="8" x2="21" y1="6" y2="6" />
    <line x1="8" x2="21" y1="12" y2="12" />
    <line x1="8" x2="21" y1="18" y2="18" />
    <line x1="3" x2="3.01" y1="6" y2="6" />
    <line x1="3" x2="3.01" y1="12" y2="12" />
    <line x1="3" x2="3.01" y1="18" y2="18" />
  </SvgIcon>
);

const Building2 = (props) => (
  <SvgIcon {...props}>
    <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
    <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
    <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
    <path d="M10 6h4" />
    <path d="M10 10h4" />
    <path d="M10 14h4" />
    <path d="M10 18h4" />
  </SvgIcon>
);

const User = (props) => (
  <SvgIcon {...props}>
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </SvgIcon>
);

const FileText = (props) => (
  <SvgIcon {...props}>
    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
    <path d="M14 2v4a2 2 0 0 0 2 2h4" />
    <path d="M10 9H8" />
    <path d="M16 13H8" />
    <path d="M16 17H8" />
  </SvgIcon>
);

const Sparkles = (props) => (
  <SvgIcon {...props}>
    <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
    <path d="M20 3v4" />
    <path d="M22 5h-4" />
    <path d="M4 17v2" />
    <path d="M5 18H3" />
  </SvgIcon>
);

const Globe = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
    <path d="M2 12h20" />
  </SvgIcon>
);

const KeyRound = (props) => (
  <SvgIcon {...props}>
    <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
  </SvgIcon>
);

const Eye = (props) => (
  <SvgIcon {...props}>
    <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <circle cx="12" cy="12" r="3" />
  </SvgIcon>
);

const EyeOff = (props) => (
  <SvgIcon {...props}>
    <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
    <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
    <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
    <path d="m2 2 20 20" />
  </SvgIcon>
);

const Copy = (props) => (
  <SvgIcon {...props}>
    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </SvgIcon>
);

const Loader2 = ({ className = 'w-4 h-4', ...props }) => (
  <SvgIcon className={`animate-spin ${className}`} {...props}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </SvgIcon>
);

const RefreshCw = (props) => (
  <SvgIcon {...props}>
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M8 16H3v5" />
  </SvgIcon>
);

// ==========================================
// 1. CONSTANTS, ROOMS & INDONESIAN LOCALE
// ==========================================

const STORAGE_KEY = 'pinjamruang_bookings_v2';

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const MONTHS_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const DAYS_ID = [
  'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu',
];

const DAYS_MONDAY_FIRST = [
  'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu',
];

const MINI_CAL_DAYS = ['Se', 'Sa', 'Ra', 'Ka', 'Ju', 'Sa', 'Du'];

const DIVISIONS = [
  'Logistik & Umum',
  'Sumber Daya Manusia',
  'Keuangan',
  'Business Support',
  'Manajemen Risiko',
  'Legal Officer',
  'Satuan Pengawas Intern',
  'Area & Cabang',
  'Anak Perusahaan',
  'IIKP',
  'Pensiunan',
  'Lainnya',
];

const ROOMS = [
  {
    id: 'rapatlt1',
    name: 'Ruang Rapat Lantai 1',
    floor: 'Lantai 1',
    fullName: 'Ruang Rapat (Lantai 1)',
    capacity: 12,
    color: '#3B82F6',
    bgSoft: '#EFF6FF',
    borderColor: '#93C5FD',
    textColor: '#1D4ED8',
    facilities: ['Smart TV', 'Sound System', 'AC'],
  },
  {
    id: 'rapatlt2',
    name: 'Ruang Rapat Lantai 2',
    floor: 'Lantai 2',
    fullName: 'Ruang Rapat (Lantai 2)',
    capacity: 25,
    color: '#10B981',
    bgSoft: '#ECFDF5',
    borderColor: '#6EE7B7',
    textColor: '#047857',
    facilities: ['Projector', 'Sound System', 'AC'],
  },
  {
    id: 'langen',
    name: 'Aula Langen Palikrama',
    floor: 'Lantai 1',
    fullName: 'Aula Langen Palikrama',
    capacity: 80,
    color: '#F59E0B',
    bgSoft: '#FFFBEB',
    borderColor: '#FCD34D',
    textColor: '#B45309',
    facilities: ['Videotron', 'Sound System', 'AC'],
  },
];

const ROOM_MAP = ROOMS.reduce((acc, r) => {
  acc[r.id] = r;
  return acc;
}, {});

// Generate 30-minute time slots from 07:00 to 21:00 (29 slots)
const TIME_SLOTS = Array.from({ length: 29 }, (_, i) => {
  const totalMinutes = 7 * 60 + i * 30;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
});

const START_TIME_SLOTS = TIME_SLOTS.slice(0, -1); // 07:00 to 20:30
const HOURS_GRID = Array.from({ length: 15 }, (_, i) => i + 7); // 7..21

// ==========================================
// 2. DATE, TIME & VALIDATION HELPERS
// ==========================================

const pad2 = (n) => String(n).padStart(2, '0');

const toDateStr = (date) => {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

const parseDateStr = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return new Date();
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return new Date();
  return new Date(parts[0], parts[1] - 1, parts[2]);
};

const formatDateLongID = (dateStr) => {
  if (!dateStr) return '';
  const d = parseDateStr(dateStr);
  return `${DAYS_ID[d.getDay()]}, ${d.getDate()} ${MONTHS_SHORT_ID[d.getMonth()]} ${d.getFullYear()}`;
};

const formatDateFullID = (dateStr) => {
  if (!dateStr) return '';
  const d = parseDateStr(dateStr);
  return `${DAYS_ID[d.getDay()]}, ${d.getDate()} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
};

const formatDateDDMMYYYY = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return '';
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
};

const toTimestamp = (dateStr, timeStr) => {
  if (!dateStr || !timeStr) return 0;
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const [hh, mm] = String(timeStr).split(':').map(Number);
  if ([y, m, d, hh, mm].some(Number.isNaN)) return 0;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
};

const calcDurationHours = (b) => {
  const start = toTimestamp(b.startDate, b.startTime);
  const end = toTimestamp(b.endDate, b.endTime);
  return Math.max(0, (end - start) / (1000 * 60 * 60));
};

const getMondayOfWeek = (date) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
};

const getMonthGridDays = (year, month) => {
  const firstOfMonth = new Date(year, month, 1);
  const startDay = getMondayOfWeek(firstOfMonth);
  const days = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDay);
    d.setDate(startDay.getDate() + i);
    days.push({
      date: d,
      dateStr: toDateStr(d),
      isCurrentMonth: d.getMonth() === month,
    });
  }
  return days;
};

const bookingCoversDate = (booking, dateStr) => {
  return booking.startDate <= dateStr && dateStr <= booking.endDate;
};

const sanitizeWhatsApp = (phone) => {
  let digits = (phone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }
  return digits;
};

const isValidIndonesianPhone = (phone) => {
  const cleaned = (phone || '').replace(/[\s\-()]/g, '');
  return /^(\+62|62|0)8[1-9][0-9]{7,11}$/.test(cleaned);
};

const getBookingStatus = (booking, now = new Date()) => {
  const nowTs = now.getTime();
  const startTs = toTimestamp(booking.startDate, booking.startTime);
  const endTs = toTimestamp(booking.endDate, booking.endTime);
  if (nowTs < startTs) return 'Mendatang';
  if (nowTs >= startTs && nowTs < endTs) return 'Berlangsung';
  return 'Selesai';
};

// Generate random 4-digit Cancel PIN (1000–9999)
const generateCancelPin = () => String(Math.floor(1000 + Math.random() * 9000));

// Convert PostgreSQL timestamptz ISO string into WIB (Asia/Jakarta) date & time parts
const isoToWibParts = (isoStr) => {
  const date = new Date(isoStr);
  if (!isoStr || Number.isNaN(date.getTime())) {
    return { dateStr: toDateStr(new Date()), timeStr: '07:00' };
  }
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date).reduce((acc, part) => {
      if (part.type !== 'literal') acc[part.type] = part.value;
      return acc;
    }, {});
    const hour = parts.hour === '24' ? '00' : parts.hour;
    return {
      dateStr: `${parts.year}-${parts.month}-${parts.day}`,
      timeStr: `${hour}:${parts.minute}`,
    };
  } catch (e) {
    // Fallback UTC+7 manual conversion if Intl timeZone option fails in restricted runtime
    const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    return {
      dateStr: `${wib.getUTCFullYear()}-${pad2(wib.getUTCMonth() + 1)}-${pad2(wib.getUTCDate())}`,
      timeStr: `${pad2(wib.getUTCHours())}:${pad2(wib.getUTCMinutes())}`,
    };
  }
};

// Map Supabase row (public.bookings) to App.jsx booking shape
const mapRowToBooking = (row) => {
  const start = isoToWibParts(row?.start_at);
  const end = isoToWibParts(row?.end_at);
  return {
    id: row?.id || `bk-${Math.random().toString(36).slice(2)}`,
    roomId: row?.room_id || ROOMS[0].id,
    title: row?.title || row?.division || 'Rapat',
    picName: row?.pic_name || '-',
    picPhone: row?.pic_phone || '',
    division: row?.division || DIVISIONS[0],
    startDate: start.dateStr,
    startTime: start.timeStr,
    endDate: end.dateStr,
    endTime: end.timeStr,
    createdAt: row?.created_at || new Date().toISOString(),
  };
};

// Check slot availability strictly using [B_start, B_end) rule
const getStartSlotStatus = (dateStr, timeStr, roomId, bookings) => {
  if (timeStr === '21:00') {
    return { locked: true, reason: 'Tutup Operasional' };
  }
  if (!roomId) {
    return { locked: true, reason: 'Pilih ruangan dahulu' };
  }
  if (!dateStr) {
    return { locked: true, reason: 'Pilih tanggal dahulu' };
  }
  const slotTs = toTimestamp(dateStr, timeStr);
  const conflict = bookings.find((b) => {
    if (b.roomId !== roomId) return false;
    const bStart = toTimestamp(b.startDate, b.startTime);
    const bEnd = toTimestamp(b.endDate, b.endTime);
    return slotTs >= bStart && slotTs < bEnd;
  });
  if (conflict) {
    return { locked: true, reason: 'Terisi / Tidak Dapat Dipilih', booking: conflict };
  }
  return { locked: false, reason: 'Tersedia' };
};

const getEndSlotStatus = (endDateStr, endTimeStr, startDateStr, startTimeStr, roomId, bookings) => {
  if (!roomId) {
    return { locked: true, reason: 'Pilih ruangan dahulu' };
  }
  if (!endDateStr) {
    return { locked: true, reason: 'Pilih tanggal dahulu' };
  }
  const endTs = toTimestamp(endDateStr, endTimeStr);
  const roomBookings = bookings.filter((b) => b.roomId === roomId);

  if (startDateStr && startTimeStr) {
    const startTs = toTimestamp(startDateStr, startTimeStr);
    if (endTs <= startTs) {
      return { locked: true, reason: 'Harus > Waktu Mulai' };
    }
    let nextBookingStart = Infinity;
    let blockingBooking = null;
    for (const b of roomBookings) {
      const bStart = toTimestamp(b.startDate, b.startTime);
      if (bStart >= startTs && bStart < nextBookingStart) {
        nextBookingStart = bStart;
        blockingBooking = b;
      }
    }
    if (endTs > nextBookingStart) {
      return {
        locked: true,
        reason: 'Terisi / Tidak Dapat Dipilih',
        booking: blockingBooking,
      };
    }
    return { locked: false, reason: 'Tersedia' };
  }

  const conflict = roomBookings.find((b) => {
    const bStart = toTimestamp(b.startDate, b.startTime);
    const bEnd = toTimestamp(b.endDate, b.endTime);
    return endTs > bStart && endTs <= bEnd;
  });
  if (conflict) {
    return { locked: true, reason: 'Terisi / Tidak Dapat Dipilih', booking: conflict };
  }
  return { locked: false, reason: 'Tersedia' };
};

// ==========================================
// 3. SEED DATA GENERATOR (CURRENT MONTH)
// ==========================================

const createSeedBookings = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const todayDay = now.getDate();
  const lastDay = new Date(y, m + 1, 0).getDate();

  const clampDate = (day) => toDateStr(new Date(y, m, Math.min(Math.max(1, day), lastDay)));
  const todayStr = toDateStr(now);
  const tomorrowStr = clampDate(todayDay + 1 <= lastDay ? todayDay + 1 : todayDay - 1);

  return [
    {
      id: 'bk-seed-1',
      roomId: 'rapatlt1',
      title: 'Rapat Koordinasi Unit',
      picName: 'Rina Wijaya',
      picPhone: '+62 812-2345-6789',
      division: 'Logistik & Umum',
      startDate: todayStr,
      startTime: '09:00',
      endDate: todayStr,
      endTime: '11:00',
      createdAt: new Date(y, m, todayDay, 7, 30).toISOString(),
    },
    {
      id: 'bk-seed-2',
      roomId: 'rapatlt1',
      title: 'Sync Program Kerja Q1',
      picName: 'Dimas Saputra',
      picPhone: '+62 812-3456-7890',
      division: 'Business Support',
      startDate: todayStr,
      startTime: '12:00',
      endDate: todayStr,
      endTime: '13:30',
      createdAt: new Date(y, m, todayDay, 7, 45).toISOString(),
    },
    {
      id: 'bk-seed-3',
      roomId: 'rapatlt1',
      title: 'Review Anggaran',
      picName: 'Budi Santoso',
      picPhone: '+62 813-9876-5432',
      division: 'Keuangan',
      startDate: todayStr,
      startTime: '15:00',
      endDate: todayStr,
      endTime: '16:30',
      createdAt: new Date(y, m, todayDay, 8, 0).toISOString(),
    },
    {
      id: 'bk-seed-4',
      roomId: 'rapatlt2',
      title: 'Interview SDM',
      picName: 'Siti Aminah',
      picPhone: '+62 815-1122-3344',
      division: 'Sumber Daya Manusia',
      startDate: todayStr,
      startTime: '10:00',
      endDate: todayStr,
      endTime: '12:00',
      createdAt: new Date(y, m, todayDay, 8, 10).toISOString(),
    },
    {
      id: 'bk-seed-5',
      roomId: 'langen',
      title: 'Townhall Operasional',
      picName: 'Dedi Kurniawan',
      picPhone: '+62 817-5566-7788',
      division: 'Area & Cabang',
      startDate: todayStr,
      startTime: '13:00',
      endDate: todayStr,
      endTime: '15:00',
      createdAt: new Date(y, m, todayDay, 8, 15).toISOString(),
    },
    {
      id: 'bk-seed-6',
      roomId: 'rapatlt2',
      title: 'Pembahasan Risiko Operasional',
      picName: 'Fajar Nugroho',
      picPhone: '+62 812-3456-7890',
      division: 'Manajemen Risiko',
      startDate: tomorrowStr,
      startTime: '09:30',
      endDate: tomorrowStr,
      endTime: '11:30',
      createdAt: new Date(y, m, todayDay, 8, 30).toISOString(),
    },
    {
      id: 'bk-seed-7',
      roomId: 'rapatlt1',
      title: 'Kickoff Pengadaan Barang',
      picName: 'Nadia Putri',
      picPhone: '+62 811-4455-6677',
      division: 'Logistik & Umum',
      startDate: clampDate(2),
      startTime: '09:00',
      endDate: clampDate(2),
      endTime: '11:00',
      createdAt: new Date(y, m, 1, 9, 0).toISOString(),
    },
    {
      id: 'bk-seed-8',
      roomId: 'rapatlt2',
      title: 'Onboarding Karyawan Baru',
      picName: 'Siti Aminah',
      picPhone: '+62 815-1122-3344',
      division: 'Sumber Daya Manusia',
      startDate: clampDate(5),
      startTime: '10:00',
      endDate: clampDate(5),
      endTime: '12:00',
      createdAt: new Date(y, m, 2, 10, 0).toISOString(),
    },
    {
      id: 'bk-seed-9',
      roomId: 'langen',
      title: 'Evaluasi Kinerja Tahunan',
      picName: 'Hendra Gunawan',
      picPhone: '+62 818-2233-4455',
      division: 'Anak Perusahaan',
      startDate: clampDate(9),
      startTime: '13:30',
      endDate: clampDate(9),
      endTime: '16:00',
      createdAt: new Date(y, m, 4, 11, 0).toISOString(),
    },
    {
      id: 'bk-seed-10',
      roomId: 'rapatlt2',
      title: 'Audit Internal Keuangan',
      picName: 'Budi Santoso',
      picPhone: '+62 813-9876-5432',
      division: 'Satuan Pengawas Intern',
      startDate: clampDate(12),
      startTime: '14:00',
      endDate: clampDate(12),
      endTime: '16:30',
      createdAt: new Date(y, m, 6, 9, 0).toISOString(),
    },
    {
      id: 'bk-seed-11',
      roomId: 'rapatlt1',
      title: 'Review Dokumen Perjanjian',
      picName: 'Fajar Nugroho',
      picPhone: '+62 812-3456-7890',
      division: 'Legal Officer',
      startDate: clampDate(16),
      startTime: '10:00',
      endDate: clampDate(16),
      endTime: '12:00',
      createdAt: new Date(y, m, 10, 14, 0).toISOString(),
    },
    {
      id: 'bk-seed-12',
      roomId: 'langen',
      title: 'Rapat Pleno Tahunan',
      picName: 'Rina Wijaya',
      picPhone: '+62 812-2345-6789',
      division: 'IIKP',
      startDate: clampDate(19),
      startTime: '09:00',
      endDate: clampDate(19),
      endTime: '12:00',
      createdAt: new Date(y, m, 12, 8, 30).toISOString(),
    },
    {
      id: 'bk-seed-13',
      roomId: 'rapatlt2',
      title: 'Coaching Tim Regional',
      picName: 'Dedi Kurniawan',
      picPhone: '+62 817-5566-7788',
      division: 'Area & Cabang',
      startDate: clampDate(23),
      startTime: '13:00',
      endDate: clampDate(23),
      endTime: '15:00',
      createdAt: new Date(y, m, 15, 13, 0).toISOString(),
    },
    {
      id: 'bk-seed-14',
      roomId: 'rapatlt1',
      title: 'Closing Report Bulanan',
      picName: 'Budi Santoso',
      picPhone: '+62 813-9876-5432',
      division: 'Keuangan',
      startDate: clampDate(26),
      startTime: '15:30',
      endDate: clampDate(26),
      endTime: '17:30',
      createdAt: new Date(y, m, 18, 9, 15).toISOString(),
    },
  ].map((item) => ({ ...item, cancelPin: '1234' }));
};

// ==========================================
// 4. FACILITY ICON HELPER & ERROR BOUNDARY
// ==========================================
const FacilityIcon = ({ name }) => {
  const lower = name.toLowerCase();
  if (lower.includes('proyektor') || lower.includes('projector') || lower.includes('whiteboard')) {
    return <Presentation className="w-3 h-3" />;
  }
  if (lower.includes('tv') || lower.includes('videotron')) return <Tv className="w-3 h-3" />;
  if (lower.includes('video')) return <Video className="w-3 h-3" />;
  if (lower.includes('wifi')) return <Wifi className="w-3 h-3" />;
  if (lower.includes('ac')) return <Wind className="w-3 h-3" />;
  if (lower.includes('sound')) return <Volume2 className="w-3 h-3" />;
  return <Check className="w-3 h-3" />;
};

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.stack || error?.message || String(error || 'Unknown render error'),
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full bg-white border border-red-200 rounded-2xl shadow-lg p-6">
            <h2 className="text-base font-bold text-red-700">
              Terjadi Kendala Saat Memuat Aplikasi
            </h2>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Detail error yang terdeteksi:
            </p>
            <pre className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-red-700 overflow-x-auto whitespace-pre-wrap break-words max-h-48">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="mt-4 w-full py-2 text-xs font-semibold text-white bg-[#1D63DC] hover:bg-[#1853B8] rounded-lg cursor-pointer"
            >
              Muat Ulang Tampilan
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ==========================================
// 5. CUSTOM ZOOM-STYLE TIME PICKER COMPONENT
// ==========================================
const DatePickerField = ({ value, onChange, minDate, label }) => {
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => parseDateStr(value));
  const containerRef = useRef(null);

  useEffect(() => {
    if (open) {
      setViewDate(parseDateStr(value));
    }
  }, [open, value]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const gridDays = useMemo(
    () => getMonthGridDays(viewDate.getFullYear(), viewDate.getMonth()),
    [viewDate]
  );

  return (
    <div ref={containerRef} className={`relative w-full ${open ? 'z-30' : 'z-10'}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label}
        className={`w-full px-3 py-2.5 text-sm bg-white border rounded-lg flex items-center justify-between text-slate-800 cursor-pointer transition-all focus:outline-none focus:ring-2 ${
          open
            ? 'border-[#1D63DC] ring-2 ring-blue-100'
            : 'border-slate-300 hover:border-slate-400 focus:ring-blue-100 focus:border-[#1D63DC]'
        }`}
      >
        <span className={value ? 'font-semibold text-slate-800' : 'text-slate-400'}>
          {value ? formatDateDDMMYYYY(value) : 'dd/mm/yyyy'}
        </span>
        <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={label}
          className="absolute left-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-40"
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() =>
                setViewDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
              }
              className="p-1 rounded-md hover:bg-slate-100 text-slate-600 cursor-pointer"
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-slate-800">
              {MONTHS_ID[viewDate.getMonth()]} {viewDate.getFullYear()}
            </span>
            <button
              type="button"
              onClick={() =>
                setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
              }
              className="p-1 rounded-md hover:bg-slate-100 text-slate-600 cursor-pointer"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
            {MINI_CAL_DAYS.map((d, idx) => (
              <span key={idx} className="text-[10px] font-semibold text-slate-400">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {gridDays.slice(0, 42).map((cell) => {
              const isSelected = cell.dateStr === value;
              const isDisabled = Boolean(minDate && cell.dateStr < minDate);
              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    onChange(cell.dateStr);
                    setOpen(false);
                  }}
                  className={`h-7 rounded-md text-[11px] font-medium transition-colors flex items-center justify-center ${
                    isSelected
                      ? 'bg-[#1D63DC] text-white font-bold cursor-pointer'
                      : isDisabled
                      ? 'text-slate-200 cursor-not-allowed'
                      : cell.isCurrentMonth
                      ? 'text-slate-700 hover:bg-blue-50 hover:text-[#1D63DC] cursor-pointer'
                      : 'text-slate-300 hover:bg-slate-100 cursor-pointer'
                  }`}
                >
                  {cell.date.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const TimeSlotPicker = ({
  label,
  value,
  onChange,
  slots,
  getSlotStatus,
  placeholder = 'Pilih waktu',
  hasError = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  return (
    <div ref={containerRef} className={`relative w-full ${open ? 'z-30' : 'z-10'}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={label}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm bg-white border rounded-lg transition-all cursor-pointer focus:outline-none focus:ring-2 ${
          hasError
            ? 'border-red-400 focus:ring-red-200'
            : open
            ? 'border-[#1D63DC] ring-2 ring-blue-100'
            : 'border-slate-300 hover:border-slate-400 focus:ring-blue-100 focus:border-[#1D63DC]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Clock className="w-4 h-4 text-slate-400 shrink-0" />
          <span className={value ? 'font-semibold text-slate-800' : 'text-slate-400'}>
            {value ? `${value} WIB` : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto py-1 z-40"
        >
          {slots.map((slot) => {
            const status = getSlotStatus(slot);
            const isSelected = value === slot;

            if (status.locked) {
              return (
                <button
                  key={slot}
                  type="button"
                  disabled
                  role="option"
                  aria-selected={false}
                  aria-disabled="true"
                  className="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 bg-slate-50/90 text-gray-400 cursor-not-allowed pointer-events-none select-none border-b border-slate-100/60 last:border-b-0"
                >
                  <span className="font-mono font-medium shrink-0">{slot}</span>
                  <span className="inline-flex items-center gap-1 truncate text-[11px]">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate">({status.reason})</span>
                  </span>
                </button>
              );
            }

            return (
              <button
                key={slot}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(slot);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer border-b border-slate-100/60 last:border-b-0 ${
                  isSelected
                    ? 'bg-blue-50 text-[#1D63DC] font-semibold'
                    : 'text-slate-800 hover:bg-blue-50/60'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono font-semibold">{slot}</span>
                  <span
                    className={`text-[11px] ${
                      isSelected ? 'text-[#1D63DC]' : 'text-emerald-600'
                    }`}
                  >
                    (Tersedia)
                  </span>
                </span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#1D63DC] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ==========================================
// 6. MAIN APPLICATION COMPONENT
// ==========================================
function PinjamRuangApp() {
  const today = useMemo(() => new Date(), []);
  const todayStr = toDateStr(today);

  // Core Bookings State (Supabase when configured, otherwise localStorage Demo Mode)
  const [bookings, setBookings] = useState(() => {
    if (isSupabaseConfigured) return [];
    try {
      const saved = window.localStorage?.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const valid = parsed
            .filter((b) => b && ROOM_MAP[b.roomId])
            .map((b) => ({ ...b, cancelPin: b.cancelPin || '1234' }));
          if (valid.length > 0) return valid;
        }
      }
    } catch (e) {
      // Fallback to seed data when storage is blocked or invalid
    }
    return createSeedBookings();
  });

  // Supabase Connection State
  const [dbStatus, setDbStatus] = useState(isSupabaseConfigured ? 'connecting' : 'demo');
  const [dbError, setDbError] = useState(null);
  const [syncMode, setSyncMode] = useState('none'); // none | realtime | polling
  const [retryCount, setRetryCount] = useState(0);
  const supabaseClientRef = useRef(null);

  // Sync Demo Mode bookings to localStorage
  useEffect(() => {
    if (isSupabaseConfigured) return;
    try {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(bookings));
    } catch (e) {
      // Ignore storage quota / sandbox security errors
    }
  }, [bookings]);

  // Initial fetch + live Realtime WebSocket sync (or REST fetch fallback if CDN/WS blocked)
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    let clientRef = null;
    let channelRef = null;

    const initSupabase = async () => {
      setDbStatus('connecting');
      setDbError(null);
      try {
        const client = await loadSupabaseClient();
        if (!active) return;

        if (client) {
          supabaseClientRef.current = client;
          const { data, error } = await client
            .from('bookings')
            .select(PUBLIC_BOOKING_COLUMNS)
            .order('start_at', { ascending: true });

          if (error) throw error;
          if (!active) return;

          setBookings((data || []).map(mapRowToBooking));
          setDbStatus('connected');

          // Isolate Realtime setup so blocked WebSockets never break HTTPS booking
          try {
            const channelName = `bookings-live-${Math.random().toString(36).slice(2, 9)}`;
            channelRef = client
              .channel(channelName)
              .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'bookings' },
                (payload) => {
                  if (payload.eventType === 'INSERT' && payload.new) {
                    const incoming = mapRowToBooking(payload.new);
                    setBookings((prev) =>
                      prev.some((b) => b.id === incoming.id)
                        ? prev
                        : [...prev, incoming].sort(
                            (a, b) =>
                              toTimestamp(a.startDate, a.startTime) -
                              toTimestamp(b.startDate, b.startTime)
                          )
                    );
                  } else if (payload.eventType === 'DELETE' && payload.old?.id) {
                    setBookings((prev) => prev.filter((b) => b.id !== payload.old.id));
                  } else if (payload.eventType === 'UPDATE' && payload.new) {
                    const updated = mapRowToBooking(payload.new);
                    setBookings((prev) =>
                      prev.map((b) => (b.id === updated.id ? updated : b))
                    );
                  }
                }
              )
              .subscribe((status) => {
                if (!active) return;
                if (status === 'SUBSCRIBED') {
                  setDbStatus('connected');
                  setSyncMode('realtime');
                } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                  setSyncMode('polling');
                }
              });
            clientRef = client;
            setSyncMode('realtime');
          } catch (wsErr) {
            setSyncMode('polling');
          }
        } else {
          // CDN blocked/unavailable: use direct HTTPS REST fetch()
          supabaseClientRef.current = null;
          const rows = await restSelectBookings();
          if (!active) return;
          setBookings(rows.map(mapRowToBooking));
          setDbStatus('connected');
          setSyncMode('polling');
        }
      } catch (err) {
        if (!active) return;
        setDbError(formatSupabaseError(err));
        setDbStatus('error');
        setSyncMode('none');
      }
    };

    initSupabase();

    return () => {
      active = false;
      if (clientRef && channelRef) {
        try {
          const cleanupPromise = clientRef.removeChannel(channelRef);
          if (cleanupPromise && typeof cleanupPromise.catch === 'function') {
            cleanupPromise.catch(() => {});
          }
        } catch (e) {
          // Ignore teardown errors
        }
      }
    };
  }, [retryCount]);

  // Lightweight polling fallback when Realtime WebSocket or CDN is unavailable
  useEffect(() => {
    if (!isSupabaseConfigured || dbStatus !== 'connected' || syncMode !== 'polling') return;

    let active = true;
    const intervalId = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        let rows;
        if (supabaseClientRef.current) {
          const { data, error } = await supabaseClientRef.current
            .from('bookings')
            .select(PUBLIC_BOOKING_COLUMNS)
            .order('start_at', { ascending: true });
          if (error) return;
          rows = data || [];
        } else {
          rows = await restSelectBookings();
        }
        if (active) {
          setBookings(rows.map(mapRowToBooking));
        }
      } catch (e) {
        // Silent retry on next interval
      }
    }, 30000);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [dbStatus, syncMode]);

  // Navigation & UI State
  const [activePage, setActivePage] = useState('calendar'); // dashboard | calendar | rooms | history | reports
  const [calendarView, setCalendarView] = useState('month'); // month | week | day | list
  const [currentDate, setCurrentDate] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), today.getDate())
  );
  const [miniCalDate, setMiniCalDate] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedRoomIds, setSelectedRoomIds] = useState(ROOMS.map((r) => r.id));
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  // Full Month & Year Picker Popover State
  const [monthYearOpen, setMonthYearOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(() => today.getFullYear());

  // History Page Filters
  const [historyRoomFilter, setHistoryRoomFilter] = useState('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState('all');

  // Interactive Booking Hover / Click Popover
  const [activePopover, setActivePopover] = useState(null); // { booking, x, y, locked }

  // Confirm Delete Modal (with Cancel PIN verification)
  const [confirmCancelBooking, setConfirmCancelBooking] = useState(null);
  const [cancelPinInput, setCancelPinInput] = useState('');
  const [cancelPinVisible, setCancelPinVisible] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [isCanceling, setIsCanceling] = useState(false);

  // Success Booking Receipt Modal (shows Cancel PIN right after reservation)
  const [bookingReceipt, setBookingReceipt] = useState(null);
  const [copiedReceiptPin, setCopiedReceiptPin] = useState(false);

  // Toast Notifications
  const [toasts, setToasts] = useState([]);
  const addToast = (message, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // Booking Form Modal State (Open Access: empty Nama PIC & No. WA PIC + Cancel PIN)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showFormPin, setShowFormPin] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    picName: '',
    picPhone: '',
    division: '',
    roomId: '',
    title: '',
    startDate: todayStr,
    startTime: '',
    endDate: todayStr,
    endTime: '',
    cancelPin: '',
  });
  const [formErrors, setFormErrors] = useState({});

  const notifRef = useRef(null);
  const monthYearRef = useRef(null);
  const popoverRef = useRef(null);

  // Close dropdowns / popovers on outside click or Escape key
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
      if (monthYearRef.current && !monthYearRef.current.contains(e.target)) {
        setMonthYearOpen(false);
      }
      if (
        activePopover?.locked &&
        popoverRef.current &&
        !popoverRef.current.contains(e.target)
      ) {
        setActivePopover(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMonthYearOpen(false);
        setNotifOpen(false);
        setActivePopover(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activePopover]);

  const openCancelModal = (booking) => {
    setConfirmCancelBooking(booking);
    setCancelPinInput('');
    setCancelPinVisible(false);
    setCancelError('');
    setIsCanceling(false);
    setActivePopover(null);
  };

  // Open Booking Modal with smart defaults
  const openBookingModal = ({ roomId = '', dateStr = todayStr, startTime = '' } = {}) => {
    const safeRoomId = roomId && ROOM_MAP[roomId] ? roomId : '';
    let defaultStart = safeRoomId ? startTime : '';
    let defaultEnd = '';

    if (safeRoomId && defaultStart) {
      const startStatus = getStartSlotStatus(dateStr, defaultStart, safeRoomId, bookings);
      if (startStatus.locked) defaultStart = '';
    }
    if (safeRoomId && defaultStart) {
      const candidateEnd = TIME_SLOTS.find(
        (t) => !getEndSlotStatus(dateStr, t, dateStr, defaultStart, safeRoomId, bookings).locked
      );
      defaultEnd = candidateEnd || '';
    }

    setFormData({
      picName: '',
      picPhone: '',
      division: '',
      roomId: safeRoomId,
      title: '',
      startDate: dateStr,
      startTime: defaultStart,
      endDate: dateStr,
      endTime: defaultEnd,
      cancelPin: '',
    });
    setShowFormPin(true);
    setIsSubmitting(false);
    setFormErrors({});
    setActivePopover(null);
    setIsModalOpen(true);
  };

  const handleRoomChange = (newRoomId) => {
    setFormData((prev) => {
      if (!newRoomId) {
        return {
          ...prev,
          roomId: '',
          startTime: '',
          endTime: '',
        };
      }
      let nextStart = prev.startTime;
      let nextEnd = prev.endTime;
      if (nextStart && getStartSlotStatus(prev.startDate, nextStart, newRoomId, bookings).locked) {
        nextStart = '';
        nextEnd = '';
      } else if (
        nextEnd &&
        getEndSlotStatus(prev.endDate, nextEnd, prev.startDate, nextStart, newRoomId, bookings)
          .locked
      ) {
        nextEnd = '';
      }
      return {
        ...prev,
        roomId: newRoomId,
        startTime: nextStart,
        endTime: nextEnd,
      };
    });
    setFormErrors((err) => ({ ...err, roomId: undefined, time: undefined }));
  };

  const handleStartDateChange = (newStartDate) => {
    if (!newStartDate) return;
    setFormData((prev) => {
      const nextEndDate = newStartDate;
      let nextStart = prev.startTime;
      let nextEnd = prev.endTime;
      if (nextStart && getStartSlotStatus(newStartDate, nextStart, prev.roomId, bookings).locked) {
        nextStart = '';
        nextEnd = '';
      } else if (
        nextEnd &&
        getEndSlotStatus(nextEndDate, nextEnd, newStartDate, nextStart, prev.roomId, bookings).locked
      ) {
        nextEnd = '';
      }
      return {
        ...prev,
        startDate: newStartDate,
        endDate: nextEndDate,
        startTime: nextStart,
        endTime: nextEnd,
      };
    });
    setFormErrors((e) => ({ ...e, time: undefined }));
  };

  const handleStartTimeChange = (newStartTime) => {
    setFormData((prev) => {
      let nextEnd = prev.endTime;
      if (
        !nextEnd ||
        getEndSlotStatus(prev.endDate, nextEnd, prev.startDate, newStartTime, prev.roomId, bookings)
          .locked
      ) {
        const idx = TIME_SLOTS.indexOf(newStartTime);
        const suggested = TIME_SLOTS.slice(idx + 1).find(
          (t) =>
            !getEndSlotStatus(prev.endDate, t, prev.startDate, newStartTime, prev.roomId, bookings)
              .locked
        );
        nextEnd = suggested || '';
      }
      return { ...prev, startTime: newStartTime, endTime: nextEnd };
    });
    setFormErrors((e) => ({ ...e, time: undefined }));
  };

  const handleEndDateChange = (newEndDate) => {
    if (!newEndDate) return;
    setFormData((prev) => {
      let nextEnd = prev.endTime;
      if (
        nextEnd &&
        getEndSlotStatus(newEndDate, nextEnd, prev.startDate, prev.startTime, prev.roomId, bookings)
          .locked
      ) {
        nextEnd = '';
      }
      return { ...prev, endDate: newEndDate, endTime: nextEnd };
    });
    setFormErrors((e) => ({ ...e, time: undefined }));
  };

  const handleSubmitBooking = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    const errors = {};

    if (!formData.picName.trim()) {
      errors.picName = 'Nama PIC wajib diisi.';
    }
    if (!formData.picPhone.trim()) {
      errors.picPhone = 'Nomor WhatsApp wajib diisi.';
    } else if (!isValidIndonesianPhone(formData.picPhone)) {
      errors.picPhone = 'Format nomor tidak valid (contoh: +62 812-3456-7890 atau 081234567890).';
    }
    if (!formData.division) {
      errors.division = 'Unit Kerja wajib dipilih.';
    }
    if (!formData.roomId) {
      errors.roomId = 'Ruangan yang dipinjam wajib dipilih.';
    }
    if (!formData.title.trim()) {
      errors.title = 'Keperluan rapat wajib diisi.';
    }
    if (!/^[0-9]{4,6}$/.test(formData.cancelPin)) {
      errors.cancelPin = 'PIN pembatalan wajib diisi (4–6 angka).';
    }
    if (!formData.startDate || !formData.endDate) {
      errors.time = 'Tanggal mulai dan tanggal akhir wajib dipilih.';
    } else if (!formData.startTime || !formData.endTime) {
      errors.time = 'Waktu mulai dan waktu akhir wajib dipilih.';
    } else {
      const startTs = toTimestamp(formData.startDate, formData.startTime);
      const endTs = toTimestamp(formData.endDate, formData.endTime);
      if (endTs <= startTs) {
        errors.time = 'Waktu akhir peminjaman harus lebih besar dari waktu mulai.';
      } else {
        const overlap = bookings.find((b) => {
          if (b.roomId !== formData.roomId) return false;
          const bStart = toTimestamp(b.startDate, b.startTime);
          const bEnd = toTimestamp(b.endDate, b.endTime);
          return startTs < bEnd && endTs > bStart;
        });
        if (overlap) {
          errors.time = `Bentrok dengan jadwal "${overlap.title}" (${overlap.startTime} - ${overlap.endTime} WIB).`;
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const titleFinal = formData.title.trim() || formData.division;
    const room = ROOM_MAP[formData.roomId] || ROOMS[0];

    if (isSupabaseConfigured) {
      setIsSubmitting(true);
      setFormErrors({});
      const rpcParams = {
        p_room_id: formData.roomId,
        p_title: titleFinal,
        p_pic_name: formData.picName.trim(),
        p_pic_phone: formData.picPhone.trim(),
        p_division: formData.division,
        p_start_at: `${formData.startDate}T${formData.startTime}:00+07:00`,
        p_end_at: `${formData.endDate}T${formData.endTime}:00+07:00`,
        p_cancel_pin: formData.cancelPin,
      };
      try {
        let data = null;
        let error = null;

        if (supabaseClientRef.current) {
          const res = await supabaseClientRef.current.rpc('create_booking_with_pin', rpcParams);
          data = res.data;
          error = res.error;
        } else {
          try {
            data = await restRpcCall('create_booking_with_pin', rpcParams);
          } catch (rpcErr) {
            error = rpcErr;
          }
        }

        if (error) {
          if (error.code === '23P01') {
            setFormErrors({
              time: 'Maaf, slot ini baru saja dipesan pengguna lain. Silakan pilih waktu lain.',
            });
            return;
          }
          if (error.code === '22023') {
            setFormErrors({ cancelPin: error.message || 'Data atau PIN tidak valid.' });
            return;
          }
          setFormErrors({ submit: formatSupabaseError(error) });
          return;
        }

        const savedRow = Array.isArray(data) ? data[0] : data;
        if (!savedRow) {
          throw new Error('Server Supabase tidak mengembalikan data pemesanan.');
        }

        const savedBooking = mapRowToBooking(savedRow);
        setBookings((prev) =>
          prev.some((b) => b.id === savedBooking.id)
            ? prev
            : [...prev, savedBooking].sort(
                (a, b) =>
                  toTimestamp(a.startDate, a.startTime) - toTimestamp(b.startDate, b.startTime)
              )
        );
        setIsModalOpen(false);
        setCopiedReceiptPin(false);
        setBookingReceipt({ booking: savedBooking, cancelPin: formData.cancelPin });
        addToast(
          `Berhasil memesan ${room.name} pada ${formatDateLongID(savedBooking.startDate)} (${savedBooking.startTime}–${savedBooking.endTime} WIB).`,
          'success'
        );
      } catch (err) {
        setFormErrors({ submit: formatSupabaseError(err) });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Local Demo Mode (localStorage)
    const newBooking = {
      id: `bk-${Date.now()}`,
      roomId: formData.roomId,
      title: titleFinal,
      picName: formData.picName.trim(),
      picPhone: formData.picPhone.trim(),
      division: formData.division,
      startDate: formData.startDate,
      startTime: formData.startTime,
      endDate: formData.endDate,
      endTime: formData.endTime,
      cancelPin: formData.cancelPin,
      createdAt: new Date().toISOString(),
    };

    setBookings((prev) => [...prev, newBooking]);
    setIsModalOpen(false);
    setCopiedReceiptPin(false);
    setBookingReceipt({ booking: newBooking, cancelPin: formData.cancelPin });
    addToast(
      `Berhasil memesan ${room.name} pada ${formatDateLongID(newBooking.startDate)} (${newBooking.startTime}–${newBooking.endTime} WIB).`,
      'success'
    );
  };

  const handleConfirmDelete = async (e) => {
    if (e) e.preventDefault();
    if (!confirmCancelBooking || isCanceling) return;

    const pin = cancelPinInput.trim();
    if (!/^[0-9]{4,6}$/.test(pin)) {
      setCancelError('Masukkan PIN pembatalan yang valid (4–6 angka).');
      return;
    }

    setCancelError('');

    if (isSupabaseConfigured) {
      setIsCanceling(true);
      const rpcParams = {
        p_booking_id: confirmCancelBooking.id,
        p_cancel_pin: pin,
      };
      try {
        let deleted = false;
        let error = null;

        if (supabaseClientRef.current) {
          const res = await supabaseClientRef.current.rpc('delete_booking_with_pin', rpcParams);
          deleted = res.data;
          error = res.error;
        } else {
          try {
            deleted = await restRpcCall('delete_booking_with_pin', rpcParams);
          } catch (rpcErr) {
            error = rpcErr;
          }
        }

        if (error) {
          setCancelError(formatSupabaseError(error));
          return;
        }
        if (!deleted) {
          setCancelError('PIN pembatalan tidak sesuai. Silakan periksa kembali.');
          return;
        }

        setBookings((prev) => prev.filter((b) => b.id !== confirmCancelBooking.id));
        setActivePopover(null);
        addToast(`Pemesanan "${confirmCancelBooking.title}" berhasil dibatalkan.`, 'info');
        setConfirmCancelBooking(null);
      } catch (err) {
        setCancelError(formatSupabaseError(err));
      } finally {
        setIsCanceling(false);
      }
      return;
    }

    // Local Demo Mode PIN check
    const expectedPin = confirmCancelBooking.cancelPin || '1234';
    if (pin !== expectedPin) {
      setCancelError('PIN pembatalan tidak sesuai. (PIN default data demo: 1234)');
      return;
    }

    setBookings((prev) => prev.filter((b) => b.id !== confirmCancelBooking.id));
    setActivePopover(null);
    addToast(`Pemesanan "${confirmCancelBooking.title}" berhasil dibatalkan.`, 'info');
    setConfirmCancelBooking(null);
  };

  const handleResetDemo = () => {
    if (isSupabaseConfigured) return;
    const fresh = createSeedBookings();
    setBookings(fresh);
    try {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch (e) {
      // Ignore storage errors in sandboxed iframes
    }
    addToast('Data demo berhasil diatur ulang ke kondisi awal.', 'success');
  };

  const handleCopyReceiptPin = async () => {
    if (!bookingReceipt?.cancelPin) return;
    try {
      await navigator.clipboard.writeText(bookingReceipt.cancelPin);
      setCopiedReceiptPin(true);
      setTimeout(() => setCopiedReceiptPin(false), 2000);
    } catch (e) {
      addToast(`PIN Pembatalan Anda: ${bookingReceipt.cancelPin}`, 'info');
    }
  };

  const toggleRoomFilter = (roomId) => {
    setSelectedRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  };

  // Filtered bookings for calendar & search
  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings
      .filter((b) => selectedRoomIds.includes(b.roomId))
      .filter((b) => {
        if (!q) return true;
        const room = ROOM_MAP[b.roomId] || ROOMS[0];
        return (
          b.title.toLowerCase().includes(q) ||
          b.picName.toLowerCase().includes(q) ||
          b.division.toLowerCase().includes(q) ||
          room.name.toLowerCase().includes(q) ||
          room.fullName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => toTimestamp(a.startDate, a.startTime) - toTimestamp(b.startDate, b.startTime));
  }, [bookings, selectedRoomIds, searchQuery]);

  // Bookings in current month
  const currentMonthBookings = useMemo(() => {
    const y = today.getFullYear();
    const m = today.getMonth();
    return bookings.filter((b) => {
      const d = parseDateStr(b.startDate);
      return d.getFullYear() === y && d.getMonth() === m;
    });
  }, [bookings, today]);

  const todayBookings = useMemo(
    () =>
      bookings
        .filter((b) => bookingCoversDate(b, todayStr))
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [bookings, todayStr]
  );

  // Upcoming bookings for notification bell
  const upcomingBookings = useMemo(() => {
    const nowTs = new Date().getTime();
    return bookings
      .filter((b) => toTimestamp(b.endDate, b.endTime) >= nowTs)
      .sort((a, b) => toTimestamp(a.startDate, a.startTime) - toTimestamp(b.startDate, b.startTime))
      .slice(0, 5);
  }, [bookings]);

  // Calendar Navigation
  const navigatePeriod = (dir) => {
    setCurrentDate((prev) => {
      const next = new Date(prev);
      if (calendarView === 'month' || calendarView === 'list') {
        next.setMonth(prev.getMonth() + dir);
      } else if (calendarView === 'week') {
        next.setDate(prev.getDate() + dir * 7);
      } else {
        next.setDate(prev.getDate() + dir);
      }
      setMiniCalDate(new Date(next.getFullYear(), next.getMonth(), 1));
      return next;
    });
  };

  const jumpToday = () => {
    const t = new Date();
    setCurrentDate(t);
    setMiniCalDate(new Date(t.getFullYear(), t.getMonth(), 1));
    setPickerYear(t.getFullYear());
  };

  // Full year list (1900–2100), dynamically expanding if navigated beyond bounds
  const yearOptions = useMemo(() => {
    const minYear = Math.min(1900, pickerYear);
    const maxYear = Math.max(2100, pickerYear);
    const years = [];
    for (let y = minYear; y <= maxYear; y++) {
      years.push(y);
    }
    return years;
  }, [pickerYear]);

  // Select a specific month and year from the calendar toolbar popover
  const handleSelectMonthYear = (year, month) => {
    const next = new Date(year, month, 1);
    setCurrentDate(next);
    setMiniCalDate(new Date(year, month, 1));
    setMonthYearOpen(false);
  };

  // Show popover helper
  const showBookingPopover = (e, booking, locked = false) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const popWidth = 285;
    const popHeight = 205;
    let x = rect.left + rect.width / 2 - popWidth / 2;
    let y = rect.bottom + 8;

    if (x + popWidth > window.innerWidth - 12) x = window.innerWidth - popWidth - 12;
    if (x < 12) x = 12;
    if (y + popHeight > window.innerHeight - 12) y = rect.top - popHeight - 8;
    if (y < 12) y = 12;

    setActivePopover({ booking, x, y, locked });
  };

  // CSV Export (UTF-8 BOM)
  const handleExportCSV = () => {
    const headers = [
      'ID',
      'Tanggal Mulai',
      'Jam Mulai',
      'Tanggal Akhir',
      'Jam Akhir',
      'Ruangan',
      'Keperluan',
      'Nama PIC',
      'No. WA PIC',
      'Unit Kerja',
      'Status',
    ];
    const rows = bookings.map((b) => {
      const room = ROOM_MAP[b.roomId];
      return [
        b.id,
        b.startDate,
        b.startTime,
        b.endDate,
        b.endTime,
        room ? room.fullName : b.roomId,
        b.title,
        b.picName,
        b.picPhone,
        b.division,
        getBookingStatus(b),
      ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`);
    });
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Laporan_PinjamRuang_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast('Laporan CSV berhasil diunduh.', 'success');
  };

  // Page Titles
  const pageTitleMap = {
    dashboard: 'Dashboard',
    calendar: 'Kalender Peminjaman',
    rooms: 'Daftar Ruangan',
    history: 'Riwayat Peminjaman',
    reports: 'Laporan',
  };

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'calendar', label: 'Kalender Peminjaman', icon: Calendar },
    { id: 'rooms', label: 'Daftar Ruangan', icon: DoorOpen },
    { id: 'history', label: 'Riwayat Peminjaman', icon: History },
    { id: 'reports', label: 'Laporan', icon: BarChart3 },
  ];

  // ==========================================
  // 7. SIDEBAR CONTENT
  // ==========================================
  const miniCalDays = useMemo(
    () => getMonthGridDays(miniCalDate.getFullYear(), miniCalDate.getMonth()),
    [miniCalDate]
  );

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 select-none">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#1D63DC] flex items-center justify-center shadow-sm shadow-blue-200">
            <CalendarDays className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 leading-none">
              Pinjam<span className="text-[#1D63DC]">Ruang</span>
            </h1>
            <p className="text-[11px] text-slate-400 mt-0.5 font-medium">Sistem Ruang Rapat</p>
          </div>
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary CTA */}
      <div className="px-4 pb-4">
        <button
          onClick={() => {
            setSidebarOpen(false);
            openBookingModal({ dateStr: toDateStr(currentDate) });
          }}
          className="w-full flex items-center justify-center gap-2 bg-[#1D63DC] hover:bg-[#1853B8] active:scale-[0.99] text-white font-semibold text-sm py-2.5 px-4 rounded-xl shadow-sm shadow-blue-200 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Pesan Ruangan</span>
        </button>
      </div>

      {/* Navigation */}
      <nav className="px-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActivePage(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EFF6FF] text-[#1D63DC]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#1D63DC]' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Filter Ruangan Widget */}
      <div className="px-4 mt-6 pt-5 border-t border-slate-100">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Filter Ruangan
          </h3>
          <button
            onClick={() =>
              setSelectedRoomIds((prev) =>
                prev.length === ROOMS.length ? [] : ROOMS.map((r) => r.id)
              )
            }
            className="text-[11px] font-medium text-[#1D63DC] hover:underline"
          >
            {selectedRoomIds.length === ROOMS.length ? 'Hapus' : 'Semua'}
          </button>
        </div>
        <div className="space-y-2.5">
          {ROOMS.map((room) => {
            const checked = selectedRoomIds.includes(room.id);
            return (
              <label
                key={room.id}
                className="flex items-center gap-2.5 cursor-pointer group select-none"
              >
                <span className="relative flex items-center justify-center shrink-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRoomFilter(room.id)}
                    className="sr-only"
                  />
                  <span
                    className="w-4 h-4 rounded flex items-center justify-center border transition-all"
                    style={{
                      backgroundColor: checked ? room.color : '#FFFFFF',
                      borderColor: checked ? room.color : '#CBD5E1',
                    }}
                  >
                    {checked && <Check className="w-3 h-3 text-white stroke-[3]" />}
                  </span>
                </span>
                <span className="text-xs font-medium text-slate-700 group-hover:text-slate-900 leading-tight truncate">
                  {room.fullName}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Mini Kalender */}
      <div className="px-4 mt-auto pt-5 pb-4">
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
          <div className="flex items-center justify-between mb-2.5">
            <button
              onClick={() =>
                setMiniCalDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
              }
              className="p-1 rounded-md hover:bg-slate-200/70 text-slate-500"
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-bold text-slate-800">
              {MONTHS_ID[miniCalDate.getMonth()]} {miniCalDate.getFullYear()}
            </span>
            <button
              onClick={() =>
                setMiniCalDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
              }
              className="p-1 rounded-md hover:bg-slate-200/70 text-slate-500"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
            {MINI_CAL_DAYS.map((d, idx) => (
              <span key={idx} className="text-[10px] font-semibold text-slate-400">
                {d}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {miniCalDays.slice(0, 42).map((cell) => {
              const isToday = cell.dateStr === todayStr;
              const isSelected = cell.dateStr === toDateStr(currentDate);
              const dayBookings = bookings.filter((b) => bookingCoversDate(b, cell.dateStr));
              return (
                <button
                  key={cell.dateStr}
                  onClick={() => {
                    setCurrentDate(cell.date);
                    setActivePage('calendar');
                    setSidebarOpen(false);
                  }}
                  className={`relative h-7 rounded-md text-[11px] font-medium transition-colors flex flex-col items-center justify-center ${
                    isToday
                      ? 'bg-[#1D63DC] text-white font-bold'
                      : isSelected
                      ? 'bg-blue-100 text-[#1D63DC] font-semibold'
                      : cell.isCurrentMonth
                      ? 'text-slate-700 hover:bg-slate-200/70'
                      : 'text-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <span>{cell.date.getDate()}</span>
                  {dayBookings.length > 0 && !isToday && (
                    <span className="flex gap-0.5 absolute bottom-0.5">
                      {Array.from(new Set(dayBookings.map((b) => b.roomId)))
                        .slice(0, 3)
                        .map((rid) => (
                          <span
                            key={rid}
                            className="w-1 h-1 rounded-full"
                            style={{ backgroundColor: ROOM_MAP[rid]?.color }}
                          />
                        ))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  // ==========================================
  // 8. CALENDAR VIEWS (BULAN, MINGGU, HARI, DAFTAR)
  // ==========================================
  const monthGridDays = useMemo(
    () => getMonthGridDays(currentDate.getFullYear(), currentDate.getMonth()),
    [currentDate]
  );

  const renderMonthView = () => (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {/* Weekday Header */}
      <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
        {DAYS_MONDAY_FIRST.map((day, idx) => (
          <div
            key={day}
            className={`py-2.5 text-center text-xs font-bold uppercase tracking-wider ${
              idx >= 5 ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            <span className="hidden sm:inline">{day}</span>
            <span className="sm:hidden">{day.slice(0, 3)}</span>
          </div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
        {monthGridDays.map((cell) => {
          const isToday = cell.dateStr === todayStr;
          const cellBookings = filteredBookings.filter((b) => bookingCoversDate(b, cell.dateStr));
          const maxVisible = 3;
          const overflow = cellBookings.length - maxVisible;

          return (
            <div
              key={cell.dateStr}
              onClick={() => openBookingModal({ dateStr: cell.dateStr })}
              className={`min-h-[92px] sm:min-h-[120px] p-1 sm:p-1.5 transition-colors cursor-pointer group ${
                isToday
                  ? 'bg-[#EFF6FF]/60 ring-1 ring-inset ring-blue-200'
                  : cell.isCurrentMonth
                  ? 'bg-white hover:bg-slate-50/80'
                  : 'bg-slate-50/50 hover:bg-slate-100/60'
              }`}
            >
              <div className="flex items-center justify-between mb-1 px-0.5">
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 text-xs font-semibold rounded-full ${
                    isToday
                      ? 'bg-[#1D63DC] text-white shadow-xs'
                      : cell.isCurrentMonth
                      ? 'text-slate-700'
                      : 'text-slate-300'
                  }`}
                >
                  {cell.date.getDate()}
                </span>
                <span className="opacity-0 group-hover:opacity-100 text-[10px] font-medium text-[#1D63DC] transition-opacity hidden sm:inline">
                  + Pesan
                </span>
              </div>

              <div className="space-y-1">
                {cellBookings.slice(0, maxVisible).map((b) => {
                  const room = ROOM_MAP[b.roomId] || ROOMS[0];
                  return (
                    <div
                      key={`${b.id}-${cell.dateStr}`}
                      onMouseEnter={(e) => {
                        if (!activePopover?.locked) showBookingPopover(e, b, false);
                      }}
                      onMouseLeave={() => {
                        if (!activePopover?.locked) setActivePopover(null);
                      }}
                      onClick={(e) => showBookingPopover(e, b, true)}
                      style={{
                        backgroundColor: room.bgSoft,
                        borderLeftColor: room.color,
                        color: room.textColor,
                      }}
                      className="border-l-[3px] rounded-md px-1.5 py-1 text-[10px] sm:text-[11px] leading-tight cursor-pointer hover:brightness-95 transition-all truncate"
                      title={`${b.startTime} - ${room.name} (${b.title})`}
                    >
                      <span className="font-bold">{b.startTime}</span>
                      <span className="hidden sm:inline"> - {room.name}</span>
                      <span className="hidden md:inline opacity-80"> ({b.title})</span>
                    </div>
                  );
                })}
                {overflow > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentDate(cell.date);
                      setCalendarView('day');
                    }}
                    className="w-full text-left px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:text-[#1D63DC] transition-colors"
                  >
                    +{overflow} lainnya
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderWeekView = () => {
    const monday = getMondayOfWeek(currentDate);
    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return { date: d, dateStr: toDateStr(d) };
    });

    const hourHeight = 52;

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <div className="min-w-[780px]">
            <div className="grid grid-cols-[64px_repeat(7,1fr)] bg-slate-50 border-b border-slate-200">
              <div className="py-3 text-center text-[11px] font-semibold text-slate-400">WIB</div>
              {weekDays.map((wd) => {
                const isToday = wd.dateStr === todayStr;
                return (
                  <div
                    key={wd.dateStr}
                    className={`py-2.5 text-center border-l border-slate-200 ${
                      isToday ? 'bg-[#EFF6FF]' : ''
                    }`}
                  >
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      {DAYS_ID[wd.date.getDay()].slice(0, 3)}
                    </p>
                    <span
                      className={`inline-flex items-center justify-center w-7 h-7 mt-0.5 rounded-full text-sm font-bold ${
                        isToday ? 'bg-[#1D63DC] text-white' : 'text-slate-800'
                      }`}
                    >
                      {wd.date.getDate()}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-[64px_repeat(7,1fr)] relative">
              <div className="border-r border-slate-100">
                {HOURS_GRID.map((h) => (
                  <div
                    key={h}
                    style={{ height: hourHeight }}
                    className="pr-2 text-right text-[11px] font-medium text-slate-400 -mt-2 first:mt-1"
                  >
                    {pad2(h)}:00
                  </div>
                ))}
              </div>

              {weekDays.map((wd) => {
                const dayBookings = filteredBookings.filter((b) =>
                  bookingCoversDate(b, wd.dateStr)
                );
                return (
                  <div
                    key={wd.dateStr}
                    className="relative border-l border-slate-100"
                    style={{ height: HOURS_GRID.length * hourHeight }}
                  >
                    {HOURS_GRID.slice(0, -1).map((h) => (
                      <div
                        key={h}
                        onClick={() =>
                          openBookingModal({ dateStr: wd.dateStr, startTime: `${pad2(h)}:00` })
                        }
                        style={{ height: hourHeight }}
                        className="border-b border-slate-100 hover:bg-blue-50/40 cursor-pointer transition-colors"
                      />
                    ))}

                    {dayBookings.map((b) => {
                      const room = ROOM_MAP[b.roomId] || ROOMS[0];
                      const [sh, sm] = (b.startDate < wd.dateStr ? '07:00' : b.startTime)
                        .split(':')
                        .map(Number);
                      const [eh, em] = (b.endDate > wd.dateStr ? '21:00' : b.endTime)
                        .split(':')
                        .map(Number);
                      const startOffset = (sh - 7 + sm / 60) * hourHeight;
                      const height = Math.max(24, (eh - sh + (em - sm) / 60) * hourHeight - 2);
                      return (
                        <div
                          key={b.id}
                          onClick={(e) => showBookingPopover(e, b, true)}
                          style={{
                            top: startOffset,
                            height,
                            backgroundColor: room.bgSoft,
                            borderLeftColor: room.color,
                            color: room.textColor,
                          }}
                          className="absolute left-1 right-1 border-l-[3px] rounded-md px-1.5 py-1 text-[10px] leading-tight overflow-hidden shadow-xs cursor-pointer hover:brightness-95"
                        >
                          <p className="font-bold truncate">
                            {b.startTime} - {room.name}
                          </p>
                          <p className="truncate opacity-80">{b.title}</p>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderDayView = () => {
    const activeDateStr = toDateStr(currentDate);
    const visibleRooms = ROOMS.filter((r) => selectedRoomIds.includes(r.id));
    const hourHeight = 52;

    if (visibleRooms.length === 0) {
      return (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-slate-500 text-sm">
            Pilih minimal satu ruangan pada widget <strong>Filter Ruangan</strong> di sidebar.
          </p>
        </div>
      );
    }

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <div className="min-w-[680px]">
            <div
              className="grid bg-slate-50 border-b border-slate-200"
              style={{ gridTemplateColumns: `64px repeat(${visibleRooms.length}, 1fr)` }}
            >
              <div className="py-3 text-center text-[11px] font-semibold text-slate-400">WIB</div>
              {visibleRooms.map((room) => (
                <div key={room.id} className="px-3 py-2.5 border-l border-slate-200">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: room.color }}
                    />
                    <span className="text-xs font-bold text-slate-800 truncate">{room.name}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {room.floor} · {room.capacity} Orang
                  </p>
                </div>
              ))}
            </div>

            <div
              className="grid relative"
              style={{ gridTemplateColumns: `64px repeat(${visibleRooms.length}, 1fr)` }}
            >
              <div className="border-r border-slate-100">
                {HOURS_GRID.map((h) => (
                  <div
                    key={h}
                    style={{ height: hourHeight }}
                    className="pr-2 text-right text-[11px] font-medium text-slate-400 -mt-2 first:mt-1"
                  >
                    {pad2(h)}:00
                  </div>
                ))}
              </div>

              {visibleRooms.map((room) => {
                const roomDayBookings = filteredBookings.filter(
                  (b) => b.roomId === room.id && bookingCoversDate(b, activeDateStr)
                );
                return (
                  <div
                    key={room.id}
                    className="relative border-l border-slate-100"
                    style={{ height: HOURS_GRID.length * hourHeight }}
                  >
                    {HOURS_GRID.slice(0, -1).map((h) => (
                      <div
                        key={h}
                        onClick={() =>
                          openBookingModal({
                            roomId: room.id,
                            dateStr: activeDateStr,
                            startTime: `${pad2(h)}:00`,
                          })
                        }
                        style={{ height: hourHeight }}
                        className="border-b border-slate-100 hover:bg-blue-50/40 cursor-pointer transition-colors"
                      />
                    ))}

                    {roomDayBookings.map((b) => {
                      const [sh, sm] = (b.startDate < activeDateStr ? '07:00' : b.startTime)
                        .split(':')
                        .map(Number);
                      const [eh, em] = (b.endDate > activeDateStr ? '21:00' : b.endTime)
                        .split(':')
                        .map(Number);
                      const startOffset = (sh - 7 + sm / 60) * hourHeight;
                      const height = Math.max(30, (eh - sh + (em - sm) / 60) * hourHeight - 2);
                      return (
                        <div
                          key={b.id}
                          onClick={(e) => showBookingPopover(e, b, true)}
                          style={{
                            top: startOffset,
                            height,
                            backgroundColor: room.bgSoft,
                            borderLeftColor: room.color,
                            color: room.textColor,
                          }}
                          className="absolute left-1.5 right-1.5 border-l-4 rounded-lg px-2.5 py-1.5 text-xs shadow-xs cursor-pointer hover:brightness-95 overflow-hidden"
                        >
                          <p className="font-bold truncate">{b.title}</p>
                          <p className="text-[11px] opacity-85 truncate">
                            {b.startTime} - {b.endTime} WIB · {b.picName}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderListView = () => {
    const monthBookings = filteredBookings.filter((b) => {
      const d = parseDateStr(b.startDate);
      return (
        d.getFullYear() === currentDate.getFullYear() && d.getMonth() === currentDate.getMonth()
      );
    });

    const grouped = monthBookings.reduce((acc, b) => {
      if (!acc[b.startDate]) acc[b.startDate] = [];
      acc[b.startDate].push(b);
      return acc;
    }, {});

    const dates = Object.keys(grouped).sort();

    if (dates.length === 0) {
      return (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Calendar className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-600">
            Tidak ada jadwal peminjaman pada bulan ini.
          </p>
          <button
            onClick={() => openBookingModal({ dateStr: toDateStr(currentDate) })}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D63DC] hover:underline"
          >
            <Plus className="w-3.5 h-3.5" /> Buat pemesanan baru
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {dates.map((dateStr) => (
          <div
            key={dateStr}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
          >
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-800">
                  {formatDateFullID(dateStr)}
                </span>
                {dateStr === todayStr && (
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-[#1D63DC] text-white rounded-full">
                    Hari Ini
                  </span>
                )}
              </div>
              <span className="text-xs font-medium text-slate-500">
                {grouped[dateStr].length} jadwal
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {grouped[dateStr].map((b) => {
                const room = ROOM_MAP[b.roomId] || ROOMS[0];
                const status = getBookingStatus(b);
                return (
                  <div
                    key={b.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className="w-1.5 self-stretch rounded-full shrink-0"
                        style={{ backgroundColor: room.color }}
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{b.title}</span>
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{ backgroundColor: room.bgSoft, color: room.textColor }}
                          >
                            {room.name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              status === 'Berlangsung'
                                ? 'bg-emerald-100 text-emerald-700'
                                : status === 'Mendatang'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" /> {b.startTime} - {b.endTime} WIB
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <User className="w-3.5 h-3.5" /> {b.picName} ({b.division})
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={`https://wa.me/${sanitizeWhatsApp(b.picPhone)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WA PIC</span>
                      </a>
                      <button
                        onClick={() => openCancelModal(b)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        title="Batalkan pemesanan (memerlukan PIN)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  // ==========================================
  // 9. SUPPORTING PAGES
  // ==========================================
  const renderDashboardPage = () => {
    const totalMonthHours = currentMonthBookings.reduce((sum, b) => sum + calcDurationHours(b), 0);
    const totalCapacityHours = ROOMS.length * 14 * 22;
    const avgOccupancy = Math.min(100, Math.round((totalMonthHours / totalCapacityHours) * 100));

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              Dashboard Peminjaman Ruangan
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Ringkasan jadwal dan okupansi ruang rapat per {formatDateFullID(todayStr)}.
            </p>
          </div>
          <button
            onClick={() => openBookingModal({ dateStr: todayStr })}
            className="inline-flex items-center justify-center gap-2 bg-[#1D63DC] hover:bg-[#1853B8] text-white text-sm font-semibold px-4 py-2.5 rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Pesan Ruangan
          </button>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[
            {
              label: 'Pemesanan Bulan Ini',
              value: currentMonthBookings.length,
              sub: `${MONTHS_ID[today.getMonth()]} ${today.getFullYear()}`,
              icon: Calendar,
              color: 'text-blue-600',
              bg: 'bg-blue-50',
            },
            {
              label: 'Jadwal Hari Ini',
              value: todayBookings.length,
              sub: formatDateLongID(todayStr),
              icon: Clock,
              color: 'text-emerald-600',
              bg: 'bg-emerald-50',
            },
            {
              label: 'Total Jam Terpakai',
              value: `${totalMonthHours.toFixed(1)} jam`,
              sub: 'Akumulasi bulan berjalan',
              icon: BarChart3,
              color: 'text-amber-600',
              bg: 'bg-amber-50',
            },
            {
              label: 'Okupansi Rata-rata',
              value: `${avgOccupancy}%`,
              sub: `Dari kapasitas ${ROOMS.length} ruangan`,
              icon: Sparkles,
              color: 'text-purple-600',
              bg: 'bg-purple-50',
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      {kpi.label}
                    </p>
                    <p className="text-2xl font-bold text-slate-900 mt-1.5">{kpi.value}</p>
                    <p className="text-xs text-slate-400 mt-1">{kpi.sub}</p>
                  </div>
                  <div className={`p-2.5 rounded-xl ${kpi.bg}`}>
                    <Icon className={`w-5 h-5 ${kpi.color}`} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Today's Schedule */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Jadwal Hari Ini</h3>
              <button
                onClick={() => {
                  jumpToday();
                  setCalendarView('day');
                  setActivePage('calendar');
                }}
                className="text-xs font-semibold text-[#1D63DC] hover:underline cursor-pointer"
              >
                Lihat di Kalender
              </button>
            </div>
            {todayBookings.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">
                Belum ada rapat terjadwal hari ini.
              </p>
            ) : (
              <div className="space-y-3">
                {todayBookings.map((b) => {
                  const room = ROOM_MAP[b.roomId] || ROOMS[0];
                  const status = getBookingStatus(b);
                  return (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-100 bg-slate-50/60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-2.5 h-10 rounded-full shrink-0"
                          style={{ backgroundColor: room.color }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">{b.title}</p>
                          <p className="text-xs text-slate-500 truncate">
                            {b.startTime} - {b.endTime} WIB · {room.name} · {b.picName}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                          status === 'Berlangsung'
                            ? 'bg-emerald-100 text-emerald-700'
                            : status === 'Mendatang'
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Room Status */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h3 className="text-base font-bold text-slate-900 mb-4">Status Ruangan Saat Ini</h3>
            <div className="space-y-3">
              {ROOMS.map((room) => {
                const nowTs = new Date().getTime();
                const ongoing = bookings.find(
                  (b) =>
                    b.roomId === room.id &&
                    toTimestamp(b.startDate, b.startTime) <= nowTs &&
                    nowTs < toTimestamp(b.endDate, b.endTime)
                );
                return (
                  <div
                    key={room.id}
                    className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: room.color }}
                        />
                        <p className="text-sm font-bold text-slate-800">{room.name}</p>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {ongoing
                          ? `Sedang dipakai s/d ${ongoing.endTime} WIB`
                          : `${room.floor} · ${room.capacity} Orang`}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                        ongoing
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {ongoing ? 'Terpakai' : 'Tersedia'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderRoomsPage = () => (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Daftar Ruangan</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Pilih ruangan sesuai kapasitas dan fasilitas rapat Anda.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {ROOMS.map((room) => {
          const monthCount = currentMonthBookings.filter((b) => b.roomId === room.id).length;
          const nowTs = new Date().getTime();
          const isBusy = bookings.some(
            (b) =>
              b.roomId === room.id &&
              toTimestamp(b.startDate, b.startTime) <= nowTs &&
              nowTs < toTimestamp(b.endDate, b.endTime)
          );

          return (
            <div
              key={room.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col"
            >
              <div className="h-2" style={{ backgroundColor: room.color }} />
              <div className="p-5 flex-1 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">{room.name}</h3>
                    <p className="text-xs text-slate-500 flex items-center gap-3 mt-1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" /> {room.floor}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> Kapasitas {room.capacity} Orang
                      </span>
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      isBusy ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {isBusy ? 'Sedang Dipakai' : 'Tersedia'}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {room.facilities.map((fac) => (
                    <span
                      key={fac}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs font-medium"
                    >
                      <FacilityIcon name={fac} />
                      {fac}
                    </span>
                  ))}
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    <strong className="text-slate-800">{monthCount}</strong> pemesanan bulan ini
                  </span>
                  <button
                    onClick={() => openBookingModal({ roomId: room.id, dateStr: todayStr })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white transition-colors cursor-pointer"
                    style={{ backgroundColor: room.color }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Pesan Ruangan Ini
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderHistoryPage = () => {
    const q = searchQuery.trim().toLowerCase();
    const list = bookings
      .filter((b) => (historyRoomFilter === 'all' ? true : b.roomId === historyRoomFilter))
      .filter((b) =>
        historyStatusFilter === 'all' ? true : getBookingStatus(b) === historyStatusFilter
      )
      .filter((b) => {
        if (!q) return true;
        const room = ROOM_MAP[b.roomId] || ROOMS[0];
        return (
          b.title.toLowerCase().includes(q) ||
          b.picName.toLowerCase().includes(q) ||
          b.division.toLowerCase().includes(q) ||
          room.name.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => toTimestamp(b.startDate, b.startTime) - toTimestamp(a.startDate, a.startTime));

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Riwayat Peminjaman</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Daftar seluruh pemesanan ruang rapat beserta kontak cepat WhatsApp PIC.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={historyRoomFilter}
              onChange={(e) => setHistoryRoomFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">Semua Ruangan</option>
              {ROOMS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">Semua Status</option>
              <option value="Mendatang">Mendatang</option>
              <option value="Berlangsung">Berlangsung</option>
              <option value="Selesai">Selesai</option>
            </select>
            {!isSupabaseConfigured && (
              <button
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
                title="Kembalikan data contoh awal"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo</span>
              </button>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Tanggal & Waktu</th>
                  <th className="px-4 py-3">Ruangan</th>
                  <th className="px-4 py-3">Keperluan</th>
                  <th className="px-4 py-3">PIC & Unit Kerja</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {list.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      Tidak ada data peminjaman yang cocok.
                    </td>
                  </tr>
                ) : (
                  list.map((b) => {
                    const room = ROOM_MAP[b.roomId] || ROOMS[0];
                    const status = getBookingStatus(b);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-semibold text-slate-800 text-xs">
                            {formatDateLongID(b.startDate)}
                          </p>
                          <p className="text-xs text-slate-500 font-mono">
                            {b.startTime} - {b.endTime} WIB
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
                            style={{ backgroundColor: room.bgSoft, color: room.textColor }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: room.color }}
                            />
                            {room.name}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-800 text-xs">{b.title}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-800 text-xs">{b.picName}</p>
                          <p className="text-[11px] text-slate-500">{b.division}</p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              status === 'Berlangsung'
                                ? 'bg-emerald-100 text-emerald-700'
                                : status === 'Mendatang'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={`https://wa.me/${sanitizeWhatsApp(b.picPhone)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                              title={`Hubungi ${b.picName} via WhatsApp`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WA
                            </a>
                            <button
                              onClick={() => openCancelModal(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 transition-colors cursor-pointer"
                              title="Batalkan pemesanan (memerlukan PIN)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const renderReportsPage = () => {
    const totalHoursAll = bookings.reduce((s, b) => s + calcDurationHours(b), 0);
    const maxRoomHours = Math.max(
      1,
      ...ROOMS.map((r) =>
        bookings.filter((b) => b.roomId === r.id).reduce((s, b) => s + calcDurationHours(b), 0)
      )
    );

    const divisionStats = DIVISIONS.map((div) => {
      const divBookings = bookings.filter((b) => b.division === div);
      return {
        division: div,
        count: divBookings.length,
        hours: divBookings.reduce((s, b) => s + calcDurationHours(b), 0),
      };
    }).sort((a, b) => b.hours - a.hours);

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Laporan & Statistik</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Analisis tingkat okupansi ruangan dan penggunaan per unit kerja.
            </p>
          </div>
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center justify-center gap-2 bg-[#1D63DC] hover:bg-[#1853B8] text-white text-sm font-semibold px-4 py-2.5 rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor CSV / Excel</span>
          </button>
        </div>

        {/* Summary KPI */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 uppercase">Total Pemesanan</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{bookings.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 uppercase">Total Durasi</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">
              {totalHoursAll.toFixed(1)} Jam
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 uppercase">Rata-rata Durasi / Rapat</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">
              {bookings.length ? (totalHoursAll / bookings.length).toFixed(1) : 0} Jam
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Room Occupancy Bar Chart */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h3 className="text-base font-bold text-slate-900 mb-4">
              Okupansi Penggunaan per Ruangan
            </h3>
            <div className="space-y-4">
              {ROOMS.map((room) => {
                const rBookings = bookings.filter((b) => b.roomId === room.id);
                const rHours = rBookings.reduce((s, b) => s + calcDurationHours(b), 0);
                const widthPct = Math.round((rHours / maxRoomHours) * 100);
                const occPct = Math.min(100, Math.round((rHours / (14 * 22)) * 100));
                return (
                  <div key={room.id}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-bold text-slate-800">{room.name}</span>
                      <span className="text-slate-500">
                        {rBookings.length} jadwal · {rHours.toFixed(1)} jam ({occPct}%)
                      </span>
                    </div>
                    <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${widthPct}%`, backgroundColor: room.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Division Usage */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h3 className="text-base font-bold text-slate-900 mb-4">
              Penggunaan Berdasarkan Unit Kerja
            </h3>
            <div className="divide-y divide-slate-100">
              {divisionStats.map((item) => (
                <div key={item.division} className="py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-slate-100 text-slate-500">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">{item.division}</p>
                      <p className="text-xs text-slate-400">{item.count} pemesanan</p>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-slate-900">
                    {item.hours.toFixed(1)} jam
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ==========================================
  // 10. MAIN RENDER
  // ==========================================
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex font-sans">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen overflow-y-auto">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Overlay Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative w-[270px] max-w-[85vw] h-full overflow-y-auto shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-sm sm:text-base font-bold text-slate-800 truncate">
              {pageTitleMap[activePage]}
            </h2>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Search Input */}
            <div className="relative hidden sm:block">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pencarian jadwal, PIC, ruangan..."
                className="w-56 md:w-64 pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#1D63DC] transition-all"
              />
            </div>

            {/* Notification Bell */}
            <div ref={notifRef} className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Notifikasi jadwal mendatang"
              >
                <Bell className="w-5 h-5" />
                {upcomingBookings.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white" />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Jadwal Mendatang
                    </h4>
                    <span className="text-[11px] font-semibold text-[#1D63DC]">
                      {upcomingBookings.length} rapat
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {upcomingBookings.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">
                        Tidak ada jadwal rapat mendatang.
                      </p>
                    ) : (
                      upcomingBookings.map((b) => {
                        const room = ROOM_MAP[b.roomId] || ROOMS[0];
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setCurrentDate(parseDateStr(b.startDate));
                              setCalendarView('day');
                              setActivePage('calendar');
                              setNotifOpen(false);
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer flex items-start gap-2.5"
                          >
                            <span
                              className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                              style={{ backgroundColor: room.color }}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 truncate">{b.title}</p>
                              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {formatDateLongID(b.startDate)} · {b.startTime}–{b.endTime} WIB
                              </p>
                              <p className="text-[11px] text-slate-400 truncate">
                                {room.name} · {b.picName}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Database & Public Access Status Pill */}
            {isSupabaseConfigured ? (
              <div
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                  dbStatus === 'connected'
                    ? 'bg-emerald-50 border-emerald-200/80 text-emerald-700'
                    : dbStatus === 'error'
                    ? 'bg-red-50 border-red-200/80 text-red-700'
                    : 'bg-blue-50 border-blue-200/80 text-blue-700'
                }`}
                title={
                  syncMode === 'polling'
                    ? 'Akses Publik · Sinkronisasi HTTPS Supabase (auto-refresh 30 detik)'
                    : 'Akses Publik · Terhubung real-time ke Supabase'
                }
              >
                {dbStatus === 'connecting' ? (
                  <Loader2 className="w-3.5 h-3.5" />
                ) : dbStatus === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5" />
                ) : (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                )}
                <span>
                  {dbStatus === 'connected'
                    ? syncMode === 'polling'
                      ? 'Terhubung · Supabase'
                      : 'Live · Supabase'
                    : dbStatus === 'error'
                    ? 'Offline'
                    : 'Menghubungkan...'}
                </span>
              </div>
            ) : (
              <div
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-semibold"
                title="Isi SUPABASE_URL & SUPABASE_PUBLISHABLE_KEY di bagian atas App.jsx untuk mode real-time"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Mode Demo (Lokal)</span>
              </div>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {isSupabaseConfigured && dbStatus === 'error' && (
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <div>
                  <p className="font-bold">Gagal terhubung ke Supabase</p>
                  <p className="text-red-700 mt-0.5">{dbError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 font-semibold hover:bg-red-100/60 transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Coba Lagi</span>
              </button>
            </div>
          )}

          {isSupabaseConfigured && dbStatus === 'connecting' && bookings.length === 0 && (
            <div className="mb-4 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200/80 text-xs font-medium text-blue-700">
              <Loader2 className="w-4 h-4 shrink-0" />
              <span>Memuat jadwal ruang rapat terbaru dari Supabase...</span>
            </div>
          )}

          {activePage === 'dashboard' && renderDashboardPage()}
          {activePage === 'rooms' && renderRoomsPage()}
          {activePage === 'history' && renderHistoryPage()}
          {activePage === 'reports' && renderReportsPage()}

          {activePage === 'calendar' && (
            <div className="space-y-4">
              {/* Calendar Header & Toolbar */}
              <div className="flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                    Kalender Peminjaman Ruangan
                  </h1>
                  {/* Mobile Search */}
                  <div className="relative sm:hidden">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Pencarian jadwal..."
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Left Toolbar Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative lg:hidden">
                      <button
                        onClick={() => setMobileFilterOpen((o) => !o)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                      >
                        <Filter className="w-3.5 h-3.5" /> Filter
                      </button>
                      {mobileFilterOpen && (
                        <div className="absolute left-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-30 space-y-2">
                          {ROOMS.map((room) => (
                            <label key={room.id} className="flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                checked={selectedRoomIds.includes(room.id)}
                                onChange={() => toggleRoomFilter(room.id)}
                              />
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: room.color }}
                              />
                              {room.fullName}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Full Month & Year Picker Dropdown */}
                    <div ref={monthYearRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          if (!monthYearOpen) {
                            setPickerYear(currentDate.getFullYear());
                          }
                          setMonthYearOpen((o) => !o);
                        }}
                        aria-expanded={monthYearOpen}
                        aria-haspopup="dialog"
                        aria-label="Pilih bulan dan tahun"
                        className={`inline-flex items-center justify-between gap-2.5 min-w-[162px] px-3 py-1.5 text-sm font-bold bg-white border rounded-lg text-slate-800 transition-all cursor-pointer focus:outline-none focus:ring-2 ${
                          monthYearOpen
                            ? 'border-[#1D63DC] ring-2 ring-blue-100'
                            : 'border-slate-200 hover:border-slate-300 focus:ring-blue-100'
                        }`}
                      >
                        <span>
                          {MONTHS_ID[currentDate.getMonth()]} {currentDate.getFullYear()}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-500 transition-transform ${
                            monthYearOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {monthYearOpen && (
                        <div
                          role="dialog"
                          aria-label="Pemilih bulan dan tahun"
                          className="absolute left-0 mt-1.5 w-60 sm:w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-40"
                        >
                          {/* Year Selector Header */}
                          <div className="flex items-center justify-between gap-1.5 pb-2.5 mb-2.5 border-b border-slate-100">
                            <button
                              type="button"
                              onClick={() => setPickerYear((y) => Math.max(100, y - 1))}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                              aria-label="Tahun sebelumnya"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>

                            <select
                              value={pickerYear}
                              onChange={(e) => setPickerYear(Number(e.target.value))}
                              aria-label="Pilih tahun"
                              className="flex-1 text-center px-2 py-1 text-sm font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#1D63DC] cursor-pointer"
                            >
                              {yearOptions.map((year) => (
                                <option key={year} value={year}>
                                  {year}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => setPickerYear((y) => Math.min(9999, y + 1))}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                              aria-label="Tahun berikutnya"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>

                          {/* 12-Month Grid */}
                          <div className="grid grid-cols-3 gap-1.5">
                            {MONTHS_SHORT_ID.map((monthShort, monthIdx) => {
                              const isSelected =
                                pickerYear === currentDate.getFullYear() &&
                                monthIdx === currentDate.getMonth();
                              const isRealCurrentMonth =
                                pickerYear === today.getFullYear() &&
                                monthIdx === today.getMonth();

                              return (
                                <button
                                  key={monthShort}
                                  type="button"
                                  onClick={() => handleSelectMonthYear(pickerYear, monthIdx)}
                                  title={`${MONTHS_ID[monthIdx]} ${pickerYear}`}
                                  className={`py-2 px-1 rounded-lg text-xs transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#1D63DC] text-white font-bold shadow-xs'
                                      : isRealCurrentMonth
                                      ? 'bg-blue-50 text-[#1D63DC] border border-blue-200 font-semibold hover:bg-blue-100'
                                      : 'text-slate-700 font-medium hover:bg-slate-100'
                                  }`}
                                >
                                  {monthShort}
                                </button>
                              );
                            })}
                          </div>

                          {/* Quick Action Footer */}
                          <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => {
                                jumpToday();
                                setMonthYearOpen(false);
                              }}
                              className="text-xs font-semibold text-[#1D63DC] hover:underline cursor-pointer"
                            >
                              Bulan Ini
                            </button>
                            <button
                              type="button"
                              onClick={() => setMonthYearOpen(false)}
                              className="text-xs font-medium text-slate-500 hover:text-slate-700 cursor-pointer"
                            >
                              Tutup
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg overflow-hidden">
                      <button
                        onClick={() => navigatePeriod(-1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                        aria-label="Sebelumnya"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => navigatePeriod(1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100 border-l border-slate-200 transition-colors cursor-pointer"
                        aria-label="Berikutnya"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      onClick={jumpToday}
                      className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Hari Ini
                    </button>
                  </div>

                  {/* Right Segmented View Switcher */}
                  <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-xs">
                    {[
                      { id: 'month', label: 'Bulan' },
                      { id: 'week', label: 'Minggu' },
                      { id: 'day', label: 'Hari' },
                      { id: 'list', label: 'Daftar', icon: List },
                    ].map((tab) => {
                      const active = calendarView === tab.id;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => setCalendarView(tab.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                            active
                              ? 'bg-[#1D63DC] text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Active Calendar View */}
              {calendarView === 'month' && renderMonthView()}
              {calendarView === 'week' && renderWeekView()}
              {calendarView === 'day' && renderDayView()}
              {calendarView === 'list' && renderListView()}
            </div>
          )}
        </main>
      </div>

      {/* ==========================================
          11. BOOKING HOVER / CLICK POPOVER
          ========================================== */}
      {activePopover && (() => {
        const b = activePopover.booking;
        const room = ROOM_MAP[b.roomId] || ROOMS[0];
        return (
          <div
            ref={popoverRef}
            style={{ top: activePopover.y, left: activePopover.x, width: 285 }}
            className="fixed z-50 bg-white border border-slate-200 rounded-xl shadow-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: room.color }}
                />
                <h4 className="text-sm font-bold text-slate-900">{room.name}</h4>
              </div>
              {activePopover.locked && (
                <button
                  onClick={() => setActivePopover(null)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <p className="text-xs font-semibold text-slate-800 mt-2">{b.title}</p>

            <div className="mt-2 space-y-1 text-xs text-slate-600">
              <p className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {b.startTime} - {b.endTime} WIB
                </span>
              </p>
              <p className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  PJ: {b.picName} · {b.division}
                </span>
              </p>
              <p className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                <span>Kapasitas: {room.capacity} Orang</span>
              </p>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2">
              <a
                href={`https://wa.me/${sanitizeWhatsApp(b.picPhone)}`}
                target="_blank"
                rel="noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Hubungi WA
              </a>
              <button
                onClick={() => openCancelModal(b)}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-red-50 text-red-600 hover:bg-red-100 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Batalkan
              </button>
            </div>
          </div>
        );
      })()}

      {/* ==========================================
          12. CORE MODAL: FORMULIR PEMESANAN RUANGAN
          ========================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => {
              if (!isSubmitting) setIsModalOpen(false);
            }}
          />
          <div className="relative z-10 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="sticky top-0 z-40 bg-white px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Formulir Pemesanan Ruangan</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Isi data peminjaman dengan slot waktu interval 30 menit.
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitBooking} className="p-6 space-y-5">
              {/* Row 1: Nama PIC & No. WA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Nama PIC <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={formData.picName}
                      onChange={(e) => {
                        setFormData((p) => ({ ...p, picName: e.target.value }));
                        setFormErrors((err) => ({ ...err, picName: undefined }));
                      }}
                      placeholder="Masukkan nama lengkap PIC"
                      className={`w-full pl-9 pr-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                        formErrors.picName
                          ? 'border-red-400 focus:ring-red-200'
                          : 'border-slate-300 focus:ring-blue-100 focus:border-[#1D63DC]'
                      }`}
                    />
                  </div>
                  {formErrors.picName && (
                    <p className="text-xs text-red-600 mt-1">{formErrors.picName}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    No. WA PIC <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <MessageCircle className="w-4 h-4 text-emerald-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={formData.picPhone}
                      onChange={(e) => {
                        setFormData((p) => ({ ...p, picPhone: e.target.value }));
                        setFormErrors((err) => ({ ...err, picPhone: undefined }));
                      }}
                      placeholder="Contoh: 0812-3456-7890"
                      className={`w-full pl-9 pr-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                        formErrors.picPhone
                          ? 'border-red-400 focus:ring-red-200'
                          : 'border-slate-300 focus:ring-blue-100 focus:border-[#1D63DC]'
                      }`}
                    />
                  </div>
                  {formErrors.picPhone && (
                    <p className="text-xs text-red-600 mt-1">{formErrors.picPhone}</p>
                  )}
                </div>
              </div>

              {/* Row 2: Unit Kerja & Ruangan */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Unit Kerja <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formData.division}
                    onChange={(e) => {
                      setFormData((p) => ({ ...p, division: e.target.value }));
                      setFormErrors((err) => ({ ...err, division: undefined }));
                    }}
                    className={`w-full px-3 py-2.5 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                      !formData.division ? 'text-slate-400' : 'text-slate-800'
                    } ${
                      formErrors.division
                        ? 'border-red-400 focus:ring-red-200'
                        : 'border-slate-300 focus:ring-blue-100 focus:border-[#1D63DC]'
                    }`}
                  >
                    <option value="">-- Pilih Unit Kerja --</option>
                    {DIVISIONS.map((div) => (
                      <option key={div} value={div} className="text-slate-800">
                        {div}
                      </option>
                    ))}
                  </select>
                  {formErrors.division && (
                    <p className="text-xs text-red-600 mt-1">{formErrors.division}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Ruangan yang Dipinjam <span className="text-red-500">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <span
                      className="w-3 h-3 rounded-full absolute left-3 pointer-events-none"
                      style={{
                        backgroundColor: ROOM_MAP[formData.roomId]?.color || '#CBD5E1',
                      }}
                    />
                    <select
                      value={formData.roomId}
                      onChange={(e) => handleRoomChange(e.target.value)}
                      className={`w-full pl-8 pr-3 py-2.5 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                        !formData.roomId ? 'text-slate-400' : 'text-slate-800'
                      } ${
                        formErrors.roomId
                          ? 'border-red-400 focus:ring-red-200'
                          : 'border-slate-300 focus:ring-blue-100 focus:border-[#1D63DC]'
                      }`}
                    >
                      <option value="">-- Pilih Ruangan --</option>
                      {ROOMS.map((r) => (
                        <option key={r.id} value={r.id} className="text-slate-800">
                          {r.fullName} · {r.capacity} Orang
                        </option>
                      ))}
                    </select>
                  </div>
                  {formErrors.roomId && (
                    <p className="text-xs text-red-600 mt-1">{formErrors.roomId}</p>
                  )}
                </div>
              </div>

              {/* Row 3: Keperluan Rapat */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Keperluan Rapat <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <FileText className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) => {
                      setFormData((p) => ({ ...p, title: e.target.value }));
                      setFormErrors((err) => ({ ...err, title: undefined }));
                    }}
                    placeholder="Contoh: Rapat Koordinasi Mingguan"
                    className={`w-full pl-9 pr-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                      formErrors.title
                        ? 'border-red-400 focus:ring-red-200'
                        : 'border-slate-300 focus:ring-blue-100 focus:border-[#1D63DC]'
                    }`}
                  />
                </div>
                {formErrors.title && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.title}</p>
                )}
              </div>

              {/* Row 4: Waktu Mulai Peminjaman */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-4">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2.5">
                    Waktu Mulai Peminjaman
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Tanggal
                      </label>
                      <DatePickerField
                        label="Tanggal Mulai Peminjaman"
                        value={formData.startDate}
                        onChange={handleStartDateChange}
                      />
                      <p className="text-[11px] text-slate-400 mt-1">
                        {formatDateLongID(formData.startDate)}
                      </p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Waktu
                      </label>
                      <TimeSlotPicker
                        label="Waktu Mulai"
                        value={formData.startTime}
                        onChange={handleStartTimeChange}
                        slots={START_TIME_SLOTS}
                        placeholder="Pilih jam mulai"
                        hasError={Boolean(formErrors.time && !formData.startTime)}
                        getSlotStatus={(slot) =>
                          getStartSlotStatus(formData.startDate, slot, formData.roomId, bookings)
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Waktu Akhir Peminjaman */}
                <div className="pt-3 border-t border-slate-200/80">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2.5">
                    Waktu Akhir Peminjaman
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Tanggal
                      </label>
                      <DatePickerField
                        label="Tanggal Akhir Peminjaman"
                        value={formData.endDate}
                        minDate={formData.startDate}
                        onChange={handleEndDateChange}
                      />
                      <p className="text-[11px] text-slate-400 mt-1">
                        {formatDateLongID(formData.endDate)}
                      </p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Waktu
                      </label>
                      <TimeSlotPicker
                        label="Waktu Akhir"
                        value={formData.endTime}
                        onChange={(val) => {
                          setFormData((p) => ({ ...p, endTime: val }));
                          setFormErrors((err) => ({ ...err, time: undefined }));
                        }}
                        slots={TIME_SLOTS}
                        placeholder="Pilih jam selesai"
                        hasError={Boolean(formErrors.time && !formData.endTime)}
                        getSlotStatus={(slot) =>
                          getEndSlotStatus(
                            formData.endDate,
                            slot,
                            formData.startDate,
                            formData.startTime,
                            formData.roomId,
                            bookings
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                {formErrors.time && (
                  <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formErrors.time}</span>
                  </div>
                )}

                <p className="text-[11px] text-slate-500 italic">
                  *Waktu yang sudah terisi (warna abu-abu &amp; bertanda gembok) tidak dapat
                  dipilih.
                </p>
              </div>

              {/* Row 5: PIN Pembatalan (Per-Booking Cancel PIN — Option 2) */}
              <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <KeyRound className="w-3.5 h-3.5 text-[#1D63DC]" />
                    <span>
                      PIN Pembatalan (4–6 angka) <span className="text-red-500">*</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateCancelPin();
                      setFormData((p) => ({ ...p, cancelPin: generated }));
                      setFormErrors((err) => ({ ...err, cancelPin: undefined }));
                      setShowFormPin(true);
                    }}
                    className="text-[11px] font-semibold text-[#1D63DC] hover:underline cursor-pointer"
                  >
                    Acak PIN
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showFormPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    value={formData.cancelPin}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                      setFormData((p) => ({ ...p, cancelPin: digits }));
                      setFormErrors((err) => ({ ...err, cancelPin: undefined }));
                    }}
                    placeholder="Contoh: 4829"
                    className={`w-full pl-9 pr-10 py-2.5 text-sm font-mono tracking-widest bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                      formErrors.cancelPin
                        ? 'border-red-400 focus:ring-red-200'
                        : 'border-slate-300 focus:ring-blue-100 focus:border-[#1D63DC]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormPin((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label={showFormPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                  >
                    {showFormPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {formErrors.cancelPin ? (
                  <p className="text-xs text-red-600">{formErrors.cancelPin}</p>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Simpan PIN ini! Diperlukan apabila Anda ingin membatalkan pemesanan ini nanti.
                  </p>
                )}
              </div>

              {formErrors.submit && (
                <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formErrors.submit}</span>
                </div>
              )}

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D63DC] hover:bg-[#1853B8] rounded-xl shadow-sm shadow-blue-200 transition-colors cursor-pointer disabled:opacity-70"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4" />
                  ) : (
                    <Calendar className="w-4 h-4" />
                  )}
                  <span>{isSubmitting ? 'Menyimpan...' : 'Pesan Ruangan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==========================================
          13. CONFIRM CANCEL MODAL (PIN-PROTECTED, NO alert/confirm)
          ========================================== */}
      {confirmCancelBooking && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => {
              if (!isCanceling) setConfirmCancelBooking(null);
            }}
          />
          <form
            onSubmit={handleConfirmDelete}
            className="relative z-10 w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 p-6"
          >
            <div className="w-11 h-11 rounded-full bg-red-50 flex items-center justify-center mb-3">
              <Trash2 className="w-5 h-5 text-red-600" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Batalkan Pemesanan?</h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Masukkan PIN pembatalan untuk jadwal{' '}
              <strong>&ldquo;{confirmCancelBooking.title}&rdquo;</strong> pada{' '}
              {formatDateLongID(confirmCancelBooking.startDate)} ({confirmCancelBooking.startTime}–
              {confirmCancelBooking.endTime} WIB).
            </p>

            <div className="mt-4">
              <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                PIN Pembatalan (4–6 angka)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={cancelPinVisible ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={cancelPinInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setCancelPinInput(digits);
                    setCancelError('');
                  }}
                  placeholder="Masukkan PIN"
                  className={`w-full pl-9 pr-10 py-2 text-sm font-mono tracking-widest border rounded-lg focus:outline-none focus:ring-2 ${
                    cancelError
                      ? 'border-red-400 focus:ring-red-200'
                      : 'border-slate-300 focus:ring-red-100 focus:border-red-400'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setCancelPinVisible((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label={cancelPinVisible ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                >
                  {cancelPinVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {cancelError && <p className="text-xs text-red-600 mt-1.5">{cancelError}</p>}
              {!isSupabaseConfigured && (
                <p className="text-[11px] text-slate-400 italic mt-1.5">
                  *Data demo awal menggunakan PIN default: <span className="font-mono">1234</span>.
                </p>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isCanceling}
                onClick={() => setConfirmCancelBooking(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={isCanceling}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer disabled:opacity-70"
              >
                {isCanceling && <Loader2 className="w-3.5 h-3.5" />}
                <span>{isCanceling ? 'Memverifikasi...' : 'Ya, Batalkan'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==========================================
          13B. BOOKING RECEIPT MODAL (CANCEL PIN REMINDER)
          ========================================== */}
      {bookingReceipt && (() => {
        const rb = bookingReceipt.booking;
        const rRoom = ROOM_MAP[rb.roomId] || ROOMS[0];
        return (
          <div className="fixed inset-0 z-[65] flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
              onClick={() => setBookingReceipt(null)}
            />
            <div className="relative z-10 w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Pemesanan Berhasil!</h3>
              <p className="text-xs text-slate-500 mt-1">
                {rRoom.name} · {formatDateLongID(rb.startDate)}
                <br />
                {rb.startTime} - {rb.endTime} WIB ({rb.picName})
              </p>

              <div className="mt-4 p-4 rounded-xl bg-blue-50 border border-blue-200/80">
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  PIN Pembatalan Anda
                </p>
                <p className="text-2xl font-mono font-bold tracking-[0.25em] text-slate-900 mt-1">
                  {bookingReceipt.cancelPin}
                </p>
                <button
                  type="button"
                  onClick={handleCopyReceiptPin}
                  className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-white border border-blue-200 text-[#1D63DC] hover:bg-blue-100/60 transition-colors cursor-pointer"
                >
                  {copiedReceiptPin ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Disalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin PIN</span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
                Catat atau simpan PIN ini. Sistem menyimpan PIN secara terenkripsi dan tidak akan
                menampilkannya kembali.
              </p>

              <button
                type="button"
                onClick={() => setBookingReceipt(null)}
                className="mt-4 w-full py-2.5 text-sm font-semibold text-white bg-[#1D63DC] hover:bg-[#1853B8] rounded-xl transition-colors cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        );
      })()}

      {/* ==========================================
          14. TOAST NOTIFICATIONS
          ========================================== */}
      <div className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium bg-white ${
              t.type === 'success'
                ? 'border-emerald-200 text-slate-800'
                : 'border-blue-200 text-slate-800'
            }`}
          >
            <CheckCircle2
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                t.type === 'success' ? 'text-emerald-500' : 'text-blue-500'
              }`}
            />
            <span className="leading-snug">{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <PinjamRuangApp />
    </AppErrorBoundary>
  );
}
