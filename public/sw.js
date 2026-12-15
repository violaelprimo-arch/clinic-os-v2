// Clinic OS / Yalla Clinic - Service Worker: push notifications + offline mode

// Design freshness rule (see PR 47): while online, pages and clinic data always
// come from the network, so a deploy is visible at once. The caches below are
// only read when the network cannot be reached, so a reception or doctor
// screen keeps opening with its last data when the internet drops.
//  - /_next/static/* are content-hashed and never change: cache-first.
//  - Staff pages (/clinic/<slug>/admin|lab...) and selected clinic GET APIs:
//    network-first, cached copy only as an offline fallback.
// Bumping a version name drops that cache; anything not listed is deleted.
const STATIC_CACHE = 'yalla-static-v1';
const PAGES_CACHE = 'yalla-offline-pages-v1';
const DATA_CACHE = 'yalla-offline-data-v1';
const KEEP_CACHES = [STATIC_CACHE, PAGES_CACHE, DATA_CACHE];
const MAX_STATIC_ENTRIES = 400;
const MAX_DATA_ENTRIES = 250;
const NAV_TIMEOUT_MS = 8000;
const DATA_TIMEOUT_MS = 7000;

// Staff screens that should open offline.
const STAFF_PAGE = /^\/clinic\/[^/]+\/(admin|lab)(\/|$)/;
// Clinic reads that the staff screens need to show their last data offline.
// Credentials, WhatsApp, private settings and auth endpoints are never cached.
const CACHEABLE_API = /^\/api\/clinic\/[^/]+\/(appointments\/day|branches|staff-profile|settings|queue|patients(\/|$)|prescriptions(\/|$)|lab(\/|$)|inventory|expenses|finance|invoices)/;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => !KEEP_CACHES.includes(key)).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'CLEAR_OFFLINE_DATA') {
    event.waitUntil(Promise.all([caches.delete(DATA_CACHE), caches.delete(PAGES_CACHE)]));
  }
});

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  if (keys.length <= max) return;
  await Promise.all(keys.slice(0, keys.length - max).map((key) => cache.delete(key)));
}

function isCacheableResponse(response) {
  return response && response.ok && response.status === 200 && !response.redirected && response.type === 'basic';
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheableResponse(response)) {
    cache.put(request, response.clone()).then(() => trimCache(STATIC_CACHE, MAX_STATIC_ENTRIES)).catch(() => {});
  }
  return response;
}

function markOffline(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Yalla-Offline-Cache', '1');
  return response.blob().then((body) => new Response(body, { status: response.status, statusText: response.statusText, headers }));
}

/**
 * Network first. If the network fails, or is slower than `timeoutMs` while a
 * cached copy exists, answer from the cache (the network answer still
 * refreshes the cache when it arrives).
 */
async function networkFirst(event, cacheName, timeoutMs, maxEntries, fallback) {
  const request = event.request;
  const cache = await caches.open(cacheName);
  const network = fetch(request).then((response) => {
    if (isCacheableResponse(response)) {
      const copy = response.clone();
      event.waitUntil(cache.put(request, copy).then(() => trimCache(cacheName, maxEntries)).catch(() => {}));
    }
    return response;
  });

  const fromCache = async () => {
    const hit = (await cache.match(request)) || (request.mode === 'navigate' ? await cache.match(request, { ignoreSearch: true }) : undefined);
    return hit ? markOffline(hit) : undefined;
  };

  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
  try {
    const first = await Promise.race([network, timeout]);
    if (first !== 'timeout') return first;
    const cached = await fromCache();
    if (cached) {
      network.catch(() => {});
      return cached;
    }
    return await network;
  } catch (error) {
    const cached = await fromCache();
    if (cached) return cached;
    if (fallback) return fallback();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function offlinePage() {
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yalla Clinic · Offline</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F4FAFF;color:#061A38;font-family:Cairo,system-ui,sans-serif;text-align:center;padding:24px}
.card{max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:24px;padding:32px;box-shadow:0 10px 30px rgba(6,26,56,.08)}
h1{font-size:20px;margin:0 0 8px}p{color:#7387A3;font-size:14px;line-height:1.7;margin:0 0 6px}
button{margin-top:16px;background:#087CF4;color:#fff;border:0;border-radius:12px;padding:12px 22px;font:inherit;font-weight:700;cursor:pointer}</style></head>
<body><div class="card"><h1>مفيش اتصال بالإنترنت</h1><p>الصفحة دي لسه ما اتفتحتش على الجهاز ده قبل كده، فمش متاحة أوفلاين. ارجع للصفحة اللي كنت فاتحها، وأول ما النت يرجع كل حاجة هتشتغل عادي.</p>
<p dir="ltr" lang="en">No internet connection. This page has not been opened on this device before, so it is not available offline.</p>
<button onclick="location.reload()">حاول تاني · Retry</button></div></body></html>`;
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  // Leave React Server Component / prefetch requests to Next.js.
  if (request.headers.get('RSC') || url.searchParams.has('_rsc')) return;

  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/fonts/')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === 'navigate' && STAFF_PAGE.test(url.pathname)) {
    event.respondWith(networkFirst(event, PAGES_CACHE, NAV_TIMEOUT_MS, 60, offlinePage));
    return;
  }
  if (CACHEABLE_API.test(url.pathname)) {
    event.respondWith(networkFirst(event, DATA_CACHE, DATA_TIMEOUT_MS, MAX_DATA_ENTRIES));
  }
});

// Handle incoming background Push notifications
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {
    title: 'تنبيه من Yalla Clinic',
    body: 'لديك إشعار جديد بخصوص حجزك في العيادة.',
    icon: '/brand/yalla-clinic/app-icon.png',
    badge: '/favicon-32x32.png',
    url: '/',
    tag: `clinic-alert-${Date.now()}`,
    type: 'general',
  };

  try {
    const parsed = event.data.json();
    payload = { ...payload, ...parsed };
  } catch (e) {
    try {
      payload.body = event.data.text() || payload.body;
    } catch {}
  }

  // Validate target URL: ensure safe relative or same-origin path
  let safeUrl = '/';
  if (payload.url && typeof payload.url === 'string') {
    if (payload.url.startsWith('/') && !payload.url.startsWith('//')) {
      safeUrl = payload.url;
    } else {
      try {
        const parsedUrl = new URL(payload.url, self.location.origin);
        if (parsedUrl.origin === self.location.origin) {
          safeUrl = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
        }
      } catch {}
    }
  }

  const isTurnReady = payload.type === 'turn_ready';

  const notificationPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windowClients) => {
      // Broadcast to open tabs so in-app state updates immediately
      windowClients.forEach((client) => {
        try {
          client.postMessage({
            type: 'PUSH_NOTIFICATION_RECEIVED',
            payload: { ...payload, url: safeUrl },
          });
        } catch (_) {}
      });

      const options = {
        body: payload.body,
        icon: payload.icon || '/brand/yalla-clinic/app-icon.png',
        badge: payload.badge || '/favicon-32x32.png',
        dir: 'rtl',
        lang: 'ar',
        tag: payload.tag || `yalla-${payload.appointmentId || 'general'}-${payload.type || Date.now()}`,
        renotify: true,
        vibrate: isTurnReady ? [350, 150, 350, 150, 350] : [200, 100, 200],
        requireInteraction: isTurnReady,
        data: {
          url: safeUrl,
          type: payload.type,
          appointmentId: payload.appointmentId,
          receivedAt: Date.now(),
        },
        actions: [
          {
            action: 'open',
            title: isTurnReady ? 'الدخول للعيادة الآن' : 'عرض التفاصيل',
          },
        ],
      };

      // Always show OS system notification so it appears in mobile tray & lockscreen
      return self.registration.showNotification(payload.title, options);
    });

  event.waitUntil(notificationPromise);
});

// Handle click on notification
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const targetUrl = data.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // If a tab is already open on this URL or tracking page, focus and navigate it
      for (const client of windowClients) {
        if (client.url.includes(targetUrl) && 'focus' in client) {
          return client.focus();
        }
      }

      // If any clinic tab is open, reuse it and navigate to targetUrl
      for (const client of windowClients) {
        if ('focus' in client && 'navigate' in client) {
          client.focus();
          return client.navigate(targetUrl);
        }
      }

      // Otherwise open a new window
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
