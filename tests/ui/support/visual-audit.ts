import { expect, type Page } from "@playwright/test";

// Playwright already captures failures. Product screenshots are an explicit export.
export async function capture(page: Page, name: string, fullPage = false) {
  if (process.env.STUDIO_SCREENSHOTS === "1")
    await page.screenshot({ path: "test-results/" + name + ".png", fullPage });
}

export async function auditLayout(page: Page, name: string) {
  const problems = await page.evaluate(() => {
    const problems: string[] = [];
    const allowedSizes = new Set([12, 13, 16, 20]);
    for (const element of document.querySelectorAll<HTMLElement>("body *")) {
      if (!element.checkVisibility({ checkVisibilityCSS: true })) continue;
      const style = getComputedStyle(element);
      const text = Array.from(element.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join("")
        .trim();
      const size = parseFloat(style.fontSize);
      const onBoard = !!element.closest(".keyboard-board");
      const isNativeLabel =
        element.matches(
          ".studio-brand,.canvas-mode-row h1,.toolbar-metric small,.toolbar-service small,.toolbar-service strong,.inspector-hint,.summary-note",
        ) && [10, 17, 22].includes(size);
      if (
        text &&
        !allowedSizes.has(size) &&
        !isNativeLabel &&
        !(onBoard && size > 0 && size <= 20)
      )
        problems.push(
          `${element.tagName}: ${style.fontSize} ${text.slice(0, 35)}`,
        );
      if (text && style.fontStyle !== "normal")
        problems.push(`Italic: ${text.slice(0, 35)}`);
      if (/gradient/.test(style.backgroundImage) && !onBoard)
        problems.push(`Gradient: ${element.className}`);
      if (element.tagName === "SELECT" && style.appearance !== "none")
        problems.push(`Select arrow: ${element.getAttribute("aria-label")}`);
    }
    for (const element of document.querySelectorAll<HTMLElement>(
      ".dialog-body, .inspector-scroll, .studio-toolbar, .canvas-pane",
    )) {
      if (
        element.checkVisibility() &&
        element.scrollWidth > element.clientWidth + 1
      )
        problems.push(`Horizontal overflow: ${element.className}`);
    }
    if (document.documentElement.scrollWidth > innerWidth)
      problems.push("Page horizontal overflow");
    return problems;
  });
  expect(problems, name).toEqual([]);
  await capture(page, `design-${name}`);
}
