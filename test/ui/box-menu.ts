import type { Page } from "playwright-core";

/** Opens the "..." sheet of the box page and picks a row ("edit", "add", "put-in", "qr", "history", "delete"). */
export async function boxMenu(page: Page, row: "edit" | "add" | "put-in" | "qr" | "history" | "delete"): Promise<void> {
  await page.locator("[data-box-more]").click();
  await page.locator(`[data-menu="${row}"]`).click();
}
