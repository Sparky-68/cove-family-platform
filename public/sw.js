// COVE's service worker only shows notifications. It deliberately has no fetch
// handler, so nothing private is cached and pages always come from the server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let unread = 0;
  let game = false;
  try {
    const data = event.data.json();
    unread = Number(data.unread) || 0;
    game = data.game === true;
  } catch {
    // Still show something: iPhones cancel notifications for apps that stay silent.
  }
  const jobs = [
    self.registration.showNotification("COVE", {
      body: game ? "Your turn in a game" : unread > 1 ? `New messages in ${unread} chats` : "New message",
      icon: "/icon-192.png",
      tag: game ? "cove-game" : "cove-message",
      renotify: true,
    }),
  ];
  if (unread && navigator.setAppBadge) jobs.push(navigator.setAppBadge(unread).catch(() => {}));
  event.waitUntil(Promise.all(jobs));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).pathname === "/");
      const game = event.notification.tag === "cove-game";
      if (!open) return self.clients.openWindow(game ? "/?open=games" : "/");
      if (game) open.postMessage({ open: "games" });
      return open.focus();
    }),
  );
});
