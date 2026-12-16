import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LIBRARY } from "../../src/constants.js";

const here = dirname(fileURLToPath(import.meta.url));
export const CONTRACT_DIR = join(here, "../../../contract");

export type Json = any;

export function readContract(path: string): Json {
  return JSON.parse(readFileSync(join(CONTRACT_DIR, path), "utf8"));
}

export const contract: Json = readContract("contract.json");

export interface CaseFile {
  name: string;
  data: Json;
}

export function loadCases(): CaseFile[] {
  return readdirSync(join(CONTRACT_DIR, "cases"))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({ name: file.slice(0, -5), data: readContract(`cases/${file}`) }));
}

export function expand(value: Json, index?: number): Json {
  if (Array.isArray(value)) {
    const out: Json[] = [];
    for (const entry of value) {
      if (entry && typeof entry === "object" && "$repeat" in entry) {
        for (let at = 0; at < entry.$repeat; at += 1) out.push(expand(entry.item, at));
      } else {
        out.push(expand(entry, index));
      }
    }
    return out;
  }
  if (value && typeof value === "object") {
    if ("$repeat" in value) {
      const out: Json[] = [];
      for (let at = 0; at < value.$repeat; at += 1) out.push(expand(value.item, at));
      return out;
    }
    if ("$pad" in value) return String(value.$pad.char).repeat(value.$pad.bytes);
    if ("$nest" in value) {
      let nested: Json = {};
      for (let level = 1; level < value.$nest; level += 1) nested = { a: nested };
      return nested;
    }
    if ("$keys" in value) {
      const out: Record<string, number> = {};
      for (let at = 0; at < value.$keys; at += 1) out[`k${at}`] = 1;
      return out;
    }
    const out: Record<string, Json> = {};
    for (const key of Object.keys(value)) out[key] = expand(value[key], index);
    return out;
  }
  if (typeof value === "string") {
    if (value === "{{i}}") return index ?? 0;
    if (value.includes("{{i}}")) return value.split("{{i}}").join(String(index ?? 0));
  }
  return value;
}

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function matches(expected: Json, actual: Json, bound: Map<string, string>, path = "$"): string | null {
  if (typeof expected === "string" && expected.startsWith("<") && expected.endsWith(">")) {
    const inner = expected.slice(1, -1);
    if (inner === "any") return actual === undefined ? `${path}: missing` : null;
    if (inner === "absent") return actual === undefined ? null : `${path}: must be absent`;
    if (inner === "uuidv7") return typeof actual === "string" && UUID_V7.test(actual) ? null : `${path}: not a UUIDv7: ${actual}`;
    if (inner === "rfc3339") return typeof actual === "string" && RFC3339.test(actual) ? null : `${path}: not RFC 3339`;
    if (inner === "hex 64") return typeof actual === "string" && /^[0-9a-f]{64}$/.test(actual) ? null : `${path}: not hex 64`;
    if (inner === "default-context") return matches(contract.default_context, actual, bound, path);
    if (inner === "library version") return actual === LIBRARY.version ? null : `${path}: expected the library version ${LIBRARY.version}, got ${actual}`;
    let match = /^uuidv7 as (\w+)(?: not same (\w+))?$/.exec(inner);
    if (match) {
      if (typeof actual !== "string" || !UUID_V7.test(actual)) return `${path}: not a UUIDv7: ${actual}`;
      const [, name, other] = match;
      if (other && bound.get(other) === actual) return `${path}: must differ from ${other}`;
      const known = bound.get(name!);
      if (known === undefined) {
        bound.set(name!, actual);
        return null;
      }
      return known === actual ? null : `${path}: ${name} changed from ${known} to ${actual}`;
    }
    match = /^same (\w+)$/.exec(inner);
    if (match) {
      const known = bound.get(match[1]!);
      if (known === undefined) return `${path}: ${match[1]} is not bound`;
      return known === actual ? null : `${path}: expected ${known} (${match[1]}), got ${actual}`;
    }
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return `${path}: not a list`;
    if (expected.length !== actual.length) return `${path}: ${actual.length} items, expected ${expected.length}`;
    for (let at = 0; at < expected.length; at += 1) {
      const problem = matches(expected[at], actual[at], bound, `${path}[${at}]`);
      if (problem) return problem;
    }
    return null;
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) return `${path}: not an object`;
    const wanted = Object.keys(expected).filter((key) => expected[key] !== "<absent>");
    const found = Object.keys(actual);
    for (const key of found) if (!(key in expected)) return `${path}: unexpected key ${key}`;
    for (const key of Object.keys(expected)) {
      if (expected[key] === "<absent>" && key in actual) return `${path}.${key}: must be absent`;
    }
    if (wanted.some((key) => !(key in actual))) {
      return `${path}: missing key ${wanted.find((key) => !(key in actual))}`;
    }
    for (const key of wanted) {
      const problem = matches(expected[key], actual[key], bound, `${path}.${key}`);
      if (problem) return problem;
    }
    return null;
  }
  return expected === actual ? null : `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
}

export function subset(expected: Json, actual: Json, path = "$"): string | null {
  if (expected === "<absent>") return actual === undefined ? null : `${path}: must be absent`;
  if (expected && typeof expected === "object" && !Array.isArray(expected)) {
    if (!actual || typeof actual !== "object") return `${path}: not an object`;
    for (const key of Object.keys(expected)) {
      const target = key.includes(".") ? key.split(".").reduce((value, part) => (value == null ? undefined : value[part]), actual) : actual[key];
      const problem = subset(expected[key], target, `${path}.${key}`);
      if (problem) return problem;
    }
    return null;
  }
  return JSON.stringify(expected) === JSON.stringify(actual) ? null : `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
}
