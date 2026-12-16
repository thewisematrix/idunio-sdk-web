import { makeApi } from "./api.js";
import { Client } from "./client.js";
import { createBrowserPlatform } from "./platform-browser.js";

export const client = new Client(createBrowserPlatform);
export const api = makeApi(client);
