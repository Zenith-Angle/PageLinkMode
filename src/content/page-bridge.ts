import { classifyWindowOpen, resolveNavigationDecision } from "../lib/navigation";
import type { BridgeWindowOpenMessage, NavigationDecision, PageBridgeConfig } from "../lib/types";
import { getNavigationControl } from "./dom";

(() => {
  const originalOpen = window.open.bind(window);
  const patchedFlag = "__pagelinkmode_open_patched__";
  let config: PageBridgeConfig | null = null;
  let activation: { control: Element | null; modified: boolean; sourceUrl: string; expiresAt: number } | null = null;

  if ((window as typeof window & Record<string, boolean>)[patchedFlag]) return;
  (window as typeof window & Record<string, boolean>)[patchedFlag] = true;

  const captureActivation = (event: MouseEvent | KeyboardEvent) => {
    if (!event.isTrusted) { activation = null; return; }
    activation = {
      control: getNavigationControl(event.target, event.composedPath()),
      modified: ("button" in event && event.button !== 0) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey,
      sourceUrl: window.location.href,
      expiresAt: performance.now() + 1000,
    };
  };
  window.addEventListener("pointerdown", captureActivation, true);
  window.addEventListener("click", captureActivation, true);
  window.addEventListener("auxclick", captureActivation, true);
  window.addEventListener("keydown", captureActivation, true);
  window.addEventListener("pagehide", () => { activation = null; });

  window.addEventListener("message", (event: MessageEvent<BridgeConfigMessage>) => {
    if (event.source === window && event.data?.source === "pagelinkmode-content" && event.data.type === "bridge-config") {
      config = event.data.config;
    }
  });

  window.open = function patchedWindowOpen(url?: string | URL, target?: string, features?: string): Window | null {
    if (!url || !config) return originalOpen(url, target, features);
    const resolvedUrl = resolveTargetUrl(url);
    if (!resolvedUrl) return originalOpen(url, target, features);

    const userActive = navigator.userActivation?.isActive === true;
    const current = activation && activation.expiresAt >= performance.now() && activation.sourceUrl === window.location.href
      ? activation : null;
    const facts = classifyWindowOpen(resolvedUrl, target, features, window.location.href, {
      userIntent: current?.modified ? "modified" : userActive ? "script-active" : "script-passive",
      navigationControl: current?.control ?? undefined,
    });
    const decision = resolveNavigationDecision(facts, config);

    if (!decision.applied) {
      const result = originalOpen(url, target, features);
      postWindowOpenDecision(facts, decision, config.bridgeToken);
      return result;
    }

    if (decision.disposition === "same-tab") {
      postWindowOpenDecision(facts, decision, config.bridgeToken);
      return originalOpen(resolvedUrl.toString(), "_self", features);
    }

    const opened = originalOpen(resolvedUrl.toString(), "_blank", features);
    const actualDecision: NavigationDecision = opened === null
      ? { ...decision, applied: false, disposition: decision.nativeDisposition, bypassReason: "popup-blocked" }
      : decision;
    postWindowOpenDecision(facts, actualDecision, config.bridgeToken);
    return opened;
  };
})();

interface BridgeConfigMessage {
  source: "pagelinkmode-content";
  type: "bridge-config";
  config: PageBridgeConfig;
}

function postWindowOpenDecision(
  facts: ReturnType<typeof classifyWindowOpen>,
  decision: NavigationDecision,
  bridgeToken: string,
): void {
  const message: BridgeWindowOpenMessage = {
    source: "pagelinkmode-bridge",
    type: "window-open",
    bridgeToken,
    facts,
    decision,
  };
  window.postMessage(message, getPostMessageTargetOrigin());
}

function resolveTargetUrl(url: string | URL): URL | null {
  try { return new URL(url.toString(), document.baseURI); } catch { return null; }
}

function getPostMessageTargetOrigin(): string { return window.location.origin === "null" ? "*" : window.location.origin; }
