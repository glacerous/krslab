import { test, expect, Page } from "@playwright/test";

async function loadSampleSchedule(page: Page) {
    await page.goto("/");

    const welcomeBtn = page.locator("#welcome-continue-btn");
    const sourceBtn = page.locator("#tour-datasource-btn");

    await Promise.race([
        welcomeBtn.waitFor({ state: "visible", timeout: 8000 }).catch(() => null),
        sourceBtn.waitFor({ state: "visible", timeout: 8000 }).catch(() => null)
    ]);

    if (await welcomeBtn.isVisible()) {
        await welcomeBtn.click();
        await expect(welcomeBtn).not.toBeVisible({ timeout: 5000 });
    }

    const closeTourBtn = page.getByRole("button", { name: "Close interactive tour" });
    if (await closeTourBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await closeTourBtn.click();
    }

    await expect(sourceBtn).toBeVisible({ timeout: 10000 });
    await sourceBtn.click();
    await page.getByRole("button", { name: /load sample|muat data contoh/i }).click();
    await expect(page.locator("[data-subject-id]").first()).toBeVisible({ timeout: 10000 });
}

test.describe("Editor Drag & Focus Regressions", () => {
    test("click toggles card focus and shows/hides ghost dropzones", async ({ page }) => {
        await loadSampleSchedule(page);

        const card = page.locator("[data-subject-id]").first();
        await card.click();

        await expect(card).toHaveAttribute("aria-expanded", "true");
        const ghosts = page.locator("[data-ghost-class-id]");
        await expect(ghosts.first()).toBeVisible({ timeout: 5000 });

        await card.click();
        await expect(card).toHaveAttribute("aria-expanded", "false");
        await expect(ghosts).toHaveCount(0);
    });

    test("window blur mid-drag cancels drag, ghosts, and trash overlay", async ({ page }) => {
        await loadSampleSchedule(page);

        const card = page.locator("[data-subject-id]").first();
        const box = await card.boundingBox();
        expect(box).not.toBeNull();

        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await page.mouse.down();
        // Drag left over course panel trash zone
        await page.mouse.move(80, box!.y + box!.height / 2, { steps: 6 });

        await expect(page.locator("[data-ghost-class-id]").first()).toBeVisible({ timeout: 5000 });
        await expect(page.getByText(/buang ke sini aja|drop it right in/i)).toBeVisible({ timeout: 5000 });

        // Simulate switching to another app (Alt+Tab)
        await page.evaluate(() => window.dispatchEvent(new Event("blur")));
        await page.mouse.up();
        await page.mouse.move(1, 1);

        await expect(page.locator("[data-ghost-class-id]")).toHaveCount(0);
        await expect(page.getByText(/buang ke sini aja|drop it right in/i)).toHaveCount(0);
        await expect(card).toHaveCSS("opacity", "1");
    });

    test("locked course ignores ghost click and arrow key section switch", async ({ page }) => {
        await loadSampleSchedule(page);

        const card = page.locator("[data-subject-id]").first();
        const subjectId = await card.getAttribute("data-subject-id");
        const originalClassId = await card.getAttribute("data-class-id");
        expect(subjectId).toBeTruthy();
        expect(originalClassId).toBeTruthy();

        // Lock the course via its button
        await card.hover();
        await card.getByRole("button", { name: /^Lock /i }).click();

        // Arrow key must not switch locked section
        await card.focus();
        await page.keyboard.press("ArrowRight");
        await expect(page.locator(`[data-subject-id="${subjectId}"]`).first()).toHaveAttribute("data-class-id", originalClassId!);

        // Clicking a ghost dropzone must not switch locked section
        await card.click();
        const ghost = page.locator("[data-ghost-class-id]").first();
        await expect(ghost).toBeVisible({ timeout: 5000 });
        await ghost.click();
        await expect(page.locator(`[data-subject-id="${subjectId}"]`).first()).toHaveAttribute("data-class-id", originalClassId!);
    });

    test("dragging catalog item onto grid does not swallow next sidebar click", async ({ page }) => {
        await loadSampleSchedule(page);

        await page.locator("#tour-add-course-btn").click();
        const catalogRows = page.locator("#tour-course-panel [class*='cursor-grab']");
        await expect(catalogRows.nth(5)).toBeVisible({ timeout: 5000 });

        const targetRow = catalogRows.nth(5);
        const grid = page.locator("#krs-grid-capture");
        const rowBox = await targetRow.boundingBox();
        const gridBox = await grid.boundingBox();
        expect(rowBox && gridBox).toBeTruthy();

        const beforeCount = await page.locator("[data-subject-id]").count();

        // Drag row 5 to grid and drop
        await page.mouse.move(rowBox!.x + rowBox!.width / 2, rowBox!.y + rowBox!.height / 2);
        await page.mouse.down();
        await page.mouse.move(gridBox!.x + gridBox!.width / 2, gridBox!.y + gridBox!.height / 2, { steps: 6 });
        await page.mouse.up();

        await expect.poll(async () => page.locator("[data-subject-id]").count()).toBeGreaterThan(beforeCount);

        // Next click on a different catalog row must still register immediately
        const afterDragCount = await page.locator("[data-subject-id]").count();
        await catalogRows.nth(6).click();
        await expect.poll(async () => page.locator("[data-subject-id]").count()).toBeGreaterThan(afterDragCount);
    });

    test("dragging card by edge so body overlaps ghost still snaps and switches section", async ({ page }) => {
        await loadSampleSchedule(page);

        const card = page.locator("[data-subject-id]").first();
        const subjectId = await card.getAttribute("data-subject-id");
        const originalClassId = await card.getAttribute("data-class-id");
        expect(subjectId && originalClassId).toBeTruthy();

        // Click first so ghosts are mounted and we can measure target bounds
        await card.click();
        const ghost = page.locator("[data-ghost-class-id]").first();
        await expect(ghost).toBeVisible({ timeout: 5000 });
        const targetClassId = await ghost.getAttribute("data-ghost-class-id");
        const cardBox = (await card.boundingBox())!;
        const ghostBox = (await ghost.boundingBox())!;

        // Grab near top-left edge, then place pointer slightly right of ghost so only the card body overlaps
        const grabX = cardBox.x + cardBox.width - 10;
        const grabY = cardBox.y + 12;
        const releaseX = ghostBox.x + ghostBox.width + 18;
        const releaseY = ghostBox.y + 20;

        await page.mouse.move(grabX, grabY);
        await page.mouse.down();
        await page.mouse.move(releaseX, releaseY, { steps: 6 });
        await expect(ghost).toHaveClass(/ring-2/);
        await page.mouse.up();

        await expect(page.locator(`[data-subject-id="${subjectId}"]`).first()).toHaveAttribute("data-class-id", targetClassId!);
    });

    test("fast drag of unfocused card directly onto ghost snaps on drop", async ({ page }) => {
        await loadSampleSchedule(page);

        const card = page.locator("[data-subject-id]").first();
        const subjectId = await card.getAttribute("data-subject-id");
        const originalClassId = await card.getAttribute("data-class-id");

        // Measure ghost coords once, then reset focus so drag starts from unfocused state
        await card.click();
        const ghost = page.locator("[data-ghost-class-id]").first();
        await expect(ghost).toBeVisible({ timeout: 5000 });
        const targetClassId = await ghost.getAttribute("data-ghost-class-id");
        const ghostBox = (await ghost.boundingBox())!;
        await card.click();
        await expect(ghost).toHaveCount(0);

        const cardBox = (await card.boundingBox())!;
        await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(ghostBox.x + ghostBox.width / 2, ghostBox.y + ghostBox.height / 2, { steps: 2 });
        await page.mouse.up();

        await expect(page.locator(`[data-subject-id="${subjectId}"]`).first()).toHaveAttribute("data-class-id", targetClassId!);
        expect(targetClassId).not.toBe(originalClassId);
    });

    test("dragging card into top-left header bar does not trigger trash delete", async ({ page }) => {
        await loadSampleSchedule(page);

        const beforeCount = await page.locator("[data-subject-id]").count();
        const card = page.locator("[data-subject-id]").first();
        const box = (await card.boundingBox())!;

        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(100, 20, { steps: 5 });

        await expect(page.getByText(/buang ke sini aja|drop it right in/i)).toHaveCount(0);
        await page.mouse.up();

        await expect.poll(async () => page.locator("[data-subject-id]").count()).toBe(beforeCount);
    });

    test("Space after drag-switching a class shuffles without reopening card focus or ghosts", async ({ page }) => {
        await loadSampleSchedule(page);

        const card = page.locator("[data-subject-id]").first();
        const subjectId = await card.getAttribute("data-subject-id");
        expect(subjectId).toBeTruthy();

        await card.click();
        const ghost = page.locator("[data-ghost-class-id]").first();
        await expect(ghost).toBeVisible({ timeout: 5000 });
        const targetClassId = await ghost.getAttribute("data-ghost-class-id");
        const cardBox = (await card.boundingBox())!;
        const ghostBox = (await ghost.boundingBox())!;

        await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(ghostBox.x + ghostBox.width / 2, ghostBox.y + ghostBox.height / 2, { steps: 6 });
        await page.mouse.up();

        const switchedCard = page.locator(`[data-subject-id="${subjectId}"]`).first();
        await expect(switchedCard).toHaveAttribute("data-class-id", targetClassId!);
        await expect(page.locator("[data-ghost-class-id]")).toHaveCount(0);

        await page.keyboard.press("Space");
        await expect(page.locator(`[data-subject-id="${subjectId}"]`).first()).toHaveAttribute("aria-expanded", "false");
        await expect(page.locator("[data-ghost-class-id]")).toHaveCount(0);
    });
});
