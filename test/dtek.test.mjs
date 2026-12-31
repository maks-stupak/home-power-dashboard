import assert from "node:assert/strict";
import { test } from "node:test";
import { dtekReply } from "../src/dtek.mjs";

const address = JSON.stringify({
  city: "Test city",
  street: "Test street",
  house: "5",
});

test("DTEK uses the public form session and formats the requested building's outage", async (context) => {
  const mock = context.mock.method(
    globalThis,
    "fetch",
    async (url, options) => {
      if (url.endsWith("/shutdowns")) {
        return new Response('<meta content="form-token" name="csrf-token">', {
          headers: {
            "set-cookie": "session=public-form-session; Path=/; Secure",
          },
        });
      }
      assert.match(url, /\/ua\/ajax$/);
      assert.equal(options.method, "POST");
      assert.equal(options.headers.cookie, "session=public-form-session");
      assert.equal(options.headers["x-csrf-token"], "form-token");
      assert.equal(options.body.get("method"), "getHomeNum");
      assert.equal(options.body.get("data[1][value]"), "Test street");
      return Response.json({
        result: true,
        showCurOutageParam: true,
        updateTimestamp: "17:35 03.12.2026",
        data: {
          5: {
            sub_type: "Outage & repairs",
            start_date: "16:24 03.12.2026",
            end_date: "22:30 03.12.2026",
          },
          6: { end_date: "23:30 03.12.2026" },
        },
      });
    },
  );
  const text = await dtekReply(address);
  assert.equal(mock.mock.callCount(), 2);
  assert.match(text, /Outage &amp; repairs/);
  assert.match(text, /16:24 03.12.2026/);
  assert.match(text, /22:30 03.12.2026/);
  assert.match(text, /17:35 03.12.2026/);
  assert.doesNotMatch(text, /23:30/);
});

test("DTEK distinguishes a missing estimate from an unavailable portal", async (context) => {
  let blocked = false;
  const mock = context.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/shutdowns")) {
      return blocked
        ? new Response("<iframe></iframe>")
        : new Response('<meta name="csrf-token" content="form-token">', {
            headers: { "set-cookie": "session=example; Path=/" },
          });
    }
    return Response.json({
      result: true,
      data: [{ house_number: 5, start_date: "16:24 03.12.2026" }],
    });
  });
  assert.match(await dtekReply(undefined), /not set up/);
  assert.equal(mock.mock.callCount(), 0);
  assert.match(await dtekReply(address), /час відновлення не вказано/);
  assert.equal(mock.mock.callCount(), 2);
  blocked = true;
  const delays = [];
  const reply = await dtekReply(address, {
    pause: async (milliseconds) => delays.push(milliseconds),
  });
  assert.match(reply, /data is unavailable/);
  assert.equal(mock.mock.callCount(), 5);
  assert.deepEqual(delays, [500, 1000]);
});

test("DTEK follows an ordinary same-origin redirect and preserves the public form session", async (context) => {
  const calls = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url);
    if (calls.length === 1) {
      return new Response(null, {
        status: 302,
        headers: {
          location: "/ua/shutdowns?lang=ua",
          "set-cookie": "locale=ua; Path=/",
        },
      });
    }
    if (calls.length === 2) {
      assert.match(url, /shutdowns\?lang=ua$/);
      assert.equal(options.headers.cookie, "locale=ua");
      return new Response('<meta name="csrf-token" content="form-token">', {
        headers: { "set-cookie": "session=public-form-session; Path=/" },
      });
    }
    assert.match(url, /\/ua\/ajax$/);
    assert.equal(
      options.headers.cookie,
      "locale=ua; session=public-form-session",
    );
    assert.equal(options.headers.referer, calls[1]);
    return Response.json({ result: true, data: { 5: { end_date: "18:30" } } });
  });
  assert.match(await dtekReply(address), /18:30/);
  assert.equal(calls.length, 3);
});

test("DTEK does not follow a redirect away from the official provider or send the address there", async (context) => {
  const mock = context.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://other.example/" },
      }),
  );
  assert.equal(
    await dtekReply(address, { attempts: 1 }),
    "DTEK data is unavailable right now.",
  );
  assert.equal(mock.mock.callCount(), 1);
});

test("a provider rejection is retried instead of replacing the last known result", async (context) => {
  let fallbackCalls = 0;
  context.mock.method(globalThis, "fetch", async (url) =>
    url.endsWith("/shutdowns")
      ? new Response('<meta name="csrf-token" content="form-token">', {
          headers: { "set-cookie": "session=example; Path=/" },
        })
      : Response.json({ result: false }),
  );
  const value = await dtekReply(address, {
    attempts: 2,
    pause: async () => {},
    fallback: async () => {
      fallbackCalls++;
      return { result: true, data: { 5: { end_date: "18:30" } } };
    },
  });
  assert.equal(fallbackCalls, 1);
  assert.match(value, /18:30/);
});
