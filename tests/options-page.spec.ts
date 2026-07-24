import { test, expect } from "./fixtures";

test.describe("options page", () => {
  test("changing default gain persists to global settings", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options/options.html`);

    const slider = page.locator("#default-gain");
    await slider.fill("1.8");
    await slider.dispatchEvent("change");
    await page.waitForTimeout(300);

    const stored = await page.evaluate(async () => {
      const result = await chrome.storage.local.get("global");
      return result.global;
    });

    expect(stored?.defaultGain).toBeCloseTo(1.8, 1);
    await page.close();
  });

  test("clearing diagnostics empties the log", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options/options.html`);

    await page.evaluate(async () => {
      await chrome.storage.local.set({
        diagnosticLog: [{ ts: Date.now(), source: "test", level: "info", message: "hello" }],
      });
    });
    await page.reload();
    await expect(page.locator("#diagnostics-list li").first()).toBeVisible();

    await page.locator("#clear-diagnostics-btn").click();
    await page.waitForTimeout(300);
    await expect(page.locator("#diagnostics-empty")).toBeVisible();

    await page.close();
  });
});