import type { Page } from "playwright-core";

/** Picks a row of the + sheet on the Cellar ("New box", "Add item", "New shelf"). */
export async function addMenu(page: Page, row: "New box" | "Add item" | "New shelf"): Promise<void> {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: row, exact: true }).click();
  if (row === "New box") await page.locator("[data-box-form]").waitFor();
  if (row === "New shelf") await page.locator("[data-shelf-name]").waitFor();
}

/** Opens a shelf's sheet by tapping its name. */
export async function openShelfSheet(page: Page, shelf: string): Promise<void> {
  await page.locator("section.cellar-shelf").filter({ has: page.getByRole("heading", { name: shelf, exact: true }) }).getByRole("button", { name: shelf, exact: true }).click();
  await page.getByRole("dialog").waitFor();
}

/** Taps a shelf name and picks a row of its sheet ("Rename", "New box", "Move up", "Print labels", "Delete"...). */
export async function shelfMenu(page: Page, shelf: string, row: string): Promise<void> {
  await openShelfSheet(page, shelf);
  await page.getByRole("dialog").getByRole("button", { name: row, exact: true }).click();
}
