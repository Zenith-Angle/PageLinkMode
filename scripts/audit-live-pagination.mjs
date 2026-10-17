// Optional live acceptance against public pages, using a disposable Chrome profile.
// Run after build: node scripts/audit-live-pagination.mjs
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const output = resolve("output/playwright/live-pagination");
await mkdir(output, { recursive: true });
const context = await chromium.launchPersistentContext("", {
  channel: "chrome", headless: true, ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--enable-unsafe-extension-debugging"],
});
const results = [];
try {
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send("Extensions.loadUnpacked", { path: resolve("dist") });
  await cdp.detach();
  const control = await context.newPage();
  await control.goto(`chrome-extension://${id}/src/options.html`);
  await control.evaluate(() => chrome.runtime.sendMessage({ type: "plm:apply-preset", presetId: "broad" }));
  const cases = [
    ["Hacker News", "https://news.ycombinator.com/", "a.morelink"],
    ["Baidu", "https://www.baidu.com/s?wd=TypeScript", "a:has-text('下一页'):not(.disabled)"],
    ["Bing", "https://www.bing.com/search?q=typescript", "a[title='下一页'], a[title='Next page']"],
    ["GitHub", "https://github.com/microsoft/TypeScript/issues", "a[aria-label='Next Page']"],
    ["CNBlogs", "https://www.cnblogs.com/", ".pager a:has-text('>')"],
    ["V2EX", "https://www.v2ex.com/go/programmer", "a.page_normal:has-text('2')"],
  ];
  for (const [name, url, selector] of cases.filter(([name]) => !process.env.PLM_AUDIT_SITE || name === process.env.PLM_AUDIT_SITE)) {
    const page = await context.newPage();
    const result = { name, url, status: "unverified" };
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 240)));
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      const link = page.locator(selector).first();
      await link.waitFor({ state: "visible", timeout: 12_000 });
      await page.waitForLoadState("load");
      const targetUrl = await link.evaluate((element) => element.href);
      await control.evaluate(() => chrome.runtime.sendMessage({ type: "plm:clear-debug-records" }));
      // Ensure the loaded extension is active in this exact document before clicking.
      await control.evaluate(async (url) => {
        const [tab] = await chrome.tabs.query({ url });
        if (!tab?.id || !(await chrome.tabs.sendMessage(tab.id, { type: "plm:ping-content" }))?.ok) throw new Error("content-not-ready");
      }, page.url());
      const before = page.url();
      const tabs = context.pages().length;
      await link.click({ timeout: 10_000 });
      await page.waitForURL((url) => url.href !== before, { timeout: 15_000, waitUntil: "domcontentloaded" });
      result.sameTab = context.pages().length === tabs;
      const records = await control.evaluate(() => chrome.runtime.sendMessage({ type: "plm:get-debug-records" }));
      const record = records.find((record) => record.targetUrl === targetUrl);
      result.classification = record ? { category: record.category, applied: record.applied, bypassReason: record.bypassReason } : null;
      result.destination = new URL(page.url()).origin + new URL(page.url()).pathname;
      result.status = result.sameTab && result.classification?.category === "link-pagination" ? "passed" : "failed";
      await page.screenshot({ path: resolve(output, `${name.toLowerCase().replace(/ /g, "-")}.png`) });
    } catch (error) {
      result.error = String(error.message).split("\n")[0];
      result.title = await page.title().catch(() => "unavailable");
      result.records = (await control.evaluate(() => chrome.runtime.sendMessage({ type: "plm:get-debug-records" })))
        .filter((record) => new URL(record.pageUrl).hostname === new URL(url).hostname)
        .map(({ category, applied, bypassReason }) => ({ category, applied, bypassReason }));
      result.errors = errors;
      await page.screenshot({ path: resolve(output, `${name.toLowerCase().replace(/ /g, "-")}-unverified.png`) }).catch(() => {});
      if (result.error.includes("page.waitForURL")) {
        await control.evaluate((hostname) => chrome.runtime.sendMessage({ type: "plm:set-site-enabled", hostname, enabled: false }), new URL(url).hostname);
        try {
          await page.goto(url, { waitUntil: "load", timeout: 30_000 });
          const before = page.url();
          await page.locator(selector).first().click({ timeout: 10_000 });
          await page.waitForURL((url) => url.href !== before, { timeout: 15_000 });
          result.withExtensionDisabled = "navigation-completed";
        } catch (error) { result.withExtensionDisabled = String(error.message).split("\n")[0]; }
      }
    } finally {
      results.push(result);
      console.log(JSON.stringify(result));
      await page.close();
    }
  }
} finally {
  const suffix = process.env.PLM_AUDIT_SITE?.toLowerCase().replace(/[^a-z0-9-]/g, "");
  await writeFile(resolve(output, suffix ? `results-${suffix}.json` : "results.json"), JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
  await context.close();
}
if (results.some((result) => result.status !== "passed")) process.exitCode = 1;
