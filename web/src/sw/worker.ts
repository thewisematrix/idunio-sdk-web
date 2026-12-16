import { API_KEY_HEADER, LIBRARY, ROUTES } from "../constants.js";
import type { HttpRequest, HttpResponse, Store } from "../types.js";
import { uuidv7 } from "../uuid.js";

export interface WorkerWindow {
  url: string;
  focus(): Promise<unknown>;
}

export interface WorkerEnv {
  now(): number;
  randomBytes(count: number): Uint8Array;
  fetch(request: HttpRequest): Promise<HttpResponse>;
  openStore(): Promise<Store | null>;
  showNotification(title: string, options: Record<string, unknown>): Promise<void>;
  setBadge?(count: number): Promise<void>;
  matchWindows(): Promise<WorkerWindow[]>;
  openWindow(url: string): Promise<unknown>;
  registerSync?(): Promise<void>;
  resubscribe?(applicationServerKey: string): Promise<{ endpoint: string; p256dh: string; auth: string } | null>;
  scope: string;
  locale?: string;
  timeZone?: string;
}

interface Config {
  key: string;
  endpoint: string;
}

interface Behavior {
  match?: string;
  action?: string;
}

interface Delivered {
  data?: Record<string, unknown>;
  tag?: string;
}

const SHOWN_MEMORY = 200;
const QUEUE_LIMIT = 200;
const RETRYABLE = [408, 425, 429];

function iso(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withoutFragment(url: string): string {
  const at = url.indexOf("#");
  return at < 0 ? url : url.slice(0, at);
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function withClick(url: string, token: string): string {
  try {
    if (new URL(url).pathname.startsWith("/r/")) return url;
  } catch {
    return url;
  }
  const at = url.indexOf("#");
  const before = at < 0 ? url : url.slice(0, at);
  const fragment = at < 0 ? "" : url.slice(at);
  return `${before}${before.includes("?") ? "&" : "?"}idu_click=${encodeURIComponent(token)}${fragment}`;
}

export function createWorker(env: WorkerEnv) {
  const newId = (): string => uuidv7(env.now(), env.randomBytes(10));

  const config = async (store: Store): Promise<Config | null> => {
    const found = (await store.getMeta("sw_config")) as Config | undefined;
    return found && found.key && found.endpoint ? found : null;
  };

  const send = async (config: Config, path: string, bodyKey: string, wire: unknown): Promise<"sent" | "retry" | "dropped"> => {
    try {
      const response = await env.fetch({
        url: config.endpoint + path,
        method: "POST",
        headers: { [API_KEY_HEADER]: config.key, "Content-Type": "application/json" },
        body: new TextEncoder().encode(JSON.stringify({ [bodyKey]: [wire] })),
        keepalive: false,
      });
      if (response.status >= 200 && response.status < 300) return "sent";
      return response.status >= 500 || RETRYABLE.includes(response.status) ? "retry" : "dropped";
    } catch {
      return "retry";
    }
  };

  const interaction = async (wire: Record<string, unknown>): Promise<void> => {
    const store = await env.openStore();
    if (!store) return;
    const found = await config(store);
    if (!found) return;
    const complete = { ...wire, via: "service_worker", timestamp: iso(env.now()), message_id: newId() };
    const route = ROUTES.message_interactions;
    if ((await send(found, route.path, route.bodyKey, complete)) !== "retry") return;
    const queued = ((await store.getMeta("sw_queue")) as unknown[] | undefined) ?? [];
    queued.push(complete);
    await store.setMeta("sw_queue", queued.slice(-QUEUE_LIMIT));
    await env.registerSync?.();
  };

  const identifiers = async (store: Store): Promise<Record<string, string | number>> => {
    const anonymous = (await store.getMeta("anonymous_id")) as string | undefined;
    const known = ((await store.getMeta("known")) as Record<string, string | number> | undefined) ?? {};
    const settings = (await store.getMeta("settings")) as { body?: { anonymous_identity_type?: string | null } } | undefined;
    const type = settings?.body?.anonymous_identity_type;
    const out: Record<string, string | number> = {};
    if (type && anonymous) out[type] = anonymous;
    return Object.assign(out, known);
  };

  const options = (notification: Record<string, unknown>): Record<string, unknown> => {
    const actions = Array.isArray(notification.actions) ? notification.actions : [];
    const out: Record<string, unknown> = {
      body: notification.body,
      lang: notification.lang,
      dir: notification.dir,
      tag: notification.tag,
      silent: notification.silent,
      requireInteraction: notification.requireInteraction,
      renotify: notification.renotify,
      icon: notification.icon,
      image: notification.image,
      badge: notification.badge,
      timestamp: notification.timestamp,
      actions: actions.filter(isObject).map((action) => ({ action: action.action, title: action.title })),
      data: notification.data,
    };
    for (const name of Object.keys(out)) if (out[name] === undefined) delete out[name];
    return out;
  };

  return {
    async install(): Promise<void> {
      const store = await env.openStore();
      if (!store) return;
      const found = await config(store);
      const ids = await identifiers(store);
      if (!found || Object.keys(ids).length === 0) return;
      const route = ROUTES.service_workers;
      await send(found, route.path, route.bodyKey, {
        identifiers: ids,
        version: LIBRARY.version,
        scope: env.scope,
        timestamp: iso(env.now()),
        message_id: newId(),
      });
    },

    async push(payload: unknown, shownByTheBrowser: boolean): Promise<void> {
      const notification = isObject(payload) && isObject(payload.notification) ? payload.notification : null;
      if (!notification) return;
      const data = isObject(notification.data) && isObject(notification.data.idunio) ? notification.data.idunio : {};
      const sendId = typeof data.send_id === "string" ? data.send_id : typeof notification.tag === "string" ? notification.tag : null;
      const store = await env.openStore();
      const shown = ((await store?.getMeta("sw_shown")) as string[] | undefined) ?? [];
      const duplicate = sendId !== null && shown.includes(sendId);
      if (!shownByTheBrowser) await env.showNotification(String(notification.title ?? ""), options(notification));
      if (notification.app_badge !== undefined && env.setBadge) await env.setBadge(Number(notification.app_badge) || 0).catch(() => undefined);
      if (sendId !== null && store) await store.setMeta("sw_shown", shown.concat(sendId).slice(-SHOWN_MEMORY));
      if (typeof data.token === "string") {
        await interaction({ token: data.token, status: "displayed", ...(duplicate ? { is_duplicate: true } : {}) });
      }
    },

    async click(delivered: Delivered, action: string): Promise<void> {
      const data = isObject(delivered.data) && isObject(delivered.data.idunio) ? delivered.data.idunio : {};
      const id = action || "body";
      const tokens = isObject(data.tokens) ? data.tokens : {};
      const token = id === "body" ? data.token : (tokens[id] ?? data.token);
      if (typeof token === "string") await interaction({ token, status: "clicked", action_id: id });
      const targets = isObject(data.targets) ? data.targets : {};
      const target = typeof targets[id] === "string" ? (targets[id] as string) : typeof targets.body === "string" ? (targets.body as string) : null;
      if (!target) return;
      const behavior: Behavior = isObject(data.click_behavior) ? data.click_behavior : {};
      const windows = await env.matchWindows();
      const open = windows.find((window) =>
        behavior.match === "origin" ? originOf(window.url) === originOf(target) : withoutFragment(window.url) === withoutFragment(target),
      );
      if (open && behavior.action !== "navigate") {
        await open.focus();
        return;
      }
      await env.openWindow(typeof token === "string" ? withClick(target, token) : target);
    },

    async close(delivered: Delivered): Promise<void> {
      const data = isObject(delivered.data) && isObject(delivered.data.idunio) ? delivered.data.idunio : {};
      if (typeof data.token === "string") await interaction({ token: data.token, status: "dismissed" });
    },

    async sync(): Promise<void> {
      const store = await env.openStore();
      const found = store ? await config(store) : null;
      const queued = ((await store?.getMeta("sw_queue")) as Array<Record<string, unknown>> | undefined) ?? [];
      if (!store || !found || queued.length === 0) return;
      const route = ROUTES.message_interactions;
      const left: Array<Record<string, unknown>> = [];
      for (const wire of queued) {
        if ((await send(found, route.path, route.bodyKey, wire)) === "retry") left.push(wire);
      }
      if (left.length > 0) await store.setMeta("sw_queue", left);
      else await store.deleteMeta("sw_queue");
    },

    async subscriptionChanged(oldEndpoint: string | null): Promise<void> {
      const store = await env.openStore();
      const found = store ? await config(store) : null;
      const settings = (await store?.getMeta("settings")) as { body?: { channels?: { push_web?: { vapid_public_key?: string | null } } } } | undefined;
      const key = settings?.body?.channels?.push_web?.vapid_public_key;
      if (!store || !found || !key || !env.resubscribe) return;
      const ids = await identifiers(store);
      const subscription = await env.resubscribe(key);
      if (!subscription || Object.keys(ids).length === 0) return;
      const route = ROUTES.push_web_subscriptions;
      const wire: Record<string, unknown> = {
        identifiers: ids,
        address: { endpoint: subscription.endpoint, p256dh: subscription.p256dh, auth: subscription.auth },
        vapid_public_key: key,
        locale: env.locale ?? "en",
        time_zone: env.timeZone ?? "UTC",
        browser: "other",
        os: "other",
        is_declarative: false,
        timestamp: iso(env.now()),
        message_id: newId(),
      };
      if (oldEndpoint && oldEndpoint !== subscription.endpoint) wire.replaces = oldEndpoint;
      await send(found, route.path, route.bodyKey, wire);
    },
  };
}
