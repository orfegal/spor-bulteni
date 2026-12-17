'use strict';
// Spor Bülteni bildirim yardımcısı. Yalnızca bildirim göstermek ve tıklanınca siteyi öne getirmek içindir:
// önbellek tutmaz, istekleri yakalamaz (fetch olayı yok), çevrimdışı çalışma ya da uygulama kurulumu sağlamaz.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list.find((x) => x.url.startsWith(self.registration.scope));
    return c ? c.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
