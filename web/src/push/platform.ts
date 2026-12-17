import type { BrowserSubscription, Permission, PushPlatform, SoftPromptTexts } from "./types.js";

function toBytes(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64Url.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

function toBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function convert(native: PushSubscription): BrowserSubscription {
  const key = native.options?.applicationServerKey ?? null;
  return {
    endpoint: native.endpoint,
    p256dh: toBase64Url(native.getKey("p256dh")),
    auth: toBase64Url(native.getKey("auth")),
    expirationTime: native.expirationTime ?? null,
    applicationServerKey: key ? toBase64Url(key as ArrayBuffer) : null,
    native,
  };
}

export function detectDeclarative(agent: string): boolean {
  const ios = /(iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/.exec(agent);
  if (ios) return Number(ios[2]) > 18 || (Number(ios[2]) === 18 && Number(ios[3]) >= 4);
  const mac = /Macintosh.*Version\/(\d+)\.(\d+).*Safari/.exec(agent);
  if (mac && !/Chrome|Chromium|Edg/.test(agent)) return Number(mac[1]) > 18 || (Number(mac[1]) === 18 && Number(mac[2]) >= 5);
  return false;
}

function normalize(value: string): Permission {
  return value === "granted" || value === "denied" ? value : "default";
}

function showDialog(texts: SoftPromptTexts, onAllow: () => void, onLater: () => void): () => void {
  const overlay = document.createElement("div");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483647",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(0,0,0,0.4)",
  });
  const box = document.createElement("div");
  Object.assign(box.style, {
    maxWidth: "360px",
    margin: "16px",
    padding: "20px",
    borderRadius: "12px",
    background: "#ffffff",
    color: "#14181f",
    font: "16px/1.4 system-ui, sans-serif",
  });
  const title = document.createElement("strong");
  title.textContent = texts.title;
  const body = document.createElement("p");
  body.textContent = texts.body;
  const row = document.createElement("div");
  Object.assign(row.style, { display: "flex", gap: "8px", justifyContent: "flex-end" });
  const close = (): void => overlay.remove();
  const later = document.createElement("button");
  later.textContent = texts.later_label;
  later.addEventListener("click", () => {
    close();
    onLater();
  });
  const allow = document.createElement("button");
  allow.textContent = texts.allow_label;
  allow.addEventListener("click", () => {
    close();
    onAllow();
  });
  row.append(later, allow);
  box.append(title, body, row);
  overlay.append(box);
  document.body.append(overlay);
  return close;
}

function activated(registration: ServiceWorkerRegistration): Promise<void> {
  const worker = registration.active ?? registration.waiting ?? registration.installing;
  if (!worker) return Promise.reject(new Error("the registration has no service worker"));
  if (worker.state === "activated") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const check = (): void => {
      if (worker.state !== "activated" && worker.state !== "redundant") return;
      worker.removeEventListener("statechange", check);
      if (worker.state === "activated") resolve();
      else reject(new Error("the installation of the service worker failed"));
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

export function createBrowserPushPlatform(): PushPlatform {
  return {
    supported: () =>
      typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof PushManager !== "undefined" && typeof Notification !== "undefined",
    permission: () => normalize(Notification.permission),
    requestPermission: async () => normalize(await Notification.requestPermission()),
    inGesture: () => {
      const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
      return activation ? activation.isActive : true;
    },
    isDeclarative: () => detectDeclarative(navigator.userAgent),
    register: (path, scope) => navigator.serviceWorker.register(path, { scope, updateViaCache: "none" }),
    ready: (registration) => activated(registration as ServiceWorkerRegistration),
    getSubscription: async (registration) => {
      const native = await (registration as ServiceWorkerRegistration).pushManager.getSubscription();
      return native ? convert(native) : null;
    },
    subscribe: async (registration, applicationServerKey) =>
      convert(
        await (registration as ServiceWorkerRegistration).pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: toBytes(applicationServerKey) as BufferSource,
        }),
      ),
    unsubscribe: async (subscription) => {
      await (subscription.native as PushSubscription).unsubscribe();
    },
    showSoftPrompt: showDialog,
  };
}
