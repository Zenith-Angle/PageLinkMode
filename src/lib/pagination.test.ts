import test from "node:test";
import assert from "node:assert/strict";
import { isPaginationUrlTransition } from "./pagination";

test("分页 URL 保留集合身份，支持参数、游标、静态路径和 hash 路由", () => {
  const pairs = [
    ["/list?q=cat&page=1", "/list?page=2&q=cat"],
    ["/list", "/list?page_index=2"],
    ["/list?cursor=old", "/list?cursor=opaque"],
    ["/list?after=opaque", "/list"],
    ["/list?offset=0", "/list?offset=20"],
    ["/news/", "/news/page/2/"],
    ["/news/page/2/", "/news/"],
    ["/list.html", "/list_2.html"],
    ["/forum-12-1.html", "/forum-12-2.html"],
    ["/thread-12-1-1.html", "/thread-12-2-1.html"],
    ["/app#/list?page=1", "/app#/list?page=2"],
    ["/app#!/list?page=1", "/app#!/list?page=2"],
  ];
  for (const [from, to] of pairs) {
    assert.equal(isPaginationUrlTransition(`https://example.com${from}`, `https://example.com${to}`), true, `${from} -> ${to}`);
  }
});

test("不同集合、筛选变化、内容编号和非法页码不构成分页证据", () => {
  const pairs = [
    ["/list?page=1", "/detail?page=2"],
    ["/list?q=cat&page=1", "/list?q=dog&page=2"],
    ["/list?page=1", "/list?page=1"],
    ["/list?page=1", "/list?page=next"],
    ["/post/1", "/post/2"],
    ["/forum-12-1.html", "/forum-13-2.html"],
    ["/thread-12-1-1.html", "/thread-13-2-1.html"],
    ["/app#/list?page=1", "/app#/other?page=2"],
    ["/app?tenant=a#/list?page=1", "/app?tenant=b#/list?page=2"],
    ["/list?page=1#one", "/list?page=1#two"],
  ];
  for (const [from, to] of pairs) {
    assert.equal(isPaginationUrlTransition(`https://example.com${from}`, `https://example.com${to}`), false, `${from} -> ${to}`);
  }
  assert.equal(isPaginationUrlTransition("https://example.com/list?page=1", "https://other.com/list?page=2"), false);
});
