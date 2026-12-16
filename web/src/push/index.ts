import { client } from "../default-client.js";
import { attachPush } from "./controller.js";
import { createBrowserPushPlatform } from "./platform.js";

const push = attachPush(client, createBrowserPushPlatform());

export const isSupported = push.isSupported;
export const permission = push.permission;
export const canAsk = push.canAsk;
export const showPrompt = push.showPrompt;
export const declinedSoftPrompt = push.declinedSoftPrompt;
export const subscribe = push.subscribe;
export const unsubscribe = push.unsubscribe;
export const state = push.state;

export type { CanAskOptions, PermissionState, PushState, SoftPromptTexts } from "./types.js";
