const CACHE_NAME = 'delhi-delicious-cache-v3';
const ASSETS_TO_CACHE = [
  '/icon-192.png',
  '/icon-512.png',
  '/favicon.ico',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(ASSETS_TO_CACHE.map(asset=>cache.add(asset)));
    }).then(() => {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache.startsWith('delhi-delicious-cache-') && cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    }).then(() => {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Bypass service worker for navigation/document requests to allow next-intl redirects to work natively
  if (request.mode === 'navigate' || request.destination === 'document') {
    return;
  }

  // Bypass service worker for Next.js router updates, RSC payloads, and prefetch requests
  if (
    request.headers.get('RSC') || 
    request.headers.get('Next-Router-State-Tree') || 
    request.headers.get('Next-Router-Prefetch') ||
    url.searchParams.has('_rsc')
  ) {
    return;
  }

  // Bypass service worker completely for admin panel, API endpoints, and Supabase — never cache or proxy authenticated/mutation requests
  if (url.pathname.startsWith('/admin') || url.pathname.startsWith('/api') || url.pathname.includes('supabase')) {
    return;
  }

  // Stale-while-revalidate for static files (css, js, images, fonts)
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse && url.pathname.startsWith('/_next/static/') &&
          /[a-f0-9]{12,}/i.test(url.pathname) &&
          cachedResponse.headers.get('cache-control')?.includes('immutable')) {
        return cachedResponse;
      }
      const fetchPromise = fetch(request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseCopy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseCopy);
          });
        }
        return networkResponse;
      });

      // If we have a cached copy, return it and let the network update run in the background
      if (cachedResponse) {
        fetchPromise.catch(() => {
          // Suppress background fetch errors to prevent console noise
        });
        return cachedResponse;
      }

      // If there is no cache copy, return the network fetch directly (propagating failure if offline)
      return fetchPromise;
    })
  );
});

// Only a complete, authenticated snapshot can retire a browser alert.
self.addEventListener('message', event => {
  const d=event.data
  if(!d || !Array.isArray(d.keys))return
  if(d.type==='snooze'){
    event.waitUntil(caches.open(CACHE_NAME).then(c=>c.put('/_local-mute',new Response(JSON.stringify({keys:d.keys,until:Date.now()+30000})))))
  }else if(d.type==='verified-alerts' && Array.isArray(d.kinds)){
    event.waitUntil(self.registration.getNotifications().then(list=>{
      for(const n of list){
        const key=n.data?.alertKey
        if(key && d.kinds.includes(key.split(':')[0]) && !d.keys.includes(key) && n.timestamp<d.requestStarted)n.close()
      }
    }))
  }
})

// PWA WEB PUSH EVENTS (Phase 13C)
self.addEventListener('push', (event) => {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const { title, body, data } = payload;

    const options = {
      body: body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data?.tag,
      renotify: Boolean(data?.tag),
      requireInteraction: true,
      vibrate: data?.vibrate===false?[]:[500, 200, 500, 200, 500],
      data: data || {},
      actions: [
        { action: 'open', title: 'Open Panel' }
      ]
    };

    event.waitUntil((async()=>{
      let mute
      try{mute=await (await caches.match('/_local-mute'))?.json()}catch{}
      if(mute?.until>Date.now() && mute.keys.includes(data?.alertKey)){
        options.silent=true
        options.renotify=false
        delete options.vibrate
      }
      await self.registration.showNotification(title || 'Delhi Delicious Alert', options)
      if(data?.logId) await fetch('/api/notifications/lifecycle',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({event:'displayed',logId:data.logId})
      }).catch(()=>{})
    })())
  } catch (err) {
    console.error('Failed to process push payload:', err);
    event.waitUntil(
      self.registration.showNotification('Delhi Delicious', {
        body: event.data.text(),
        icon: '/icon-192.png',
        badge: '/icon-192.png'
      })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const path = event.notification.data?.clickPath;
  const clickPath = /^\/admin\/[a-z0-9/-]+$/i.test(path) ? path : '/admin/orders';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Find matching client if already open
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin + '/admin/')) {
          if ('focus' in client) {
            return client.focus().then(active=>active.navigate(clickPath)).catch(()=>self.clients.openWindow(clickPath));
          }
          if ('navigate' in client) {
            return client.navigate(clickPath);
          }
          return;
        }
      }
      // Otherwise open a new window
      if (self.clients.openWindow) {
        return self.clients.openWindow(clickPath);
      }
    })
  );
});

