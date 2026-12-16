function hex(byte: number): string {
  return (byte < 16 ? "0" : "") + byte.toString(16);
}

export function uuidv7(milliseconds: number, random: Uint8Array): string {
  const time = Math.max(0, Math.floor(milliseconds)).toString(16).padStart(12, "0").slice(-12);
  const versionAndRandomA = "7" + (random[0]! & 0x0f).toString(16) + hex(random[1]!);
  const variant = hex((random[2]! & 0x3f) | 0x80) + hex(random[3]!);
  let tail = "";
  for (let at = 4; at < 10; at += 1) tail += hex(random[at]!);
  return `${time.slice(0, 8)}-${time.slice(8)}-${versionAndRandomA}-${variant}-${tail}`;
}
