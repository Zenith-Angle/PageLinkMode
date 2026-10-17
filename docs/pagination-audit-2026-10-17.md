# 0.6.4 分页与连续导航审计

调查日期：2026-10-17（北京时间）。目标是消除“数字页码同页，下一页新开”的共性原因，并检查同类导航与误判边界。

## 结论与修正

| 层次 | 原问题 | 修正 |
| --- | --- | --- |
| 预设 | 前四档对分页保持原生，最高档强制新开；识别正确也不能统一方向 | 五档分页和明确的顺序阅读均同页；显式分类、站点和页面规则继续优先 |
| 识别 | 空白/CSS 字体图标、非链接按钮、部分页号参数漏判 | 统一读取控件语义，补充图标、局部数字组、偏移量和嵌套参数 |
| URL | 严格比较所有非分页参数，新增辅助参数可破坏匹配 | 仅在有控件上下文时允许新增辅助参数；已有搜索条件仍须一致 |
| 脚本 | 只关联当前任务内有相同 href 的链接；按钮与定时回调丢失语义 | 记录真实激活控件；在 1 秒内结合目标校验，支持按钮、占位链接、短暂异步和追加参数 |
| 执行 | `noopener/noreferrer/referrerpolicy` 一律跳过，原生新开继续发生 | 使用不带网站事件处理器的原生链接激活，保留隐私属性并修改目标标签 |
| GET 表单 | 翻页提交进入普通表单类别，规则可能与分页不同 | 只读提交控件推断分页，仍由浏览器完成唯一一次原生提交 |
| 禁用控件 | `aria-disabled` 链接可能先于网站处理被接管 | 禁用与 inert 控件保持网站处理 |
| 相对 URL | 脚本接管使用当前 location 解析，忽略文档 base，可能跳错目录 | 与浏览器一致按 `document.baseURI` 解析 |
| 旧配置 | 只改默认值无法修复已保存预设 | 精确匹配完整旧预设后更新两个导航类别；保留自定义、导入及所有作用域例外 |

没有新增按 hostname 判断的分页补丁。已有的 Pixiv、静态论坛、Shadow DOM 和旧式 frame 回归保留。

## 公开网站与组件调研

以下将真实 DOM 观察、当前版本点击验收和文档研究分开记录。访问页面成功并不等于扩展行为验收通过。

| 样本 | 观察结果与启示 | 验证层次 |
| --- | --- | --- |
| [Hacker News](https://news.ycombinator.com/) | `More` + `rel=next` + `?p=2`，旧式表格布局 | 当前扩展真实点击通过，同页 |
| [Bing](https://www.bing.com/search?q=typescript) | `first` 偏移量及额外查询参数；文字/ARIA 下一页 | 当前扩展真实点击通过，同页 |
| [博客园](https://www.cnblogs.com/) | `.pager`、`/sitehome/p/2`、裸 `>` 箭头 | 当前扩展真实点击通过，同页，保留网站自身更新 |
| [V2EX](https://www.v2ex.com/go/programmer) | `page_normal` 数字链接与表格容器；评论数同样是数字，不能一律视为页码 | 当前扩展数字分页真实点击通过，同页 |
| [百度](https://www.baidu.com/s?wd=TypeScript) | 日常 Chrome 中取得数字页码及下一页 DOM，两者带不同辅助参数 | DOM 已观察；独立 Chrome 遇到“百度安全验证”，未计为点击通过 |
| [GitHub Issues](https://github.com/microsoft/TypeScript/issues) | ARIA Next Page、分页容器、数字页码，SPA | DOM 已观察；独立环境启用与禁用扩展均点击等待超时，未计为通过 |
| [MUI](https://mui.com/material-ui/react-pagination/) | 同时存在按钮、路由链接、表格翻页，ARIA 为 Go to next page | 官方文档与真实 DOM；按钮/链接模式进入本地浏览器回归 |
| [Element Plus](https://element-plus.org/en-US/component/pagination) | 无 href 的 button、SVG、ARIA 禁用状态 | 官方文档与真实 DOM；按钮/禁用模式进入本地浏览器回归 |
| [Bootstrap](https://getbootstrap.com/docs/5.0/components/pagination/) | 列表容器、数字链接、装饰箭头与无障碍文字 | 官方示例研究；对应本地回归 |
| [Ant Design](https://ant.design/components/pagination/) | prev/next 可定制内容，不应依赖固定文字 | 官方文档研究；已有 ant-pagination 图标回归保留 |
| [WordPress](https://developer.wordpress.org/themes/classic-themes/functionality/pagination/) | 集合的 older/newer posts 与单篇文章的 next post 是不同导航 | 官方文档研究；集合标签与顺序阅读分开回归 |
| [Django](https://docs.djangoproject.com/en/5.2/ref/class-based-views/mixins-multiple-object/) | 页码参数可接受 `last` | 官方文档研究；URL 逻辑回归 |
| [Solidot](https://www.solidot.org/) | 观察到日期参数的“往日文章”，不能只按数字值认分页 | DOM 观察；此非标准日期导航未计为覆盖 |
| [phpBB 社区](https://www.phpbb.com/community/viewforum.php?f=64)、[WordPress News](https://wordpress.org/news/) | 本次页面未取得有效分页控件 | 不计为通过或已覆盖 |

## 自动验证

最终结果：类型检查通过、98 项逻辑测试通过、31 项真实 Chrome E2E 通过。0.6.4 的 dist/ZIP 逐字节一致：20 个文件，解包总大小 1,578,660 字节。公开网站点击复测 4 项通过、2 项明确未验证。日志为 `output/playwright/verify-0.6.4-final.log`；公开样本结果为 `output/playwright/live-pagination/results.json`。

可重复执行：

```powershell
$env:PLM_TEST_BROWSER='chrome'
npm run verify
npm run package:dist
npm run verify:artifacts
node scripts/audit-live-pagination.mjs
```

`audit-live-pagination.mjs` 使用独立 Chrome 配置，加载当前 dist，读取扩展真实调试记录并点击公开页面。可用 `$env:PLM_AUDIT_SITE='GitHub'` 单独复查样本。远程页面超时或无有效控件会以非零状态退出，不会静默计为成功。结果和截图在 `output/playwright/live-pagination/`，不进入交付包。

代码与本地浏览器回归覆盖：

- 六个原始失败模式：原生 `_blank`、字体图标、无标注局部页码组、按钮 `window.open`、异步按钮、带隐私属性的链接。旧实现均实际复现；修正后均通过。
- 五档一致性、数字页码、首尾页、短标签、多语言、图像/SVG、偏移量、游标、嵌套参数、静态路径、hash 路由、动态链接、开放 Shadow DOM、iframe/frameset。
- GET 分页表单保持一次浏览器提交；`formdata` 事件只触发一次。识别不能使用 `new FormData(form)`，因为该构造会触发站点事件，见 [MDN 文档](https://developer.mozilla.org/en-US/docs/Web/API/FormData/FormData)。
- SPA/AJAX 不被强制刷新；后退返回来源页；普通详情、分页教程、无关目标不被误归分页。
- 脚本关联超时、新输入打断、目标改变、Ctrl、中键、键盘、禁用、下载、命名窗口、POST 的边界。
- 设置文档 base 后，脚本相对地址仍到达浏览器原本指定的目录。旧实现实际跳错目录，回归先失败后修复。
- 同页和新页实际验证 `document.referrer` 与 `window.opener`；用户显式新页规则及站点覆写仍有效。
- 存储迁移、幂等读取、导入与自定义配置保留；原有 20 项浏览器回归继续运行。

## 能力边界与安装验收

跨源目标、闭合 Shadow DOM、超过 1 秒的异步打开、先开空白窗口再修改其 location、缺少可观察语义和目标的自定义导航，仍不能保证识别。数字/箭头本身不足以判断所有网页意图；不会把所有 Next 或带数字的内容链接强制归为分页。

真实站点成功样本确认的是本次公开页面和当前浏览器条件，不代表该站点所有页面均已覆盖。百度和 GitHub 的独立配置结果保留为未验证，不能用本地夹具替代它们的线上验收。

当前 dist 与 ZIP 均需重新加载到日常浏览器后才能生效，已经打开的页面需要刷新。日常 Chrome 的旧扩展运行时不会因本地构建自动升级。完整旧预设自动修正；自定义配置如需统一分页，选择「集合分页 → 本页打开」或重新应用预设。
