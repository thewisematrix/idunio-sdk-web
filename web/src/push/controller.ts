import type { Client } from "../client.js";
import type { Row } from "../types.js";
import { isPlainObject } from "../validate.js";
import {
  CAN_ASK_DEFAULTS,
  DAY_MS,
  PUSH_DEBUG_MESSAGES,
  SERVICE_WORKER_WAIT_MS,
  type BrowserSubscription,
  type CanAskOptions,
  type Permission,
  type PermissionState,
  type PushPlatform,
  type PushState,
  type SoftPromptTexts,
} from "./types.js";

interface Stored {
  subscription_id: string | null;
  endpoint: string | null;
  registered_permission: Permission | null;
  retired: string[];
  wanted: boolean;
}

interface Decision {
  answer: string;
  at: string;
}

const EMPTY: Stored = { subscription_id: null, endpoint: null, registered_permission: null, retired: [], wanted: false };
const RETIRED_MEMORY = 5;

type Purpose = "subscribe" | "renew" | "unsubscribe";

function iso(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

export function attachPush(client: Client, platform: PushPlatform) {
  const internals = client.internals();
  let stored: Stored = { ...EMPTY };
  let history: Decision[] = [];
  let closePrompt: (() => void) | null = null;
  let intent = 0;
  let asking: Promise<Permission> | null = null;

  const now = (): number => internals.platform()!.now();

  const channel = () => internals.settings()?.channels?.push_web;

  const environment = () => internals.platform()!.environment();

  const permissionState = (): PermissionState => {
    if (!internals.platform()) return "unsupported";
    const env = environment();
    if ((env.os_slug === "ios" || env.os_slug === "ipados") && !env.standalone) return "requires_install";
    if (!platform.supported()) return "unsupported";
    return platform.permission();
  };

  const persist = async (): Promise<void> => {
    await internals.store()?.setMeta("push", stored);
    internals.setPushSubscriptionId(stored.subscription_id);
  };

  const persistHistory = async (): Promise<void> => {
    await internals.store()?.setMeta("push_soft_prompt_history", history);
  };

  const newId = (): string => internals.newId();

  const enqueueStep = async (step: string, fields: Record<string, unknown>, at: number, id: string): Promise<void> => {
    const env = environment();
    const wire: Record<string, unknown> = { step, ...fields, browser: env.browser, os: env.os_slug, timestamp: iso(at), message_id: id };
    await internals.enqueue("push_permission_steps", { wire, identity: internals.snapshot() });
  };

  const step = (name: string, fields: Record<string, unknown>): void => {
    const at = now();
    const id = newId();
    internals.run(() => enqueueStep(name, fields, at, id));
  };

  const describe = (error: unknown): string => {
    if (error instanceof Error) return error.name && error.name !== "Error" ? `${error.name}: ${error.message}` : error.message;
    return String(error);
  };

  const failed = (purpose: Purpose, reason: string, error: unknown): void => {
    const message = describe(error);
    if (purpose === "unsubscribe") {
      internals.log(PUSH_DEBUG_MESSAGES.unsubscribeFailed(message));
      return;
    }
    internals.error({ code: "push_subscribe_failed", reason, message });
    internals.log(PUSH_DEBUG_MESSAGES.subscribeFailed(reason, message));
  };

  const withActiveWorker = async (mine: number, purpose: Purpose, task: (registration: unknown) => Promise<void>): Promise<void> => {
    if (mine !== intent) return;
    const { path, scope } = internals.serviceWorker();
    let registration: unknown;
    try {
      registration = await platform.register(path, scope);
    } catch (error) {
      failed(purpose, "service_worker_failed", error);
      return;
    }
    let timedOut = false;
    const active = new Promise<void>((resolve, reject) => {
      const timers = internals.platform()!;
      const timer = timers.setTimer(() => {
        timedOut = true;
        reject(new Error(`the service worker was not active after ${SERVICE_WORKER_WAIT_MS} ms`));
      }, SERVICE_WORKER_WAIT_MS);
      platform.ready(registration).then(
        () => {
          timers.clearTimer(timer);
          resolve();
        },
        (error: unknown) => {
          timers.clearTimer(timer);
          reject(error);
        },
      );
    });
    active.then(
      () => {
        if (mine !== intent) return;
        internals.run(async () => {
          try {
            await task(registration);
          } catch (error) {
            failed(purpose, "push_service_failed", error);
          }
        });
      },
      (error: unknown) => {
        if (mine === intent) failed(purpose, timedOut ? "service_worker_timeout" : "service_worker_failed", error);
      },
    );
  };

  const answerOf = (result: Permission): string => (result === "granted" ? "accepted" : result === "denied" ? "declined" : "dismissed");

  const askBrowser = (from: Permission): Promise<Permission> => {
    if (asking) return asking;
    step("prompt_shown", { prompt: "browser" });
    internals.log(PUSH_DEBUG_MESSAGES.asking);
    const pending = platform.requestPermission().catch((): Permission => "default");
    asking = pending;
    void pending.then((result) => {
      asking = null;
      internals.log(PUSH_DEBUG_MESSAGES.answered(result));
      step("prompt_answered", { prompt: "browser", answer: answerOf(result) });
      if (result !== from) step("permission_changed", { from, to: result, cause: "prompt" });
    });
    return pending;
  };

  const enqueueRegister = async (subscription: BrowserSubscription, key: string, replaces: string | undefined): Promise<void> => {
    if (stored.retired.includes(subscription.endpoint)) {
      stored = { ...stored, retired: stored.retired.filter((endpoint) => endpoint !== subscription.endpoint) };
      await persist();
    }
    const env = environment();
    const address: Record<string, unknown> = { endpoint: subscription.endpoint, p256dh: subscription.p256dh, auth: subscription.auth };
    if (subscription.expirationTime !== null) address.expiration_time = subscription.expirationTime;
    const wire: Record<string, unknown> = {
      address,
      vapid_public_key: key,
      locale: env.locale,
      time_zone: env.time_zone,
      browser: env.browser,
      os: env.os_slug,
      is_declarative: platform.isDeclarative(),
    };
    if (replaces) wire.replaces = replaces;
    wire.timestamp = iso(now());
    wire.message_id = newId();
    await internals.enqueue("push_web_subscriptions", { wire, identity: internals.snapshot() });
  };

  const enqueueUnregisterOf = async (subscriptionId: string, reason: string): Promise<void> => {
    const wire = { subscription_id: subscriptionId, reason, timestamp: iso(now()), message_id: newId() };
    await internals.enqueue("push_web_unsubscriptions", { wire, identity: internals.snapshot() });
  };

  const enqueueUnregister = async (reason: string): Promise<void> => {
    if (stored.subscription_id) await enqueueUnregisterOf(stored.subscription_id, reason);
  };

  const ensureSubscribed = async (key: string, registration: unknown): Promise<void> => {
    let subscription = await platform.getSubscription(registration);
    let previous = stored.endpoint ?? stored.retired[stored.retired.length - 1];
    if (subscription && subscription.applicationServerKey && subscription.applicationServerKey !== key) {
      previous = subscription.endpoint;
      await platform.unsubscribe(subscription);
      subscription = null;
    }
    if (!subscription) subscription = await platform.subscribe(registration, key);
    await enqueueRegister(subscription, key, previous && previous !== subscription.endpoint ? previous : undefined);
    internals.log(PUSH_DEBUG_MESSAGES.subscribed);
  };

  const readyKey = (): string | null => {
    const found = channel();
    return found?.is_enabled && found.vapid_public_key ? found.vapid_public_key : null;
  };

  const drainWorkerQueue = async (): Promise<void> => {
    const store = internals.store();
    const queued = (await store?.getMeta("sw_queue")) as unknown[] | undefined;
    if (!store || !Array.isArray(queued) || queued.length === 0) return;
    await store.deleteMeta("sw_queue");
    for (const wire of queued) {
      if (isPlainObject(wire)) await internals.enqueue("message_interactions", { wire });
    }
  };

  const renew = async (): Promise<void> => {
    const store = internals.store();
    if (!store) return;
    const saved = (await store.getMeta("push")) as Stored | undefined;
    stored = { ...EMPTY, ...(saved ?? {}) };
    if (!Array.isArray(stored.retired)) stored.retired = [];
    history = ((await store.getMeta("push_soft_prompt_history")) as Decision[] | undefined) ?? [];
    if (saved === undefined && history[history.length - 1]?.answer === "accepted") stored.wanted = true;
    internals.setPushSubscriptionId(stored.subscription_id);
    const key = readyKey();
    if (!key) return;
    const mine = intent;
    await store.setMeta("sw_config", { key: internals.key(), endpoint: internals.endpoint() });
    await drainWorkerQueue();
    const state = permissionState();
    if (state === "unsupported" || state === "requires_install") return;
    if (state !== "granted") {
      if (stored.registered_permission === "granted") {
        await enqueueStep("permission_changed", { from: "granted", to: state, cause: "browser_settings" }, now(), newId());
        await enqueueUnregister("permission_revoked");
        stored = { ...EMPTY, retired: stored.retired };
        await persist();
      }
      return;
    }
    await withActiveWorker(mine, "renew", async (registration) => {
      const subscription = await platform.getSubscription(registration);
      if (!subscription) {
        if (stored.registered_permission === "granted" || stored.wanted) await ensureSubscribed(key, registration);
        return;
      }
      if (subscription.applicationServerKey && subscription.applicationServerKey !== key) {
        await ensureSubscribed(key, registration);
      } else if (stored.endpoint !== subscription.endpoint) {
        await enqueueRegister(subscription, key, stored.endpoint ?? undefined);
      }
    });
  };

  const reregister = async (): Promise<void> => {
    const key = readyKey();
    if (!key || !stored.endpoint || permissionState() !== "granted") return;
    await withActiveWorker(intent, "renew", async (registration) => {
      const subscription = await platform.getSubscription(registration);
      if (subscription) await enqueueRegister(subscription, key, undefined);
    });
  };

  internals.onReady(renew);
  internals.onReset(reregister);
  internals.onSent(async (kind, rows: Row[], read) => {
    if (kind !== "push_web_subscriptions") return;
    const body = await read();
    const answers = isPlainObject(body) && Array.isArray(body.subscriptions) ? body.subscriptions : [];
    for (const [at, row] of rows.entries()) {
      const answered = answers[at];
      const id = isPlainObject(answered) && typeof answered.subscription_id === "string" ? answered.subscription_id : null;
      const address = row.item.wire.address;
      const endpoint = isPlainObject(address) && typeof address.endpoint === "string" ? address.endpoint : null;
      if (!id || !endpoint) continue;
      if (stored.retired.includes(endpoint)) {
        stored = { ...stored, retired: stored.retired.filter((retired) => retired !== endpoint) };
        await enqueueUnregisterOf(id, "by_person");
      } else {
        stored = { ...stored, subscription_id: id, endpoint, registered_permission: "granted" };
      }
      await persist();
    }
  });

  const api = {
    isSupported(): boolean {
      const state = permissionState();
      return state !== "unsupported" && state !== "requires_install";
    },

    permission(): PermissionState {
      return permissionState();
    },

    canAsk(options?: CanAskOptions): boolean {
      if (!internals.accepting() || !readyKey() || permissionState() !== "default" || asking) return false;
      const wantedViews = options?.ask_after?.page_views ?? CAN_ASK_DEFAULTS.pageViews;
      const wantedSeconds = options?.ask_after?.seconds ?? CAN_ASK_DEFAULTS.seconds;
      if (internals.pageViews() < wantedViews || internals.secondsSinceInit() < wantedSeconds) return false;
      if (history.length >= (options?.max_prompts ?? CAN_ASK_DEFAULTS.maxPrompts)) return false;
      const waitMs = (options?.wait_days ?? CAN_ASK_DEFAULTS.waitDays) * DAY_MS;
      const declined = history.filter((entry) => entry.answer === "declined").map((entry) => Date.parse(entry.at));
      const last = declined.length > 0 ? Math.max(...declined) : null;
      return last === null || now() - last >= waitMs;
    },

    showPrompt(texts: SoftPromptTexts): void {
      if (!internals.accepting()) return;
      for (const field of ["title", "body", "allow_label", "later_label"] as const) {
        const value = isPlainObject(texts) ? texts[field] : undefined;
        if (typeof value !== "string" || value.trim().length === 0) {
          internals.error({ code: "invalid_option", field });
          return;
        }
      }
      const state = permissionState();
      if (state === "denied") return internals.error({ code: "push_permission_denied" });
      if (asking) return internals.error({ code: "push_permission_pending" });
      step("prompt_shown", { prompt: "soft" });
      closePrompt?.();
      closePrompt = platform.showSoftPrompt(
        texts,
        () => {
          closePrompt = null;
          history.push({ answer: "accepted", at: iso(now()) });
          internals.run(persistHistory);
          step("prompt_answered", { prompt: "soft", answer: "accepted" });
          api.subscribe();
        },
        () => {
          closePrompt = null;
          api.declinedSoftPrompt();
        },
      );
    },

    declinedSoftPrompt(): void {
      if (!internals.accepting()) return;
      closePrompt?.();
      closePrompt = null;
      history.push({ answer: "declined", at: iso(now()) });
      internals.run(persistHistory);
      step("prompt_answered", { prompt: "soft", answer: "declined" });
    },

    subscribe(): void {
      if (!internals.accepting()) return;
      const state = permissionState();
      if (state === "requires_install") return internals.error({ code: "push_requires_install" });
      if (state === "unsupported") return internals.error({ code: "push_unsupported" });
      const key = readyKey();
      if (!key) return internals.error({ code: "push_not_enabled" });
      if (!platform.inGesture()) return internals.error({ code: "push_requires_gesture" });
      if (state === "denied") return internals.error({ code: "push_permission_denied" });
      const mine = ++intent;
      const subscribeNow = (): void =>
        internals.run(async () => {
          if (mine !== intent) return;
          stored = { ...stored, wanted: true };
          await persist();
          await withActiveWorker(mine, "subscribe", (registration) => ensureSubscribed(key, registration));
        });
      if (state === "granted") return subscribeNow();
      void askBrowser(state).then((result) => {
        if (result === "granted") subscribeNow();
      });
    },

    unsubscribe(): void {
      if (!internals.accepting()) return;
      const mine = ++intent;
      internals.run(async () => {
        const unregistered = stored.subscription_id ? stored.endpoint : null;
        await enqueueUnregister("by_person");
        stored = { ...EMPTY, retired: stored.retired };
        await persist();
        if (permissionState() !== "granted") return;
        await withActiveWorker(mine, "unsubscribe", async (registration) => {
          const subscription = await platform.getSubscription(registration);
          if (!subscription) return;
          if (subscription.endpoint !== unregistered && !stored.retired.includes(subscription.endpoint)) {
            stored = { ...stored, retired: stored.retired.concat(subscription.endpoint).slice(-RETIRED_MEMORY) };
            await persist();
          }
          await platform.unsubscribe(subscription);
        });
      });
    },

    state(): PushState {
      return {
        permission: permissionState(),
        is_subscribed: stored.endpoint !== null,
        subscription_id: stored.subscription_id,
        is_asking: asking !== null,
      };
    },
  };

  const fallbacks: Record<string, unknown> = { isSupported: false, permission: "unsupported", canAsk: false };
  const guarded = {} as typeof api;
  for (const name of Object.keys(api) as Array<keyof typeof api>) {
    const method = api[name] as (...args: unknown[]) => unknown;
    (guarded as Record<string, unknown>)[name] = (...args: unknown[]) => {
      try {
        return method(...args);
      } catch {
        return fallbacks[name];
      }
    };
  }
  return guarded;
}

export type PushApi = ReturnType<typeof attachPush>;
