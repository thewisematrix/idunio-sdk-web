import type { Kind } from "./constants.js";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Identifiers = Record<string, string | number>;
export type Signature = string | { value: string; exp?: number };
export type Signatures = Record<string, Signature>;

export type TrackingStatus = "granted" | "denied" | "pending";
export type ConsentStatus = "granted" | "denied";

export interface InitOptions {
  key: string;
  endpoint?: string;
  endpoints?: string[];
  tracking?: "granted" | "pending";
  page_views?: "manual" | "auto";
  debug?: boolean;
  service_worker_path?: string;
  service_worker_scope?: string;
}

export interface IdentifyOptions {
  signatures?: Signatures;
  properties?: Record<string, unknown>;
}

export interface SdkError {
  code: string;
  field?: string;
  reason?: string;
  origin?: string;
  request_id?: string;
  message?: string;
}

export interface Environment {
  device_type: string;
  os: { name: string; version: string };
  browser: string;
  os_slug: string;
  locale: string;
  time_zone: string;
  page: { url: string; path: string; referrer: string; title: string };
  screen: { width: number; height: number };
  user_agent: string;
  webdriver: boolean;
  compression_stream: boolean;
  indexeddb: boolean;
  web_locks: boolean;
  has_window: boolean;
  standalone: boolean;
}

export interface HttpRequest {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: Uint8Array;
  keepalive: boolean;
}

export interface HttpResponse {
  status: number;
  header(name: string): string | null;
  json(): Promise<unknown>;
}

export interface StoredIdentity {
  anonymous: string | null;
  known: Identifiers;
  signatures: Signatures;
}

export interface StoredItem {
  wire: Record<string, unknown>;
  identity?: StoredIdentity;
}

export interface Row {
  seq: number;
  kind: Kind;
  createdAt: number;
  bytes: number;
  item: StoredItem;
}

export interface Store {
  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;
  addItem(row: Omit<Row, "seq">): Promise<number>;
  listItems(): Promise<Row[]>;
  deleteItems(seqs: number[]): Promise<void>;
  clearItems(): Promise<void>;
}

export interface Navigation {
  url: string;
  title: string;
}

export interface Platform {
  now(): number;
  random(): number;
  randomBytes(count: number): Uint8Array;
  setTimer(callback: () => void, milliseconds: number): unknown;
  clearTimer(handle: unknown): void;
  fetch(request: HttpRequest): Promise<HttpResponse>;
  openStore(): Promise<Store | null>;
  environment(): Environment;
  gzip(bytes: Uint8Array): Promise<Uint8Array> | null;
  lock<T>(name: string, task: () => Promise<T>): Promise<T> | null;
  onPageHide(callback: () => void): void;
  onNavigation(callback: (navigation: Navigation) => void): void;
  log(message: string): void;
  replaceAddress?(url: string): void;
}

export interface SettingsBody {
  settings_version: string;
  anonymous_identity_type: string | null;
  endpoints: string[];
  channels: Record<string, { is_enabled: boolean; vapid_public_key: string | null; consent_default: string }>;
}

export interface InspectState {
  tracking: TrackingStatus;
  anonymous_id: string | null;
  known_identifiers: Identifiers;
  queue_items: number;
  dropped_events: number;
  settings_version: string | null;
  push_subscription_id: string | null;
}
