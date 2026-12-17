import { openIndexedDb } from "../idb.js";
import { createWorker } from "./worker.js";

interface WorkerEvent {
  waitUntil(work: Promise<unknown>): void;
  data?: { json(): unknown };
  notification?: { tag?: string; data?: Record<string, unknown>; close?(): void };
  action?: string;
  oldSubscription?: { endpoint: string } | null;
  tag?: string;
}

const scope = self as unknown as {
  registration: {
    scope: string;
    showNotification(title: string, options: unknown): Promise<void>;
    pushManager: { subscribe(options: unknown): Promise<{ endpoint: string; getKey(name: string): ArrayBuffer | null }> };
    sync?: { register(tag: string): Promise<void> };
  };
  clients: {
    claim(): Promise<void>;
    matchAll(options: unknown): Promise<Array<{ url: string; focus(): Promise<unknown> }>>;
    openWindow(url: string): Promise<unknown>;
  };
  skipWaiting(): Promise<void>;
  navigator: Navigator & { setAppBadge?: (count: number) => Promise<void> };
  addEventListener(type: string, listener: (event: WorkerEvent) => void): void;
};

function text(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function bytes(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64Url.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

const worker = createWorker({
  now: () => Date.now(),
  randomBytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
  fetch: async (request) => {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body as BodyInit | undefined,
      credentials: "omit",
      mode: "cors",
    });
    return { status: response.status, header: (name) => response.headers.get(name), json: () => response.json() };
  },
  openStore: () => openIndexedDb(indexedDB),
  showNotification: (title, options) => scope.registration.showNotification(title, options),
  setBadge: scope.navigator.setAppBadge ? (count) => scope.navigator.setAppBadge!(count) : undefined,
  matchWindows: () => scope.clients.matchAll({ type: "window", includeUncontrolled: true }),
  openWindow: (url) => scope.clients.openWindow(url),
  registerSync: scope.registration.sync ? () => scope.registration.sync!.register("idunio-sync") : undefined,
  resubscribe: async (key) => {
    const subscription = await scope.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    return { endpoint: subscription.endpoint, p256dh: text(subscription.getKey("p256dh")), auth: text(subscription.getKey("auth")) };
  },
  scope: scope.registration.scope,
  locale: scope.navigator.language,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
});

scope.addEventListener("install", () => {
  void scope.skipWaiting();
  void worker.install().catch(() => undefined);
});

scope.addEventListener("activate", (event) => {
  event.waitUntil(scope.clients.claim());
  void worker.sync().catch(() => undefined);
});

scope.addEventListener("push", (event) => {
  let payload: unknown = null;
  try {
    payload = event.data ? event.data.json() : null;
  } catch {
    payload = null;
  }
  event.waitUntil(worker.push(payload, Boolean(event.notification)));
});

scope.addEventListener("notificationclick", (event) => {
  event.notification?.close?.();
  event.waitUntil(worker.click(event.notification ?? {}, event.action ?? ""));
});

scope.addEventListener("notificationclose", (event) => {
  event.waitUntil(worker.close(event.notification ?? {}));
});

scope.addEventListener("sync", (event) => {
  event.waitUntil(worker.sync());
});

scope.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(worker.subscriptionChanged(event.oldSubscription?.endpoint ?? null));
});
