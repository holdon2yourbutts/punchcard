// Push notifications, loaded into the app's service worker (vite.config.ts: workbox.importScripts). The server
// (functions/notify.js) sends data-only messages through Firebase Cloud Messaging: { title, body, url, tag }.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { data: { body: event.data ? event.data.text() : '' } };
  }
  const d = payload.data || payload.notification || {};
  event.waitUntil(
    self.registration.showNotification(d.title || 'Punchcard', {
      body: d.body || '',
      // The same alert again replaces the old one instead of stacking.
      tag: d.tag || undefined,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: d.url || '#/' },
    }),
  );
});

// Tapping one opens the app at the screen it's about (an app route like "#/day/2026-12-10").
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const route = (event.notification.data && event.notification.data.url) || '#/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        open.postMessage({ type: 'open-route', route });
        return open.focus();
      }
      return self.clients.openWindow(`/${route}`);
    }),
  );
});
