import { byteLength } from "./bytes.js";
import { CHANNELS, CONSENT_STATUSES, INIT_OPTIONS, LIMITS } from "./constants.js";
import type { SdkError } from "./types.js";

export type Problem = Omit<SdkError, "message">;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function checkName(name: unknown, allowReserved = false): Problem | null {
  const base = { code: "invalid_event", field: "name" };
  if (typeof name !== "string") return { ...base, reason: "invalid_format" };
  const length = Array.from(name).length;
  if (length < 1) return { ...base, reason: "too_short" };
  if (length > LIMITS.nameMaxChars) return { ...base, reason: "too_long" };
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return { ...base, reason: "control_characters" };
  if (!allowReserved && name.startsWith(LIMITS.reservedPrefix)) return { ...base, reason: "reserved_prefix" };
  return null;
}

export function checkProperties(properties: unknown): Problem | null {
  if (properties === undefined || properties === null) return null;
  if (!isPlainObject(properties)) return { code: "invalid_event", field: "properties", reason: "invalid_format" };
  return null;
}

interface Shape {
  depth: number;
  keys: number;
  longestText: number;
}

export function measure(value: unknown, depth: number, shape: Shape): void {
  if (Array.isArray(value)) {
    shape.depth = Math.max(shape.depth, depth);
    for (const item of value) measure(item, depth + 1, shape);
  } else if (isPlainObject(value)) {
    shape.depth = Math.max(shape.depth, depth);
    for (const key of Object.keys(value)) {
      shape.keys += 1;
      shape.longestText = Math.max(shape.longestText, byteLength(key));
      measure(value[key], depth + 1, shape);
    }
  } else if (typeof value === "string") {
    shape.longestText = Math.max(shape.longestText, byteLength(value));
  }
}

export function checkEventLimits(event: Record<string, unknown>, serializedBytes: number): Problem | null {
  const field = isPlainObject(event.properties) ? "properties" : "context";
  const base = { code: "invalid_event", field };
  if (serializedBytes > LIMITS.eventMaxBytes) return { ...base, reason: "too_large" };
  const shape: Shape = { depth: 0, keys: 0, longestText: 0 };
  measure(event, 1, shape);
  if (shape.depth > LIMITS.maxDepth) return { ...base, reason: "too_deep" };
  if (shape.keys > LIMITS.maxKeys) return { ...base, reason: "too_many" };
  if (shape.longestText > LIMITS.textMaxBytes) return { ...base, reason: "too_large" };
  return null;
}

export function checkIdentifiers(identifiers: unknown): Problem | null {
  const base = { code: "invalid_identifier" };
  if (!isPlainObject(identifiers)) return { ...base, field: "identifiers", reason: "invalid_format" };
  const types = Object.keys(identifiers);
  if (types.length === 0) return { ...base, field: "identifiers", reason: "required" };
  if (types.length > LIMITS.identifiersMax) return { ...base, field: "identifiers", reason: "too_many" };
  for (const type of types) {
    const field = `identifiers.${type}`;
    if (!LIMITS.identifierTypePattern.test(type)) return { ...base, field, reason: "invalid_format" };
    const value = identifiers[type];
    if (typeof value !== "string" && typeof value !== "number") return { ...base, field, reason: "invalid_format" };
    const text = String(value);
    if (text.length === 0) return { ...base, field, reason: "required" };
    if (Array.from(text).length > LIMITS.identifierValueMaxChars) return { ...base, field, reason: "too_long" };
  }
  return null;
}

export function checkChannel(channel: unknown, status: unknown): Problem | null {
  const base = { code: "invalid_consent", reason: "invalid_value" };
  if (!(CHANNELS as readonly unknown[]).includes(channel)) return { ...base, field: "channel" };
  if (!(CONSENT_STATUSES as readonly unknown[]).includes(status)) return { ...base, field: "status" };
  return null;
}

export function checkInitOptions(options: unknown): Problem[] {
  if (!isPlainObject(options)) return [{ code: "invalid_option", field: "options" }];
  const problems: Problem[] = [];
  for (const key of Object.keys(options)) {
    if (!(INIT_OPTIONS as readonly string[]).includes(key)) problems.push({ code: "invalid_option", field: key });
  }
  if (typeof options.key !== "string" || options.key.length === 0) problems.push({ code: "invalid_option", field: "key" });
  if (options.tracking !== undefined && options.tracking !== "granted" && options.tracking !== "pending") {
    problems.push({ code: "invalid_option", field: "tracking" });
  }
  if (options.page_views !== undefined && options.page_views !== "manual" && options.page_views !== "auto") {
    problems.push({ code: "invalid_option", field: "page_views" });
  }
  if (options.endpoint !== undefined && typeof options.endpoint !== "string") {
    problems.push({ code: "invalid_option", field: "endpoint" });
  }
  if (options.endpoints !== undefined && (!Array.isArray(options.endpoints) || options.endpoints.some((entry) => typeof entry !== "string"))) {
    problems.push({ code: "invalid_option", field: "endpoints" });
  }
  return problems;
}
