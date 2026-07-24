import { test, expect } from "./fixtures";
import { startTestServer } from "./helpers/local-server";

test.describe("settings persistence and content script attachment", () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;

  test.beforeAll(async () => {
    server = await startTestServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("content script attaches to a real audio element", async ({ context }) => {
    const contentPage = await context.newPage();
    await contentPage.goto(server.url);

    await expect(contentPage.locator("#test-audio")).toHaveAttribute(
      "data-sound-enhancer-attached",
      "true",
      { timeout: 10000 },
    );

    await contentPage.close();
  });

  test("moving the gain slider persists to storage", async ({ context, extensionId }) => {
    const contentPage = await context.newPage();
    await contentPage.goto(server.url);
    await expect(contentPage.locator("#test-audio")).toHaveAttribute(
      "data-sound-enhancer-attached",
      "true",
      { timeout: 10000 },
    );

    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    await contentPage.bringToFront();
    await popupPage.waitForTimeout(300);

    const slider = popupPage.locator("#gain-slider");
    await slider.fill("2.5");
    await slider.dispatchEvent("input");
    await popupPage.waitForTimeout(300);

    const origin = new URL(server.url).origin;
    const stored = await popupPage.evaluate(async (siteOrigin) => {
      const result = await chrome.storage.local.get(`site:${siteOrigin}`);
      return result[`site:${siteOrigin}`];
    }, origin);

    expect(stored?.gain).toBeCloseTo(2.5, 1);

    await popupPage.close();
    await contentPage.close();
  });

  test("clicking a preset applies its full settings snapshot", async ({ context, extensionId }) => {
    const contentPage = await context.newPage();
    await contentPage.goto(server.url);
    await expect(contentPage.locator("#test-audio")).toHaveAttribute(
      "data-sound-enhancer-attached",
      "true",
      { timeout: 10000 },
    );

    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    await contentPage.bringToFront();
    await popupPage.waitForTimeout(300);

    await popupPage.locator('.preset[data-preset="bass"]').click();
    await popupPage.waitForTimeout(300);

    const origin = new URL(server.url).origin;
    const stored = await popupPage.evaluate(async (siteOrigin) => {
      const result = await chrome.storage.local.get(`site:${siteOrigin}`);
      return result[`site:${siteOrigin}`];
    }, origin);

    expect(stored?.eq?.bass).toBe(10);
    expect(stored?.noiseGateEnabled).toBe(false);

    await popupPage.close();
    await contentPage.close();
  });
});