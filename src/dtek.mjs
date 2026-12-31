const ORIGIN = "https://www.dtek-dnem.com.ua";
const PAGE = `${ORIGIN}/ua/shutdowns`;
const origins = new Set([ORIGIN, "https://dtek-dnem.com.ua"]);
export const DTEK_UNAVAILABLE = "DTEK data is unavailable right now.";

class DtekUnavailable extends Error {}

/** @typedef {{ city: string, street: string, house: string }} Address */
/** @typedef {{ sub_type?: unknown, start_date?: unknown, end_date?: unknown, [key: string]: unknown }} House */
/** @typedef {{ result?: boolean, data?: Record<string, House> | House[], showCurOutageParam?: boolean, updateTimestamp?: unknown }} Lookup */

/** @param {unknown} value */
function asText(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** @param {string} raw */
function parseAddress(raw) {
  const { city, street, house } = JSON.parse(raw);
  const address = {
    city: asText(city),
    street: asText(street),
    house: asText(house),
  };
  if (Object.values(address).some((part) => !part))
    throw new Error("Invalid DTEK address");
  return address;
}

/** @param {string} html */
function publicFormToken(html) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/\bname\s*=\s*["']csrf-token["']/i.test(tag)) {
      return tag.match(/\bcontent\s*=\s*["']([A-Za-z0-9_+/=-]+)["']/i)?.[1];
    }
  }
}

/**
 * Follow ordinary HTTPS redirects on the provider's own site. Keep cookies
 * isolated by origin and never send the configured address to a redirect.
 * @param {AbortSignal} signal
 */
async function publicForm(signal) {
  let url = new URL(PAGE);
  /** @type {Map<string, Map<string, string>>} */
  const sessions = new Map();
  for (let redirects = 0; redirects <= 3; redirects++) {
    const session = sessions.get(url.origin) ?? new Map();
    sessions.set(url.origin, session);
    const cookies = [...session.values()].join("; ");
    const page = await fetch(url.href, {
      signal,
      redirect: "manual",
      ...(cookies ? { headers: { cookie: cookies } } : {}),
    });
    for (const raw of page.headers.getSetCookie()) {
      const cookie = raw.split(";", 1)[0];
      const name = cookie.slice(0, cookie.indexOf("="));
      if (name) session.set(name, cookie);
    }
    if (![301, 302, 303, 307, 308].includes(page.status)) {
      return { page, url, cookies: [...session.values()].join("; ") };
    }
    const location = page.headers.get("location");
    if (!location)
      throw new DtekUnavailable(
        `form HTTP ${page.status} missing redirect location`,
      );
    const target = new URL(location, url);
    if (!origins.has(target.origin) || target.username || target.password)
      throw new DtekUnavailable(
        `form HTTP ${page.status} redirects outside DTEK`,
      );
    console.info(`DTEK form HTTP ${page.status}: same-provider redirect`);
    await page.body?.cancel();
    url = target;
  }
  throw new DtekUnavailable("form redirect limit exceeded");
}

/** @param {Address} address */
async function lookup(address) {
  const signal = AbortSignal.timeout(10_000);
  const { page, url, cookies } = await publicForm(signal);
  if (!page.ok) throw new DtekUnavailable(`form HTTP ${page.status}`);
  const csrf = publicFormToken(await page.text());
  if (!csrf || !cookies)
    throw new DtekUnavailable("missing public form session");

  const body = new URLSearchParams({
    method: "getHomeNum",
    "data[0][name]": "city",
    "data[0][value]": address.city,
    "data[1][name]": "street",
    "data[1][value]": address.street,
  });
  const response = await fetch(`${url.origin}/ua/ajax`, {
    method: "POST",
    redirect: "manual",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      cookie: cookies,
      origin: url.origin,
      referer: url.href,
      "x-csrf-token": csrf,
      "x-requested-with": "XMLHttpRequest",
    },
    body,
    signal,
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("application/json")
  ) {
    throw new DtekUnavailable(
      `lookup HTTP ${response.status}, or non-JSON response`,
    );
  }
  return /** @type {Lookup} */ (await response.json());
}

/** @param {Lookup["data"]} data @param {string} houseNumber */
function findHouse(data, houseNumber) {
  if (!Array.isArray(data)) return data?.[houseNumber];
  const keys = ["num", "house_num", "house_number", "name", "id"];
  for (const house of data) {
    const number = keys
      .map((key) => house?.[key])
      .find((value) => value !== undefined && value !== null && value !== "");
    if (number !== undefined && String(number).trim() === houseNumber)
      return house;
    if (house?.[houseNumber]) return /** @type {House} */ (house[houseNumber]);
  }
}

/** @param {string} value */
function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/** @param {unknown} value */
function formatUpdatedAt(value) {
  const raw = asText(value);
  const numeric =
    typeof value === "number"
      ? value
      : /^\d{10,13}$/.test(raw)
        ? Number(raw)
        : 0;
  if (!numeric) return raw;
  const date = new Date(numeric < 1e12 ? numeric * 1000 : numeric);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** @param {Lookup} result @param {string} house */
function formatLookup(result, house) {
  if (result?.result !== true)
    throw new DtekUnavailable("provider rejected the address lookup");
  if (result.showCurOutageParam === false)
    return "DTEK did not publish current outage details.";
  const entry = findHouse(result.data, house);
  if (!entry)
    return "DTEK did not return a record for the configured building.";

  const reason = asText(entry.sub_type);
  const start = asText(entry.start_date);
  const end = asText(entry.end_date);
  const updated = formatUpdatedAt(result.updateTimestamp);
  const details =
    reason || start || end
      ? [
          "За даними ДТЕК, за вашою адресою в даний момент відсутня електроенергія.",
          ...(reason ? [`Причина — <b>${escapeHtml(reason)}</b>`] : []),
          ...(start ? [`Час початку — <b>${escapeHtml(start)}</b>`] : []),
          ...(end
            ? [`Орієнтовний час відновлення — <b>${escapeHtml(end)}</b>`]
            : ["Орієнтовний час відновлення не вказано."]),
        ]
      : ["ДТЕК не повідомляє про поточне відключення за цією адресою."];
  if (updated) details.push("", `Оновлено ДТЕК — ${escapeHtml(updated)}`);
  return details.join("\n");
}

/**
 * @param {string | undefined} rawAddress
 * @param {{ attempts?: number, pause?: (milliseconds: number) => Promise<void>, fallback?: (address: Address) => Promise<Lookup> }} [options]
 */
export async function dtekReply(
  rawAddress,
  {
    attempts = 3,
    fallback,
    pause = (ms) =>
      new Promise((resolve) => globalThis.setTimeout(resolve, ms)),
  } = {},
) {
  if (!rawAddress) return "DTEK address is not set up yet.";
  const address = parseAddress(rawAddress);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const load = attempt === attempts && fallback ? fallback : lookup;
      return formatLookup(await load(address), address.house);
    } catch (error) {
      const reason =
        error instanceof DtekUnavailable
          ? error.message
          : error instanceof Error
            ? error.name === "DtekBrowserError"
              ? error.message
              : error.name
            : "Unknown error";
      console.warn(`DTEK attempt ${attempt}/${attempts} failed: ${reason}`);
      if (attempt < attempts) await pause(500 * attempt);
    }
  }
  return DTEK_UNAVAILABLE;
}
