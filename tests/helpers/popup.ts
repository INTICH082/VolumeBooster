import type { BrowserContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";

export async function openPopupOnActiveTab(
  context: BrowserContext,
  extensionId: string,
  contentPage: Page,
): Promise<Page> {
  const popupPage = await context.newPage();
  await contentPage.bringToFront();
  await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popupPage.waitForTimeout(300);

  const stillDisabled = await popupPage.locator("#gain-slider").isDisabled();
  if (stillDisabled) {
    await contentPage.bringToFront();
    await popupPage.reload();
    await popupPage.waitForTimeout(300);
  }

  await expect(popupPage.locator("#gain-slider")).toBeEnabled({ timeout: 5000 });
  return popupPage;
}