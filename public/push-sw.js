function notificationHref(href) {
  if (href === "/handyman/verification") return href;
  if (typeof href === "string" && /^\/support\?case=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(href)) {
    return href;
  }
  return href === "/handyman" ? "/handyman" : "/account";
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    // Older or malformed payloads still get a readable fallback alert.
  }

  const title = typeof data?.title === "string" && data.title.trim()
    ? data.title : "Handyman on the Go";
  const body = typeof data?.body === "string" && data.body.trim()
    ? data.body : "You have a new update. Open the app to view it.";

  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag: typeof data?.id === "string" ? data.id : undefined,
    icon: "/hgo-home-192.png?v=2",
    data: { href: notificationHref(data?.href) }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = notificationHref(event.notification.data?.href);
  event.waitUntil(self.clients.openWindow(href));
});
