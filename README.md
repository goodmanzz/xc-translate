# xc-translate

极简的 Manifest V3 网页双语对照翻译浏览器扩展（基于 WXT + TypeScript，零重型 UI 库依赖），聚焦**正文识别、无损排版与轻量高效**。

## 主要功能

- **无损双语对照与一键还原**
  - 在正文段落末尾非侵入式追加 `<span data-pure-trans="1">` 译文节点，不破坏现代前端页面原有 DOM 结构与状态绑定；还原时按属性批量移除，零残留。
  - 支持多类常见内容块：`p`、`h1`-`h6`、`li`、`blockquote`、`td`/`th`（网页表格）、`details/summary`（折叠列表）、`dt`/`dd`、`figcaption`。

- **双引擎支持与多套 API 配置方案**
  - **Google 免费机翻**：开箱即用，免配置。
  - **OpenAI 兼容 API**：支持 OpenAI、DeepSeek、Gemini、本地 Ollama 等兼容 Chat Completions 协议的服务（支持 `Base URL` 自动兼容、空 `API Key`、自定义 `Model` 与 `System Prompt`）。
  - **多方案管理（Profiles）**：设置页支持新建、切换、删除多套 API 配置方案，支持直接对当前表单发起 **测试连接**；旧版单方案配置可自动无损迁移。

- **视口懒加载与性能防错**
  - **按需懒加载**：基于 `IntersectionObserver`（提前 `600px` 预加载），优先翻译可视区域，随鼠标滚动自动续翻；加载中显示微弱呼吸占位条，译文到达后无缝替换。
  - **防抖攒批与并发控制**：Content 端 `100ms` 防抖攒批（Google 单批上限 10 条 / 1500 字，OpenAI 上限 5 条 / 800 字）；后台 Service Worker 限制最大并发 3 个请求，遇到 429 或网络波动最多退避重试 2 次（`1s`、`2s`）。
  - **防错位降级与会话打断**：批次返回条数不一致时自动降级为单条独立翻译；点击还原立即销毁观察器并递增 `sessionId`，丢弃在途延迟返回结果。
  - **内存 LRU 缓存**：后台维护上限 2000 条的 LRU 缓存，按 `引擎 + 配置方案 + 端点 + 模型 + 提示词 + 目标语言 + 原文` 隔离，切换引擎或模型不串缓存。

- **精细正文识别与排版保护**
  - 优先锁定 `<main>` / `<article>` 正文区域，跳过顶部/底部导航、页脚、侧栏、`code`/`pre`/`kbd`/`samp`、表单控件、`svg`/数学公式（`math`/`.katex`/`.MathJax`/`mjx-container`）、`[translate="no"]`/`.notranslate` 及常见代码编辑器；针对 GitHub 自动跳过仓库文件目录列表与源码/Diff 代码显示区，保留 README 与评论区翻译。

- **极简配置与快捷键**
  - **默认目标语言**：支持简体中文 (`zh-CN`)、英语 (`en`)、日语 (`ja`)。
  - **3 种译文样式**：淡灰色文字（默认）、底部浅色虚线、左侧细竖线引导（纯 CSS 类控制）。
  - **域名黑名单**：支持多行配置，自动匹配域名及其子域名；命中黑名单时禁用翻译并跳过快捷键触发。
  - **全局快捷键**：`Alt + T`（Mac 下为 `Option + T`）快速切换当前页翻译与还原。
  - 所有配置均仅持久化在本地 `chrome.storage.local`，不上传云端。

## 本地开发与安装

```bash
# 安装依赖
npm install

# 类型检查
npm run compile

# 生产构建（输出到 .output/chrome-mv3）
npm run build
```

### 在 Chrome / Edge 中加载测试
1. 打开扩展管理页：`chrome://extensions/`（Edge 为 `edge://extensions/`）。
2. 开启右上角 **开发者模式（Developer mode）**。
3. 点击 **加载已解压的扩展程序（Load unpacked）**，选择构建输出目录：`.output/chrome-mv3`。
4. 打开或刷新任意外文网页，点击扩展图标或按下 `Alt + T` 开始双语对照翻译。
