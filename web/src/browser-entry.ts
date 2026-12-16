import { makeApi } from "./api.js";
import { Client } from "./client.js";
import { createBrowserPlatform } from "./platform-browser.js";
import { attachPush } from "./push/controller.js";
import { createBrowserPushPlatform } from "./push/platform.js";
import { activateStub, takeOverQueue } from "./snippet.js";

const scope = window as unknown as { idunio?: unknown; idunioQueue?: unknown };
const queue = scope.idunio;
const client = new Client(createBrowserPlatform);
const api = { ...makeApi(client), push: attachPush(client, createBrowserPushPlatform()) };
scope.idunio = api;
activateStub(queue, api as never, client);
scope.idunioQueue = takeOverQueue(scope.idunioQueue, api as never);
