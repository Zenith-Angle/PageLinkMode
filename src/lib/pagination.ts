import { parseUrl } from "./url";

export const PAGINATION_CONTAINER_SELECTORS = [
  "[class*='pagination' i]", "[class*='pager' i]", "[class*='page-numbers' i]",
  "[class*='pagenav' i]", "[class*='page-nav' i]", "[data-pagination]",
  "[id*='pagination' i]", "[id*='pager' i]", "[class~='pages' i]", "[class~='pg']",
  "[class*='query-pagination' i]", "[class*='posts-navigation' i]",
  "[data-testid*='pagination' i]", "[aria-label*='pagination' i]",
  "[aria-label*='page navigation' i]", "[aria-label*='分页']", "[aria-label*='分頁']",
  "[aria-label*='翻页']", "[aria-label*='翻頁']",
].join(", ");

const PAGE_KEYS = new Set([
  "page", "p", "pg", "pn", "pageno", "pagenum", "pagenumber", "pageindex", "paged",
  "start", "offset", "cursor", "after", "before", "continuation", "continuationtoken", "pagetoken",
  "first", "skip", "limitstart", "currentpage", "pagecursor", "pagenext", "pageprevious",
]);
const NUMERIC_PAGE_KEYS = new Set([
  "page", "p", "pg", "pn", "pageno", "pagenum", "pagenumber", "pageindex", "paged", "start", "offset",
  "first", "skip", "limitstart", "currentpage",
]);
const EDGE_DECORATION = /^[\s<>«»‹›←→⇐⇒⟨⟩❮❯➜◀▶◁▷|]+|[\s<>«»‹›←→⇐⇒⟨⟩❮❯➜◀▶◁▷|]+$/g;
const EXPLICIT_PAGE_LABEL = /^(?:(?:上|下|前|后|後)(?:一)?[页頁]|(?:上一|下一|前一|后一|後一)[页頁]|(?:go\s+to\s+(?:the\s+)?)?(?:next|prev(?:ious)?|first|last)\s+page|(?:次|前)のページ|다음\s*페이지|이전\s*페이지|page\s+(?:suivante|précédente)|(?:siguiente|anterior)\s+página|página\s+(?:siguiente|anterior)|(?:nächste|vorherige)\s+seite)(?:\s*\(?\d+\)?)?$/i;
const COLLECTION_LABEL = /^(?:(?:older|newer|next|previous|more)\s+(?:posts|entries|results|items)|(?:load|show|view)\s+more(?:\s+(?:results|posts|items))?|更多(?:结果|結果|文章)|往日文章)$/i;
const NUMERIC_LABEL = /^(?:\d{1,7}|第?\s*\d{1,7}\s*[页頁]|(?:go\s+to\s+)?page\s+\d{1,7})$/i;
const WEAK_PAGE_LABEL = /^(?:首[页頁]|尾[页頁]|末[页頁]|最[初后後][页頁]|prev(?:ious)?|next|first|last|more|older|newer|suivant[e]?|précédent[e]?|siguiente|anterior|weiter|zurück|次へ|前へ|次|前|다음|이전)$/i;
const CONTENT_SEQUENCE_LABEL = /(?:[上下](?:一|個|个)?(?:篇|章|节|節|集|话|話)|(?:previous|next)\s+(?:article|chapter|post|item|product|episode|photo|video)\b)/i;
const ICON_LABEL = /^(?:[<>«»‹›←→⇐⇒⟨⟩❮❯➜◀▶◁▷\uE000-\uF8FF]+|(?:chevron|arrow|keyboard_arrow)_(?:left|right)|navigate_(?:next|before))$/i;

/** Own control labels only: a neighbouring chapter title must not label this link. */
export function getNavigationLabels(anchor: Element): string[] {
  const labels = [anchor.textContent ?? "", anchor.getAttribute("aria-label") ?? "", anchor.getAttribute("title") ?? ""];
  const root = anchor.getRootNode?.() as Document | ShadowRoot | undefined;
  for (const id of (anchor.getAttribute("aria-labelledby") ?? "").split(/\s+/).slice(0, 8)) {
    if (id) labels.push(root?.getElementById?.(id)?.textContent ?? "");
  }
  // Icons often expose their name on the image or SVG rather than the anchor.
  for (const element of Array.from(anchor.querySelectorAll?.("img[alt], svg title, [aria-label]") ?? []).slice(0, 8)) {
    labels.push(element.getAttribute("alt") ?? element.getAttribute("aria-label") ?? element.textContent ?? "");
  }
  if (anchor.localName === "input") labels.push(anchor.getAttribute("value") ?? "");
  return labels.map((label) => label.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}

export function hasExplicitContentSequenceLabel(anchor: Element): boolean {
  return getNavigationLabels(anchor).some((label) => CONTENT_SEQUENCE_LABEL.test(label));
}

export function isPaginationNavigation(anchor: Element, targetUrl: string, currentUrl: string): boolean {
  const current = parseUrl(currentUrl);
  const target = parseUrl(targetUrl);
  if (!current || !target || current.origin !== target.origin || !/^https?:$/.test(target.protocol)) return false;
  if (isDisabledNavigationControl(anchor) || hasExplicitContentSequenceLabel(anchor)) return false;
  const labels = getNavigationLabels(anchor).map((label) => label.replace(EDGE_DECORATION, "").replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, "$1"));
  if (labels.some((label) => EXPLICIT_PAGE_LABEL.test(label))) return true;

  const container = anchor.closest(PAGINATION_CONTAINER_SELECTORS) !== null;
  const transition = isPaginationUrlTransition(currentUrl, targetUrl);
  const weakLabel = labels.some((label) => WEAK_PAGE_LABEL.test(label) || NUMERIC_LABEL.test(label));
  const rel = /\b(?:prev|next)\b/i.test(anchor.getAttribute("rel") ?? "");
  const iconOnly = labels.every((label) => !label || ICON_LABEL.test(label));
  const collectionLabel = labels.some((label) => COLLECTION_LABEL.test(label));
  if (collectionLabel && (container || isPaginationUrlTransition(currentUrl, targetUrl, true))) return true;
  // A container alone is not enough: documentation/cards can live inside a pager.
  if (!(weakLabel || rel || iconOnly)) return false;
  return container || transition || hasPaginationPeers(anchor, targetUrl, currentUrl);
}

export function isDisabledNavigationControl(control: Element): boolean {
  return control.hasAttribute("disabled") || control.closest("[aria-disabled='true'], [inert]") !== null;
}

/** Bound the search to a small local control group; never infer from the whole page. */
function hasPaginationPeers(control: Element, targetUrl: string, currentUrl: string): boolean {
  if (!isPaginationUrlTransition(currentUrl, targetUrl, true)) return false;
  let parent = control.parentElement;
  for (let depth = 0; parent && depth < 4; depth++, parent = parent.parentElement) {
    if (/^(?:body|main|article|html)$/.test(parent.localName)) break;
    const links = parent.querySelectorAll("a[href], area[href]");
    if (links.length > 40) break;
    const destinations = new Set<string>();
    for (const peer of links) {
      if (!getNavigationLabels(peer).some((label) => NUMERIC_LABEL.test(label))) continue;
      const href = resolveControlHref(peer);
      if (href && isPaginationUrlTransition(currentUrl, href, true)) destinations.add(paginationPosition(href));
    }
    if (destinations.size >= 2) return true;
  }
  return false;
}

export function resolveControlHref(control: Element): string | null {
  const raw = control.getAttribute("href") ?? control.getAttribute("xlink:href");
  if (!raw || /^\s*(?:#|javascript:)/i.test(raw)) return null;
  try { return new URL(raw, control.ownerDocument.baseURI).href; } catch { return null; }
}

/** Script navigation must still agree with the clicked control's destination. */
export function isPaginationScriptNavigation(control: Element, targetUrl: string, sourceUrl: string): boolean {
  if (isDisabledNavigationControl(control)) return false;
  const href = resolveControlHref(control);
  if (href) {
    return isPaginationNavigation(control, href, sourceUrl) &&
      (href === targetUrl || samePaginationDestination(href, targetUrl));
  }
  // A button label alone must not turn unrelated opens into pagination.
  return isPaginationUrlTransition(sourceUrl, targetUrl, true) && isPaginationNavigation(control, targetUrl, sourceUrl);
}

export function isPaginationFormNavigation(form: HTMLFormElement, submitter: HTMLElement | null | undefined, action: string, sourceUrl: string): boolean {
  try {
    const target = new URL(action);
    // FormData(form) fires a website-visible formdata event. Classification must
    // only observe controls; the browser still serializes the real submission.
    const query = new URLSearchParams();
    for (const field of Array.from(form.elements)) {
      if (!/^(?:input|button|select|textarea)$/.test(field.localName)) return false;
      const input = field as HTMLInputElement;
      if (!input.name || field.matches(":disabled")) continue;
      if (/^(?:file|image|password)$/.test(input.type)) return false;
      if ((field.localName === "button" || /^(?:submit|reset|button)$/.test(input.type)) && field !== submitter) continue;
      if (/^(?:checkbox|radio)$/.test(input.type) && !input.checked) continue;
      if (field.localName === "select") {
        for (const option of Array.from((field as HTMLSelectElement).selectedOptions)) {
          if (!option.disabled && !option.closest("optgroup[disabled]")) query.append(input.name, option.value);
        }
      } else query.append(input.name, input.value);
    }
    target.search = query.toString();
    if (!isPaginationUrlTransition(sourceUrl, target.href, true)) return false;
    const control = submitter ?? form;
    return isPaginationNavigation(control, target.href, sourceUrl) || control.closest(PAGINATION_CONTAINER_SELECTORS) !== null;
  } catch { return false; }
}

function samePaginationDestination(expected: string, actual: string): boolean {
  const before = paginationRoute(expected);
  const after = paginationRoute(actual);
  if (!before || !after || before.origin !== after.origin || before.pathname !== after.pathname) return false;
  return paginationPosition(expected) === paginationPosition(actual) &&
    [...before.searchParams.keys()].every((key) => JSON.stringify(before.searchParams.getAll(key)) === JSON.stringify(after.searchParams.getAll(key)));
}

function paginationPosition(raw: string): string {
  const url = paginationRoute(raw)!;
  return JSON.stringify([url.pathname, [...url.searchParams].filter(([key]) => PAGE_KEYS.has(normalizePageKey(key))).sort()]);
}

/** Compare collection identity, not just the presence of `page` on the destination. */
export function isPaginationUrlTransition(currentUrl: string, targetUrl: string, allowAddedQuery = false): boolean {
  const current = paginationRoute(currentUrl);
  const target = paginationRoute(targetUrl);
  if (!current || !target || current.origin !== target.origin || current.href === target.href) return false;
  if (allowAddedQuery) {
    if ([...current.searchParams.keys()].some((key) => !PAGE_KEYS.has(normalizePageKey(key)) &&
      JSON.stringify(current.searchParams.getAll(key)) !== JSON.stringify(target.searchParams.getAll(key)))) return false;
  } else if (nonPageQuery(current) !== nonPageQuery(target)) return false;
  if (current.pathname === target.pathname) {
    const keys = new Set([...current.searchParams.keys(), ...target.searchParams.keys()]);
    return [...keys].some((key) => {
      const normalized = normalizePageKey(key);
      if (!PAGE_KEYS.has(normalized)) return false;
      const before = current.searchParams.getAll(key);
      const after = target.searchParams.getAll(key);
      if (JSON.stringify(before) === JSON.stringify(after)) return false;
      return [...before, ...after].every((value) => NUMERIC_PAGE_KEYS.has(normalized)
        ? /^\d+$/.test(value) || normalized === "page" && value === "last" : value.length > 0);
    });
  }
  const before = paginationPath(current.pathname);
  const after = paginationPath(target.pathname);
  return (before.paged || after.paged) && before.collection === after.collection;
}

function normalizePageKey(key: string): string {
  return key.toLowerCase().replace(/^page\[(number|size|offset|cursor)\]$/, "page$1")
    .replace(/^pageoffset$/, "offset").replace(/[_\-[\]]/g, "");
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
  const normalized = path.replace(/\/(?:page|paged|p)\/\d+\/?$/i, "/")
    .replace(/\/(list|index|page)[_-]\d+(\.(?:s?html?|php|aspx?))$/i, "/$1$2")
    .replace(/\/(forum|forumdisplay)[_-](\d+)[_-]\d+(\.[a-z]+)$/i, "/$1-$2$3")
    .replace(/\/(thread|topic)[_-](\d+)[_-]\d+([_-]\d+\.[a-z]+)$/i, "/$1-$2$3");
  return { collection: normalized.replace(/\/$/, ""), paged: normalized !== path };
}
