// Optional DOM runner, like PLAYWRIGHT_MODULE: no server or external auth is used.
import { MessageChannel } from "node:worker_threads";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { JSDOM } = require(process.env.JSDOM_MODULE || "jsdom");
const viteRequire = createRequire(import.meta.resolve("vite"));
const { build } = viteRequire("esbuild");
const result = await build({
  entryPoints: ["tests/ui-controls-entry.tsx"],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"development"' },
});
const dom = new JSDOM(
  '<!doctype html><html lang="pt-BR"><body><div id="root"></div></body></html>',
  {
    url: "https://strata.test/login",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const { window } = dom;
const channels = [];
window.MessageChannel = class extends MessageChannel {
  constructor() {
    super();
    channels.push(this);
  }
};
const requests = [];
window.fetch = async (url, init) => {
  if (url === "/api/auth/config")
    return { ok: true, json: async () => ({ configured: true }) };
  requests.push({ url, body: JSON.parse(init.body) });
  return {
    ok: false,
    json: async () => ({ error: "AUTH_INVALID_CREDENTIALS" }),
  };
};
try {
  window.eval(result.outputFiles[0].text);
  const { act, mount } = window.strataTest;
  await mount();
  const doc = window.document;
  const select = doc.querySelector("select");
  const input = (type, text) => {
    const element = doc.querySelector(`input[type=${type}]`);
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set.call(element, text);
    element.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  await act(async () => {
    input("email", "person@example.test");
    input("password", "short1");
  });
  async function language(locale) {
    await act(async () => {
      select.value = locale;
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(doc.documentElement.lang, locale);
    assert.equal(doc.querySelector("#active-locale").textContent, locale);
    assert.equal(
      doc.querySelector("input[type=email]").value,
      "person@example.test",
    );
    assert.equal(doc.querySelector("input[type=password]").value, "short1");
  }
  for (const locale of ["en", "es", "zh-CN", "pt-BR"]) {
    await language(locale);
    assert.match(doc.cookie, new RegExp(`strata_locale=${locale}`));
  }
  assert.equal(doc.querySelector(".language-selector button"), null);
  await act(async () => {
    doc
      .querySelector("form.stack")
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/api/auth/login");
  assert.equal(requests[0].body.password, "short1");
  assert.equal(requests[0].body.email, "person@example.test");
  assert.match(
    doc.querySelector("[role=alert]").textContent,
    /E-mail ou senha inválidos/,
  );
  Object.defineProperty(doc, "cookie", {
    configurable: true,
    get() {
      return "";
    },
    set() {
      throw new Error("Cookies blocked");
    },
  });
  await language("en");
  assert.equal(window.location.href, "https://strata.test/login");
  const pendingCatalog = Promise.withResolvers();
  let catalogCalls = 0;
  window.fetch = async () => {
    catalogCalls++;
    await pendingCatalog.promise;
    return {
      ok: true,
      json: async () => ({
        files: [
          {
            id: "a",
            collection: "Volve",
            size: 1024,
            types: ["CBL"],
            original_name: "alpha.dlis",
          },
          {
            id: "b",
            collection: "ANP",
            size: 2048,
            types: ["USIT"],
            original_name: "beta.dlis",
          },
        ],
      }),
    };
  };
  await window.strataTest.mountLibrary();
  await act(async () => window.dispatchEvent(new window.Event("focus")));
  assert.equal(catalogCalls, 1);
  await act(async () => pendingCatalog.resolve());
  assert.equal(doc.querySelector(".loading-panels"), null);
  await act(async () => doc.querySelector(".analytics-toggle").click());
  const dashboard = () => doc.querySelector(".catalog-analytics");
  assert.equal(dashboard().querySelector("dd").textContent, "2");
  const search = doc.querySelector(".searchbox input");
  async function filter(text) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set.call(search, text);
      search.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
  }
  await filter("Volve");
  assert.equal(dashboard().querySelector("dd").textContent, "1");
  assert.equal(
    dashboard().querySelector("a").getAttribute("href"),
    "/viewer?file=a",
  );
  await filter("missing");
  assert.equal(dashboard(), null);
  await act(async () => doc.querySelector(".catalog-empty button").click());
  assert.equal(dashboard().querySelector("dd").textContent, "2");
  console.log(
    "PASS: dashboard toggle, charts and rankings follow search, empty state and filter reset",
  );
  const well = (usit) => ({
    version: 1,
    hash: "a".repeat(64),
    groups: [{ lf: 0, well: "Well A", curves: [], usit, cblVdl: null }],
  });
  await window.strataTest.mountWell(well(90), well(65));
  const panel = doc.querySelector("details.panel");
  await act(async () => {
    panel.open = true;
    panel.dispatchEvent(new window.Event("toggle"));
  });
  assert.match(panel.textContent, /90 \/ 100/);
  assert.match(panel.textContent, /65 \/ 100/);
  await window.strataTest.mountWell(well(90), null);
  assert.doesNotMatch(panel.textContent, /65 \/ 100/);
  console.log(
    "PASS: viewer distinguishes current scores, saved scores and legacy interpretations",
  );
  window.strataTest.unmount();
  console.log(
    "PASS: React language changes, immediate selection without reload, preserved inputs, login submission/errors and blocked-cookie handling (DOM emulation)",
  );
} finally {
  for (const channel of channels) {
    channel.port1.close();
    channel.port2.close();
  }
  window.close();
}
