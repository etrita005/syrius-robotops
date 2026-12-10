import { readFile } from "node:fs/promises";
import type { Download } from "@playwright/test";
import { test, expect } from "../fixtures/test-fixture.js";
import {
  addRobotViaAPI,
  clickSidebarTab,
  createSolutionViaAPI,
  deleteSolutionViaAPI,
  openSolutionInWorkspace,
} from "../fixtures/test-fixture.js";

function parseCsv(text: string): string[][] {
  const normalized = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let index = 0;

  const pushCell = () => {
    cells.push(field);
    field = "";
  };
  const pushRow = () => {
    pushCell();
    rows.push(cells);
    cells = [];
  };

  while (index < normalized.length) {
    const char = normalized[index];
    if (inQuotes) {
      if (char === '"') {
        if (normalized[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      index += 1;
      continue;
    }
    if (char === ",") {
      pushCell();
      index += 1;
      continue;
    }
    if (char === "\r") {
      index += normalized[index + 1] === "\n" ? 2 : 1;
      pushRow();
      continue;
    }
    if (char === "\n") {
      index += 1;
      pushRow();
      continue;
    }
    field += char;
    index += 1;
  }
  if (field.length > 0 || cells.length > 0) {
    pushRow();
  }
  return rows;
}

async function downloadBuffer(download: Download): Promise<Buffer> {
  const path = await download.path();
  if (!path) throw new Error("Download did not produce a file path.");
  return readFile(path);
}

test.describe("Robot CSV Import Export", () => {
  const createdSolutionIds: string[] = [];
  let uniqueCounter = 0;

  async function newSolution(apiURL: string, label: string): Promise<{ id: string; name: string }> {
    uniqueCounter += 1;
    const name = `${label} ${Date.now()}-${uniqueCounter}`;
    const meta = await createSolutionViaAPI(apiURL, name);
    createdSolutionIds.push(meta.id);
    return meta;
  }

  async function openRobots(page: Parameters<typeof openSolutionInWorkspace>[0], solutionName: string) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("header", { timeout: 15000 });
    await openSolutionInWorkspace(page, solutionName);
    await clickSidebarTab(page, "Robots");
  }

  test.afterAll(async ({ apiURL }) => {
    for (const id of createdSolutionIds) {
      await deleteSolutionViaAPI(apiURL, id).catch(() => {});
    }
  });

  test("TC-E2E-ROB-CSV-001: downloads the CSV template", async ({ appPage, apiURL }) => {
    const sol = await newSolution(apiURL, "CSV Template");
    await openRobots(appPage, sol.name);

    const [download] = await Promise.all([
      appPage.waitForEvent("download"),
      appPage.getByRole("button", { name: "Download Template" }).click(),
    ]);

    expect(download.suggestedFilename()).toBe("robot-import-template.csv");
    const buffer = await downloadBuffer(download);
    expect(buffer.subarray(0, 3).toString("hex")).toBe("efbbbf");
    const text = buffer.toString("utf8");
    expect(text.trim().replace(/^\uFEFF/, "")).toBe("Robot Name,IP,Port");
  });

  test("TC-E2E-ROB-CSV-002: imports from an empty list over the shared SSE connection", async ({
    appPage,
    apiURL,
  }) => {
    const sol = await newSolution(apiURL, "CSV Import Empty");
    await openRobots(appPage, sol.name);

    await expect(appPage.getByRole("button", { name: "Export CSV" })).toBeDisabled();

    const sseRequests: string[] = [];
    appPage.on("request", (request) => {
      if (request.url().includes("/api/sse")) sseRequests.push(request.url());
    });

    await appPage.getByRole("button", { name: "Import CSV" }).click();
    const dialog = appPage.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "robots.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Robot Name,IP,Port\r\nCSV-IPV4,192.168.1.101\r\nCSV-MDNS,robot-02.local,2222\r\n",
        "utf8"
      ),
    });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("2 imported, 0 skipped")).toBeVisible();
    await dialog.locator(".cds--modal-footer").getByRole("button", { name: "Close", exact: true }).click();

    await expect(appPage.getByText("CSV-IPV4")).toBeVisible();
    await expect(appPage.getByText("CSV-MDNS")).toBeVisible();
    await appPage.waitForTimeout(500);
    expect(sseRequests.length).toBe(1);
  });

  test("TC-E2E-ROB-CSV-003: reports partial success with row numbers and reasons", async ({
    appPage,
    apiURL,
  }) => {
    const sol = await newSolution(apiURL, "CSV Partial");
    await addRobotViaAPI(apiURL, sol.id, "10.0.0.1", "Original");
    await openRobots(appPage, sol.name);

    await appPage.getByRole("button", { name: "Import CSV" }).click();
    const dialog = appPage.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "robots.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "Robot Name,IP,Port",
          "Existing,10.0.0.1,22",
          "BadPort,10.0.0.2,abc",
          "Fresh-A,10.0.0.3,22",
          "Fresh-B,10.0.0.4,2222",
        ].join("\r\n") + "\r\n",
        "utf8"
      ),
    });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("2 imported, 2 skipped")).toBeVisible();

    const rows = dialog.locator("table tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("td").first()).toHaveText("2");
    await expect(rows.nth(0)).toContainText("A robot with address 10.0.0.1:22 already exists.");
    await expect(rows.nth(1).locator("td").first()).toHaveText("3");
    await expect(rows.nth(1)).toContainText("Port must be an integer between 1 and 65535.");

    await dialog.locator(".cds--modal-footer").getByRole("button", { name: "Close", exact: true }).click();
    await expect(appPage.getByText("Original")).toBeVisible();
    await expect(appPage.getByText("Fresh-A")).toBeVisible();
    await expect(appPage.getByText("Fresh-B")).toBeVisible();
  });

  test("TC-E2E-ROB-CSV-004: shows file-level errors and allows retrying", async ({
    appPage,
    apiURL,
  }) => {
    const sol = await newSolution(apiURL, "CSV Retry");
    await openRobots(appPage, sol.name);

    await appPage.getByRole("button", { name: "Import CSV" }).click();
    const dialog = appPage.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "broken.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Robot Name,Port\r\nAGV,22\r\n", "utf8"),
    });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("Missing required CSV header: IP.")).toBeVisible();

    await dialog.getByRole("button", { name: "Try again", exact: true }).click();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "valid.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Robot Name,IP\r\nCSV-Retry,10.0.0.11\r\n", "utf8"),
    });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("1 imported, 0 skipped")).toBeVisible();
    await dialog.locator(".cds--modal-footer").getByRole("button", { name: "Close", exact: true }).click();
    await expect(appPage.getByText("CSV-Retry")).toBeVisible();
  });

  test("TC-E2E-ROB-CSV-005: exports the full list regardless of search and selection", async ({
    appPage,
    apiURL,
  }) => {
    const sol = await newSolution(apiURL, "CSV Export All");
    await addRobotViaAPI(apiURL, sol.id, "10.0.0.10", "AGV-One");
    await addRobotViaAPI(apiURL, sol.id, "10.0.0.20", "AGV-Two");
    await openRobots(appPage, sol.name);

    await appPage.getByPlaceholder("Search by alias, address, model or SN...").fill("AGV-One");
    const selectedRobot = appPage.getByLabel("Select AGV-One");
    await selectedRobot.click();
    await expect(selectedRobot).toBeChecked();

    const [download] = await Promise.all([
      appPage.waitForEvent("download"),
      appPage.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const buffer = await downloadBuffer(download);
    const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
    const rows = parseCsv(text);
    expect(rows[0].slice(0, 3)).toEqual(["Robot Name", "IP", "Port"]);
    expect(rows.length).toBe(3);
    expect(rows.some((row) => row[0] === "AGV-One")).toBe(true);
    expect(rows.some((row) => row[0] === "AGV-Two")).toBe(true);
    expect(text).not.toContain("minimalSystemVersion");
    expect(text).not.toContain("megacosmOS");
    expect(text).not.toContain("...");
  });

  test("TC-E2E-ROB-CSV-006: round-trips a special name through import and export", async ({
    appPage,
    apiURL,
  }) => {
    const sol = await newSolution(apiURL, "CSV Special Name");
    await openRobots(appPage, sol.name);
    const name = '搬运, AGV "甲"';

    await appPage.getByRole("button", { name: "Import CSV" }).click();
    const dialog = appPage.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "special.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `Robot Name,IP\r\n"${name.replace(/"/g, '""')}",10.0.0.30\r\n`,
        "utf8"
      ),
    });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("1 imported, 0 skipped")).toBeVisible();
    await dialog.locator(".cds--modal-footer").getByRole("button", { name: "Close", exact: true }).click();
    await expect(appPage.getByText(name)).toBeVisible();

    const [download] = await Promise.all([
      appPage.waitForEvent("download"),
      appPage.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const rows = parseCsv((await downloadBuffer(download)).toString("utf8"));
    const record = rows.find((row) => row[0] === name);
    expect(record).toBeTruthy();
    expect(record?.[1]).toBe("10.0.0.30");
    expect(record?.[2]).toBe("22");
  });

  test("TC-E2E-ROB-CSV-007: re-imports an exported file into another solution", async ({
    appPage,
    apiURL,
  }) => {
    const source = await newSolution(apiURL, "CSV Export Source");
    await addRobotViaAPI(apiURL, source.id, "192.0.2.77:2222", "Export Me");
    await openRobots(appPage, source.name);

    const [download] = await Promise.all([
      appPage.waitForEvent("download"),
      appPage.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const exported = await downloadBuffer(download);

    const target = await newSolution(apiURL, "CSV Import Target");
    await openRobots(appPage, target.name);
    await appPage.getByRole("button", { name: "Import CSV" }).click();
    const dialog = appPage.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "exported.csv",
      mimeType: "text/csv",
      buffer: exported,
    });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("1 imported, 0 skipped")).toBeVisible();
    await dialog.locator(".cds--modal-footer").getByRole("button", { name: "Close", exact: true }).click();
    await expect(appPage.getByText("Export Me")).toBeVisible();

    const response = await appPage.request.get(`${apiURL}/api/solutions/${target.id}/robots`);
    expect(response.ok()).toBeTruthy();
    expect(await response.json()).toEqual([
      expect.objectContaining({ alias: "Export Me", address: "192.0.2.77", port: 2222 }),
    ]);
  });

  test("TC-E2E-ROB-CSV-008: disables export on an empty list and protects against double submit", async ({
    appPage,
    apiURL,
  }) => {
    const sol = await newSolution(apiURL, "CSV Guard");
    await openRobots(appPage, sol.name);

    await expect(appPage.getByRole("button", { name: "Export CSV" })).toBeDisabled();

    let importRequests = 0;
    appPage.on("request", (request) => {
      if (request.url().includes("/robots/import") && request.method() === "POST") {
        importRequests += 1;
      }
    });

    await appPage.getByRole("button", { name: "Import CSV" }).click();
    const dialog = appPage.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "single.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Robot Name,IP\r\nCSV-Single,10.0.0.40\r\n", "utf8"),
    });
    const importButton = dialog.getByRole("button", { name: "Import", exact: true });
    await importButton.evaluate((element) => {
      (element as HTMLButtonElement).click();
      (element as HTMLButtonElement).click();
    });
    await expect(dialog.getByText("1 imported, 0 skipped")).toBeVisible();
    expect(importRequests).toBe(1);
  });
});
