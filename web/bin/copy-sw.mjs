import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

export function copySw(folder, name, source) {
  if (!existsSync(source)) {
    throw new Error(`the service worker file ${source} does not exist; build the package first`);
  }
  mkdirSync(folder, { recursive: true });
  if (!statSync(folder).isDirectory()) throw new Error(`${folder} is not a folder`);
  const target = path.join(folder, name);
  copyFileSync(source, target);
  return target;
}
