import type { Page } from "playwright-core";

export type Side = "mine" | "shared";

const switchBtn = (page: Page, side: Side) => page.locator(`[data-side-switch] [data-side="${side}"]`);

/** Waits until the Shelf screen shows `side` (the switch has that side pressed). */
export async function shelfSide(page: Page, side: Side): Promise<void> {
  await page.locator(`[data-side-switch] [data-side="${side}"][aria-pressed="true"]`).waitFor();
}

/** Taps the Shelf tab, then the switch if the remembered side is not `side`, and waits for that side. */
export async function openShelf(page: Page, side: Side): Promise<void> {
  await page.locator(".ak-tabbar").getByRole("button", { name: "Shelf" }).click();
  await switchBtn(page, side).waitFor();
  if ((await switchBtn(page, side).getAttribute("aria-pressed")) !== "true") await switchBtn(page, side).click();
  await shelfSide(page, side);
}

/** The Shelf tab on the Shared side (the old Shared tab). */
export const openShared = (page: Page) => openShelf(page, "shared");

/** The Shelf tab on the Mine side (the old Cellar tab). */
export const openMine = (page: Page) => openShelf(page, "mine");
