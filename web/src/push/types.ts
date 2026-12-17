export type Permission = "default" | "granted" | "denied";
export type PermissionState = Permission | "unsupported" | "requires_install";

export interface BrowserSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  expirationTime: number | null;
  applicationServerKey: string | null;
  native?: unknown;
}

export interface SoftPromptTexts {
  title: string;
  body: string;
  allow_label: string;
  later_label: string;
}

export interface CanAskOptions {
  ask_after?: { page_views?: number; seconds?: number };
  wait_days?: number;
  max_prompts?: number;
}

export interface PushPlatform {
  supported(): boolean;
  permission(): Permission;
  requestPermission(): Promise<Permission>;
  inGesture(): boolean;
  isDeclarative(): boolean;
  register(path: string, scope: string | undefined): Promise<unknown>;
  ready(registration: unknown): Promise<void>;
  getSubscription(registration: unknown): Promise<BrowserSubscription | null>;
  subscribe(registration: unknown, applicationServerKey: string): Promise<BrowserSubscription>;
  unsubscribe(subscription: BrowserSubscription): Promise<void>;
  showSoftPrompt(texts: SoftPromptTexts, onAllow: () => void, onLater: () => void): () => void;
}

export interface PushState {
  permission: PermissionState;
  is_subscribed: boolean;
  subscription_id: string | null;
  is_asking: boolean;
}

export const PUSH_DEBUG_MESSAGES = {
  asking: "Idunio: asking the browser for the permission of notifications.",
  answered: (permission: string) => `Idunio: the browser answered ${permission} to the permission of notifications.`,
  subscribed: "Idunio: this browser is subscribed to web push; its address goes to Idunio with the next send.",
  subscribeFailed: (reason: string, message: string) => `Idunio: web push could not subscribe this browser (${reason}: ${message}).`,
  unsubscribeFailed: (message: string) => `Idunio: web push could not cancel the subscription of this browser (${message}).`,
} as const;

export const SERVICE_WORKER_WAIT_MS = 10_000;

export const CAN_ASK_DEFAULTS = { pageViews: 2, seconds: 20, waitDays: 7, maxPrompts: 3 } as const;
export const DAY_MS = 24 * 60 * 60 * 1000;
