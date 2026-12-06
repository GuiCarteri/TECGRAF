import assert from "node:assert/strict";
import { makeFixture } from "./fixtures/dlis.mjs";

async function pick(page, control, file) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    control.click(),
  ]);
  await chooser.setFiles(file);
}

export async function testDlisSelection(context, base, route) {
  const page = await context.newPage();
  const scripts = Promise.withResolvers();
  const writes = [];
  const viewer = route === "viewer";
  const valid = {
    name: "selection.DLIS",
    mimeType: "application/octet-stream",
    buffer: makeFixture({ wellName: "Selection QA", rows: 15 }),
  };
  try {
    page.on("request", (request) => {
      if (
        !["GET", "HEAD"].includes(request.method()) &&
        request.url().includes("/api/")
      )
        writes.push(request.url());
    });
    await page.route("**/*", async (request) => {
      if (request.request().resourceType() === "script") await scripts.promise;
      await request.continue();
    });
    await page.goto(base + "/" + route, { waitUntil: "commit" });
    await page.getByRole("status").filter({ hasText: "Carregando…" }).waitFor();
    assert.equal(await page.locator("input[type=file]:enabled").count(), 0);
    assert.equal(await page.locator(".upload-zone").count(), 0);
    scripts.resolve();

    const control = viewer
      ? page.getByRole("button", {
          name: "Selecionar arquivo DLIS",
          exact: true,
        })
      : page.getByText("Selecione seu arquivo DLIS", { exact: true });
    const alert = page.locator(".notice[role=alert]");
    const workerURL = "**/dlis.worker.ts?worker_file*";
    // Simulate a failed module load before the worker signals ready.
    await page.route(workerURL, (request) =>
      request.fulfill({
        contentType: "text/javascript",
        body: 'throw Error("startup test")',
      }),
    );
    await pick(page, control, valid);
    await alert
      .filter({ hasText: "iniciar o leitor" })
      .waitFor({ timeout: 8000 });
    await page.unroute(workerURL);

    await page.clock.install();
    await page.route(workerURL, (request) =>
      request.fulfill({
        contentType: "text/javascript",
        body: "// no ready signal",
      }),
    );
    const starting = page.waitForEvent("worker");
    await pick(page, control, valid);
    await starting;
    await page.clock.fastForward(16_000);
    await alert.filter({ hasText: "demorou demais" }).waitFor();
    await page.unroute(workerURL);

    // A worker can start successfully and then stop sending progress.
    await page.route(workerURL, (request) =>
      request.fulfill({
        contentType: "text/javascript",
        body: 'self.postMessage({ready:true}); self.onmessage=({data})=>self.postMessage({id:data.id,progress:"QA: lendo"})',
      }),
    );
    await pick(page, control, valid);
    await page.getByRole("status").filter({ hasText: "QA: lendo" }).waitFor();
    await page.clock.fastForward(61_000);
    await alert.filter({ hasText: "demorou demais" }).waitFor();
    await page.unroute(workerURL);

    const invalid = { ...valid, buffer: Buffer.from("invalid RP66 header") };
    for (let attempt = 0; attempt < 2; attempt++) {
      const worker = page.waitForEvent("worker");
      await pick(page, control, invalid);
      await worker;
      await alert.filter({ hasText: "RP66 V1" }).waitFor();
    }
    await pick(page, control, valid);
    if (viewer) {
      await page.locator(".track-plot canvas").nth(3).waitFor();
      await page.getByLabel("Track para seleção por índice").selectOption("GR");
      await page.getByRole("button", { name: "Fixar amostra" }).click();
      assert.match(
        await page.locator(".reading-value").innerText(),
        /80\s*gAPI/,
      );
      await page
        .getByRole("button", { name: "Metadados", exact: true })
        .click();
      await page
        .getByRole("dialog")
        .getByText("Selection QA", { exact: false })
        .first()
        .waitFor();
    } else {
      await page
        .getByRole("heading", { name: "Confirme os metadados" })
        .waitFor();
      assert.match(
        await page.locator(".step-line .current").innerText(),
        /Metadados/,
      );
      assert.equal(
        await page.getByLabel("Nome do poço").inputValue(),
        "Selection QA",
      );
      assert.equal(
        await page.getByLabel("Empresa confirmada").inputValue(),
        "Test only",
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Revisar publicação" })
          .isDisabled(),
        true,
      );
    }
    assert.deepEqual(writes, []);
    console.log(
      "PASS " +
        route +
        ": hydration, worker failure, timeout, retry and local DLIS data",
    );
  } finally {
    scripts.resolve();
    await page.close();
  }
}
