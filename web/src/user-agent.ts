export interface Agent {
  browser: string;
  osSlug: string;
  os: { name: string; version: string };
}

function dotted(text: string): string {
  return text.replace(/_/g, ".");
}

export function parseUserAgent(agent: string): Agent {
  let browser = "other";
  if (/Edg(e|A|iOS)?\//.test(agent)) browser = "edge";
  else if (/Firefox\/|FxiOS\//.test(agent)) browser = "firefox";
  else if (/Chrome\/|CriOS\//.test(agent)) browser = "chrome";
  else if (/Safari\//.test(agent)) browser = "safari";

  let osSlug = "other";
  let name = "Unknown";
  let version = "";
  let match: RegExpExecArray | null;
  if ((match = /(iPhone|iPad|iPod).*? OS (\d+[_.]\d+)/.exec(agent))) {
    osSlug = match[1] === "iPad" ? "ipados" : "ios";
    name = match[1] === "iPad" ? "iPadOS" : "iOS";
    version = dotted(match[2]!);
  } else if ((match = /Android (\d+(?:\.\d+)*)/.exec(agent))) {
    osSlug = "android";
    name = "Android";
    version = match[1]!;
  } else if ((match = /Windows NT (\d+\.\d+)/.exec(agent))) {
    osSlug = "windows";
    name = "Windows";
    version = match[1]!;
  } else if ((match = /Mac OS X (\d+[_.]\d+(?:[_.]\d+)?)/.exec(agent))) {
    osSlug = "macos";
    name = "macOS";
    version = dotted(match[1]!);
  } else if (/Linux|X11/.test(agent)) {
    osSlug = "linux";
    name = "Linux";
  }
  return { browser, osSlug, os: { name, version } };
}

export function isRobotAgent(agent: string, markers: readonly string[]): boolean {
  const lower = agent.toLowerCase();
  return markers.some((marker) => lower.includes(marker));
}
