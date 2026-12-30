import { expect, test } from "@playwright/test";

async function useStaticGlassFallback(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === "webgl2") return null;
      return getContext.call(this, type, ...args);
    };
  });
}

test("built app loads its sign-in flow and PWA assets", async ({ page }) => {
  const firestoreRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("firebase-firestore")) firestoreRequests.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Masruf" })).toBeVisible();
  await expect(page.getByPlaceholder("you@example.com")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Forgot password?" })).toBeVisible();
  const dock = page.locator(".bottom-dock");
  await expect(dock).toBeHidden();
  await expect(dock.locator("nav button")).toHaveCount(4);
  await expect(dock.locator("nav #add")).toHaveCount(0);
  await expect(dock.locator(".add-control > #add")).toHaveCount(1);
  expect(firestoreRequests).toHaveLength(0);

  const manifest = await page.request.get("/manifest.json");
  expect(manifest.ok()).toBe(true);
  const manifestData = await manifest.json();
  expect(manifestData.name).toBe("Masruf");
  expect(manifestData.theme_color).toBe("#0f1614");

  const worker = await page.request.get("/sw.js");
  expect(worker.ok()).toBe(true);
  expect(await worker.text()).toContain("masruf-");
  expect(await page.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]').getAttribute("content")).toBe("#0f1614");
});

test("sign-in layout adapts to narrow phones through large desktop", async ({ page }) => {
  await useStaticGlassFallback(page);
  await page.goto("/");
  await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
  const worker = await page.request.get("/sw.js");
  const tabBarAsset = (await worker.text()).match(/(\.\/assets\/liquid-tabbar-[^"]+\.js)/)?.[1];
  expect(tabBarAsset).toBeTruthy();
  await page.evaluate(async (asset) => {
    const dock = document.querySelector(".bottom-dock");
    const fallback = document.querySelector("#tab-bar-fallback");
    const root = document.querySelector("#tab-bar-root");
    dock.hidden = false;
    fallback.hidden = true;
    root.hidden = false;
    const { mountTabBar } = await import(new URL(asset, location.href).href);
    mountTabBar(root, "home");
  }, tabBarAsset);
  await expect(page.locator('#tab-bar-root [role="tab"]')).toHaveCount(4);
  const barStyles = await page.locator("#tab-bar-root [data-glass-host]").evaluate((host) => {
    const tabs = [...host.querySelectorAll('[role="tab"]')];
    return {
      radius: Number.parseFloat(getComputedStyle(host).borderRadius),
      surface: getComputedStyle(host).backgroundColor,
      tabs: tabs.map((tab) => {
        const style = getComputedStyle(tab);
        return { borderWidth: style.borderWidth, background: style.backgroundColor };
      }),
    };
  });
  expect(barStyles.radius).toBeGreaterThan(300);
  expect(barStyles.surface).not.toBe("rgba(0, 0, 0, 0)");
  expect(barStyles.tabs.every((tab) => tab.borderWidth === "0px" && tab.background === "rgba(0, 0, 0, 0)")).toBe(true);

  for (const width of [260, 320, 360, 390, 600, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { name: "Masruf" })).toBeVisible();
    const dock = page.locator(".bottom-dock");
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
    const dockMetrics = await dock.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      const buttons = [...element.querySelectorAll('#tab-bar-root [role="tab"], #add')].map((button) => {
        const { width, height } = button.getBoundingClientRect();
        return Math.min(width, height);
      });
      return { left, right, viewport: document.documentElement.clientWidth, buttons };
    });
    expect(dockMetrics.left, `dock extends beyond the left edge at ${width}px`).toBeGreaterThanOrEqual(0);
    expect(dockMetrics.right, `dock extends beyond the right edge at ${width}px`).toBeLessThanOrEqual(dockMetrics.viewport);
    expect(dockMetrics.buttons.every((size) => size >= 44), `dock touch targets below 44px at ${width}px`).toBe(true);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    const controls = await page.getByRole("button", { name: /Sign in|Forgot password/ }).evaluateAll((buttons) =>
      buttons.map((button) => Math.min(button.getBoundingClientRect().width, button.getBoundingClientRect().height)));
    expect(controls.every((size) => size >= 44), `touch targets below 44px at ${width}px`).toBe(true);
  }
});

test("glass tabs select the matching app view and accessible panel", async ({ page }) => {
  await useStaticGlassFallback(page);
  await page.goto("/");
  await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
  const worker = await page.request.get("/sw.js");
  const tabBarAsset = (await worker.text()).match(/(\.\/assets\/liquid-tabbar-[^"]+\.js)/)?.[1];
  expect(tabBarAsset).toBeTruthy();
  await page.evaluate(async (asset) => {
    const dock = document.querySelector(".bottom-dock");
    const fallback = document.querySelector("#tab-bar-fallback");
    const root = document.querySelector("#tab-bar-root");
    dock.hidden = false;
    fallback.hidden = true;
    root.hidden = false;
    const { mountTabBar } = await import(new URL(asset, location.href).href);
    mountTabBar(root, "home");
  }, tabBarAsset);

  const reports = page.getByRole("tab", { name: "Reports" });
  await reports.click();
  await expect(reports).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Your reports" })).toBeVisible();
  await expect(page.locator("#view-content")).toHaveAttribute("role", "tabpanel");
  await expect(page.locator("#view-content")).toHaveAttribute("aria-labelledby", "kharcha-tab-reports");
  await expect(reports).toHaveAttribute("aria-controls", "view-content");
});

test("production service worker precaches the tab bar for offline use", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4173",
    serviceWorkers: "allow",
  });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const tabBarAsset = await page.evaluate(async () => {
      const cacheName = (await caches.keys()).find((name) => name.startsWith("masruf-"));
      if (!cacheName) throw new Error("The Masruf service worker cache is missing.");
      const keys = await (await caches.open(cacheName)).keys();
      return keys.map((request) => new URL(request.url).pathname)
        .find((pathname) => /liquid-tabbar-[^/]+\.js$/.test(pathname));
    });
    expect(tabBarAsset).toBeTruthy();

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
    const status = await page.evaluate(async (path) => (await fetch(path)).status, tabBarAsset);
    expect(status).toBe(200);
  } finally {
    await context.close();
  }
});

test("light and dark system appearances keep the sign-in flow readable", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    const palette = await page.evaluate(() => ({
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
      gold: getComputedStyle(document.documentElement).getPropertyValue("--gold").trim(),
    }));
    const expected = colorScheme === "dark"
      ? { accent: "#10b981", gold: "#d2b36d" }
      : { accent: "#059669", gold: "#9b7625" };
    expect(palette).toEqual(expected);
  }
});
