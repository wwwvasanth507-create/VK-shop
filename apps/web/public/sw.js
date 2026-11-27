self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open('vkshop-shell-v1').then((cache) => cache.addAll(['/', '/manifest.json', '/logo.jpg'])),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : { title: 'VK Shop', body: 'New marketplace update' };
  event.waitUntil(
    self.registration.showNotification(data.title || 'VK Shop', {
      body: data.body || '',
      icon: '/logo.jpg',
    }),
  );
});
