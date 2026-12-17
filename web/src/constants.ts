export const LIBRARY = { name: "idunio-web", version: "1.0.4" } as const;
export const DEFAULT_ENDPOINT = "https://ingest.idunio.com";
export const API_KEY_HEADER = "X-Api-Key";

export const BATCH = {
  maxItems: 1000,
  maxRawBytes: 1048576,
  sendWhenQueued: 20,
  sendEveryMs: 5000,
} as const;

export const GZIP_FROM_BYTES = 1024;
export const PAGE_HIDE_MAX_BYTES = 61440;
export const RETRY = { baseMs: 1000, capMs: 300000 } as const;
export const QUEUE = { maxItems: 5000, maxBytes: 5242880, maxAgeMs: 7 * 24 * 60 * 60 * 1000 } as const;

export const LIMITS = {
  nameMaxChars: 200,
  reservedPrefix: "idunio.",
  identifierTypePattern: /^[a-z][a-z0-9_]{0,63}$/,
  identifiersMax: 20,
  identifierValueMaxChars: 512,
  eventMaxBytes: 65536,
  maxDepth: 10,
  maxKeys: 500,
  textMaxBytes: 8192,
} as const;

export type Kind =
  | "identifications"
  | "channel_consents"
  | "push_permission_steps"
  | "push_web_subscriptions"
  | "push_web_unsubscriptions"
  | "service_workers"
  | "message_interactions"
  | "events";

export const SEND_ORDER: readonly Kind[] = [
  "identifications",
  "channel_consents",
  "push_permission_steps",
  "push_web_subscriptions",
  "push_web_unsubscriptions",
  "service_workers",
  "message_interactions",
  "events",
];

export const ROUTES: Record<Kind, { path: string; bodyKey: string; sentAt: boolean }> = {
  identifications: { path: "/v1/sdk/identifications", bodyKey: "identifications", sentAt: false },
  channel_consents: { path: "/v1/sdk/channel-consents", bodyKey: "consents", sentAt: false },
  push_permission_steps: { path: "/v1/sdk/push-permission-steps", bodyKey: "steps", sentAt: false },
  push_web_subscriptions: { path: "/v1/sdk/push-web/subscriptions", bodyKey: "subscriptions", sentAt: false },
  push_web_unsubscriptions: { path: "/v1/sdk/push-web/subscriptions/unregister", bodyKey: "subscriptions", sentAt: false },
  service_workers: { path: "/v1/sdk/service-workers", bodyKey: "service_workers", sentAt: false },
  message_interactions: { path: "/v1/sdk/message-interactions", bodyKey: "interactions", sentAt: false },
  events: { path: "/v1/batch", bodyKey: "events", sentAt: true },
};

export const SETTINGS_PATH = "/v1/sdk/settings";
export const CHANNELS = ["push_web", "push_mobile", "email", "sms", "whatsapp", "in_app"] as const;
export const CONSENT_STATUSES = ["granted", "denied"] as const;
export const INIT_OPTIONS = [
  "key",
  "endpoint",
  "endpoints",
  "tracking",
  "page_views",
  "debug",
  "service_worker_path",
  "service_worker_scope",
] as const;
export const ROBOT_MARKERS = ["bot", "crawler", "spider", "headlesschrome", "phantomjs", "lighthouse"] as const;
export const PAGE_VIEW_EVENT = "page_viewed";
export const PAGE_VIEW_COUNT = "page_view_count";

export const DEBUG_MESSAGES = {
  invalidKey: (endpoint: string) =>
    `Idunio: the key was not accepted by ${endpoint} (INVALID_API_KEY). A key works in one environment only: check that this key was created in the environment of this endpoint, or pass the matching endpoint to init.`,
  originNotAllowed: (origin: string) =>
    `Idunio: the origin ${origin} is not allowed by this key. Add this origin to the allowed origins of the key, or use a key that allows it.`,
  robot: "Idunio: a robot was detected, so nothing is created or sent.",
  noIndexedDb: "Idunio: IndexedDB is not available, so events are kept in memory only and are lost when the page closes.",
  noWindow: "Idunio: init() was called outside a browser and did nothing.",
} as const;

export const LANDING_PARAMETER = "idu_click";
