import { openIndexedDb } from "./idb.js";
import type { Environment, HttpRequest, HttpResponse, Navigation, Platform } from "./types.js";
import { parseUserAgent } from "./user-agent.js";

type AnyWindow = Window & typeof globalThis & { navigator: Navigator & { standalone?: boolean } };

const listeners: Array<(navigation: Navigation) => void> = [];
let historyWrapped = false;

function emptyEnvironment(): Environment {
  return {
    device_type: "browser",
    os: { name: "Unknown", version: "" },
    browser: "other",
    os_slug: "other",
    locale: "en",
    time_zone: "UTC",
    page: { url: "", path: "", referrer: "", title: "" },
    screen: { width: 0, height: 0 },
    user_agent: "",
    webdriver: false,
    compression_stream: false,
    indexeddb: false,
    web_locks: false,
    has_window: false,
    standalone: false,
  };
}

function readEnvironment(): Environment {
  if (typeof window === "undefined" || typeof document === "undefined") return emptyEnvironment();
  const w = window as AnyWindow;
  const navigator = w.navigator;
  const agent = parseUserAgent(navigator.userAgent);
  let timeZone = "UTC";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    timeZone = "UTC";
  }
  return {
    device_type: "browser",
    os: agent.os,
    browser: agent.browser,
    os_slug: agent.osSlug,
    locale: navigator.language || "en",
    time_zone: timeZone,
    page: { url: w.location.href, path: w.location.pathname, referrer: document.referrer || "", title: document.title || "" },
    screen: { width: w.screen?.width ?? 0, height: w.screen?.height ?? 0 },
    user_agent: navigator.userAgent,
    webdriver: navigator.webdriver === true,
    compression_stream: typeof w.CompressionStream === "function",
    indexeddb: Boolean(w.indexedDB),
    web_locks: Boolean(navigator.locks),
    has_window: true,
    standalone: Boolean(w.matchMedia?.("(display-mode: standalone)").matches) || navigator.standalone === true,
  };
}

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function notify(): void {
  const navigation = { url: window.location.href, title: document.title || "" };
  for (const listener of listeners) {
    try {
      listener(navigation);
    } catch {
      continue;
    }
  }
}

function wrapHistory(): void {
  if (historyWrapped) return;
  historyWrapped = true;
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method].bind(history);
    history[method] = (...args: Parameters<History["pushState"]>) => {
      original(...args);
      notify();
    };
  }
  window.addEventListener("popstate", notify);
}

export function createBrowserPlatform(): Platform {
  return {
    now: () => Date.now(),
    random: () => Math.random(),
    randomBytes: (count) => {
      const bytes = new Uint8Array(count);
      if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
      else for (let at = 0; at < count; at += 1) bytes[at] = Math.floor(Math.random() * 256);
      return bytes;
    },
    setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    fetch: async (request: HttpRequest): Promise<HttpResponse> => {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body as BodyInit | undefined,
        keepalive: request.keepalive,
        credentials: "omit",
        mode: "cors",
      });
      return {
        status: response.status,
        header: (name) => response.headers.get(name),
        json: () => response.json(),
      };
    },
    openStore: () => openIndexedDb(typeof indexedDB === "undefined" ? undefined : indexedDB),
    environment: readEnvironment,
    gzip: (bytes) => (typeof CompressionStream === "function" ? gzipBytes(bytes) : null),
    lock: (name, task) => (typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request(name, task) : null),
    onPageHide: (callback) => {
      window.addEventListener("pagehide", callback);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") callback();
      });
    },
    onNavigation: (callback) => {
      listeners.push(callback);
      wrapHistory();
    },
    replaceAddress: (url) => {
      try {
        history.replaceState(history.state, "", url);
      } catch {
        return;
      }
    },
    log: (message) => {
      console.debug(message);
    },
  };
}
