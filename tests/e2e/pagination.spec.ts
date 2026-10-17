import type { Page } from "@playwright/test";
import { test, expect } from "./extension.fixture";

const SOURCE = "http://127.0.0.1:4173/pagination-audit.html?page=1";

async function send(control: Page, message: Record<string, unknown>) {
  return control.evaluate((request) => chrome.runtime.sendMessage(request), message);
}

async function ready(control: Page, page: Page) {
  await page.goto(SOURCE);
  await expect.poll(() => control.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    if (!tab?.id) return false;
    try { return (await chrome.tabs.sendMessage(tab.id, { type: "plm:ping-content" }))?.ok === true; }
    catch { return false; }
  }, SOURCE)).toBe(true);
}

for (const id of ["native-next", "font-next", "sibling-next", "button-next", "async-next", "secure-next"]) {
  test(`通用分页复现：${id} 与数字页码均留在当前页`, async ({ context, extensionId }) => {
    const control = await context.newPage();
    await control.goto(`chrome-extension://${extensionId}/src/options.html`);
    await send(control, { type: "plm:apply-preset", presetId: "deep" });
    const source = await context.newPage();
    await ready(control, source);
    const count = context.pages().length;
    await source.locator("#number").click();
    await expect(source).toHaveURL(SOURCE.replace("page=1", "page=2"));
    await ready(control, source);
    await source.locator(`#${id}`).click();
    await expect(source).toHaveURL(/page=2/);
    expect(context.pages()).toHaveLength(count);
  });
}

test("五档均保持分页方向；脚本、表单、Shadow DOM、顺序阅读和后退一致", async ({ context, extensionId }) => {
  test.setTimeout(120_000);
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/src/options.html`);
  const source = await context.newPage();
  for (const presetId of ["precise", "content", "broad", "deep", "widest"]) {
    await send(control, { type: "plm:apply-preset", presetId });
    for (const id of ["native-next", "button-next", "chapter"]) {
      await ready(control, source);
      const count = context.pages().length;
      await source.locator(`#${id}`).click();
      await expect(source).not.toHaveURL(SOURCE);
      expect(context.pages()).toHaveLength(count);
      await source.goBack();
      await expect(source).toHaveURL(SOURCE);
    }
  }
  for (const id of ["placeholder-next", "decorated-script", "shadow-button", "form-next", "more", "older", "last", "labelled-number"]) {
    await ready(control, source);
    await send(control, { type: "plm:clear-debug-records" });
    const count = context.pages().length;
    await source.locator(`#${id}`).click();
    await expect(source).not.toHaveURL(SOURCE);
    expect(context.pages(), id).toHaveLength(count);
    if (id === "form-next") expect(new URL(source.url()).searchParams.get("formdataCount")).toBe("1");
    await expect.poll(async () => (await send(control, { type: "plm:get-debug-records" }))
      .some((record: { category: string }) => record.category === "link-pagination")).toBe(true);
  }
});

test("分页不破坏 SPA/AJAX，普通详情与无关脚本不继承分页语义", async ({ context, extensionId }) => {
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/src/options.html`);
  await send(control, { type: "plm:set-global-category-rule", category: "link-content-sequence", rule: "new-tab" });
  const source = await context.newPage();
  for (const id of ["spa-next", "ajax-next"]) {
    await ready(control, source);
    const count = context.pages().length;
    await source.locator(`#${id}`).click();
    await expect(source.locator("#state")).toHaveText("updated");
    expect(context.pages()).toHaveLength(count);
  }
  for (const id of ["script-other", "button-other", "article", "inside-content", "next-product", "expired-next"]) {
    await ready(control, source);
    await send(control, { type: "plm:clear-debug-records" });
    const opened = context.waitForEvent("page");
    await source.locator(`#${id}`).click();
    const target = await opened;
    await target.waitForLoadState();
    await expect(source).toHaveURL(SOURCE);
    await expect.poll(async () => (await send(control, { type: "plm:get-debug-records" })).length).toBeGreaterThan(0);
    const records = await send(control, { type: "plm:get-debug-records" });
    if (id !== "script-other") expect(records.every((record: { category: string }) => record.category !== "link-pagination"), id).toBe(true);
    else expect(records.some((record: { trigger: string; category: string }) => record.trigger === "window.open" && record.category !== "link-pagination")).toBe(true);
    await target.close();
  }
  await ready(control, source);
  const opened = context.waitForEvent("page");
  await source.locator("#interrupted-next").click();
  await source.locator("#unrelated-action").click();
  const target = await opened;
  await target.waitForLoadState();
  await expect(source).toHaveURL(SOURCE);
  await target.close();
});

test("原生隐私属性在同页和显式新页导航中保留，站点覆写仍优先", async ({ context, extensionId }) => {
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/src/options.html`);
  const source = await context.newPage();
  await ready(control, source);
  await source.locator("#secure-next").click();
  await expect(source).toHaveURL(/page=2/);
  expect(await source.evaluate(() => document.referrer)).toBe("");
  await send(control, { type: "plm:set-global-category-rule", category: "link-pagination", rule: "new-tab" });
  await ready(control, source);
  // Force an actual rewrite from _self to _blank, preserving the same attributes.
  await source.locator("#secure-next").evaluate((node) => node.setAttribute("target", "_self"));
  const opened = context.waitForEvent("page");
  await source.locator("#secure-next").click();
  const target = await opened;
  await expect(target).toHaveURL(/page=2/);
  expect(await target.evaluate(() => ({ referrer: document.referrer, noOpener: window.opener === null })))
    .toEqual({ referrer: "", noOpener: true });
  await expect(source).toHaveURL(SOURCE);
  await target.close();
  await send(control, { type: "plm:set-site-category-rule", hostname: "127.0.0.1", category: "link-pagination", rule: "same-tab" });
  await ready(control, source);
  const count = context.pages().length;
  await source.locator("#native-next").click();
  await expect(source).toHaveURL(/page=2/);
  expect(context.pages()).toHaveLength(count);
});

test("Ctrl/中键/键盘和禁用、下载、命名窗口、POST 的原生边界保持", async ({ context, extensionId }) => {
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/src/options.html`);
  const source = await context.newPage();
  for (const options of [{ modifiers: ["Control" as const] }, { button: "middle" as const }]) {
    await ready(control, source);
    const opened = context.waitForEvent("page");
    await source.locator("#number").click(options);
    const target = await opened;
    await expect(target).toHaveURL(/page=2/);
    await expect(source).toHaveURL(SOURCE);
    await target.close();
  }
  await ready(control, source);
  await source.locator("#button-next").focus();
  await source.keyboard.press("Enter");
  await expect(source).toHaveURL(/page=2/);
  await ready(control, source);
  const count = context.pages().length;
  // aria-disabled is deliberately paired with a website handler that cancels navigation.
  await source.locator("#disabled-next").click({ force: true });
  await expect(source).toHaveURL(SOURCE);
  expect(context.pages()).toHaveLength(count);
  const download = source.waitForEvent("download");
  await source.locator("#download-next").click();
  expect((await download).suggestedFilename()).toBe("download.txt");
  await expect(source).toHaveURL(SOURCE);
  for (const id of ["named-next", "popup-next", "post-next"]) {
    await ready(control, source);
    const opened = context.waitForEvent("page");
    await source.locator(`#${id}`).click();
    const target = await opened;
    await target.waitForLoadState();
    await expect(source).toHaveURL(SOURCE);
    await target.close();
  }
});

test("脚本相对 URL 按文档 base 解析，不因同页接管改变目的地", async ({ context, extensionId }) => {
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/src/options.html`);
  await send(control, { type: "plm:set-page-rule", url: SOURCE, mode: "same-tab" });
  const source = await context.newPage();
  await ready(control, source);
  await source.evaluate(() => {
    const base = document.createElement("base");
    base.href = "/nested/";
    document.head.append(base);
  });
  const count = context.pages().length;
  await source.locator("#base-open").click();
  await expect(source).toHaveURL("http://127.0.0.1:4173/nested/destination.html");
  expect(context.pages()).toHaveLength(count);
});
