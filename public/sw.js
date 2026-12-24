// The shell, caching and update flow come from the app kit worker. This file adds the push handlers.
importScripts("/app-kit/ak-sw.js");

const VERSION = "v81"; // loaner-v81
const SHELL = [
  "/offline/copy.js", "/offline/idb.js", "/offline/pure.js", "/offline/net.js", "/offline/cache.js", "/offline/outbox.js", "/offline/status.js", "/offline/prewarm.js",
  "/app-kit/ak-offline.js", "/app-kit/ak-offline-status.js", "/app-kit/ak-offline-status.css",
  "/nav/back.js", "/nav/parent.js",
  "/keyboard/pure.js", "/keyboard/viewport.js",
  "/kit-staging/mascot/ak-mascot.js", "/kit-staging/mascot/ak-mascot.css", "/css/mascot.css", "/app-kit/ak-speech-bubble.js", "/app-kit/ak-speech-bubble.css",
  "/mascot/art.js", "/mascot/copy.js", "/mascot/needs.js", "/mascot/shelf.js",
  "/kit-staging/chat-room/ak-chat-room.js", "/kit-staging/chat-room/ak-chat-room.css", "/app-kit/ak-chat-links.js",
  "/labels/copy.js", "/labels/pure.js", "/labels/qr.js", "/labels/sheet.js", "/labels/scan.js", "/css/labels.css",
  "/cellar/copy.js", "/cellar/pure.js", "/cellar/lend.js", "/cellar/menu.js", "/cellar/press.js", "/cellar/screen.js",
  "/boxes/copy.js", "/boxes/pure.js", "/boxes/sizes.js", "/boxes/crate.js", "/boxes/tile.js", "/boxes/form.js", "/boxes/select.js", "/boxes/screen.js", "/boxes/topdown.js", "/boxes/in-hand.js", "/boxes/loan.js", "/boxes/loose.js", "/boxes/example.js", "/boxes/title-edit.js", "/boxes/lid.js", "/boxes/motion.js", "/boxes/lid-pose.js", "/boxes/lid-ui.js", "/boxes/pull.js", "/boxes/hand-flight.js", "/boxes/actions.js", "/boxes/panel.js", "/boxes/edit.js",
  "/boxes/add/pure.js", "/boxes/add/where.js", "/boxes/add/inside.js",
  "/eurobox/copy.js", "/eurobox/insert.js",
  "/item/copy.js", "/item/request.js", "/item/edit.js",
  "/", "/app", "/welcome",
  "/landing.js", "/css/landing.css", "/landing/phone-light.png", "/landing/phone-dark.png", "/landing/shelf-light.png", "/landing/shelf-dark.png", "/icons/mark.svg",
  "/app-kit/ak-tokens.css", "/app-kit/app-kit.css", "/app-kit/ak-components.css", "/app-kit/ak-native.css", "/app-kit/ak-view-transitions.css", "/app-kit/ak-chat.css", "/app-kit/install-prompt.css",
  "/css/tokens.css", "/css/base.css", "/css/layout.css", "/css/items.css", "/css/boxes.css", "/css/forms.css", "/css/requests.css", "/css/messages.css", "/css/feedback.css", "/css/sheet.css", "/css/camera.css", "/css/photo-viewer.css", "/css/photos.css", "/css/native.css", "/css/chat.css",
  "/fonts/inter-latin-var.woff2",
  "/app-kit/theme-color.js", "/app-kit/install-prompt.js", "/app-kit/ak-dom.js", "/app-kit/ak-nav.js", "/app-kit/ak-sheet.js", "/app-kit/ak-donate.js", "/app-kit/ak-tabbar.js", "/app-kit/ak-toast.js",
  "/app-kit/ak-native.js", "/app-kit/ak-transition.js", "/app-kit/ak-swr.js", "/app-kit/ak-sw-register.js", "/app-kit/ak-chat.js",
  "/app.js", "/util.js", "/api.js", "/state.js", "/photo.js", "/icons.js", "/overlay.js", "/photo-viewer.js",
  "/gate.js", "/email.js", "/groups.js", "/browse.js", "/requests.js", "/messages.js", "/mine.js", "/alerts.js", "/you.js",
  "/whats-new.js", "/changelog.js", "/whats-new-ui.js", "/feedback-ui.js",
  "/camera.js", "/draft.js", "/categories.js",
  "/photos/limits.js", "/photos/copy.js", "/photos/pure.js", "/photos/gallery.js", "/photos/picker.js",
  "/donation/copy.js", "/donation/parse.js", "/donation/label.js",
  "/refresh/copy.js", "/refresh/pull.js", "/refresh/pure.js",
  "/chat/copy.js", "/chat/pure.js", "/chat/screen.js",
  "/groups/copy.js", "/groups/pure.js", "/groups/switcher.js", "/scroll/pure.js", "/scroll/memory.js",
  "/alerts/copy.js", "/alerts/return.js", "/alerts/bell.js", "/nav/tabs.js", "/nav/pure.js", "/nav/copy.js", "/nav/shelf.js", "/nav/switch.js",
  "/needs/copy.js", "/needs/pure.js", "/needs/load.js", "/needs/ui.js",
  "/wanted/copy.js", "/wanted/ui.js", "/wanted/detail.js",
  "/comments/copy.js", "/comments/section.js", "/history/copy.js", "/history/section.js",
  "/manifest.webmanifest?v=2", "/logo.svg", "/icons/icon-192.png", "/icons/icon-512.png",
  "/icons/icon-192-v2.png", "/icons/icon-512-v2.png", "/icons/icon-maskable-192-v2.png", "/icons/icon-maskable-512-v2.png",
  "/icons/icon.svg", "/icons/apple-touch-icon.png",
];

self.addEventListener("push", (event) => {
  let data = { title: "Boxophil", body: "You have a new alert", url: "/", tag: "loaner" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    /* keep the fallback text */
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      tag: data.tag,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  const sameOrigin = (url) => new URL(url).origin === self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const client = clients.find((item) => sameOrigin(item.url) && "focus" in item);
      if (!client) return self.clients.openWindow(target);
      if (sameOrigin(target) && client.url !== target && "navigate" in client) {
        return client.navigate(target).then((moved) => (moved || client).focus(), () => client.focus());
      }
      return client.focus();
    }),
  );
});

// The API is never cached: it carries private data. A new worker waits until the page asks it to take over.
AppKitSW.setup({
  version: VERSION,
  prefix: "loaner",
  shell: SHELL,
  networkOnly: ["/api/"],
  offlineFallback: "/",
});
