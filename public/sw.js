// Service worker do painel: só recebe os avisos (novo agendamento, desmarcou, remarcou).
// Não guarda páginas em cache, então nunca deixa o site desatualizado.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Agenda Inteligente", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Agenda Inteligente";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag,
      data: { url: data.url || "/painel/agenda" },
      icon: "/minha-conta/pwa-icon?size=192",
      // cancelamento fica na tela até a pessoa ver
      requireInteraction: data.kind === "desmarcado",
      vibrate: [200, 100, 200],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/painel/agenda", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of all) {
        if (new URL(c.url).pathname.startsWith("/painel") && "focus" in c) {
          await c.focus();
          if ("navigate" in c) return c.navigate(url);
          return;
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
