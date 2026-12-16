import type { Page } from "playwright-core";

/** Opens the lid of the box on screen if it is shut, then waits for the top view. A box left open stays open. */
export async function showInside(page: Page): Promise<void> {
  await page.locator(".box-hero [data-crate], .box-hero [data-inside]").first().waitFor();
  const lid = page.locator(".box-hero button[data-lid]");
  if (await lid.count()) await lid.click();
  await page.locator(".box-hero [data-inside]").waitFor();
}
