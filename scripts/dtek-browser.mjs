import { chromium } from "playwright-core";

const pageUrl = "https://www.dtek-dnem.com.ua/ua/shutdowns";
const origins = new Set([
  "https://www.dtek-dnem.com.ua",
  "https://dtek-dnem.com.ua",
]);

export async function lookupInBrowser({ city, street }) {
  let browser;
  let stage = "launch";
  try {
    browser = await chromium.launch({ channel: "chrome", timeout: 15000 });
    const page = await browser.newPage();
    stage = "navigation";
    const navigation = await page.goto(pageUrl, {
      waitUntil: "commit",
      timeout: 25000,
    });
    if (!navigation?.ok())
      throw new Error(
        `DTEK browser page HTTP ${navigation?.status() ?? "unknown"}`,
      );
    if (!origins.has(new URL(page.url()).origin))
      throw new Error("DTEK browser redirected outside the provider");
    stage = "form session";
    const token = await page
      .locator('meta[name="csrf-token"]')
      .getAttribute("content", { timeout: 15000 });
    if (!token) throw new Error("DTEK browser form session unavailable");
    if (!origins.has(new URL(page.url()).origin))
      throw new Error("DTEK browser redirected outside the provider");
    stage = "address lookup";
    return await page.evaluate(
      async ({ token, city, street }) => {
        if (
          ![
            "https://www.dtek-dnem.com.ua",
            "https://dtek-dnem.com.ua",
          ].includes(location.origin)
        )
          throw new Error("DTEK browser redirected outside the provider");
        const response = await fetch("/ua/ajax", {
          method: "POST",
          redirect: "error",
          headers: {
            accept: "application/json",
            "x-csrf-token": token,
            "x-requested-with": "XMLHttpRequest",
          },
          body: new URLSearchParams({
            method: "getHomeNum",
            "data[0][name]": "city",
            "data[0][value]": city,
            "data[1][name]": "street",
            "data[1][value]": street,
          }),
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok)
          throw new Error(`DTEK browser HTTP ${response.status}`);
        return response.json();
      },
      { token, city, street },
    );
  } catch (error) {
    // Do not include URL, browser output or address details in the job log.
    const reason =
      error instanceof Error
        ? (error.message.match(
            /DTEK browser (?:page )?HTTP [1-5]\d{2}|net::ERR_[A-Z_]+/,
          )?.[0] ?? error.name)
        : "UnknownError";
    const failure = new Error(`DTEK browser ${stage} failed (${reason})`);
    failure.name = "DtekBrowserError";
    throw failure;
  } finally {
    await browser?.close();
  }
}
