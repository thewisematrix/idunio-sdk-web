import { byteLength, encode } from "./bytes.js";
import {
  API_KEY_HEADER,
  BATCH,
  DEBUG_MESSAGES,
  DEFAULT_ENDPOINT,
  GZIP_FROM_BYTES,
  LANDING_PARAMETER,
  LIBRARY,
  PAGE_HIDE_MAX_BYTES,
  PAGE_VIEW_COUNT,
  PAGE_VIEW_EVENT,
  QUEUE,
  RETRY,
  ROBOT_MARKERS,
  ROUTES,
  SEND_ORDER,
  SETTINGS_PATH,
  type Kind,
} from "./constants.js";
import { MemoryStore } from "./storage.js";
import type {
  ConsentStatus,
  Environment,
  HttpResponse,
  IdentifyOptions,
  Identifiers,
  InitOptions,
  InspectState,
  Navigation,
  Platform,
  Row,
  SettingsBody,
  Signatures,
  Store,
  StoredIdentity,
  StoredItem,
  TrackingStatus,
} from "./types.js";
import { isRobotAgent } from "./user-agent.js";
import { uuidv7 } from "./uuid.js";
import {
  checkChannel,
  checkEventLimits,
  checkIdentifiers,
  checkInitOptions,
  checkName,
  checkProperties,
  isPlainObject,
  type Problem,
} from "./validate.js";

type Listener = (payload: unknown) => void;

interface Batch {
  kind: Kind;
  rows: Row[];
  body: string;
  rawBytes: number;
}

type Outcome = { type: "ok" } | { type: "dropped" } | { type: "split" } | { type: "stop" } | { type: "retry" };

interface DrainOptions {
  pageHide?: boolean;
}

export type SentHook = (kind: Kind, rows: Row[], body: () => Promise<unknown>) => Promise<void> | void;

function iso(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

function parseRetryAfter(value: string | null, now: number): number | null {
  if (!value) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

function pathAndQuery(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export class Client {
  private platform: Platform | null = null;
  private listeners = new Map<string, Listener[]>();
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private debugOn = false;
  private robot = false;
  private configured = false;
  private tracking: TrackingStatus = "pending";
  private key = "";
  private endpoints: string[] = [DEFAULT_ENDPOINT];
  private endpointIndex = 0;
  private lastPageUrl = "";
  private lastPageKey = "";

  private store: Store | null = null;
  private active = false;
  private settingsFetched = false;
  private rows: Row[] = [];
  private fresh: Row[] | null = null;
  private bytes = 0;
  private anonymous: string | null = null;
  private known: Identifiers = {};
  private signatures: Signatures = {};
  private consents: Record<string, ConsentStatus> = {};
  private dropped = 0;
  private settings: SettingsBody | null = null;
  private etag: string | null = null;

  private stopped = false;
  private failures = 0;
  private timer: { handle: unknown; delay: number } | null = null;
  private retryTimer: unknown = null;
  private draining: Promise<void> | null = null;
  private again = false;

  private sentHooks: SentHook[] = [];
  private resetHooks: Array<() => Promise<void> | void> = [];
  private readyHooks: Array<() => Promise<void> | void> = [];
  private pageViewCount = 0;
  private storedPageViews: number | null = null;
  private initAt = 0;
  private pushSubscriptionId: string | null = null;
  private swPath = "/idunio-sw.js";
  private swScope: string | undefined;

  private readonly makePlatform: () => Platform;

  constructor(makePlatform: () => Platform) {
    this.makePlatform = makePlatform;
  }

  init(options: InitOptions): void {
    this.safe(() => {
      if (this.configured) return;
      this.debugOn = isPlainObject(options) && options.debug === true;
      const platform = (this.platform ??= this.makePlatform());
      for (const problem of checkInitOptions(options)) this.error(problem);
      if (!isPlainObject(options) || typeof options.key !== "string" || options.key.length === 0) return;
      const environment = platform.environment();
      if (!environment.has_window) {
        this.log(DEBUG_MESSAGES.noWindow);
        return;
      }
      this.configured = true;
      if (environment.webdriver || isRobotAgent(environment.user_agent, ROBOT_MARKERS)) {
        this.robot = true;
        this.log(DEBUG_MESSAGES.robot);
        return;
      }
      this.key = options.key;
      const given = options.endpoints && options.endpoints.length > 0 ? options.endpoints : [options.endpoint ?? DEFAULT_ENDPOINT];
      this.endpoints = given.map((entry) => entry.replace(/\/+$/, ""));
      this.tracking = options.tracking === "pending" ? "pending" : "granted";
      if (typeof options.service_worker_path === "string") this.swPath = options.service_worker_path;
      if (typeof options.service_worker_scope === "string") this.swScope = options.service_worker_scope;
      this.initAt = platform.now();
      this.lastPageUrl = environment.page.url;
      this.lastPageKey = pathAndQuery(environment.page.url);
      platform.onPageHide(() => this.pageHide());
      if (options.page_views === "auto") platform.onNavigation((navigation) => this.navigated(navigation));
      if (this.tracking === "granted") this.run(() => this.bootstrap(false));
    });
  }

  track(name: string, properties?: Record<string, unknown>): void {
    this.safe(() => {
      if (!this.accepting()) return;
      const problem = checkName(name) ?? checkProperties(properties);
      if (problem) return this.error(problem);
      this.record(name, properties, undefined);
    });
  }

  page(properties?: Record<string, unknown>): void {
    this.safe(() => {
      if (!this.accepting()) return;
      const problem = checkProperties(properties);
      if (problem) return this.error(problem);
      this.record(PAGE_VIEW_EVENT, properties, undefined);
    });
  }

  identify(identifiers: Identifiers, options?: IdentifyOptions): void {
    this.safe(() => {
      if (!this.accepting()) return;
      const problem = checkIdentifiers(identifiers);
      if (problem) return this.error(problem);
      const timestamp = this.platform!.now();
      const messageId = this.newId();
      const given = { ...identifiers };
      this.run(async () => {
        if (!this.accepting() || !this.active) return;
        if (Object.keys(given).some((type) => type in this.known && String(this.known[type]) !== String(given[type]))) {
          await this.doReset();
        }
        let changed = Boolean(options?.properties);
        const signatures = options?.signatures ?? {};
        for (const type of Object.keys(given)) {
          const value = given[type]!;
          if (!(type in this.known) || String(this.known[type]) !== String(value)) changed = true;
          this.known[type] = value;
          if (type in signatures) {
            if (JSON.stringify(this.signatures[type]) !== JSON.stringify(signatures[type])) changed = true;
            this.signatures[type] = signatures[type]!;
          }
        }
        if (!changed) return;
        await this.store!.setMeta("known", this.known);
        await this.store!.setMeta("signatures", this.signatures);
        const wire: Record<string, unknown> = { timestamp: iso(timestamp), message_id: messageId };
        if (options?.properties) wire.properties = options.properties;
        await this.enqueue("identifications", { wire, identity: this.snapshot() });
      });
    });
  }

  reset(): void {
    this.safe(() => {
      if (!this.accepting()) return;
      this.run(async () => {
        if (this.active) await this.doReset();
      });
    });
  }

  flush(): Promise<void> {
    try {
      if (!this.configured || this.robot) return Promise.resolve();
      return this.chain.then(() => this.requestDrain({})).catch(() => undefined);
    } catch {
      return Promise.resolve();
    }
  }

  setTracking(status: "granted" | "denied"): void {
    this.safe(() => {
      if (!this.configured || this.robot) return;
      if (status === "denied") {
        if (this.tracking === "denied") return;
        this.tracking = "denied";
        this.active = false;
        this.anonymous = null;
        this.known = {};
        this.signatures = {};
        this.rows = [];
        this.bytes = 0;
        this.cancelTimers();
        this.run(async () => {
          const store = this.store ?? (await this.openStore());
          await store.setMeta("tracking", "denied");
          await store.deleteMeta("anonymous_id");
          await store.deleteMeta("known");
          await store.deleteMeta("signatures");
          await store.clearItems();
        });
      } else if (status === "granted") {
        if (this.tracking === "granted" && this.active) return;
        this.tracking = "granted";
        this.run(async () => {
          if (!this.store) {
            await this.bootstrap(true);
          } else {
            await this.store.setMeta("tracking", "granted");
            await this.startSession();
          }
        });
      }
    });
  }

  getTracking(): TrackingStatus {
    return this.tracking;
  }

  setConsent(channel: string, status: ConsentStatus): void {
    this.safe(() => {
      if (!this.accepting()) return;
      const problem = checkChannel(channel, status);
      if (problem) return this.error(problem);
      const timestamp = this.platform!.now();
      const messageId = this.newId();
      this.run(async () => {
        if (!this.accepting() || !this.active) return;
        if (this.consents[channel] === status) return;
        this.consents[channel] = status;
        await this.store!.setMeta("consents", this.consents);
        await this.enqueue("channel_consents", {
          wire: { channel, status, timestamp: iso(timestamp), message_id: messageId },
          identity: this.snapshot(),
        });
      });
    });
  }

  getConsent(channel: string): ConsentStatus | "unset" {
    return this.consents[channel] ?? "unset";
  }

  on(event: string, callback: Listener): void {
    if (typeof callback !== "function") return;
    const list = this.listeners.get(event) ?? [];
    list.push(callback);
    this.listeners.set(event, list);
  }

  off(event: string, callback: Listener): void {
    const list = this.listeners.get(event);
    if (list) this.listeners.set(event, list.filter((entry) => entry !== callback));
  }

  debug(enabled: boolean): void {
    this.debugOn = enabled === true;
  }

  inspect(): InspectState {
    return {
      tracking: this.tracking,
      anonymous_id: this.anonymous,
      known_identifiers: { ...this.known },
      queue_items: this.rows.length,
      dropped_events: this.dropped,
      settings_version: this.settings?.settings_version ?? null,
      push_subscription_id: this.pushSubscriptionId,
    };
  }

  ready(): void {
    this.emit("ready", undefined);
  }

  async idle(): Promise<void> {
    let tail: Promise<void>;
    do {
      tail = this.chain;
      await tail;
    } while (tail !== this.chain);
  }

  internals() {
    return {
      platform: () => this.platform,
      settings: () => this.settings,
      emit: (event: string, payload: unknown) => this.emit(event, payload),
      error: (problem: Problem) => this.error(problem),
      log: (message: string) => this.log(message),
      snapshot: () => this.snapshot(),
      enqueue: (kind: Kind, item: StoredItem) => this.enqueue(kind, item),
      run: (task: () => Promise<void>) => this.run(task),
      newId: () => this.newId(),
      onSent: (hook: SentHook) => void this.sentHooks.push(hook),
      onReset: (hook: () => Promise<void> | void) => void this.resetHooks.push(hook),
      onReady: (hook: () => Promise<void> | void) => {
        this.readyHooks.push(hook);
        if (this.active) this.run(async () => void (await hook()));
      },
      key: () => this.key,
      serviceWorker: () => ({ path: this.swPath, scope: this.swScope }),
      endpoint: () => this.endpoint(),
      pageViews: () => (this.storedPageViews ?? 0) + this.pageViewCount,
      secondsSinceInit: () => (this.platform ? (this.platform.now() - this.initAt) / 1000 : 0),
      setPushSubscriptionId: (id: string | null) => {
        this.pushSubscriptionId = id;
      },
      anonymousType: () => this.settings?.anonymous_identity_type ?? null,
      store: () => this.store,
      accepting: () => this.accepting() && this.active,
    };
  }

  private safe(action: () => void): void {
    try {
      action();
    } catch {
      return;
    }
  }

  private accepting(): boolean {
    return this.configured && !this.robot && this.tracking === "granted";
  }

  private log(message: string): void {
    if (this.debugOn) this.platform?.log(message);
  }

  private error(problem: Problem): void {
    this.emit("error", problem);
  }

  private emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      try {
        listener(payload);
      } catch {
        continue;
      }
    }
  }

  private run(task: () => Promise<void>): void {
    this.pending += 1;
    this.chain = this.chain
      .then(task)
      .catch(() => undefined)
      .then(() => {
        this.pending -= 1;
      });
  }

  private newId(): string {
    const platform = this.platform!;
    return uuidv7(platform.now(), platform.randomBytes(10));
  }

  private endpoint(): string {
    return this.endpoints[this.endpointIndex % this.endpoints.length]!;
  }

  private snapshot(): StoredIdentity {
    return { anonymous: this.anonymous, known: { ...this.known }, signatures: { ...this.signatures } };
  }

  private async openStore(): Promise<Store> {
    let store = await this.platform!.openStore();
    if (!store) {
      this.log(DEBUG_MESSAGES.noIndexedDb);
      store = new MemoryStore();
    }
    this.store = store;
    return store;
  }

  private async bootstrap(override: boolean): Promise<void> {
    const store = await this.openStore();
    if (override) {
      await store.setMeta("tracking", "granted");
    } else if ((await store.getMeta("tracking")) === "denied") {
      this.tracking = "denied";
      return;
    }
    await this.startSession();
  }

  private async startSession(): Promise<void> {
    const store = this.store!;
    this.anonymous = ((await store.getMeta("anonymous_id")) as string | undefined) ?? null;
    this.known = ((await store.getMeta("known")) as Identifiers | undefined) ?? {};
    this.signatures = ((await store.getMeta("signatures")) as Signatures | undefined) ?? {};
    this.consents = ((await store.getMeta("consents")) as Record<string, ConsentStatus> | undefined) ?? {};
    this.dropped = ((await store.getMeta("dropped_events")) as number | undefined) ?? 0;
    if (this.storedPageViews === null) {
      const saved = await store.getMeta(PAGE_VIEW_COUNT);
      this.storedPageViews = typeof saved === "number" && Number.isFinite(saved) && saved > 0 ? saved : 0;
    }
    const saved = (await store.getMeta("settings")) as { body: SettingsBody; etag: string | null } | undefined;
    if (saved) {
      this.settings = saved.body;
      this.etag = saved.etag;
    }
    if (!this.anonymous) {
      this.anonymous = this.newId();
      await store.setMeta("anonymous_id", this.anonymous);
    }
    await this.reloadRows();
    this.active = true;
    if (!this.settingsFetched) {
      this.settingsFetched = true;
      await this.fetchSettings();
    }
    for (const hook of this.readyHooks) {
      try {
        await hook();
      } catch {
        continue;
      }
    }
    await this.landingClick();
    this.schedule(true);
  }

  private async landingClick(): Promise<void> {
    const platform = this.platform!;
    const url = platform.environment().page.url;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    const token = parsed.searchParams.get(LANDING_PARAMETER);
    if (!token) return;
    parsed.searchParams.delete(LANDING_PARAMETER);
    const clean = parsed.toString();
    this.lastPageUrl = clean;
    this.lastPageKey = pathAndQuery(clean);
    platform.replaceAddress?.(clean);
    await this.enqueue("message_interactions", {
      wire: { token, status: "clicked", via: "landing_page", timestamp: iso(platform.now()), message_id: this.newId() },
    });
  }

  private async fetchSettings(): Promise<void> {
    const platform = this.platform!;
    const base = this.endpoint();
    const headers: Record<string, string> = { [API_KEY_HEADER]: this.key };
    if (this.etag) headers["If-None-Match"] = this.etag;
    try {
      const response = await platform.fetch({ url: base + SETTINGS_PATH, method: "GET", headers, keepalive: false });
      if (response.status === 200) {
        const body = await response.json();
        if (isPlainObject(body)) {
          this.settings = body as unknown as SettingsBody;
          this.etag = response.header("etag");
          await this.store!.setMeta("settings", { body, etag: this.etag });
        }
      } else if (response.status === 401 || response.status === 403) {
        await this.fatal(response, base);
      }
    } catch {
      return;
    }
  }

  private async fatal(response: HttpResponse, base: string): Promise<boolean> {
    if (response.status === 401) {
      this.stop();
      this.error({ code: "invalid_key" });
      this.log(DEBUG_MESSAGES.invalidKey(base));
      return true;
    }
    if (response.status === 403 && (await this.errorCode(response)) === "ORIGIN_NOT_ALLOWED") {
      const origin = originOf(this.platform!.environment().page.url);
      this.stop();
      this.error({ code: "origin_not_allowed", origin });
      this.log(DEBUG_MESSAGES.originNotAllowed(origin));
      return true;
    }
    return false;
  }

  private stop(): void {
    this.stopped = true;
    this.cancelTimers();
  }

  private async errorCode(response: HttpResponse): Promise<string | null> {
    const body = await this.readBody(response);
    const error = isPlainObject(body) ? body.error : null;
    return isPlainObject(error) && typeof error.code === "string" ? error.code : null;
  }

  private async readBody(response: HttpResponse): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  private context(environment: Environment, referrer?: string): Record<string, unknown> {
    return {
      library: { name: LIBRARY.name, version: LIBRARY.version, dropped_events: this.dropped },
      device: { type: environment.device_type },
      os: { name: environment.os.name, version: environment.os.version },
      locale: environment.locale,
      time_zone: environment.time_zone,
      page: {
        url: environment.page.url,
        path: environment.page.path,
        referrer: referrer ?? environment.page.referrer,
        title: environment.page.title,
      },
      screen: { width: environment.screen.width, height: environment.screen.height },
    };
  }

  private record(name: string, properties: Record<string, unknown> | undefined, referrer: string | undefined): void {
    const platform = this.platform!;
    const timestamp = platform.now();
    const messageId = this.newId();
    const environment = platform.environment();
    if (name === PAGE_VIEW_EVENT) this.pageViewCount += 1;
    this.run(async () => {
      if (!this.accepting() || !this.active) return;
      if (name === PAGE_VIEW_EVENT) await this.store!.setMeta(PAGE_VIEW_COUNT, (this.storedPageViews ?? 0) + this.pageViewCount);
      const wire: Record<string, unknown> = {
        name,
        message_id: messageId,
        timestamp: iso(timestamp),
        context: this.context(environment, referrer),
      };
      if (properties !== undefined && properties !== null) wire.properties = properties;
      const identity = this.snapshot();
      const provisional: Record<string, unknown> = {
        ...wire,
        identifiers: this.identifiersOf(identity, this.settings?.anonymous_identity_type ?? "anonymous_id"),
        sent_at: iso(timestamp),
      };
      if (Object.keys(identity.signatures).length > 0) provisional.signatures = identity.signatures;
      const problem = checkEventLimits(provisional, byteLength(JSON.stringify(provisional)));
      if (problem) return this.error(problem);
      await this.enqueue("events", { wire, identity });
    });
  }

  private identifiersOf(identity: StoredIdentity, anonymousType: string | null): Identifiers {
    const identifiers: Identifiers = {};
    if (anonymousType && identity.anonymous) identifiers[anonymousType] = identity.anonymous;
    Object.assign(identifiers, identity.known);
    return identifiers;
  }

  private resolve(kind: Kind, item: StoredItem, sentAt: string): Record<string, unknown> | null {
    const out: Record<string, unknown> = { ...item.wire };
    const identity = item.identity;
    if (identity) {
      let identifiers = this.identifiersOf(identity, this.settings?.anonymous_identity_type ?? null);
      let signatures = identity.signatures;
      if (Object.keys(identifiers).length === 0) {
        identifiers = { ...this.known };
        signatures = this.signatures;
      }
      if (Object.keys(identifiers).length === 0) return null;
      out.identifiers = identifiers;
      const signed: Signatures = {};
      for (const type of Object.keys(identifiers)) {
        if (signatures[type] !== undefined) signed[type] = signatures[type]!;
      }
      if (Object.keys(signed).length > 0) out.signatures = signed;
    }
    if (ROUTES[kind].sentAt) out.sent_at = sentAt;
    return out;
  }

  private async enqueue(kind: Kind, item: StoredItem): Promise<void> {
    const now = this.platform!.now();
    const store = this.store!;
    const sized = this.resolve(kind, item, iso(now)) ?? item.wire;
    const bytes = byteLength(JSON.stringify(sized));
    const seq = await store.addItem({ kind, createdAt: now, bytes, item });
    const row: Row = { seq, kind, createdAt: now, bytes, item };
    this.rows.push(row);
    this.fresh?.push(row);
    this.bytes += bytes;
    const removed: number[] = [];
    while (this.rows.length > QUEUE.maxItems || this.bytes > QUEUE.maxBytes) {
      const oldest = this.rows.shift()!;
      this.bytes -= oldest.bytes;
      removed.push(oldest.seq);
    }
    if (removed.length > 0) {
      this.dropped += removed.length;
      await store.deleteItems(removed);
      await store.setMeta("dropped_events", this.dropped);
    }
    this.schedule();
  }

  private async reloadRows(): Promise<void> {
    const store = this.store!;
    this.fresh = [];
    const listed = await store.listItems();
    const listedSeqs = new Set(listed.map((row) => row.seq));
    const all = listed.concat((this.fresh ?? []).filter((row) => !listedSeqs.has(row.seq)));
    this.fresh = null;
    const cutoff = this.platform!.now() - QUEUE.maxAgeMs;
    const expired = all.filter((row) => row.createdAt < cutoff);
    if (expired.length > 0) {
      this.dropped += expired.length;
      await store.deleteItems(expired.map((row) => row.seq));
      await store.setMeta("dropped_events", this.dropped);
    }
    this.rows = expired.length > 0 ? all.filter((row) => row.createdAt >= cutoff) : all;
    this.bytes = this.rows.reduce((sum, row) => sum + row.bytes, 0);
  }

  private hasSendable(): boolean {
    const now = iso(this.platform!.now());
    return this.rows.some((row) => this.resolve(row.kind, row.item, now) !== null);
  }

  private cancelTimers(): void {
    const platform = this.platform;
    if (!platform) return;
    if (this.timer) platform.clearTimer(this.timer.handle);
    if (this.retryTimer) platform.clearTimer(this.retryTimer);
    this.timer = null;
    this.retryTimer = null;
  }

  private schedule(checkSendable = false): void {
    const platform = this.platform;
    if (!platform || !this.active || this.stopped || this.retryTimer) return;
    if (this.rows.length === 0 || (checkSendable && !this.hasSendable())) {
      if (this.timer) platform.clearTimer(this.timer.handle);
      this.timer = null;
      return;
    }
    const delay = this.rows.length >= BATCH.sendWhenQueued ? 0 : BATCH.sendEveryMs;
    if (this.timer && this.timer.delay <= delay) return;
    if (this.timer) platform.clearTimer(this.timer.handle);
    const handle = platform.setTimer(() => {
      this.timer = null;
      void this.requestDrain({});
    }, delay);
    this.timer = { handle, delay };
  }

  private requestDrain(options: DrainOptions): Promise<void> {
    if (!this.active || this.stopped) return Promise.resolve();
    if (this.draining) {
      this.again = true;
      return this.draining;
    }
    const run = async () => {
      try {
        await this.lockedDrain(options);
      } catch {
        return;
      } finally {
        this.draining = null;
        if (this.again) {
          this.again = false;
          void this.requestDrain({});
        } else {
          this.schedule(true);
        }
      }
    };
    this.draining = run();
    return this.draining;
  }

  private lockedDrain(options: DrainOptions): Promise<void> {
    const locked = this.platform!.lock("idunio-send", () => this.drain(options));
    return locked ?? this.drain(options);
  }

  private pageHide(): void {
    if (!this.active || this.stopped || !this.configured) return;
    const go = () => {
      void this.drain({ pageHide: true }).catch(() => undefined);
    };
    if (this.pending > 0) void this.chain.then(go);
    else go();
  }

  private async drain(options: DrainOptions): Promise<void> {
    if (this.stopped || !this.active) return;
    if (!options.pageHide) await this.reloadRows();
    let budget = options.pageHide ? PAGE_HIDE_MAX_BYTES : BATCH.maxRawBytes;
    for (const kind of SEND_ORDER) {
      let limit: number = BATCH.maxItems;
      for (;;) {
        if (this.stopped) return;
        const batch = this.takeBatch(kind, limit, Math.min(budget, BATCH.maxRawBytes));
        if (!batch) break;
        const outcome = await this.send(batch, options);
        if (outcome.type === "stop" || outcome.type === "retry") return;
        if (outcome.type === "split") {
          limit = Math.ceil(batch.rows.length / 2);
          continue;
        }
        if (options.pageHide) budget -= batch.rawBytes;
      }
    }
  }

  private takeBatch(kind: Kind, limit: number, maxBytes: number): Batch | null {
    const route = ROUTES[kind];
    const open = `{"${route.bodyKey}":[`;
    const sentAt = iso(this.platform!.now());
    const rows: Row[] = [];
    const parts: string[] = [];
    let size = byteLength(open) + 2;
    for (const row of this.rows) {
      if (row.kind !== kind) continue;
      if (rows.length >= limit) break;
      const wire = this.resolve(kind, row.item, sentAt);
      if (!wire) continue;
      const text = JSON.stringify(wire);
      const add = byteLength(text) + (rows.length > 0 ? 1 : 0);
      if (size + add > maxBytes) break;
      rows.push(row);
      parts.push(text);
      size += add;
    }
    if (rows.length === 0) return null;
    return { kind, rows, body: `${open}${parts.join(",")}]}`, rawBytes: size };
  }

  private async remove(rows: Row[]): Promise<void> {
    const gone = new Set(rows.map((row) => row.seq));
    this.rows = this.rows.filter((row) => !gone.has(row.seq));
    this.bytes = this.rows.reduce((sum, row) => sum + row.bytes, 0);
    await this.store!.deleteItems(Array.from(gone));
  }

  private async send(batch: Batch, options: DrainOptions): Promise<Outcome> {
    const platform = this.platform!;
    const base = this.endpoint();
    const headers: Record<string, string> = { [API_KEY_HEADER]: this.key, "Content-Type": "application/json" };
    let body = encode(batch.body);
    if (!options.pageHide && body.length >= GZIP_FROM_BYTES) {
      const zipped = platform.gzip(body);
      if (zipped) {
        try {
          body = await zipped;
          headers["Content-Encoding"] = "gzip";
        } catch {
          body = encode(batch.body);
        }
      }
    }
    let response: HttpResponse;
    try {
      response = await platform.fetch({
        url: base + ROUTES[batch.kind].path,
        method: "POST",
        headers,
        body,
        keepalive: options.pageHide === true,
      });
    } catch {
      return this.retry(options, null, true);
    }
    const status = response.status;
    if (status >= 200 && status < 300) {
      this.failures = 0;
      if (this.retryTimer) {
        platform.clearTimer(this.retryTimer);
        this.retryTimer = null;
      }
      await this.remove(batch.rows);
      let parsed: Promise<unknown> | undefined;
      const read = () => (parsed ??= this.readBody(response));
      for (const hook of this.sentHooks) {
        try {
          await hook(batch.kind, batch.rows, read);
        } catch {
          continue;
        }
      }
      return { type: "ok" };
    }
    if ((status === 401 || status === 403) && (await this.fatal(response, base))) return { type: "stop" };
    if (status === 413) {
      if (batch.rows.length > 1) return { type: "split" };
      await this.remove(batch.rows);
      this.error({ code: "event_too_large" });
      return { type: "dropped" };
    }
    if (status === 408 || status === 425 || status === 429 || status >= 500) {
      return this.retry(options, response, status >= 500);
    }
    const requestId = await this.requestId(response);
    await this.remove(batch.rows);
    this.error(requestId ? { code: "batch_rejected", request_id: requestId } : { code: "batch_rejected" });
    return { type: "dropped" };
  }

  private async requestId(response: HttpResponse): Promise<string | null> {
    const body = await this.readBody(response);
    const error = isPlainObject(body) ? body.error : null;
    if (isPlainObject(error) && typeof error.request_id === "string") return error.request_id;
    return response.header("x-request-id");
  }

  private retry(options: DrainOptions, response: HttpResponse | null, rotate: boolean): Outcome {
    if (options.pageHide) return { type: "retry" };
    const platform = this.platform!;
    if (rotate && this.endpoints.length > 1) this.endpointIndex = (this.endpointIndex + 1) % this.endpoints.length;
    const attempt = this.failures;
    this.failures += 1;
    let delay = platform.random() * Math.min(RETRY.capMs, RETRY.baseMs * 2 ** attempt);
    const advised = parseRetryAfter(response?.header("retry-after") ?? null, platform.now());
    if (advised !== null) delay = Math.max(delay, advised);
    if (this.timer) {
      platform.clearTimer(this.timer.handle);
      this.timer = null;
    }
    if (this.retryTimer) platform.clearTimer(this.retryTimer);
    this.retryTimer = platform.setTimer(() => {
      this.retryTimer = null;
      void this.requestDrain({});
    }, delay);
    return { type: "retry" };
  }

  private async doReset(): Promise<void> {
    const store = this.store!;
    this.anonymous = this.newId();
    this.known = {};
    this.signatures = {};
    await store.setMeta("anonymous_id", this.anonymous);
    await store.setMeta("known", this.known);
    await store.setMeta("signatures", this.signatures);
    for (const hook of this.resetHooks) {
      try {
        await hook();
      } catch {
        continue;
      }
    }
  }

  private navigated(navigation: Navigation): void {
    this.safe(() => {
      if (!this.accepting()) return;
      const key = pathAndQuery(navigation.url);
      if (key === this.lastPageKey) return;
      const referrer = this.lastPageUrl;
      this.lastPageKey = key;
      this.lastPageUrl = navigation.url;
      this.record(PAGE_VIEW_EVENT, undefined, referrer);
    });
  }
}
