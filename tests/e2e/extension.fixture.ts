import { test as base, chromium, type BrowserContext, type Worker } from "@playwright/test";
import path from "node:path";

type ExtensionFixtures = {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
};

export async function launchExtensionContext(profile: string): Promise<BrowserContext> {
  const extensionPath = path.resolve(process.cwd(), "dist");
  const useChrome = process.env.PLM_TEST_BROWSER === "chrome";
  const context = await chromium.launchPersistentContext(profile, {
    channel: useChrome ? "chrome" : "chromium",
    headless: true,
    ignoreDefaultArgs: useChrome ? ["--disable-extensions"] : [],
    args: useChrome ? ["--enable-unsafe-extension-debugging"] : [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  });
  if (useChrome) {
    try {
      const session = await context.browser()!.newBrowserCDPSession();
      await session.send("Extensions.loadUnpacked", { path: extensionPath });
      await session.detach();
    } catch (error) {
      await context.close();
      throw error;
    }
  }
  return context;
}

export const test = base.extend<ExtensionFixtures>({
  context: async ({}, use, testInfo) => {
    const context = await launchExtensionContext(testInfo.outputPath("profile"));
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent("serviceworker");
    await use(worker);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).hostname);
  },
});

export const expect = test.expect;
