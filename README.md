# dsh-obscura

把本机 [Obscura](https://github.com/h4ckf0r0day/obscura) 无头浏览器接成 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件。

插件通过 DSH 的 `mcpClientHost` 挂载一个 stdio MCP 连接，模型会看到 `mcp__obscura__browser_*` 工具（共 38 个，默认 eager 模式直接可用）。无需浏览器扩展、Chrome/Edge 或手动启动 CDP 端口。

> 适配思路参考了社区项目 [fnan4102-gif/dsh-obscura-mcp](https://github.com/fnan4102-gif/dsh-obscura-mcp)（MIT）。本包是面向 Windows + DSH Desktop 的实现，增加了本机二进制/字体自动发现、环境变量透传、PDF 标准 `file://` 链接和进程生命周期处理。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 特性

- **零 npm 运行时依赖**：只使用 Node 内置模块和 DSH 自带的 `mcpClientHost`。
- **38 个 Obscura MCP 工具**：导航、快照/可操作元素、点击、填表、选择、等待、JS、Markdown、链接、结构化提取、标签页、Cookie/存储、截图、PDF、控制台/网络等。
- **DSH 适配层**：
  - `browser_pdf` 落盘为文件并返回路径 + `file:///` `resource_link`（DSH 不支持 MCP embedded resource）；
  - `browser_links` 改用 30 秒超时的 `browser_evaluate` 提取；
  - `browser_evaluate` 未传 `timeoutMs` 时默认 30 秒；
  - `browser_press_key` 补充 Tab/Shift+Tab、Enter、Backspace、单字符输入的默认行为；
  - 自动跟随主机时区；
  - Windows 自动加载 `C:\Windows\Fonts`，中文截图不再显示方框。
- **自动查找 Obscura**：默认使用 `D:\software\obscura\obscura.exe`，也可通过 `OBSCURA_BIN` 指定。
- **独立无头 profile**：不会复用你日常 Chrome 的登录态。

## 环境要求

- Windows（主要测试环境；包装层的 Linux 字体/PATH 探测逻辑已保留，但未在 Linux 实测）。
- DSH `0.4.0-rc.1`（`engines.dsh` 为 `^0.4.0-rc.1`）。
- Obscura `0.3.0`，需要 `obscura.exe`、`obscura-worker.exe` 和 `vcruntime140*.dll`。
  - 默认查找 `D:\software\obscura\obscura.exe`；
  - 也查找 `%USERPROFILE%\obscura\obscura.exe` 和 `PATH`；
  - 可用 `OBSCURA_BIN` 覆盖。

## 安装

### 从 GitHub 安装

```powershell
dsh plugin --profile desktop add https://github.com/shicb07/dsh-obscura
```

或在 DSH 的 **Plugins → Add plugin** 中粘贴仓库地址。

安装后**新建会话**（必要时重启 DSH），工具列表会出现 `mcp__obscura__browser_*`。

### 本地开发

```powershell
git clone https://github.com/shicb07/dsh-obscura
dsh plugin --profile desktop add "D:\path\to\dsh-obscura"
```

包名保持为 `@local/dsh-obscura`，以兼容已有的 link 安装 profile。

## 使用

安装后直接用自然语言让 DSH 的 agent 调用，例如：

```text
用 Obscura 打开 https://example.com，返回标题和正文摘要。
```

```text
用 Obscura 打开 http://localhost:3000，填写 #name 为 Ada，
选择 #country 为 CN，点击 #save，把结果读出来。
```

```text
用 Obscura 打开这个页面，截图并导出 PDF，告诉我文件路径。
```

常用工具：

| 工具 | 用途 |
|---|---|
| `browser_navigate` | 打开 URL，可选 `waitUntil` |
| `browser_snapshot` | URL、标题、可操作元素 ref 和正文 |
| `browser_click` / `browser_fill` / `browser_type` | 点击、填表、追加输入 |
| `browser_select_option` / `browser_press_key` | 下拉选择、按键 |
| `browser_wait_for` / `browser_wait_for_text` / `browser_wait_for_function` | 等待 |
| `browser_evaluate` | 执行 JS（支持 Promise） |
| `browser_markdown` / `browser_links` / `browser_extract` / `browser_search` | 读取/提取 |
| `browser_screenshot` | 返回 PNG 图片 |
| `browser_pdf` | 保存 PDF 到磁盘并返回路径 |
| `browser_console_messages` / `browser_network_requests` | 控制台/网络（网络记录不完整） |
| `browser_tab_new` / `browser_tab_list` / `browser_tab_switch` / `browser_tab_close` | 标签页 |
| `browser_get_cookies` / `browser_set_cookie` / `browser_clear_cookies` / `browser_storage_state` / `browser_set_storage_state` | Cookie/存储 |
| `browser_close` | 关闭当前浏览器会话 |

`browser_extract` 的 `schema` 是“字段名 → CSS 选择器”的对象；字段名以 `[]` 结尾表示数组，选择器以 `@属性` 结尾表示取属性：

```json
{
  "schema": {
    "title": "#page-title",
    "incrementType": "#increment@type",
    "options[]": "#country option"
  }
}
```

`browser_links` 返回每行一个 `{text, href}` JSON。

## 配置（环境变量）

环境变量在启动 DSH 时设置；插件会读取 `OBSCURA_*` 并显式传给包装层。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `OBSCURA_BIN` | 自动查找 `D:\software\obscura\obscura.exe`、`%USERPROFILE%\obscura\obscura.exe`、PATH | Obscura 可执行文件路径 |
| `OBSCURA_PDF_DIR` | `%USERPROFILE%\obscura-pdf` | `browser_pdf` 落盘目录 |
| `OBSCURA_FONT_DIR` | Windows 自动用 `C:\Windows\Fonts` | 传给 `obscura mcp --font-dir` |
| `OBSCURA_ALLOW_PRIVATE_NETWORK` | `true` | 是否传 `--allow-private-network`；设为 `0` 可恢复 SSRF 防护 |
| `OBSCURA_TOOL_LOADING` | `eager` | 设为 `on-demand` 时改用 `mcp__obscura__load_tools` 按需加载 |
| `OBSCURA_EVAL_TIMEOUT_MS` | `30000` | `browser_evaluate` 未传 `timeoutMs` 时的默认值；也用于内部 links/按键求值 |
| `OBSCURA_CHILD_TIMEOUT_MS` | `120000` | 包装层等待内部 Obscura 子进程调用的上限 |
| `OBSCURA_PROXY` | 未设置 | 传给 `obscura mcp --proxy` |
| `OBSCURA_USER_AGENT` | 未设置 | 传给 `obscura mcp --user-agent` |
| `OBSCURA_STEALTH` | `false` | 设为 `1`/`true` 时传 `--stealth` |
| `OBSCURA_IDENTITY` | 未设置 | 传给 `obscura mcp --identity` |
| `OBSCURA_TIMEZONE` | 主机时区 | 传给 Obscura 的 `OBSCURA_TIMEZONE`，同时影响 PDF 文件名 |
| `OBSCURA_SLIM` | `false` | 设为 `1` 时给 `obscura mcp` 加 `--slim`（只减少广告工具数，不限制调用） |
| `OBSCURA_DEBUG_LOG` | 未设置 | 诊断用：把方法名、工具名和 `tools/list` 数量追加到文件；不记录参数内容 |

> **安全提示**：`OBSCURA_ALLOW_PRIVATE_NETWORK` 默认为 `true`，因为本机 `example.com` 会解析到 `198.18.0.92`，且本地开发需要访问 `127.0.0.1`。这会允许浏览器访问回环、RFC1918 和 link-local 地址；只在信任的本机/内网环境使用，或设为 `0` 关闭。

## 与 BrowserSkill 的关系

本插件可以作为 DSH 中 BrowserSkill（`@wxg-prc-cpg/browser-skill-dsh-plugin` / `bsk`）的轻量替代，用于网页读取、点击、填表、JS、截图、PDF 等常见任务；它不是 Chromium 的完整替代，也不复用 Chrome 登录态。

| 任务 | BrowserSkill | Obscura |
|---|---|---|
| 打开页面 | `bsk open` / `bsk_session` / `bsk_page` | `browser_navigate` |
| 读取页面 | `bsk read` / `bsk_inspect` | `browser_snapshot` / `browser_markdown` / `browser_extract` |
| 点击/填表/选择 | `bsk click` / `fill` / `select` | `browser_click` / `browser_fill` / `browser_select_option` |
| 按键/滚动 | `bsk press` / `wheel` | `browser_press_key` / `browser_scroll` |
| 执行 JS | `bsk eval` | `browser_evaluate` |
| 标签页 | `bsk tab` / `bsk_tabs` | `browser_tab_*` |
| 截图 | `bsk screenshot` | `browser_screenshot` |
| 控制台/网络 | `bsk console` / `bsk network` | `browser_console_messages` / `browser_network_requests`（不完整） |
| PDF/Markdown/结构化提取 | 不一定有 | `browser_pdf` / `browser_markdown` / `browser_extract` |

BrowserSkill 的上传/下载、原生对话框、视频录制、借用用户 Chrome 标签页、真实 Chrome 登录态等，Obscura 目前没有对应 MCP 工具。如果依赖这些能力，建议保留 BrowserSkill 或按任务混用。

## 已验证

在 Windows + DSH `0.4.0-rc.1` + Obscura `0.3.0` 上验证：

- 官方 CLI：`fetch` 的标题/正文/链接/Markdown/截图可用；`example.com` 需要 `--allow-private-network`（本机 DNS 返回 `198.18.0.92`）。
- 官方 stdio MCP：`initialize`、`tools/list`（38 个工具）、导航、快照、点击、填表、选择、等待、JS、控制台、截图、PDF、标签页等端到端通过。
- 本插件包装层：`initialize`/`tools/list` 38 个工具；`browser_extract` 正确 schema 可提取；7 秒异步 `evaluate` 在默认 30 秒设置下成功；`press_key` 的 Backspace、字符输入、Enter 提交、Tab 焦点移动生效；`browser_pdf` 落盘 96 KB PDF 并返回 `file:///` 链接；中文截图在加载 `C:\Windows\Fonts` 后正常显示。
- 隔离 DSH profile：安装成功，`--dump-config` 包含 `obscura-mcp`；DSH MCP 客户端实际发送 `initialize`、`notifications/initialized`、`tools/list`，包装层记录 `child tools/list: 38 tools`。
- **尚未验证**：在真实桌面 profile 重启后由 agent 会话调用 `mcp__obscura__*`；隔离测试 profile 的 Plugins 页面在纯 web 模板下缺少 desktop 的 `profileContext`，因此没有用它断言桌面 Plugins 页面显示。

更详细的验证记录见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

## 限制与注意

- Obscura 是独立的 Rust/V8 渲染引擎，不是 Chromium；复杂 CSS、Web API、媒体播放、字体回退等与 Chrome 有差异。
- 使用独立无头 profile，不复用日常 Chrome 登录态；不要把敏感凭据贴到对话或提交到仓库。
- `browser_network_requests` 在实测中只列出主文档请求，未列出后续 404 fetch；不是完整 DevTools Network 面板。
- `browser_screenshot` 的图片是否显示取决于当前模型是否支持图片输入和 DSH 的附件功能；`browser_pdf` 已改为落盘。
- `browser_press_key` 的默认行为是 JS 模拟，覆盖常用键；复杂输入（IME、组合键、特殊控件）建议用 `fill`/`type`/`click`。
- 本插件依赖 DSH 的 `mcpClientHost` 服务和 Obscura 0.3.0 的 MCP 协议；升级 DSH 或 Obscura 后请重新验证。
- `--allow-private-network` 默认开启，存在访问本机/内网服务的风险；不需要时请设置 `OBSCURA_ALLOW_PRIVATE_NETWORK=0`。

## 许可

本包代码为 MIT；参考项目的 MIT 归属与许可全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。Obscura 本身为 Apache-2.0。
