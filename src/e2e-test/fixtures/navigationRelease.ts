import { chromium, expect } from "@playwright/test";
import { clickSidebarTab, openSolutionInWorkspace } from "./test-fixture.js";

export async function verifyReleasePanel(
  url: string,
  robotId: string,
  onRunning: () => void,
  onStopping: () => Promise<void>,
) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.setDefaultTimeout(8000);
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await openSolutionInWorkspace(page, "Isolated navigation release check");
    await clickSidebarTab(page, "Robots");
    await page.getByTestId(`robot-visualization-button-${robotId}`).click();
    const panel = page.getByTestId("navigation-panel");
    await expect(page.locator(".map-frame-badge")).toContainText(/800.*600/);
    await page.getByTestId("navigation-toggle").click();
    await expect(panel).toContainText("Live robot");
    await page.getByTestId("navigation-point-M2:A").getByRole("button").click();
    const start = page.getByTestId("navigation-start");
    await expect(start).toBeDisabled();
    await page.getByTestId("navigation-confirm-live").check();
    await expect(start).toBeEnabled();
    await start.click();
    const status = page.getByTestId("navigation-status");
    await expect(status).toContainText("Running", { timeout: 12000 });
    onRunning();
    await page.getByTestId("navigation-cancel").click();
    await expect(status).toContainText("Stopping");
    await onStopping();
    await expect(status).toContainText("Stopped");
  } finally {
    await browser.close();
  }
}
