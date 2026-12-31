import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderDtek } from "../web/app/dashboard-view.mjs";

test("the address status and all its details share one disclosure", () => {
  const html = readFileSync(
    new URL("../web/app/index.html", import.meta.url),
    "utf8",
  );
  const card = html.match(
    /<section class="card" aria-labelledby="dtek-title">([\s\S]*?)<\/section>/,
  )?.[1];
  assert.ok(card);
  assert.equal((card.match(/<details\b/g) ?? []).length, 1);
  assert.match(
    card,
    /id="dtek-result"[\s\S]*?id="dtek-details"[\s\S]*?id="dtek-updated"/,
  );
});

test("all DTEK fields remain visible while retrying or showing a failed refresh", (context) => {
  const element = () => ({
    hidden: false,
    textContent: "",
    children: [],
    get childElementCount() {
      return this.children.length;
    },
    replaceChildren() {
      this.children = [];
    },
    append(...children) {
      this.children.push(...children);
    },
  });
  const ids = [
    "dtek-notice",
    "dtek-details",
    "dtek-extra",
    "dtek-updated",
    "dtek-loader",
    "dtek-refresh-status",
    "dtek-retry",
    "dtek-result",
  ];
  const elements = new Map(ids.map((id) => [id, element()]));
  globalThis.document = {
    getElementById: (id) => elements.get(id),
    createElement: element,
  };
  context.after(() => delete globalThis.document);
  const snapshot = {
    text: "Notice\nПричина — Maintenance\nОрієнтовний час відновлення — 18:30\nОновлено ДТЕК — 12:00",
    checkedAt: 1000,
  };
  renderDtek(snapshot, true, false, 1100);
  assert.equal(elements.get("dtek-result").hidden, false);
  assert.equal(elements.get("dtek-details").hidden, false);
  assert.match(elements.get("dtek-updated").textContent, /Last known/);
  assert.equal(elements.get("dtek-loader").hidden, false);
  assert.equal(elements.get("dtek-retry").hidden, true);
  renderDtek(snapshot, false, true, 1100);
  assert.equal(elements.get("dtek-details").childElementCount, 3);
  assert.equal(elements.get("dtek-retry").hidden, false);
  assert.match(
    elements.get("dtek-refresh-status").textContent,
    /last available/,
  );
  renderDtek(snapshot, false, false, 1100);
  assert.equal(elements.get("dtek-retry").hidden, true);
  assert.match(elements.get("dtek-updated").textContent, /^Checked/);
});
