import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { makeFixture } from "./fixtures/dlis.mjs";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || "playwright",
);
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const writes = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/api/**", (route) => {
  const r = route.request();
  if (!["GET", "HEAD"].includes(r.method()) || /hash=/.test(r.url()))
    writes.push(r.url());
  return route.fulfill({
    json: {
      user: { id: "qa", role: "publisher", name: "QA" },
      analyses: [],
      drafts: [],
    },
  });
});
const choose = (name, buffer) =>
  page
    .locator("#viewer-file")
    .setInputFiles({ name, mimeType: "application/octet-stream", buffer });
const plots = () =>
  page.waitForFunction(
    () => document.querySelectorAll(".track-plot canvas").length === 4,
  );
const section = (name) =>
  page.locator(".inspector summary").filter({ hasText: name }).first();
try {
  await page.goto("http://127.0.0.1:5180/viewer");
  await choose("invalid.DLiS", Buffer.alloc(92));
  await page.getByRole("alert").filter({ hasText: "RP66" }).waitFor();
  await choose("curves.DLIS", makeFixture({ rows: 510, catalogDetails: true }));
  await plots();
  await page.getByRole("heading", { name: "Resumo do arquivo" }).waitFor();
  await section("Tabela de canais").click();
  await page.getByLabel("Buscar canais").fill("GR");
  assert.equal(await page.locator(".inspector-scroll tbody tr").count(), 1);
  assert.equal(
    await page.locator(".inspector-scroll tbody td").last().textContent(),
    "-999.25",
  );
  await section("Amostras originais").click();
  await page.getByLabel("Ir para profundidade").fill("1040");
  await page.getByRole("button", { name: "Ir", exact: true }).click();
  await page
    .locator(".sample-viewport tr[data-selected=true]")
    .filter({ hasText: "-999.25" })
    .waitFor();
  assert.equal(
    await page
      .locator(".sample-viewport tr[data-selected=true] td")
      .first()
      .textContent(),
    "400",
  );
  assert.equal(await page.locator(".crosshair").count(), 4);
  assert.ok((await page.locator(".sample-viewport tr").count()) < 25);
  await page
    .locator(".track-plot canvas")
    .nth(1)
    .click({ position: { x: 30, y: 80 } });
  await page.waitForFunction(
    () =>
      document.querySelector(".inspector select")?.value.endsWith("/CBL") &&
      document.querySelector(".sample-viewport tr[data-selected=true]"),
  );
  const tableRow = await page
    .locator(".sample-viewport tr[data-selected=true] td")
    .allTextContents();
  assert.equal(
    Number(tableRow[3]),
    Math.fround(20 + 15 * Math.sin(Number(tableRow[0]) / 90)),
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar canal CSV" }).click();
  const csv = await readFile(await (await download).path(), "utf8");
  assert.equal(csv.trim().split("\r\n").length, 511);
  await page.locator(".language-selector select").selectOption("en");
  await page.getByRole("heading", { name: "File summary" }).waitFor();
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: theme });
    assert.ok(await page.locator(".sample-viewport").isVisible());
    const colors = await page
      .locator(".inspector")
      .evaluate((el) => [
        getComputedStyle(el).color,
        getComputedStyle(el).backgroundColor,
      ]);
    assert.notEqual(colors[0], colors[1]);
  }
  await page.locator(".language-selector select").selectOption("pt-BR");
  await page
    .locator("summary")
    .filter({ hasText: /^Publicar DLIS$/ })
    .click();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".standard-page input")).some(
      (i) => i.value === "Synthetic QA well",
    ),
  );
  assert.deepEqual(writes, []);
  await page.goto("http://127.0.0.1:5180/viewer");
  const bytes = await readFile(
    new URL("./fixtures/synthetic-inspector.dlis", import.meta.url),
  );
  await page.locator(".upload-zone").evaluate((el, bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], "mixed.DlIs"));
    el.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
  }, Array.from(bytes));
  await plots();
  await page.getByLabel("Arquivo lógico", { exact: true }).selectOption("0");
  await page
    .getByLabel("Frame de aquisição", { exact: true })
    .selectOption("1/0/REPEAT");
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".track-plot canvas").length === 1 &&
      document.querySelector(".track-source")?.textContent.includes("REPEAT"),
  );
  await page.getByLabel("Arquivo lógico", { exact: true }).selectOption("1");
  await plots();
  const jsonEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar metadados JSON" }).click();
  const meta = JSON.parse(
    await readFile(await (await jsonEvent).path(), "utf8"),
  );
  assert.equal(meta.logicalFiles[1].frames[0].sampleCount, 3);
  await section("Amostras originais").click();
  await page.locator(".sample-viewport tbody tr").first().waitFor();
  assert.equal(
    await page
      .locator(".sample-viewport tbody tr")
      .first()
      .locator("td")
      .nth(2)
      .textContent(),
    "1075",
  );
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS invalid file recovery, four real plots, virtual samples and cursor in both directions, raw CSV/JSON, scoped logical file, drop, PT/EN and light/dark, private publication preview",
  );
} finally {
  await browser.close();
}
