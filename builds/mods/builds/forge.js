// What every forge provider shares. No Herdr imports, so node can test it:
// `io` is { exec, readTextFile, home, fetch }.
//
// A provider is { id, label, interval, available(), list(filter, limit), home() }.
// `available` says whether this forge is set up; an unavailable one is never shown.
// Kept identical in the pulls and builds mods, so each installs on its own.

export function encodeQuery(params) {
  return params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
}

export function trimSlash(url) {
  return String(url || "").replace(/\/+$/, "");
}

function errorDetail(text) {
  try {
    const parsed = JSON.parse(text);
    const d = parsed?.message || parsed?.detail || parsed;
    return typeof d === "string" ? d : JSON.stringify(d);
  } catch {
    return text;
  }
}

async function check(res) {
  if (!res.ok) {
    let detail = "";
    try {
      detail = errorDetail(await res.text());
    } catch {
      // The status alone will have to do.
    }
    const error = new Error(`${res.status}${detail ? ` ${String(detail).replace(/\s+/g, " ").slice(0, 200)}` : ""}`);
    error.status = res.status;
    throw error;
  }
  return res;
}

export async function getJson(io, url, params, authorization) {
  const qs = params?.length ? `?${encodeQuery(params)}` : "";
  const res = await io.fetch(`${url}${qs}`, {
    headers: { Authorization: authorization, Accept: "application/json" },
  });
  return (await check(res)).json();
}

/** POSTs `body` as JSON. The reply isn't read: merges answer with nothing. */
export async function postJson(io, url, body, authorization) {
  const res = await io.fetch(url, {
    method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  await check(res);
}

/** `fn` over `items`, at most `n` at a time, settled like Promise.allSettled. */
export async function mapLimit(items, n, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return results;
}

/** Whether `gh` is installed and signed in. Reads its own config; no network. */
export async function ghAvailable(io) {
  try {
    return (await io.exec("gh", ["auth", "token"], { timeout: 10000 })).code === 0;
  } catch {
    return false;
  }
}

/** The logins in a `tea` config.yml. Only the flat `logins:` list is read. */
export function parseTeaLogins(text) {
  const logins = [];
  let inside = false;
  let current = null;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (/^[^\s-]/.test(line)) {
      inside = /^logins:/.test(line);
      current = null;
      continue;
    }
    if (!inside) continue;
    const m = /^\s*(-\s+)?([A-Za-z_]+):\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    if (m[1]) logins.push((current = {}));
    if (current) current[m[2]] = m[3].replace(/^(["'])(.*)\1$/, "$2");
  }
  return logins;
}

/** The Forgejo login to use: the named one, else tea's default, else the first. Null if none. */
export async function teaLogin(io, { login, configPath } = {}) {
  const paths = configPath
    ? [configPath]
    : [`${io.home()}/.config/tea/config.yml`, `${io.home()}/Library/Application Support/tea/config.yml`];
  for (const path of paths) {
    let text = null;
    try {
      text = await io.readTextFile(path);
    } catch {
      // Unreadable counts as not set up.
    }
    const usable = parseTeaLogins(text).filter((l) => l.url && l.token);
    const found = login ? usable.find((l) => l.name === login) : usable.find((l) => l.default === "true") ?? usable[0];
    if (found) return { url: trimSlash(found.url), token: found.token, user: found.user || null };
  }
  return null;
}

/** The `tod` CLI's config, with `api`, `web` and `configPath` overrides. Null if not set up. */
export async function todLogin(io, { api, web, configPath } = {}) {
  let text = null;
  try {
    text = await io.readTextFile(configPath || `${io.home()}/.config/tod/config`);
  } catch {
    // Unreadable counts as not set up.
  }
  const token = /^access-token=(.+)$/m.exec(text || "")?.[1]?.trim();
  const server = trimSlash(/^server-url=(.+)$/m.exec(text || "")?.[1]?.trim() || web);
  if (!token || !server) return null;
  return { token, web: trimSlash(web) || server, api: trimSlash(api) || `${server}/~api` };
}
