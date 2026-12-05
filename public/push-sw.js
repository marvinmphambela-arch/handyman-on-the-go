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
    icon: "/push-icon-192.png",
    data: { href: data?.href === "/handyman" ? "/handyman" : "/account" }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href === "/handyman" ? "/handyman" : "/account";
  event.waitUntil(self.clients.openWindow(href));
});
