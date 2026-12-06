import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export async function testLanding(page, base, directory) {
  await page.goto(base + "/");
  const demo = page.locator("#profile-demo");
  const interval = demo.locator(".log-head span");
  const before = await interval.textContent();
  await demo.getByRole("button", { name: "Ampliar" }).click();
  await page.waitForFunction(
    (value) => document.querySelector(".log-head span")?.textContent !== value,
    before,
  );
  const zoomed = await interval.textContent();
  await demo.locator("svg").scrollIntoViewIfNeeded();
  const bounds = await demo.locator("svg").boundingBox();
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height * 0.55,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height * 0.35,
    { steps: 8 },
  );
  await page.mouse.up();
  await page.waitForFunction(
    (value) => document.querySelector(".log-head span")?.textContent !== value,
    zoomed,
  );
  const slider = demo.getByRole("slider");
  await slider.focus();
  const initial = await slider.inputValue();
  await slider.press("ArrowRight");
  assert.notEqual(await slider.inputValue(), initial);
  if (directory) await mkdir(directory, { recursive: true });
  for (const locale of ["pt-BR", "en", "es"]) {
    await page.locator(".language-selector select").selectOption(locale);
    await page.waitForFunction(
      (value) => document.documentElement.lang === value,
      locale,
    );
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({colorScheme:theme, reducedMotion:"reduce"});
      assert.equal(await page.locator("header .theme-select").count(),0);
      await page.waitForFunction(v=>matchMedia("(prefers-color-scheme: "+v+")").matches,theme);
      if (directory) {
        await page.evaluate(() =>
          window.scrollTo({ top: 0, behavior: "instant" }),
        );
        await page.screenshot({
          path: join(directory, locale + "-" + theme + ".jpg"),
          animations: "disabled",
          quality: 64,
        });
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.locator(".hero-copy a[href=\"#catalog\"]").click();
  assert.equal(new URL(page.url()).hash, "#catalog");
  console.log(
    "PASS landing, drag, keyboard, zoom, catalog, mobile, PT/EN/ES and both themes.",
  );
}
