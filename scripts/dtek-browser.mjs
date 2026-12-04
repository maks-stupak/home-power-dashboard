import { chromium } from "playwright-core";

const pageUrl = "https://www.dtek-dnem.com.ua/ua/shutdowns";

export async function lookupInBrowser({ city, street }) {
  const browser = await chromium.launch({ channel: "chrome", timeout: 5000 });
  try {
    const page = await browser.newPage();
    await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 7500 });
    const token = await page
      .locator('meta[name="csrf-token"]')
      .getAttribute("content", { timeout: 1000 });
    if (!token) throw new Error("DTEK browser form session unavailable");
    return await page.evaluate(
      async ({ token, city, street }) => {
        const response = await fetch("/ua/ajax", {
          method: "POST",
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
          signal: AbortSignal.timeout(4000),
        });
        if (!response.ok)
          throw new Error(`DTEK browser HTTP ${response.status}`);
        return response.json();
      },
      { token, city, street },
    );
  } finally {
    await browser.close();
  }
}
