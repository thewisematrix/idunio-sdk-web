import { randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

import { makeApi } from "../../src/api.js";
import { Client } from "../../src/client.js";
import { attachPush } from "../../src/push/controller.js";
import type { BrowserSubscription, Permission, PushPlatform } from "../../src/push/types.js";
import { createWorker } from "../../src/sw/worker.js";
import { activateStub, renderSnippet } from "../../src/snippet.js";
import { MemoryStore } from "../../src/storage.js";
import type { Environment, HttpRequest, HttpResponse, Navigation, Platform } from "../../src/types.js";
import { contract, expand, type Json } from "./contract.js";

export interface RecordedRequest {
  at_ms: number;
  method: string;
  url: string;
  headers: Record<string, string>;
  encoding: "identity" | "gzip";
  keepalive: boolean;
  rawBody: string;
  rawBytes: number;
}

interface Timer {
  id: number;
  at: number;
  callback: () => void;
}

export class Clock {
  now: number;
  readonly start: number;
  private timers: Timer[] = [];
  private sequence = 0;

  private readonly settle: () => Promise<void>;

  constructor(start: number, settle: () => Promise<void>) {
    this.now = start;
    this.start = start;
    this.settle = settle;
  }

  setTimer(callback: () => void, milliseconds: number): number {
    this.sequence += 1;
    this.timers.push({ id: this.sequence, at: this.now + Math.max(0, milliseconds), callback });
    return this.sequence;
  }

  clearTimer(id: number): void {
    this.timers = this.timers.filter((timer) => timer.id !== id);
  }

  clearAll(): void {
    this.timers = [];
  }

  async advance(milliseconds: number): Promise<void> {
    const target = this.now + milliseconds;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.timers = this.timers.filter((timer) => timer !== due);
      this.now = Math.max(this.now, due.at);
      due.callback();
      await this.settle();
    }
    this.now = target;
  }
}

interface Tab {
  client: Client;
  api: Json;
  hide: Array<() => void>;
  navigation: Array<(navigation: Navigation) => void>;
}

const BROWSER_ANSWERS: Record<string, Permission> = {
  browser_prompt_allow: "granted",
  browser_prompt_block: "denied",
  browser_prompt_dismiss: "default",
};

export class World {
  readonly clock: Clock;
  readonly requests: RecordedRequest[] = [];
  readonly settingsRequests: RecordedRequest[] = [];
  readonly logs: string[] = [];
  readonly errors: Json[] = [];
  readonly emitted: string[] = [];
  readonly pushActions: Json[] = [];
  readonly notifications: Array<{ title: string; tag: string; options: Json }> = [];
  readonly openedWindows: string[] = [];
  readonly focusedWindows: string[] = [];
  address: string | undefined;
  gesture = false;
  private pushState: Json;
  private softPrompt: { allow: () => void; later: () => void } | null = null;
  private activation: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  private browserPrompt: ((result: Permission) => void) | null = null;
  private readonly windows: string[];
  private readonly serviceWorker: Json;
  readonly returns: Record<string, unknown> = {};
  storageTouched = false;
  readonly store = new MemoryStore();
  env: Environment;
  private readonly settings: Json;
  private readonly randoms: number[];
  private randomAt = 0;
  private readonly server: Record<string, Json>;
  private readonly lockTails = new Map<string, Promise<void>>();
  private tabs = new Map<string, Tab>();
  private stub: Json = null;

  constructor(caseData: Json) {
    const setup = caseData.setup ?? {};
    this.env = { ...contract.default_environment, ...(setup.environment ?? {}) };
    this.settings = setup.settings === undefined ? contract.default_settings : setup.settings;
    this.randoms = setup.random ?? contract.clock.random_default;
    this.server = structuredClone(caseData.server ?? {});
    this.pushState = structuredClone(
      setup.push ?? { supported: false, permission: "default", request_permission_result: "default", subscription: null, next_subscription: null },
    );
    this.windows = setup.windows ?? [];
    this.serviceWorker = setup.service_worker ?? { scope: "https://shop.example.com/" };
    for (const [name, value] of Object.entries(setup.storage ?? {})) void this.store.setMeta(name, structuredClone(value));
    this.clock = new Clock(Date.parse(contract.clock.start), () => this.settle());
  }

  async settle(): Promise<void> {
    for (let round = 0; round < 4; round += 1) {
      for (const tab of this.tabs.values()) await tab.client.idle();
      for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
    }
  }

  nextRandom(): number {
    const value = this.randoms[this.randomAt % this.randoms.length]!;
    this.randomAt += 1;
    return value;
  }

  tab(name = "default"): Tab {
    let tab = this.tabs.get(name);
    if (!tab) {
      const hide: Array<() => void> = [];
      const navigation: Array<(navigation: Navigation) => void> = [];
      const client = new Client(() => this.platform(hide, navigation));
      client.on("error", (error) => this.errors.push(error as Json));
      const api = { ...makeApi(client), push: attachPush(client, this.pushPlatform()) };
      tab = { client, api, hide, navigation };
      this.tabs.set(name, tab);
    }
    return tab;
  }

  restart(): void {
    this.clock.clearAll();
    this.activation = [];
    this.browserPrompt = null;
    this.tabs = new Map();
    this.stub = null;
  }

  private platform(hide: Array<() => void>, navigation: Array<(navigation: Navigation) => void>): Platform {
    return {
      now: () => this.clock.now,
      random: () => this.nextRandom(),
      randomBytes: (count) => new Uint8Array(randomBytes(count)),
      setTimer: (callback, milliseconds) => this.clock.setTimer(callback, milliseconds),
      clearTimer: (handle) => this.clock.clearTimer(handle as number),
      fetch: (request) => this.fetch(request),
      openStore: async () => {
        this.storageTouched = true;
        return this.env.indexeddb ? this.store : null;
      },
      environment: () => structuredClone(this.env),
      gzip: (bytes) => (this.env.compression_stream ? Promise.resolve(new Uint8Array(gzipSync(bytes))) : null),
      lock: (name, task) => (this.env.web_locks ? this.lock(name, task) : null),
      onPageHide: (callback) => void hide.push(callback),
      onNavigation: (callback) => void navigation.push(callback),
      replaceAddress: (url) => {
        this.address = url;
        this.env = { ...this.env, page: { ...this.env.page, url } };
      },
      log: (message) => void this.logs.push(message),
    };
  }

  private convert(subscription: Json | null): BrowserSubscription | null {
    if (!subscription) return null;
    return {
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      expirationTime: subscription.expirationTime ?? null,
      applicationServerKey: subscription.application_server_key ?? null,
      native: subscription,
    };
  }

  private pushPlatform(): PushPlatform {
    const state = () => this.pushState;
    return {
      supported: () => state().supported === true,
      permission: () => state().permission as Permission,
      requestPermission: () => {
        this.pushActions.push({ action: "request_permission" });
        if (state().browser_prompt === "waits") {
          return new Promise<Permission>((resolve) => {
            this.browserPrompt = (result) => {
              state().permission = result;
              resolve(result);
            };
          });
        }
        state().permission = state().request_permission_result;
        return Promise.resolve(state().permission as Permission);
      },
      inGesture: () => this.gesture,
      isDeclarative: () => state().declarative === true,
      register: async () => ({}),
      ready: () => {
        if (state().worker === "installing") return new Promise<void>((resolve, reject) => void this.activation.push({ resolve, reject }));
        if (state().worker === "redundant") return Promise.reject(new Error("the installation of the service worker failed"));
        return Promise.resolve();
      },
      getSubscription: async () => this.convert(state().subscription),
      subscribe: async (_registration, key) => {
        if (state().worker === "installing") throw new Error("Subscription failed - no active Service Worker");
        const refused = state().subscribe_error;
        if (refused) throw Object.assign(new Error(refused.message), { name: refused.name });
        this.pushActions.push({ action: "subscribe", user_visible_only: true, application_server_key: key });
        state().subscription = { ...state().next_subscription, application_server_key: key };
        return this.convert(state().subscription)!;
      },
      unsubscribe: async () => {
        this.pushActions.push({ action: "unsubscribe" });
        state().subscription = null;
      },
      showSoftPrompt: (_texts, allow, later) => {
        this.softPrompt = { allow, later };
        return () => {
          this.softPrompt = null;
        };
      },
    };
  }

  private async serviceWorkerEvent(step: Json): Promise<void> {
    const worker = createWorker({
      now: () => this.clock.now,
      randomBytes: (count) => new Uint8Array(randomBytes(count)),
      fetch: (request) => this.fetch(request),
      openStore: async () => this.store,
      showNotification: async (title, options) => {
        this.notifications.push({ title, tag: String(options.tag), options });
      },
      matchWindows: async () =>
        this.windows.map((url) => ({
          url,
          focus: async () => {
            this.focusedWindows.push(url);
          },
        })),
      openWindow: async (url) => {
        this.openedWindows.push(url);
      },
      scope: this.serviceWorker.scope,
    });
    const shown = [...this.notifications].reverse().find((entry) => entry.tag === step.tag);
    const delivered = { tag: step.tag, data: shown?.options.data };
    if (step.sw === "install") await worker.install();
    else if (step.sw === "activate") await this.activate(worker);
    else if (step.sw === "redundant") this.redundant();
    else if (step.sw === "push") await worker.push(expand(step.payload), false);
    else if (step.sw === "notificationclick") await worker.click(delivered, step.action ?? "");
    else if (step.sw === "notificationclose") await worker.close(delivered);
    else throw new Error(`unsupported service worker event ${step.sw}`);
  }

  private async activate(worker: ReturnType<typeof createWorker>): Promise<void> {
    await worker.sync();
    this.pushState.worker = "active";
    const waiting = this.activation;
    this.activation = [];
    for (const { resolve } of waiting) resolve();
  }

  private redundant(): void {
    this.pushState.worker = "redundant";
    const waiting = this.activation;
    this.activation = [];
    for (const { reject } of waiting) reject(new Error("the installation of the service worker failed"));
  }

  private lock<T>(name: string, task: () => Promise<T>): Promise<T> {
    const previous = this.lockTails.get(name) ?? Promise.resolve();
    const run = previous.then(() => task());
    this.lockTails.set(
      name,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  private respond(route: string, items: number): Json {
    const script = this.server[route];
    let answer: Json;
    if (Array.isArray(script) && script.length > 0) answer = script.shift();
    else if (script && !Array.isArray(script) && script.always) answer = script.always;
    if (!answer) {
      answer =
        route === "GET /v1/sdk/settings"
          ? { status: 200, body: this.settings }
          : { status: 202, body: { accepted: "<count>", request_id: "req_ok" } };
    }
    return JSON.parse(JSON.stringify(answer).replace('"<count>"', String(items)));
  }

  private async fetch(request: HttpRequest): Promise<HttpResponse> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) headers[name] = value;
    const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    const gzipped = lower["content-encoding"] === "gzip";
    const buffer = request.body ? Buffer.from(request.body) : Buffer.alloc(0);
    const rawBuffer = gzipped ? gunzipSync(buffer) : buffer;
    const rawBody = rawBuffer.toString("utf8");
    const recorded: RecordedRequest = {
      at_ms: this.clock.now - this.clock.start,
      method: request.method,
      url: request.url,
      headers,
      encoding: gzipped ? "gzip" : "identity",
      keepalive: request.keepalive,
      rawBody,
      rawBytes: rawBuffer.length,
    };
    let items = 0;
    if (rawBody) {
      const parsed = JSON.parse(rawBody);
      const key = Object.keys(parsed)[0]!;
      items = Array.isArray(parsed[key]) ? parsed[key].length : 0;
    }
    if (route === "GET /v1/sdk/settings") this.settingsRequests.push(recorded);
    else this.requests.push(recorded);
    const answer = this.respond(route, items);
    if (answer.network_error) throw new Error("network failure");
    if (answer.delay_ms) await new Promise<void>((resolve) => this.clock.setTimer(resolve, answer.delay_ms));
    const answerHeaders = Object.fromEntries(Object.entries(answer.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]));
    return {
      status: answer.status,
      header: (name) => answerHeaders[name.toLowerCase()] ?? null,
      json: async () => answer.body,
    };
  }

  private stubOf(): Json {
    if (!this.stub) {
      const fakeWindow: Json = {};
      const fakeDocument = { createElement: () => ({}), head: { appendChild: () => undefined } };
      new Function("window", "document", renderSnippet({ version: "1.0.0", integrity: "sha384-test" }))(fakeWindow, fakeDocument);
      this.stub = fakeWindow.idunio;
    }
    return this.stub;
  }

  private callStub(path: string, args: Json[]): unknown {
    const stub = this.stubOf();
    const parts = path.split(".");
    let target: Json = stub;
    for (const part of parts) target = target == null ? undefined : target[part];
    return typeof target === "function" ? target(...args) : undefined;
  }

  private callApi(tab: Tab, path: string, args: Json[]): unknown {
    let target: Json = tab.api;
    for (const part of path.split(".")) target = target == null ? undefined : target[part];
    return typeof target === "function" ? target(...args) : undefined;
  }

  load(): void {
    const tab = this.tab();
    activateStub(this.stubOf(), tab.api as never, tab.client);
  }

  async run(step: Json, index?: number): Promise<void> {
    if (step.repeat !== undefined) {
      for (let at = 0; at < step.repeat; at += 1) await this.run(step.step, at);
      return;
    }
    if (step.advance_ms !== undefined) {
      await this.clock.advance(step.advance_ms);
      return;
    }
    if (step.event) {
      this.event(step.event);
      return;
    }
    if (step.browser) {
      const url = new URL(step.url);
      this.env = { ...this.env, page: { ...this.env.page, url: step.url, path: url.pathname, title: step.title ?? this.env.page.title } };
      for (const tab of this.tabs.values()) for (const callback of tab.navigation) callback({ url: step.url, title: this.env.page.title });
      return;
    }
    if (step.sw) {
      await this.serviceWorkerEvent(step);
      return;
    }
    if (typeof step.ui === "string" && step.ui.startsWith("browser_prompt_")) {
      const answer = this.browserPrompt;
      if (!answer) throw new Error("no browser prompt is open");
      this.browserPrompt = null;
      answer(BROWSER_ANSWERS[step.ui]!);
      return;
    }
    if (step.ui) {
      const prompt = this.softPrompt;
      if (!prompt) throw new Error("no soft prompt is open");
      this.gesture = step.gesture === true;
      try {
        if (step.ui === "soft_prompt_allow") prompt.allow();
        else prompt.later();
      } finally {
        this.gesture = false;
      }
      return;
    }
    if (step.call) {
      const args = expand(step.args ?? [], index);
      this.gesture = step.gesture === true;
      if (step.call === "on") args[1] = () => this.emitted.push(String(args[0]));
      const tab = this.tab(step.tab);
      let result: unknown;
      try {
        result = step.phase === "before_load" ? this.callStub(step.call, args) : this.callApi(tab, step.call, args);
      } finally {
        this.gesture = false;
      }
      if (step.label) this.returns[step.label] = result;
      return;
    }
    throw new Error(`unsupported step ${JSON.stringify(step)}`);
  }

  private event(name: string): void {
    if (name === "page_hide" || name === "visibility_hidden") {
      for (const tab of this.tabs.values()) for (const callback of tab.hide) callback();
    } else if (name === "restart") {
      this.restart();
    } else if (name === "load") {
      this.load();
    } else if (name !== "import") {
      throw new Error(`unsupported event ${name}`);
    }
  }
}
