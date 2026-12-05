import { test, expect } from "@playwright/test";
test("local demo, target solve, analysis views and theme persistence", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByLabel("Emitter group", { exact: true }).locator("option"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Spectral power distribution" }),
  ).toBeVisible();
  const cct = page.getByRole("slider", { name: "Target CCT slider" });
  await cct.focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("button", { name: "Auto", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  for (const [view, heading] of [
    ["Target CCT", "Blackbody tracking"],
    ["Color & bins", "White-point gamut"],
    ["Visual response", "Photoreceptor sensitivity"],
    ["Driver", "Output setpoints"],
    ["Flicker", "Temporal light output"],
  ]) {
    await page
      .getByRole("navigation")
      .getByRole("button", { name: view, exact: true })
      .click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  await page.getByRole("button", { name: "Calculate PstLM" }).click();
  await expect(page.locator(".info strong")).toHaveText(/[\d.]+/);
  await page.getByRole("button", { name: "Use light mode" }).click();
  await page.reload();
  await expect(page.locator(".studio")).toHaveAttribute("data-theme", "light");
  expect(errors).toEqual([]);
});
