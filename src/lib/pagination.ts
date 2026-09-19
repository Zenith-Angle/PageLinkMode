import type { NavigableLinkElement } from "./types";
import { parseUrl } from "./url";

export const PAGINATION_CONTAINER_SELECTORS = [
  "[class*='pagination' i]", "[class*='pager' i]", "[class*='page-numbers' i]",
  "[class*='pagenav' i]", "[class*='page-nav' i]", "[data-pagination]",
  "[data-testid*='pagination' i]", "[aria-label*='pagination' i]",
  "[aria-label*='page navigation' i]", "[aria-label*='分页']", "[aria-label*='分頁']",
  "[aria-label*='翻页']", "[aria-label*='翻頁']",
].join(", ");

const PAGE_KEYS = new Set([
  "page", "p", "pg", "pn", "pageno", "pagenum", "pagenumber", "pageindex", "paged",
  "start", "offset", "cursor", "after", "before", "continuation", "continuationtoken", "pagetoken",
]);
const NUMERIC_PAGE_KEYS = new Set([
  "page", "p", "pg", "pn", "pageno", "pagenum", "pagenumber", "pageindex", "paged", "start", "offset",
]);
const EDGE_DECORATION = /^[\s<>«»‹›←→⇐⇒⟨⟩❮❯➜◀▶◁▷|]+|[\s<>«»‹›←→⇐⇒⟨⟩❮❯➜◀▶◁▷|]+$/g;
const EXPLICIT_PAGE_LABEL = /^(?:(?:上|下|前|后|後)(?:一)?[页頁]|(?:上一|下一|前一|后一|後一)[页頁]|(?:go\s+to\s+(?:the\s+)?)?(?:next|prev(?:ious)?|first|last)\s+page|(?:次|前)のページ|다음\s*페이지|이전\s*페이지|page\s+(?:suivante|précédente)|(?:siguiente|anterior)\s+página|página\s+(?:siguiente|anterior)|(?:nächste|vorherige)\s+seite)$/i;
const WEAK_PAGE_LABEL = /^(?:\d{1,7}|第?\s*\d{1,7}\s*[页頁]|(?:go\s+to\s+)?page\s+\d{1,7}|首[页頁]|尾[页頁]|末[页頁]|最[初后後]页|prev(?:ious)?|next|first|last)$/i;
const CONTENT_SEQUENCE_LABEL = /(?:上[一個个]?篇|下[一個个]?篇|上一章|下一章|上一节|下一节|previous\s+(?:article|chapter|post|item)|next\s+(?:article|chapter|post|item))/i;

/** Own control labels only: a neighbouring chapter title must not label this link. */
export function getNavigationLabels(anchor: NavigableLinkElement): string[] {
  const labels = [anchor.textContent ?? "", anchor.getAttribute("aria-label") ?? "", anchor.getAttribute("title") ?? ""];
  const root = anchor.getRootNode?.() as Document | ShadowRoot | undefined;
  for (const id of (anchor.getAttribute("aria-labelledby") ?? "").split(/\s+/).slice(0, 8)) {
    if (id) labels.push(root?.getElementById?.(id)?.textContent ?? "");
  }
  // Icons often expose their name on the image or SVG rather than the anchor.
  for (const element of Array.from(anchor.querySelectorAll?.("img[alt], svg title, [aria-label]") ?? []).slice(0, 8)) {
    labels.push(element.getAttribute("alt") ?? element.getAttribute("aria-label") ?? element.textContent ?? "");
  }
  return labels.map((label) => label.normalize("NFKC").replace(/\s+/g, " ").trim()).filter(Boolean);
}

export function hasExplicitContentSequenceLabel(anchor: NavigableLinkElement): boolean {
  return getNavigationLabels(anchor).some((label) => CONTENT_SEQUENCE_LABEL.test(label));
}

export function isPaginationNavigation(anchor: NavigableLinkElement, targetUrl: string, currentUrl: string): boolean {
  const current = parseUrl(currentUrl);
  const target = parseUrl(targetUrl);
  if (!current || !target || current.origin !== target.origin || !/^https?:$/.test(target.protocol)) return false;
  if (hasExplicitContentSequenceLabel(anchor)) return false;
  const labels = getNavigationLabels(anchor).map((label) => label.replace(EDGE_DECORATION, "").replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, "$1"));
  if (labels.some((label) => EXPLICIT_PAGE_LABEL.test(label))) return true;

  const container = anchor.closest(PAGINATION_CONTAINER_SELECTORS) !== null;
  const transition = isPaginationUrlTransition(currentUrl, targetUrl);
  const weakLabel = labels.some((label) => WEAK_PAGE_LABEL.test(label));
  const rel = /\b(?:prev|next)\b/i.test(anchor.rel);
  const iconOnly = labels.every((label) => !label) && anchor.querySelector("svg, img") !== null;
  const arrowOnly = getNavigationLabels(anchor).some((label) => /^[<>«»‹›←→⇐⇒⟨⟩❮❯➜◀▶◁▷]+$/.test(label));
  // A container alone is not enough: documentation/cards can live inside a pager.
  return (container || transition) && (weakLabel || rel || iconOnly || arrowOnly);
}

/** Compare collection identity, not just the presence of `page` on the destination. */
export function isPaginationUrlTransition(currentUrl: string, targetUrl: string): boolean {
  const current = paginationRoute(currentUrl);
  const target = paginationRoute(targetUrl);
  if (!current || !target || current.origin !== target.origin || current.href === target.href) return false;
  if (nonPageQuery(current) !== nonPageQuery(target)) return false;
  if (current.pathname === target.pathname) {
    const keys = new Set([...current.searchParams.keys(), ...target.searchParams.keys()]);
    return [...keys].some((key) => {
      const normalized = normalizePageKey(key);
      if (!PAGE_KEYS.has(normalized)) return false;
      const before = current.searchParams.getAll(key);
      const after = target.searchParams.getAll(key);
      if (JSON.stringify(before) === JSON.stringify(after)) return false;
      return [...before, ...after].every((value) => NUMERIC_PAGE_KEYS.has(normalized) ? /^\d+$/.test(value) : value.length > 0);
    });
  }
  const before = paginationPath(current.pathname);
  const after = paginationPath(target.pathname);
  return (before.paged || after.paged) && before.collection === after.collection;
}

function normalizePageKey(key: string): string {
  return key.toLowerCase().replace(/[_\-[\]]/g, "");
}

function nonPageQuery(url: URL): string {
  return JSON.stringify([...url.searchParams].filter(([key]) => !PAGE_KEYS.has(normalizePageKey(key)))
    .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv)));
}

function paginationRoute(raw: string): URL | null {
  const url = parseUrl(raw);
  if (!url) return null;
  if (/^#!?\//.test(url.hash)) {
    const route = new URL(url.hash.replace(/^#!/, "").replace(/^#/, ""), url.origin);
    // Keep the outer document/query as part of route identity.
    route.pathname = `${url.pathname}|${url.search}|${route.pathname}`;
    return route;
  }
  url.hash = "";
  return url;
}

function paginationPath(path: string): { collection: string; paged: boolean } {
  const normalized = path.replace(/\/(?:page|paged)\/\d+\/?$/i, "/")
    .replace(/\/(list|index|page)[_-]\d+(\.(?:s?html?|php|aspx?))$/i, "/$1$2")
    .replace(/\/(forum|forumdisplay)[_-](\d+)[_-]\d+(\.[a-z]+)$/i, "/$1-$2$3")
    .replace(/\/(thread|topic)[_-](\d+)[_-]\d+([_-]\d+\.[a-z]+)$/i, "/$1-$2$3");
  return { collection: normalized.replace(/\/$/, ""), paged: normalized !== path };
}
