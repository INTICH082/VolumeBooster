import { test, expect } from "./fixtures";

test.describe("extension loads", () => {
  test("service worker starts and manifest resolves i18n placeholders", async ({ context, extensionId }) => {
    expect(extensionId).toBeTruthy();

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    const title = await page.title();
    expect(title).not.toContain("__MSG_");
    expect(title.length).toBeGreaterThan(0);

    await page.close();
  });

  test("popup renders core controls", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    await expect(page.locator("#gain-slider")).toBeVisible();
    await expect(page.locator("#eq-bass")).toBeVisible();
    await expect(page.locator("#eq-mid")).toBeVisible();
    await expect(page.locator("#eq-treble")).toBeVisible();
    await expect(page.locator("#noise-gate-toggle")).toBeVisible();
    await expect(page.locator("#normalization-toggle")).toBeVisible();
    await expect(page.locator(".preset").first()).toBeVisible();

    const presetCount = await page.locator(".preset").count();
    expect(presetCount).toBe(5);

    await page.close();
  });

  test("options page renders diagnostics panel", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options/options.html`);

    await expect(page.locator("#diagnostics-list")).toBeAttached();
    await expect(page.locator("#captures-list")).toBeAttached();
    await expect(page.locator("#copy-diagnostics-btn")).toBeVisible();

    await page.close();
  });
});