import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

interface PushPayload {
  notification?: {
    title?: string;
    body?: string;
    icon?: string;
  };
  data?: {
    title?: string;
    body?: string;
    url?: string;
    tag?: string;
    category?: string;
  };
  fcmOptions?: {
    link?: string;
  };
}

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

self.addEventListener('push', (event: PushEvent) => {
  let payload: PushPayload = {};
  let fallbackText = '';

  if (event.data) {
    try {
      payload = event.data.json() as PushPayload;
    } catch {
      try {
        fallbackText = event.data.text();
      } catch {
        fallbackText = '';
      }
    }
  }

  const title =
    payload.notification?.title ??
    payload.data?.title ??
    'IFPJJ Jiu-Jitsu';
  const body =
    payload.notification?.body ??
    payload.data?.body ??
    fallbackText ??
    'Você tem uma nova notificação.';
  const url =
    payload.data?.url ??
    payload.fcmOptions?.link ??
    '/';
  const category = payload.data?.category ?? 'general';
  const tag = payload.data?.tag ?? `ifpjj-${category}`;
  const icon = payload.notification?.icon ?? '/icons/icon-192x192.png';

  const options: NotificationOptions = {
    body,
    icon,
    badge: '/icons/icon-192x192.png',
    tag,
    requireInteraction: category === 'payment',
    data: {
      url,
      category,
    },
  };

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        client.postMessage({
          type: 'IFPJJ_PUSH_RECEIVED',
          payload: { title, body, url, category },
        });
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const notificationData = (event.notification.data ?? {}) as { url?: string };
  const rawUrl = notificationData.url || '/';
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          await client.focus();
          if ('navigate' in client && client.url !== targetUrl) {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Ignora se a navegação não for suportada no contexto atual
            }
          }
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
