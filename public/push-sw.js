self.addEventListener("push", (event) => {
  const data = event.data?.json() ?? {};
  event.waitUntil(self.registration.showNotification("Handyman on the Go", {
    body: "You have a new update. Open the app to view it.",
    tag: data.id,
    icon: "/push-icon-192.png",
    data: { href: data.href === "/handyman" ? "/handyman" : "/account" }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href === "/handyman" ? "/handyman" : "/account";
  event.waitUntil(self.clients.openWindow(href));
});
