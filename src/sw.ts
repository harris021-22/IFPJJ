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
    image?: string;
  };
  data?: {
    title?: string;
    body?: string;
    imageUrl?: string;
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

function normalizeNotificationUrl(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean || clean === '/' || clean === '/aluno' || clean === '/aluno/checkin') {
    return '/mural?expand=latest';
  }
  return clean;
}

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
  const url = normalizeNotificationUrl(
    payload.data?.url ??
      payload.fcmOptions?.link ??
      '/mural',
  );
  const category = payload.data?.category ?? 'general';
  const tag = payload.data?.tag ?? `ifpjj-${category}`;
  const icon = payload.notification?.icon ?? '/icons/icon-192x192.png';
  const image = payload.notification?.image ?? payload.data?.imageUrl;

  const options: NotificationOptions & { image?: string } = {
    body,
    icon,
    ...(image ? { image } : {}),
    badge: '/icons/icon-192x192.png',
    tag,
    requireInteraction: category === 'payment',
    data: {
      url,
      category,
      tag,
      ...(image ? { imageUrl: image } : {}),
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
          payload: { title, body, imageUrl: image ?? null, url, category, tag },
        });
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const notificationData = (event.notification.data ?? {}) as { url?: string; tag?: string };
  const resolvedPath = normalizeNotificationUrl(notificationData.url);
  const targetUrl = new URL(resolvedPath, self.location.origin).href;
  const targetPathname = new URL(targetUrl).pathname;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'IFPJJ_NOTIFICATION_CLICK',
            payload: { url: resolvedPath, tag: notificationData.tag },
          });
          const currentPathname = new URL(client.url).pathname;
          if ('navigate' in client && currentPathname !== targetPathname) {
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
