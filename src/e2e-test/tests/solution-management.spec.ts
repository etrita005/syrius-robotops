import { test, expect } from "../fixtures/test-fixture.js";
import {
  navigateToSolutions,
  createSolutionViaAPI,
  deleteSolutionViaAPI,
  openSolutionInWorkspace,
  addRobotViaAPI,
} from "../fixtures/test-fixture.js";

test.describe("Solution Management", () => {
  test.describe.configure({ mode: "serial" });

  const SOLUTION_NAME = "E2E Test Solution";
  let createdSolutionId: string | null = null;

  test.afterAll(async ({ apiURL }) => {
    if (createdSolutionId) {
      await deleteSolutionViaAPI(apiURL, createdSolutionId).catch(() => {});
    }
  });

  test("TC-E2E-SOL-008: a downloaded ZIP can be imported as a copy with its robots", async ({ appPage, apiURL }, testInfo) => {
    const name = "ZIP Round Trip";
    const original = await createSolutionViaAPI(apiURL, name, "Round-trip description");
    let importedId: string | undefined;
    try {
      const robot = await addRobotViaAPI(apiURL, original.id, "192.0.2.53:2222");
      await appPage.reload({ waitUntil: "domcontentloaded" });
      await navigateToSolutions(appPage);
      const card = appPage.locator("div").filter({ has: appPage.getByRole("heading", { name, exact: true }) })
        .filter({ has: appPage.getByRole("button", { name: "Open", exact: true }) }).last();
      const exportButton = card.getByRole("button", { name: "Export", exact: true });
      await expect(exportButton).toBeVisible();
      const [download] = await Promise.all([
        appPage.waitForEvent("download"),
        exportButton.click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/\.zip$/);
      const zipPath = testInfo.outputPath("round-trip.zip");
      await download.saveAs(zipPath);

      await appPage.getByRole("button", { name: "Import solution", exact: true }).click();
      const dialog = appPage.getByRole("dialog");
      await dialog.locator('input[type="file"]').setInputFiles(zipPath);
      await expect(dialog.getByText("A solution with the same ID already exists.")).toBeVisible();
      const [response] = await Promise.all([
        appPage.waitForResponse((res) => res.url().endsWith("/api/solutions/import") && res.request().method() === "POST"),
        dialog.getByRole("button", { name: "Continue", exact: true }).click(),
      ]);
      expect(response.ok()).toBeTruthy();
      const { solution } = await response.json();
      importedId = solution.id;
      expect(solution).toMatchObject({ name, description: "Round-trip description" });
      expect(importedId).not.toBe(original.id);
      await expect(dialog).toBeHidden();

      for (const id of [original.id, importedId]) {
        const robots = await appPage.request.get(`${apiURL}/api/solutions/${id}/robots`);
        expect(robots.ok()).toBeTruthy();
        expect(await robots.json()).toEqual([expect.objectContaining({ id: robot.id, address: "192.0.2.53", port: 2222 })]);
      }
    } finally {
      if (importedId && importedId !== original.id) await deleteSolutionViaAPI(apiURL, importedId);
      await deleteSolutionViaAPI(apiURL, original.id);
    }
  });

  test("TC-E2E-SOL-001: Solution selector renders with Create button", async ({
    appPage,
  }) => {
    await navigateToSolutions(appPage);
    await expect(
      appPage.getByRole("heading", { name: "Solutions" })
    ).toBeVisible();
    await expect(
      appPage.getByRole("button", { name: "Create solution" })
    ).toBeVisible();
    await expect(
      appPage.getByRole("button", { name: "Import solution" })
    ).toBeVisible();
  });

  test("TC-E2E-SOL-002: Create solution via UI modal", async ({
    appPage,
  }) => {
    await navigateToSolutions(appPage);
    await appPage.getByRole("button", { name: "Create solution" }).click();

    const modal = appPage.getByRole("dialog");
    await expect(modal).toBeVisible();
    await expect(modal.getByText("Create solution")).toBeVisible();

    await modal.getByLabel("Name").fill(SOLUTION_NAME);
    await modal.getByLabel("Description").fill("E2E test description");

    const createButton = modal.getByRole("button", { name: "Create" });
    await createButton.click();
    await appPage.waitForTimeout(1000);

    // After creating, we should be in the workspace view
    await expect(
      appPage.getByRole("heading", { name: "Robots" })
    ).toBeVisible({ timeout: 5000 });
  });

  test("TC-E2E-SOL-003: Open solution enters workspace", async ({
    appPage,
    apiURL,
  }) => {
    const meta = await createSolutionViaAPI(apiURL, "SolForOpening", "Temp");
    try {
      await appPage.reload({ waitUntil: "domcontentloaded" });
      await appPage.waitForSelector("header", { timeout: 10000 });
      await navigateToSolutions(appPage);
      await appPage.waitForTimeout(1000);
      await appPage.getByRole("button", { name: "SOLUTIONS" }).waitFor({ timeout: 3000 }).catch(() => {}); // title may be in header
      const button = appPage.locator("div").filter({ hasText: "SolForOpening" }).filter({ has: appPage.getByRole("button", { name: "Open" }) }).first().getByRole("button", { name: "Open" }).first();
      await button.click({ timeout: 10000 });
      await appPage.waitForTimeout(500);

      await expect(appPage.getByText("No robots yet")).toBeVisible();
      await expect(
        appPage.getByText("Add robots to this solution to manage them.")
      ).toBeVisible();
    } finally {
      await deleteSolutionViaAPI(apiURL, meta.id).catch(() => {});
    }
  });

  test("TC-E2E-SOL-004: Back to solution selector from workspace", async ({
    appPage,
    apiURL,
  }) => {
    const meta = await createSolutionViaAPI(apiURL, "TempWorkspace", "Test");
    try {
      await appPage.reload({ waitUntil: "domcontentloaded" });
      await appPage.waitForSelector("header", { timeout: 10000 });
      await navigateToSolutions(appPage);
      await appPage.waitForTimeout(1000);
      const button = appPage.locator("div").filter({ hasText: "TempWorkspace" }).filter({ has: appPage.getByRole("button", { name: "Open" }) }).first().getByRole("button", { name: "Open" }).first();
      await button.click({ timeout: 10000 });
      await appPage.waitForTimeout(500);

      await appPage.locator(".cds--breadcrumb-item").filter({ hasText: "Solutions" }).click();
      await appPage.waitForTimeout(500);

      await expect(
        appPage.getByRole("heading", { name: "Solutions" })
      ).toBeVisible();
    } finally {
      await deleteSolutionViaAPI(apiURL, meta.id).catch(() => {});
    }
  });

  test("TC-E2E-SOL-005: Create solution via API then open in UI", async ({
    appPage,
    apiURL,
  }) => {
    const meta = await createSolutionViaAPI(apiURL, "API Created Solution", "From API");

    await appPage.reload({ waitUntil: "domcontentloaded" });
    await appPage.waitForSelector("header", { timeout: 10000 });
    await navigateToSolutions(appPage);
    await appPage.waitForTimeout(1000);
    await appPage.getByPlaceholder("Search solutions...").fill("API Created");
    await appPage.waitForTimeout(300);

    await expect(
      appPage.getByText("API Created Solution").first()
    ).toBeVisible({ timeout: 5000 });

    await deleteSolutionViaAPI(apiURL, meta.id).catch(() => {});
  });

  test("TC-E2E-SOL-006: Solution search filters results", async ({
    appPage,
    apiURL,
  }) => {
    const meta = await createSolutionViaAPI(apiURL, "SearchableSol42", "Filter test");

    await appPage.reload({ waitUntil: "domcontentloaded" });
    await appPage.waitForSelector("header", { timeout: 10000 });
    await navigateToSolutions(appPage);
    await appPage.waitForTimeout(1000);
    await appPage.getByPlaceholder("Search solutions...").fill("Searchable");
    await appPage.waitForTimeout(500);

    await expect(
      appPage.getByText("SearchableSol42").first()
    ).toBeVisible({ timeout: 10000 });

    await deleteSolutionViaAPI(apiURL, meta.id).catch(() => {});
  });

  test("TC-E2E-SOL-007: Delete solution confirmation dialog", async ({
    appPage,
    apiURL,
  }) => {
    const meta = await createSolutionViaAPI(apiURL, "ToDeleteSol", "Temp");

    await appPage.reload({ waitUntil: "domcontentloaded" });
    await appPage.waitForSelector("header", { timeout: 10000 });
    await navigateToSolutions(appPage);
    await appPage.waitForTimeout(1000);

    const deleteBtn = appPage.locator("button.cds--btn--ghost").filter({ has: appPage.locator("svg") }).last();
    await deleteBtn.click();
    await appPage.waitForTimeout(300);

    const dialog = appPage.getByRole("dialog").last();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Delete|delete/i).first()).toBeVisible();

    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).not.toBeVisible();

    await deleteSolutionViaAPI(apiURL, meta.id).catch(() => {});
  });
});
