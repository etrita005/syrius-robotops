import { test, expect } from "../fixtures/test-fixture.js";
import {
  createSolutionViaAPI,
  deleteSolutionViaAPI,
  addRobotViaAPI,
  openSolutionInWorkspace,
  clickSidebarTab,
  uploadArtifactViaAPI,
} from "../fixtures/test-fixture.js";
import assert from "node:assert/strict";
import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

test.describe("Task Management", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "Task Test Solution", "E2E task test");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-TASK-001: Tasks tab shows empty state", async ({ appPage }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await expect(appPage.getByText("No tasks yet")).toBeVisible();
    await expect(
      appPage.getByText("Create tasks to upgrade robots in this solution.")
    ).toBeVisible();
    await expect(
      appPage.getByRole("button", { name: "Create your first task" })
    ).toBeVisible();
  });

  test("TC-E2E-TASK-002: Create task modal opens and has task type selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" });
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.getByText("Create Task")).toBeVisible();
  });

  test("TC-E2E-TASK-003: Task list shows breadcrumb navigation", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    const breadcrumb = appPage.locator(".cds--breadcrumb");
    await expect(breadcrumb.getByText("Solutions")).toBeVisible();
    await expect(breadcrumb.getByText("Task Test Solution")).toBeVisible();
    await expect(breadcrumb.getByText("Tasks")).toBeVisible();
  });

  test("TC-E2E-TASK-004: Task search is hidden when no tasks exist", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    // When there are no tasks, the search input should not be visible
    const searchInput = appPage.getByPlaceholder("Search by robot alias or task name...");
    await expect(searchInput).not.toBeVisible();
    await expect(appPage.getByText("No tasks yet")).toBeVisible();
  });

  test("TC-E2E-TASK-005: Navigate between Robots and Tasks sub-views", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await expect(appPage.getByText("No tasks yet")).toBeVisible();

    await clickSidebarTab(appPage, "Robots");
    // Robots added via API should be visible
    await expect(appPage.getByText("192.168.1.10").first()).toBeVisible({ timeout: 5000 });

    await clickSidebarTab(appPage, "Tasks");
    await expect(appPage.getByText("No tasks yet")).toBeVisible();
  });

  test("TC-E2E-TASK-006: Task creation modal shows Create button", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });
    // Verify modal has content
    await expect(modal.locator("button").filter({ hasText: /Create|Cancel/i }).first()).toBeVisible();
  });

  test("TC-E2E-TASK-007: All task types show multi-robot selection in task type step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // All multi-robot task types should show "Multiple robots"
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    // Verify the single-robot task type is present
    await expect(modal.getByText("Robot selection: Single robot")).toBeVisible();

    // Verify each task type is present
    await expect(modal.getByText("Upgrade BUP")).toBeVisible();
    await expect(modal.getByText("Movebase Disk Cleanup")).toBeVisible();
    await expect(modal.getByText("Upgrade Movebase")).toBeVisible();
    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Install Minimal System (Booster)")).toBeVisible();
  });

  test("TC-E2E-TASK-008: Upgrade Movebase step 2 shows checkboxes and Select All", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Select Upgrade Movebase task type
    await modal.locator("div").filter({ hasText: "Upgrade Movebase" }).first().click();
    await appPage.waitForTimeout(300);

    // Click Next to go to robot selection step
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Verify Select All checkbox is visible (multi-robot indicator)
    await expect(modal.getByLabel("Select all robots")).toBeVisible();

    // Verify robot checkboxes are present
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();

    // Verify selection count
    await expect(modal.getByText("0 robots selected")).toBeVisible();

    // Select first robot via checkbox
    await modal.getByLabel("Select 192.168.1.10").check();
    await expect(modal.getByText("1 robot selected")).toBeVisible();

    // Select All
    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
  });

  test("TC-E2E-TASK-009: Apply Alpha2 Map selection leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();

    // Select Apply Alpha2 Map task type
    await modal.locator("div").filter({ hasText: "Apply Alpha2 Map" }).first().click();
    await appPage.waitForTimeout(300);

    // Click Next to go to robot selection step
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Verify multi-robot selection is active (Select All checkbox visible)
    await expect(modal.getByLabel("Select all robots")).toBeVisible();
  });

  test("TC-E2E-TASK-010: Apply Alpha2 Map step 2 shows checkboxes and Select All", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Select Apply Alpha2 Map task type
    await modal.locator("div").filter({ hasText: "Apply Alpha2 Map" }).first().click();
    await appPage.waitForTimeout(300);

    // Click Next to go to robot selection step
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Verify Select All checkbox is visible (multi-robot indicator)
    await expect(modal.getByLabel("Select all robots")).toBeVisible();

    // Verify robot checkboxes are present
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();

    // Select both robots individually
    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByLabel("Select 192.168.1.11").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
  });

  test("TC-E2E-TASK-011: Update IoT Gateway Config task type appears in task creation modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();
  });

  test("TC-E2E-TASK-012: Update IoT Gateway Config shows multi-robot selection in task type step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // All multi-robot task types should show "Multiple robots"
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-TASK-013: Update IoT Gateway Config leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();

    await modal.locator("div").filter({ hasText: "Update IoT Gateway Config" }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });

  test("TC-E2E-TASK-014: Update IoT Gateway Config task has no extra params step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.locator("div").filter({ hasText: "Update IoT Gateway Config" }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Should go directly to confirmation step (no params needed)
    await expect(modal.getByText(/Confirm/i).first()).toBeVisible({ timeout: 5000 });
  });

  test("TC-E2E-TASK-015: Download Alpha2 Map task type shows in list", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Verify the new task type is present
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();

    // Verify it shows single robot selection
    await expect(modal.getByText("Robot selection: Single robot")).toBeVisible();

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-TASK-016: Download Alpha2 Map task type can be created via API", async ({
    appPage,
    apiURL,
  }) => {
    // Verify the task type exists in the registry by creating a flow via API
    const response = await appPage.evaluate(async (url) => {
      const res = await fetch(`${url}/api/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "user",
          dag: {
            tasks: {
              download: {
                requires: ["robotIp", "robotPort", "localTargetDir"],
                provides: ["download_result"],
                resolver: {
                  name: "SshFileDownloadTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                    localTargetDir: "localTargetDir",
                    remoteFilePath: { value: "/opt/cosmos/map/preview/sketch.zip" },
                  },
                  results: { done: "download_result" },
                },
              },
            },
          },
          input: {
            solutionId: "test-sol",
            robotIds: [],
            taskName: "Download Alpha2 Map",
            robotIp: "192.168.1.10",
            robotPort: 22,
            localTargetDir: "/tmp",
          },
          expectedResults: ["download_result"],
        }),
      });
      return { status: res.status, body: await res.json() };
    }, apiURL);

    assert.equal(response.status, 201);
    assert.ok(response.body.id);
    assert.equal(response.body.state, "RUNNING");
  });

  test("TC-E2E-TASK-017: Download Alpha2 Map params config visible in create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    // Dismiss any lingering modals
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(300);

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Select Download Alpha2 Map
    await modal.locator("div").filter({ hasText: "Download Alpha2 Map" }).first().click();
    await appPage.waitForTimeout(300);

    // Verify the Next button is enabled (selection confirmed)
    const nextButton = modal.getByRole("button", { name: "Next" });
    await expect(nextButton).toBeEnabled();
  });

  test("TC-E2E-AE-001: Deploy AppletEngine Config task type is visible in the create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Deploy AppletEngine Config")).toBeVisible();
  });

  test("TC-E2E-AE-002: Deploy AppletEngine Config selection leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Deploy AppletEngine Config", { exact: true }).click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });

  test("TC-E2E-AE-003: Deploy AppletEngine Config params step shows AppletEngine config package field", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Deploy AppletEngine Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("AppletEngine config package")).toBeVisible();
  });

  test("TC-E2E-AE-004: Existing task types remain visible alongside Deploy AppletEngine Config", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Task Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Upgrade BUP")).toBeVisible();
    await expect(modal.getByText("Movebase Disk Cleanup")).toBeVisible();
    await expect(modal.getByText("Upgrade Movebase")).toBeVisible();
    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Deploy AppletEngine Config")).toBeVisible();
    await expect(modal.getByText("Deploy GGR3 Config")).toBeVisible();
  });
});

test.describe("Deploy GGR3 Config", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "GGR3 Test Solution", "E2E GGR3 test");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-GGR3-001: Deploy GGR3 Config task type is visible in the create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Deploy GGR3 Config")).toBeVisible();
  });

  test("TC-E2E-GGR3-002: Deploy GGR3 Config selection leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Deploy GGR3 Config", { exact: true }).click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
  });

  test("TC-E2E-GGR3-003: Deploy GGR3 Config params step shows GGR3 config package field", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Deploy GGR3 Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("GGR3 Config Package")).toBeVisible();
  });

  test("TC-E2E-GGR3-004: Existing task types remain visible alongside Deploy GGR3 Config", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Upgrade BUP")).toBeVisible();
    await expect(modal.getByText("Movebase Disk Cleanup")).toBeVisible();
    await expect(modal.getByText("Upgrade Movebase")).toBeVisible();
    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Deploy AppletEngine Config")).toBeVisible();
    await expect(modal.getByText("Install App")).toBeVisible();
    await expect(modal.getByText("Deploy GGR3 Config")).toBeVisible();
  });

  test("TC-E2E-TASK-018: Install App task type appears in task creation modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install App")).toBeVisible();
  });

  test("TC-E2E-TASK-019: Install App shows multi-robot selection in task type step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install App")).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-TASK-020: Install App leads to multi-robot step 2 then params step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install App")).toBeVisible();

    await modal.getByText("Install App", { exact: true }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });

  test("TC-E2E-TASK-021: Install Minimal System (Booster) shows multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install Minimal System (Booster)")).toBeVisible();
    await modal.getByText("Install Minimal System (Booster)", { exact: true }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
  });

  test("TC-E2E-A19MB-001: Upgrade Alpha1.9 Movebase task type is visible in the create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Upgrade Alpha1.9 Movebase")).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-A19MB-002: Upgrade Alpha1.9 Movebase shows multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Upgrade Alpha1.9 Movebase", { exact: true }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
  });

  test("TC-E2E-DB3-001: Install Dragonball3 firmware task type appears in task creation modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install Dragonball3 firmware")).toBeVisible();
  });

  test("TC-E2E-DB3-002: Install Dragonball3 firmware shows multi-robot selection in task type step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install Dragonball3 firmware")).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-DB3-003: Install Dragonball3 firmware leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "GGR3 Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install Dragonball3 firmware")).toBeVisible();

    await modal.getByText("Install Dragonball3 firmware", { exact: true }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });
});

test.describe("Install Deb Package", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;
  let artifactId: string;
  let artifactFileName: string;
  let artifactFilePath: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(
      apiURL,
      "Install Deb Package Test Solution",
      "E2E install deb package test",
    );
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");

    artifactFileName = `e2e-install-deb-${randomUUID()}.deb`;
    artifactFilePath = join(tmpdir(), artifactFileName);
    await writeFile(artifactFilePath, "e2e dummy deb package");
    const uploaded = await uploadArtifactViaAPI(apiURL, artifactFilePath, ["e2e-install-deb"]);
    artifactId = uploaded.artifact.id;
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
    if (artifactId) {
      await fetch(`${apiURL}/api/artifacts/${artifactId}`, { method: "DELETE" }).catch(() => {});
    }
    if (artifactFilePath) {
      await unlink(artifactFilePath).catch(() => {});
    }
  });

  test("TC-E2E-DEB-001: Install Deb Package task type appears in task creation modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Install Deb Package Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install Deb Package", { exact: true })).toBeVisible();
  });

  test("TC-E2E-DEB-002: Install Deb Package shows multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Install Deb Package Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Install Deb Package", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-DEB-003: Install Deb Package leads to robot selection and params step", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Install Deb Package Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Install Deb Package", { exact: true }).first().click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("Deb package (.deb)")).toBeVisible();
  });

  test("TC-E2E-DEB-004: Install Deb Package mock flow completes", async ({ appPage }) => {
    await openSolutionInWorkspace(appPage, "Install Deb Package Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Install Deb Package", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByPlaceholder("Search artifacts...").fill(artifactFileName);
    await expect(modal.getByText(artifactFileName)).toBeVisible({ timeout: 5000 });
    await modal.getByText(artifactFileName).click();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    const taskRow = appPage.locator("tr").filter({ hasText: "Install Deb Package" });
    await expect(taskRow).toHaveCount(1, { timeout: 15000 });
    await expect(taskRow.first()).toContainText("Success", { timeout: 30000 });
  });
});

test.describe("Update Algorithm Config", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "Algorithm Config Test Solution", "E2E algorithm config test");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-UAC-001: Update Algorithm Config task type is visible in the create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Algorithm Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Update Algorithm Config", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-UAC-002: Update Algorithm Config selection leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Algorithm Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update Algorithm Config", { exact: true }).click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });

  test("TC-E2E-UAC-003: Update Algorithm Config params step shows the algorithm config package field", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Algorithm Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update Algorithm Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("Algorithm config package")).toBeVisible();
  });

  test("TC-E2E-UAC-004: Existing task types remain visible alongside Update Algorithm Config", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Algorithm Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Upgrade BUP")).toBeVisible();
    await expect(modal.getByText("Movebase Disk Cleanup")).toBeVisible();
    await expect(modal.getByText("Upgrade Movebase")).toBeVisible();
    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Deploy AppletEngine Config")).toBeVisible();
    await expect(modal.getByText("Install App")).toBeVisible();
    await expect(modal.getByText("Install Deb Package", { exact: true })).toBeVisible();
    await expect(modal.getByText("Deploy GGR3 Config")).toBeVisible();
    await expect(modal.getByText("Update Algorithm Config", { exact: true })).toBeVisible();
    await expect(modal.getByText("Update Flagfile Config", { exact: true })).toBeVisible();
  });
});

test.describe("Update Flagfile Config", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;
  let artifactId: string;
  let artifactFileName: string;
  let artifactFilePath: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "Flagfile Config Test Solution", "E2E flagfile config test");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");

    artifactFileName = `e2e-flagfile-config-${randomUUID()}.zip`;
    artifactFilePath = join(tmpdir(), artifactFileName);
    await writeFile(artifactFilePath, "e2e dummy flagfile config package");
    const uploaded = await uploadArtifactViaAPI(apiURL, artifactFilePath, ["e2e-flagfile-config"]);
    artifactId = uploaded.artifact.id;
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
    if (artifactId) {
      await fetch(`${apiURL}/api/artifacts/${artifactId}`, { method: "DELETE" }).catch(() => {});
    }
    if (artifactFilePath) {
      await unlink(artifactFilePath).catch(() => {});
    }
  });

  test("TC-E2E-FFC-001: Update Flagfile Config task type is visible in the create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Flagfile Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Update Flagfile Config", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-FFC-002: Update Flagfile Config selection leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Flagfile Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update Flagfile Config", { exact: true }).click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });

  test("TC-E2E-FFC-003: Update Flagfile Config params step shows the flagfile config package field", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Flagfile Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update Flagfile Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("Flagfile config package")).toBeVisible();
  });

  test("TC-E2E-FFC-004: Existing task types remain visible alongside Update Flagfile Config", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Flagfile Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Upgrade BUP")).toBeVisible();
    await expect(modal.getByText("Movebase Disk Cleanup")).toBeVisible();
    await expect(modal.getByText("Upgrade Movebase")).toBeVisible();
    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Deploy AppletEngine Config")).toBeVisible();
    await expect(modal.getByText("Install App")).toBeVisible();
    await expect(modal.getByText("Install Deb Package", { exact: true })).toBeVisible();
    await expect(modal.getByText("Deploy GGR3 Config")).toBeVisible();
    await expect(modal.getByText("Update Algorithm Config", { exact: true })).toBeVisible();
    await expect(modal.getByText("Update Flagfile Config", { exact: true })).toBeVisible();
  });

  test("TC-E2E-FFC-005: Update Flagfile Config mock flow completes", async ({ appPage }) => {
    await openSolutionInWorkspace(appPage, "Flagfile Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update Flagfile Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByPlaceholder("Search artifacts...").fill(artifactFileName);
    await expect(modal.getByText(artifactFileName)).toBeVisible({ timeout: 5000 });
    await modal.getByText(artifactFileName).click();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    const taskRow = appPage.locator("tr").filter({ hasText: "Update Flagfile Config" });
    await expect(taskRow).toHaveCount(1, { timeout: 15000 });
    await expect(taskRow.first()).toContainText("Success", { timeout: 30000 });
  });
});

test.describe("Update VRS Config", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;
  let artifactId: string;
  let artifactFileName: string;
  let artifactFilePath: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "VRS Config Test Solution", "E2E VRS config test");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");

    artifactFileName = `e2e-vrs-config-${randomUUID()}.zip`;
    artifactFilePath = join(tmpdir(), artifactFileName);
    await writeFile(artifactFilePath, "e2e dummy vrs config package");
    const uploaded = await uploadArtifactViaAPI(apiURL, artifactFilePath, ["e2e-vrs-config"]);
    artifactId = uploaded.artifact.id;
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
    if (artifactId) {
      await fetch(`${apiURL}/api/artifacts/${artifactId}`, { method: "DELETE" }).catch(() => {});
    }
    if (artifactFilePath) {
      await unlink(artifactFilePath).catch(() => {});
    }
  });

  test("TC-E2E-VRS-001: Update VRS Config task type is visible in the create modal", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "VRS Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Update VRS Config", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-VRS-002: Update VRS Config selection leads to multi-robot step 2", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "VRS Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update VRS Config", { exact: true }).click();
    await appPage.waitForTimeout(300);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByLabel("Select all robots")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.10")).toBeVisible();
    await expect(modal.getByLabel("Select 192.168.1.11")).toBeVisible();
  });

  test("TC-E2E-VRS-003: Update VRS Config params step shows the VRS config package field", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "VRS Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update VRS Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("VRS config package")).toBeVisible();
  });

  test("TC-E2E-VRS-004: Existing task types remain visible alongside Update VRS Config", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "VRS Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Upgrade BUP")).toBeVisible();
    await expect(modal.getByText("Movebase Disk Cleanup")).toBeVisible();
    await expect(modal.getByText("Upgrade Movebase")).toBeVisible();
    await expect(modal.getByText("Apply Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Update IoT Gateway Config")).toBeVisible();
    await expect(modal.getByText("Download Alpha2 Map")).toBeVisible();
    await expect(modal.getByText("Deploy AppletEngine Config")).toBeVisible();
    await expect(modal.getByText("Install App")).toBeVisible();
    await expect(modal.getByText("Install Deb Package", { exact: true })).toBeVisible();
    await expect(modal.getByText("Deploy GGR3 Config")).toBeVisible();
    await expect(modal.getByText("Update Algorithm Config", { exact: true })).toBeVisible();
    await expect(modal.getByText("Update VRS Config", { exact: true })).toBeVisible();
  });

  test("TC-E2E-VRS-005: Update VRS Config mock flow completes", async ({ appPage }) => {
    await openSolutionInWorkspace(appPage, "VRS Config Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Update VRS Config", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByPlaceholder("Search artifacts...").fill(artifactFileName);
    await expect(modal.getByText(artifactFileName)).toBeVisible({ timeout: 5000 });
    await modal.getByText(artifactFileName).click();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    const taskRow = appPage.locator("tr").filter({ hasText: "Update VRS Config" });
    await expect(taskRow).toHaveCount(1, { timeout: 15000 });
    await expect(taskRow.first()).toContainText("Success", { timeout: 30000 });
  });
});

test.describe("Blackbox Log Collection", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "Blackbox Test Solution", "E2E blackbox log collection");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-BBL-001: Collect BlackBox Logs task type appears with multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Blackbox Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Collect BlackBox Logs")).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);
  });

  test("TC-E2E-BBL-002: full wizard flow completes and result details show the S3 link", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Blackbox Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Select Collect BlackBox Logs type
    await modal.getByText("Collect BlackBox Logs", { exact: true }).click();
    await appPage.waitForTimeout(300);

    // Robot step
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);
    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Params step: region select present and process multiselect required
    await expect(modal.getByText("Region").first()).toBeVisible();
    await expect(modal.getByText("gadgetman")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();

    // Pick processes
    await modal.getByText("gadgetman", { exact: true }).click();
    await modal.getByText("solorc", { exact: true }).click();
    await expect(modal.getByText("2 selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Confirm step
    await expect(modal.getByText("gadgetman,solorc")).toBeVisible();
    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    // Wait for mock flow completion (basic info ~3s + collect ~1.5s + SSE refresh)
    await expect(appPage.getByText("Success", { exact: true }).first()).toBeVisible({
      timeout: 45000,
    });

    // The S3 url should be shown directly in the task row result cell
    const row = appPage.locator("tr").filter({ hasText: "Collect BlackBox Logs" }).first();
    await expect(row.getByText(/s3:\/\//).first()).toBeVisible();

    // Open result details and verify the S3 url is rendered there as well
    await row.getByRole("button", { name: "Details" }).click();
    await appPage.waitForTimeout(500);
    const detailModal = appPage
      .locator(".cds--modal-container")
      .filter({ hasText: "Task Result Details" });
    await expect(detailModal).toBeVisible({ timeout: 5000 });
    await expect(detailModal.getByText(/s3:\/\//).first()).toBeVisible();
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(300);
  });

  test("TC-E2E-BBL-003: collect DAG via API completes with s3 result fields", async ({
    appPage,
    apiURL,
  }) => {
    const flow = await appPage.evaluate(async (url) => {
      const response = await fetch(`${url}/api/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "user",
          dag: {
            tasks: {
              fetch_info: {
                requires: ["robotIp", "robotPort", "deviceId"],
                provides: ["robotInfo"],
                resolver: {
                  name: "GetBlackboxDeviceInfoTask",
                  params: { robotIp: "robotIp", robotPort: "robotPort", deviceId: "deviceId" },
                  results: { robotInfo: "robotInfo" },
                },
              },
              collect_logs: {
                requires: ["robotInfo", "region", "procList"],
                provides: [
                  "collect_done",
                  "collect_deviceId",
                  "collect_region",
                  "collect_processNames",
                  "collect_cloudTaskID",
                  "collect_blackBoxTaskID",
                  "collect_s3Url",
                  "collect_s3Ls",
                  "collect_s3Cp",
                ],
                resolver: {
                  name: "CollectBlackboxLogTask",
                  params: { robotInfo: "robotInfo", region: "region", procList: "procList" },
                  results: {
                    done: "collect_done",
                    deviceId: "collect_deviceId",
                    region: "collect_region",
                    processNames: "collect_processNames",
                    cloudTaskID: "collect_cloudTaskID",
                    blackBoxTaskID: "collect_blackBoxTaskID",
                    s3Url: "collect_s3Url",
                    s3LsCommand: "collect_s3Ls",
                    s3CpCommand: "collect_s3Cp",
                  },
                },
              },
            },
          },
          input: {
            solutionId: "bbl-sol",
            robotIds: [],
            taskName: "Collect BlackBox Logs",
            robotIp: "192.168.1.10",
            robotPort: 22,
            deviceId: "",
            region: "cn",
            procList: ["gadgetman"],
          },
          expectedResults: [
            "collect_done",
            "collect_deviceId",
            "collect_region",
            "collect_processNames",
            "collect_cloudTaskID",
            "collect_blackBoxTaskID",
            "collect_s3Url",
            "collect_s3Ls",
            "collect_s3Cp",
          ],
        }),
      });
      const body = (await response.json()) as { id: string };
      if (!response.ok) {
        throw new Error(`Failed to create flow: ${JSON.stringify(body)}`);
      }

      const start = Date.now();
      while (Date.now() - start < 30000) {
        const res = await fetch(`${url}/api/flows/${body.id}`);
        const summary = (await res.json()) as {
          state: string;
          taskStates: Record<string, string>;
          taskResults?: Record<string, Record<string, unknown>>;
        };
        if (summary.state === "COMPLETED" || summary.state === "FAILED") {
          return summary;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      throw new Error("Flow did not complete within 30s");
    }, apiURL);

    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["collect_logs"], "COMPLETED");
    const collectResult = flow.taskResults?.["collect_logs"] ?? {};
    const s3Url = String(collectResult.s3Url ?? "");
    assert.ok(s3Url.startsWith("s3://"));
    assert.ok(s3Url.endsWith(".zip"));
    assert.ok(String(collectResult.s3LsCommand ?? "").startsWith("aws s3 --profile "));
    assert.ok(String(collectResult.s3CpCommand ?? "").startsWith("aws s3 --profile "));
  });

  test("TC-E2E-BBL-008: create a task with manually entered device ids", async ({ appPage }) => {
    await openSolutionInWorkspace(appPage, "Blackbox Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    // A task already exists from a previous test, so the header button reads "Create Task".
    await appPage.getByRole("button", { name: "Create Task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Select Collect BlackBox Logs type
    await modal.getByText("Collect BlackBox Logs", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Robot step: no robot selected, so Next stays disabled until device ids are entered.
    const thingIds = modal.getByLabel("Thing IDs");
    await expect(thingIds).toBeVisible();
    await expect(modal.getByText("0 robots selected")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();

    await thingIds.fill("MANUAL-DID-1\nMANUAL-DID-2");
    await expect(modal.getByText("2 Thing IDs entered")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Params step
    await modal.getByText("gadgetman", { exact: true }).click();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Confirm step shows the manual device ids
    await expect(modal.getByText("Manual Thing IDs:")).toBeVisible();
    await expect(modal.getByText("MANUAL-DID-1, MANUAL-DID-2")).toBeVisible();

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    // One flow is created per device id; the device id is shown as the robot alias.
    await expect(
      appPage.locator("tr").filter({ hasText: "MANUAL-DID-1" }).first()
    ).toBeVisible({ timeout: 15000 });
    await expect(
      appPage.locator("tr").filter({ hasText: "MANUAL-DID-2" }).first()
    ).toBeVisible({ timeout: 15000 });
  });

  test("TC-E2E-BBL-009: robot list sort button cycles through sort modes", async ({ appPage }) => {
    await openSolutionInWorkspace(appPage, "Blackbox Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: /^Create (Task|your first task)$/ }).first().click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Collect BlackBox Logs", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Default state: no sorting.
    const sortButton = modal.getByRole("button", { name: "Sort", exact: true });
    await expect(sortButton).toBeVisible();

    await sortButton.click();
    await expect(modal.getByRole("button", { name: "Alias A-Z", exact: true })).toBeVisible();

    await modal.getByRole("button", { name: "Alias A-Z", exact: true }).click();
    await expect(modal.getByRole("button", { name: "Alias Z-A", exact: true })).toBeVisible();

    await modal.getByRole("button", { name: "Alias Z-A", exact: true }).click();
    await expect(modal.getByRole("button", { name: "Sort", exact: true })).toBeVisible();
  });
});

test.describe("Robot Power Tasks", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(apiURL, "Power Task Solution", "E2E robot power task test");
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-TASK-022: Shutdown Robots task type appears and completes", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Power Task Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Shutdown Robots", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    await modal.getByText("Shutdown Robots", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Shutdown Robots has no parameters, so advance past the params step.
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    // One flow is created per selected robot.
    await expect(
      appPage.locator("tr").filter({ hasText: "Shutdown Robots" })
    ).toHaveCount(2, { timeout: 15000 });
    await expect(appPage.getByText("Success", { exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
  });

  test("TC-E2E-TASK-023: Reboot Robots task type appears and completes", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Power Task Solution");
    await clickSidebarTab(appPage, "Tasks");

    // A task already exists from the previous test, so the header button reads "Create Task".
    await appPage.getByRole("button", { name: "Create Task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Reboot Robots", { exact: true })).toBeVisible();

    await modal.getByText("Reboot Robots", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await expect(modal.getByText("1 robot selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    // Reboot Robots has no parameters, so advance past the params step.
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    await expect(
      appPage.locator("tr").filter({ hasText: "Reboot Robots" })
    ).toHaveCount(1, { timeout: 15000 });
    await expect(
      appPage.locator("tr").filter({ hasText: "Reboot Robots" }).first()
    ).toContainText("Success", { timeout: 30000 });
  });
});

test.describe("Set Charging Thresholds Tasks", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(
      apiURL,
      "Threshold Task Solution",
      "E2E set charging thresholds test"
    );
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-STH-001: Set Charging Thresholds validates the four thresholds", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Threshold Task Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Set Charging Thresholds", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    await modal.getByText("Set Charging Thresholds", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    const threshold1 = modal.locator("#param-threshold1");
    const threshold2 = modal.locator("#param-threshold2");
    const threshold3 = modal.locator("#param-threshold3");
    const threshold4 = modal.locator("#param-threshold4");

    await expect(threshold1).toBeVisible();
    await expect(threshold2).toBeVisible();
    await expect(threshold3).toBeVisible();
    await expect(threshold4).toBeVisible();

    // Invalid order: T2 must be strictly less than T1.
    await threshold1.fill("24");
    await threshold2.fill("30");
    await threshold3.fill("80");
    await threshold4.fill("98");
    await expect(modal.getByTestId("threshold-validation-error")).toContainText(
      "T2 < T1 < T3 < T4"
    );
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();

    // Equal thresholds are rejected: the four values must be strictly increasing.
    await threshold2.fill("24");
    await expect(modal.getByTestId("threshold-validation-error")).toContainText(
      "no equal values"
    );
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();

    // Out-of-range value.
    await threshold2.fill("15");
    await threshold4.fill("101");
    await expect(modal.getByTestId("threshold-validation-error")).toContainText(
      "between 0 and 100"
    );
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();

    // Valid values enable the next step.
    await threshold4.fill("98");
    await expect(modal.getByTestId("threshold-validation-error")).toHaveCount(0);
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  test("TC-E2E-STH-002: Set Charging Thresholds creates one flow per selected robot", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Threshold Task Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage
      .getByRole("button", { name: /^Create (Task|your first task)$/ })
      .first()
      .click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Set Charging Thresholds", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.locator("#param-threshold1").fill("24");
    await modal.locator("#param-threshold2").fill("15");
    await modal.locator("#param-threshold3").fill("80");
    await modal.locator("#param-threshold4").fill("98");
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    await expect(
      appPage.locator("tr").filter({ hasText: "Set Charging Thresholds" })
    ).toHaveCount(2, { timeout: 15000 });
    await expect(appPage.getByText("Success", { exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
  });
});

test.describe("Configure Robot Network Tasks", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(
      apiURL,
      "Robot Network Task Solution",
      "E2E robot network test",
    );
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-CRN-001: Configure Robot Network conditionally renders credentials and validates them", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Robot Network Task Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    await modal.getByText("Configure Robot Network", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.locator("#param-securityType")).toBeVisible();
    await expect(modal.locator("#param-ssid")).toBeVisible();
    await expect(modal.locator("#param-username")).toHaveCount(0);
    await expect(modal.locator("#param-password")).toHaveCount(0);
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();

    // Open network: only SSID is required; username/password are absent.
    await modal.locator("#param-securityType").selectOption("open");
    await expect(modal.locator("#param-username")).toHaveCount(0);
    await expect(modal.locator("#param-password")).toHaveCount(0);
    await modal.locator("#param-ssid").fill("GuestWiFi");
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);
    await expect(modal.getByText("Open (No encryption)")).toBeVisible();
    await expect(modal.getByText("Username:")).toHaveCount(0);
    await expect(modal.getByText("Password:")).toHaveCount(0);
    await modal.getByRole("button", { name: "Back" }).click();
    await appPage.waitForTimeout(300);

    // WPA/WPA2-Personal: password only and masked.
    await modal.locator("#param-securityType").selectOption("wpa-psk");
    await expect(modal.locator("#param-username")).toHaveCount(0);
    await expect(modal.locator("#param-password")).toHaveCount(1);
    await expect(modal.locator("#param-password")).toHaveAttribute("type", "password");
    await modal.locator("#param-ssid").fill("RobotOpsTestWiFi");
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();
    await modal.locator("#param-password").fill("TestPassw0rd!");
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);
    await expect(modal.getByText("••••••••")).toBeVisible();
    await expect(modal.getByText("TestPassw0rd!")).toHaveCount(0);
    await modal.getByRole("button", { name: "Back" }).click();
    await appPage.waitForTimeout(300);

    // WPA/WPA2-Enterprise: username and password are both visible and required.
    await modal.locator("#param-securityType").selectOption("wpa-eap");
    await expect(modal.locator("#param-username")).toBeVisible();
    await expect(modal.locator("#param-password")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();
    await modal.locator("#param-ssid").fill("CorpWiFi");
    await modal.locator("#param-username").fill("ops@example.com");
    await expect(modal.getByRole("button", { name: "Next" })).toBeDisabled();
    await modal.locator("#param-password").fill("EapPassw0rd!");
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();

    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(300);
  });

  test("TC-E2E-CRN-002: Configure Robot Network creates one flow per robot and displays the new IP", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Robot Network Task Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage
      .getByRole("button", { name: /^Create (Task|your first task)$/ })
      .first()
      .click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Configure Robot Network", { exact: true }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.locator("#param-securityType").selectOption("wpa-psk");
    await modal.locator("#param-ssid").fill("RobotOpsTestWiFi");
    await modal.locator("#param-password").fill("TestPassw0rd!");
    await expect(modal.getByRole("button", { name: "Next" })).toBeEnabled();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    await expect(
      appPage.locator("tr").filter({ hasText: "Configure Robot Network" })
    ).toHaveCount(2, { timeout: 15000 });
    await expect(appPage.getByText("Success", { exact: true }).first()).toBeVisible({
      timeout: 30000,
    });

    const row = appPage
      .locator("tr")
      .filter({ hasText: "Configure Robot Network" })
      .first();
    await expect(row.getByText("192.168.1.50").first()).toBeVisible({ timeout: 30000 });
    await expect(row.getByTitle("Copy IP address")).toBeVisible();

    await row.getByRole("button", { name: "Details" }).click();
    await appPage.waitForTimeout(500);
    const detailModal = appPage
      .locator(".cds--modal-container")
      .filter({ hasText: "Task Result Details" });
    await expect(detailModal).toBeVisible({ timeout: 5000 });
    await expect(detailModal.getByText("wifiIp")).toBeVisible();
    await expect(detailModal.getByText("192.168.1.50").first()).toBeVisible();
    await expect(detailModal.getByRole("button", { name: "Copy" }).first()).toBeVisible();
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(300);
  });
});

test.describe("Backup Calibration Result", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(
      apiURL,
      "Calibration Backup Test Solution",
      "E2E calibration backup test",
    );
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-BACKUP-CALIB-001: task type appears with multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Calibration Backup Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Backup Calibration Result")).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-BACKUP-CALIB-002: flow can be created via API", async ({
    appPage,
    apiURL,
  }) => {
    const response = await appPage.evaluate(async (url) => {
      const res = await fetch(`${url}/api/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "user",
          dag: {
            tasks: {
              compress: {
                requires: ["robotIp", "robotPort"],
                provides: ["zip_done"],
                resolver: {
                  name: "SshCommandTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                    commandTimeout: { value: 60000 },
                    sudo: { value: true },
                    sshCommand: {
                      value:
                        "sh -c 'cd /opt/cosmos/etc/calib/calibration_result; rm -f /tmp/formal_zone_backup.zip; zip -r -q /tmp/formal_zone_backup.zip formal_zone'",
                    },
                  },
                  results: { done: "zip_done" },
                },
              },
              download: {
                requires: ["robotIp", "robotPort", "robotAlias", "localTargetDir", "zip_done"],
                provides: ["download_result"],
                resolver: {
                  name: "BackupCalibrationResultTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                    robotAlias: "robotAlias",
                    localTargetDir: "localTargetDir",
                  },
                  results: { done: "download_result" },
                },
              },
            },
          },
          input: {
            solutionId: "test-sol",
            robotIds: [],
            taskName: "Backup Calibration Result",
            robotIp: "192.168.1.10",
            robotPort: 22,
            robotAlias: "Robot-01",
            localTargetDir: "/tmp",
          },
          expectedResults: ["download_result"],
        }),
      });
      return { status: res.status, body: await res.json() };
    }, apiURL);

    assert.equal(response.status, 201);
    assert.ok(response.body.id);
    assert.equal(response.body.state, "RUNNING");
  });

  test("TC-E2E-BACKUP-CALIB-003: local target directory defaults to /tmp", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Calibration Backup Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Backup Calibration Result", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    const localTargetDirInput = modal.locator("#param-localTargetDir");
    await expect(localTargetDirInput).toBeVisible();
    await expect(localTargetDirInput).toHaveValue("/tmp");

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-BACKUP-CALIB-004: batch backup creates one flow per robot", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Calibration Backup Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Backup Calibration Result", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    // One flow is created per selected robot.
    await expect(
      appPage.locator("tr").filter({ hasText: "Backup Calibration Result" })
    ).toHaveCount(2, { timeout: 15000 });
    await expect(
      appPage.locator("tr").filter({ hasText: "Backup Calibration Result" }).first()
    ).toContainText("Success", { timeout: 30000 });
  });
});

test.describe("Collect Logs with data_collection", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(
      apiURL,
      "Robot Logs Collection Test Solution",
      "E2E robot logs collection test",
    );
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
  });

  test("TC-E2E-ROBOT-LOG-001: task type appears with multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Robot Logs Collection Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Collect Logs with data_collection")).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-ROBOT-LOG-002: flow can be created via API", async ({
    appPage,
    apiURL,
  }) => {
    const response = await appPage.evaluate(async (url) => {
      const res = await fetch(`${url}/api/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "user",
          dag: {
            tasks: {
              collect: {
                requires: ["robotIp", "robotPort"],
                provides: ["collect_done"],
                resolver: {
                  name: "DataCollectionTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                  },
                  results: { done: "collect_done" },
                },
              },
              download: {
                requires: ["robotIp", "robotPort", "robotAlias", "localTargetDir", "collect_done"],
                provides: ["download_result"],
                resolver: {
                  name: "RobotLogDownloadTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                    robotAlias: "robotAlias",
                    localTargetDir: "localTargetDir",
                    timeout: { value: 120000 },
                  },
                  results: { done: "download_result" },
                },
              },
              cleanup: {
                requires: ["robotIp", "robotPort", "download_result"],
                provides: ["cleanup_done"],
                resolver: {
                  name: "DeleteRobotLogTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                  },
                  results: { done: "cleanup_done" },
                },
              },
            },
          },
          input: {
            solutionId: "test-sol",
            robotIds: [],
            taskName: "Collect Logs with data_collection",
            robotIp: "192.168.1.10",
            robotPort: 22,
            robotAlias: "Robot-01",
            localTargetDir: "/tmp",
          },
          expectedResults: ["cleanup_done"],
        }),
      });
      return { status: res.status, body: await res.json() };
    }, apiURL);

    assert.equal(response.status, 201);
    assert.ok(response.body.id);
    assert.equal(response.body.state, "RUNNING");
  });

  test("TC-E2E-ROBOT-LOG-003: local target directory defaults to /tmp", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Robot Logs Collection Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Collect Logs with data_collection", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    const localTargetDirInput = modal.locator("#param-localTargetDir");
    await expect(localTargetDirInput).toBeVisible();
    await expect(localTargetDirInput).toHaveValue("/tmp");

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-ROBOT-LOG-004: batch collection creates one flow per robot", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Robot Logs Collection Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Collect Logs with data_collection", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    // One flow is created per selected robot.
    await expect(
      appPage.locator("tr").filter({ hasText: "Collect Logs with data_collection" })
    ).toHaveCount(2, { timeout: 15000 });
    await expect(
      appPage.locator("tr").filter({ hasText: "Collect Logs with data_collection" }).first()
    ).toContainText("Success", { timeout: 30000 });
  });
});

test.describe("Deploy Calibration Result", () => {
  test.describe.configure({ mode: "serial" });

  let solutionId: string;
  let artifactId: string;
  let artifactFileName: string;
  let artifactFilePath: string;

  test.beforeAll(async ({ apiURL }) => {
    const meta = await createSolutionViaAPI(
      apiURL,
      "Calibration Deploy Test Solution",
      "E2E calibration deploy test",
    );
    solutionId = meta.id;
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.10");
    await addRobotViaAPI(apiURL, solutionId, "192.168.1.11");

    artifactFileName = `e2e-deploy-calib-${randomUUID()}.zip`;
    artifactFilePath = join(tmpdir(), artifactFileName);
    await writeFile(artifactFilePath, "e2e dummy calibration package");
    const uploaded = await uploadArtifactViaAPI(apiURL, artifactFilePath, ["e2e-deploy-calib"]);
    artifactId = uploaded.artifact.id;
  });

  test.afterAll(async ({ apiURL }) => {
    await deleteSolutionViaAPI(apiURL, solutionId).catch(() => {});
    if (artifactId) {
      await fetch(`${apiURL}/api/artifacts/${artifactId}`, { method: "DELETE" }).catch(() => {});
    }
    if (artifactFilePath) {
      await unlink(artifactFilePath).catch(() => {});
    }
  });

  test("TC-E2E-DEPLOY-CALIB-001: task type appears with multi-robot selection", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Calibration Deploy Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await expect(modal.getByText("Deploy Calibration Result", { exact: true })).toBeVisible();
    await expect(modal.getByText("Robot selection: Multiple robots")).toHaveCount(27);

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-DEPLOY-CALIB-002: flow can be created via API", async ({
    appPage,
    apiURL,
  }) => {
    const response = await appPage.evaluate(async (url) => {
      const res = await fetch(`${url}/api/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "user",
          dag: {
            tasks: {
              transfer: {
                requires: ["robotIp", "robotPort", "artifactId"],
                provides: ["transfer_done"],
                resolver: {
                  name: "TransferCalibrationResultTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                    artifactId: "artifactId",
                  },
                  results: { done: "transfer_done" },
                },
              },
              deploy: {
                requires: ["robotIp", "robotPort", "transfer_done"],
                provides: ["deploy_done"],
                resolver: {
                  name: "DeployCalibrationResultTask",
                  params: {
                    robotIp: "robotIp",
                    robotPort: "robotPort",
                  },
                  results: { done: "deploy_done" },
                },
              },
            },
          },
          input: {
            solutionId: "test-sol",
            robotIds: [],
            taskName: "Deploy Calibration Result",
            robotIp: "192.168.1.10",
            robotPort: 22,
            artifactId: "artifact-1",
          },
          expectedResults: ["deploy_done"],
        }),
      });
      return { status: res.status, body: await res.json() };
    }, apiURL);

    assert.equal(response.status, 201);
    assert.ok(response.body.id);
    assert.equal(response.body.state, "RUNNING");
  });

  test("TC-E2E-DEPLOY-CALIB-003: params step shows artifact picker", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Calibration Deploy Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Deploy Calibration Result", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select 192.168.1.10").check();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await expect(modal.getByText("Calibration result package")).toBeVisible();
    await expect(modal.locator("#artifact-search-artifactId")).toBeVisible();
    await expect(modal.getByPlaceholder("Search artifacts...")).toBeVisible();

    // Close modal to avoid stale state in next test
    await appPage.keyboard.press("Escape");
    await appPage.waitForTimeout(500);
  });

  test("TC-E2E-DEPLOY-CALIB-004: batch deploy creates one flow per robot", async ({
    appPage,
  }) => {
    await openSolutionInWorkspace(appPage, "Calibration Deploy Test Solution");
    await clickSidebarTab(appPage, "Tasks");

    await appPage.getByRole("button", { name: "Create your first task" }).click();
    await appPage.waitForTimeout(500);

    const modal = appPage.locator(".cds--modal-container").filter({ hasText: "Create Task" }).first();
    await expect(modal).toBeVisible({ timeout: 5000 });

    await modal.getByText("Deploy Calibration Result", { exact: true }).first().click();
    await appPage.waitForTimeout(300);
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByLabel("Select all robots").check();
    await expect(modal.getByText("2 robots selected")).toBeVisible();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByPlaceholder("Search artifacts...").fill(artifactFileName);
    await expect(modal.getByText(artifactFileName)).toBeVisible({ timeout: 5000 });
    await modal.getByText(artifactFileName).click();
    await modal.getByRole("button", { name: "Next" }).click();
    await appPage.waitForTimeout(500);

    await modal.getByRole("button", { name: "Create" }).click();
    await appPage.waitForTimeout(1000);

    // One flow is created per selected robot.
    await expect(
      appPage.locator("tr").filter({ hasText: "Deploy Calibration Result" })
    ).toHaveCount(2, { timeout: 15000 });
    await expect(
      appPage.locator("tr").filter({ hasText: "Deploy Calibration Result" }).first()
    ).toContainText("Success", { timeout: 40000 });
  });
});
