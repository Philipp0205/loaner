import type { Page } from "playwright-core";

/** Opens the virtual Loose stuff crate of a Cellar shelf (the first shelf unless a section locator is given) and waits for its screen. */
export async function openCellarLoose(page: Page, shelf = page.locator("section.cellar-shelf").first()): Promise<void> {
  await shelf.locator("[data-virtual-box]").click();
  await page.locator("[data-virtual-page='cellar']").waitFor();
}

/** Opens the Shared tab, then its virtual Loose stuff crate, and waits for that screen. */
export async function openShelfLoose(page: Page): Promise<void> {
  await page.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();
  await page.locator("[data-virtual-box]").click();
  await page.locator("[data-virtual-page='shelf']").waitFor();
}
