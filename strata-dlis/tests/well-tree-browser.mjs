import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { makeFixture } from "./fixtures/dlis.mjs";

export async function testPublishedWell(page, base, well) {
  await page.goto(base + "/data-model");
  await page.waitForURL("**/wells");
  await page.getByRole("button", { name: well, exact: true }).click();
  const tree = page.locator(".model-relations");
  await tree
    .locator('[data-curve="GR"]')
    .first()
    .waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Expandir tudo" }).click();
  assert.ok(await tree.locator('[data-curve="GR"]').first().isVisible());
  await page.getByRole("button", { name: "Recolher tudo" }).click();
  assert.equal(await tree.locator("details[open]").count(), 0);
  await page.getByRole("button", { name: "Tabela de curvas" }).click();
  await tree.getByRole("cell", { name: "gAPI", exact: true }).first().waitFor();
  const sample = {
    name: "private-tree.dlis",
    mimeType: "application/octet-stream",
    buffer: makeFixture({ wellName: "Private QA", catalogDetails: true }),
  };
  const input = page.locator(".model-import input:enabled");
  await input.setInputFiles(sample);
  await page
    .getByRole("heading", { name: "Private QA", exact: true })
    .waitFor();
  await input.setInputFiles(sample);
  await page.waitForFunction(
    () => !document.querySelector(".model-import input").disabled,
  );
  await page.reload();
  await page.getByRole("button", { name: "Private QA", exact: true }).click();
  assert.equal(await page.locator("details[data-file]").count(), 1);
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
      await tab.getByRole("button", { name: well || "—", exact: true }).click();
      await tab.getByRole("button", { name: "Expandir tudo" }).click();
      assert.equal(
        await tab.locator("details[data-file]").count(),
        new Set(rows.map((r) => r.hash)).size,
      );
      for (const { hash, index, lf } of rows) {
        const branch = tab.locator(
          '[data-file="' + hash + '"] [data-lf="' + index + '"]',
        );
        assert.equal(
          (await branch.locator(":scope > summary").innerText())
            .split(" · ")
            .slice(1)
            .join(" · ")
            .trim(),
          lf.name || "—",
        );
        const frames = await branch
          .locator("[data-frame]")
          .evaluateAll((nodes) =>
            nodes.map((node) => ({
              name: node.dataset.frame,
              curves: [...node.querySelectorAll("[data-curve]")].map((el) => ({
                name: el.querySelector("b").textContent,
                unit: el.querySelector("span").textContent,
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
      await tab.evaluate(() =>
        document
          .querySelectorAll("[data-frame]")
          .forEach((node, i) => (node.open = i === 0)),
      );
      await tab.screenshot({ path: env.STRATA_TREE_SCREENSHOT });
    }
  } finally {
    await fresh.close();
  }
}
