import { expect, test } from "playwright/test";

test("should list every independent motion-capture demonstration", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle("Octopose");
  await expect(page.getByRole("heading", { name: "Octopose" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Motion capture demos" })).toBeVisible();

  const demoTable = page.getByRole("table");
  await expect(demoTable.getByRole("row")).toHaveCount(6);
  await expect(demoTable.getByRole("link", { name: "Blendshapes" })).toHaveAttribute(
    "href",
    "/blendshapes",
  );
  await expect(demoTable.getByRole("link", { name: "Face Mesh", exact: true })).toHaveAttribute(
    "href",
    "/facemesh",
  );
  await expect(demoTable.getByRole("link", { name: "Face Mesh Calc" })).toHaveAttribute(
    "href",
    "/facemeshCalc",
  );
  await expect(demoTable.getByRole("link", { name: "Pose", exact: true })).toHaveAttribute(
    "href",
    "/pose",
  );
  await expect(demoTable.getByRole("link", { name: "Simple Face" })).toHaveAttribute(
    "href",
    "/simpleface",
  );
});
