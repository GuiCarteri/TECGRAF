import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, parse } from "node:path";
import { makeFixture } from "./fixtures/dlis.mjs";

export async function testPublishedWell(page, base, well) {
  await page.goto(base + "/data-model");
  await page.waitForURL("**/wells");
  await page.locator("#model-well").selectOption({ label: well });
  const tree = page.locator(".model-relations");
  await page.getByRole("button", { name: "Expandir tudo" }).click();
  await tree.locator('[data-curve="GR"]').first().waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Recolher tudo" }).click();
  assert.equal(await tree.locator("[data-file]").count(), 0);
  await tree.locator('[data-level="well"] button').click();
  await tree.locator("[data-file]").first().waitFor();
  await page.getByRole("button", { name: "Tabela de curvas" }).click();
  await tree.getByRole("cell", { name: "gAPI", exact: true }).first().waitFor();
  const sample = {
    name: "private-tree.dlis",
    mimeType: "application/octet-stream",
    buffer: makeFixture({ wellName: "Private QA", catalogDetails: true }),
  };
  const input = page.locator(".model-import input:enabled");
  await input.setInputFiles(sample);
  await page.waitForFunction(
    () =>
      document.querySelector("#model-well")?.selectedOptions[0]?.textContent ===
      "Private QA",
  );
  await input.setInputFiles(sample);
  await page.waitForFunction(
    () => !document.querySelector(".model-import input").disabled,
  );
  await page.reload();
  await page.locator("#model-well").selectOption({ label: "Private QA" });
  assert.equal(await page.locator("[data-file]").count(), 1);
  console.log(
    "PASS modelo publicado e local, expansão, tabela, deduplicação e persistência.",
  );
}

export async function testRealWells(page, base, env) {
  const bundle = JSON.parse(await readFile(env.STRATA_TREE_REFERENCE, "utf8"));
  const groups = new Map();
  for (const file of bundle.files)
    for (const [index, lf] of file.logicalFiles.entries()) {
      if (!groups.has(lf.well)) groups.set(lf.well, []);
      groups.get(lf.well).push({ hash: file.hash, index, lf });
    }
  await page.goto(base + "/wells");
  const writes = [];
  page.on("request", (r) => {
    if (["POST", "PUT"].includes(r.method()) && r.url().includes("/api/"))
      writes.push(r.url());
  });
  for (const file of bundle.files) {
    await page
      .locator(".model-import input:enabled")
      .setInputFiles(join(env.STRATA_TREE_SAMPLES, file.name));
    await page
      .locator('[data-file="' + file.hash + '"]')
      .waitFor({ timeout: 45000 });
  }
  async function compare(tab) {
    for (const [well, rows] of groups) {
      await tab
        .locator("#model-well")
        .selectOption({ label: well || "Poço não informado" });
      await tab.getByRole("button", { name: "Expandir tudo" }).click();
      assert.equal(
        await tab.locator("[data-file]").count(),
        new Set(rows.map((r) => r.hash)).size,
      );
      for (const { hash, index, lf } of rows) {
        const branch = tab.locator(
          '[data-file="' + hash + '"] [data-lf="' + index + '"]',
        );
        assert.equal(
          await branch
            .locator(":scope > .flow-node .node-copy b")
            .textContent(),
          lf.name || "—",
        );
        const frames = await branch
          .locator("[data-frame]")
          .evaluateAll((nodes) =>
            nodes.map((node) => ({
              name: node.dataset.frame,
              curves: [...node.querySelectorAll("[data-curve]")].map((el) => ({
                name: el.querySelector("b").textContent,
                unit: el.querySelector("small").textContent,
              })),
            })),
          );
        const expected = lf.frames.map((f) => ({
          name: f.name,
          curves: f.curves.map((c) => ({
            name: c.name || "—",
            unit: c.unit || "—",
          })),
        }));
        const byName = (a, b) => a.name.localeCompare(b.name);
        assert.deepEqual(frames.sort(byName), expected.sort(byName));
      }
      console.log(
        "PASS árvore real",
        well,
        rows.length,
        rows
          .flatMap((r) => r.lf.frames)
          .reduce((s, f) => s + f.curves.length, 0),
      );
    }
  }
  await page.reload();
  await compare(page);
  assert.deepEqual(writes, []);
  const fresh = await page
    .context()
    .browser()
    .newContext({
      storageState: await page.context().storageState(),
      locale: "pt-BR",
      viewport: { width: 1500, height: 990 },
    });
  try {
    const tab = await fresh.newPage();
    await tab.goto(base + "/wells");
    await tab
      .locator(".model-import input:enabled")
      .setInputFiles(env.STRATA_TREE_REFERENCE);
    await compare(tab);
    if (env.STRATA_TREE_SCREENSHOT) {
      const selector = tab.locator("#model-well");
      const options = await selector.locator("option").allTextContents();
      await selector.selectOption({ label: options[0] });
      await selector.selectOption({ label: options.at(-1) });
      const before = await selector.inputValue();
      await tab.locator(".language-selector select").selectOption("en");
      await tab
        .getByRole("heading", { name: "Well Data Model", exact: true })
        .waitFor();
      assert.equal(await selector.inputValue(), before);
      await tab.locator(".language-selector select").selectOption("pt-BR");
      const positions = await tab
        .locator(".flow-headings > div")
        .evaluateAll((nodes) =>
          nodes.map((el) => el.getBoundingClientRect().x),
        );
      assert.ok(positions.every((x, i) => !i || x > positions[i - 1] + 60));
      const frame = tab.locator("[data-frame]").first();
      const curves = frame.locator("[data-curve]");
      const visible = await curves.count();
      const toggle = frame.locator(":scope > .flow-node button[aria-expanded]");
      await toggle.click();
      assert.equal(await curves.count(), 0);
      await toggle.click();
      assert.equal(await curves.count(), visible);
      await tab.screenshot({ path: env.STRATA_TREE_SCREENSHOT });
      await tab.setViewportSize({ width: 390, height: 844 });
      assert.ok(
        await tab.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      const diagram = tab.locator(".flow-viewport");
      await diagram.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
      });
      assert.ok(await diagram.evaluate((el) => el.scrollLeft > 0));
      const shot = parse(env.STRATA_TREE_SCREENSHOT);
      await tab.screenshot({
        path: join(shot.dir, shot.name + "-mobile" + shot.ext),
      });
      await tab.setViewportSize({ width: 1500, height: 990 });
      const hiddenCount = await frame.locator(".node-more").count();
      assert.equal(hiddenCount, 1);
      await frame.locator(".node-more").click();
      assert.ok((await curves.count()) > visible);
      const stored = tab.waitForResponse(
        (r) =>
          r.url().endsWith("/api/preferences") &&
          r.request().method() === "POST",
      );
      await tab.goto(base + "/account");
      await tab
        .locator("#settings")
        .getByLabel("Aparência")
        .selectOption("dark");
      assert.equal((await stored).status(), 204);
      await tab.goto(base + "/wells");
      await tab.locator("#model-well").selectOption({ label: options.at(-1) });
      await tab.locator(".flow-node[data-level=curve]").first().waitFor();
      assert.equal(
        await tab.locator("html").getAttribute("data-theme"),
        "dark",
      );
      await tab.screenshot({
        path: join(shot.dir, shot.name + "-escuro" + shot.ext),
      });
      // Restaura a preferência da conta usada pelas demais verificações.
      await tab.goto(base + "/account");
      const restored = tab.waitForResponse(
        (r) =>
          r.url().endsWith("/api/preferences") &&
          r.request().method() === "POST",
      );
      await tab
        .locator("#settings")
        .getByLabel("Aparência")
        .selectOption("system");
      assert.equal((await restored).status(), 204);
    }
  } finally {
    await fresh.close();
  }
}
