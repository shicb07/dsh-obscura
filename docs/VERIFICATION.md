# Verification

Tested on Windows with:

- DeepSeek Harness `0.4.0-rc.1` (Desktop)
- Obscura `0.3.0` (`obscura.exe`, `obscura-worker.exe`)
- Node.js bundled with DSH

## 1. Official Obscura CLI

- `obscura fetch https://example.com --allow-private-network --eval "document.title"` returned `Example Domain`.
- Local fixture `http://127.0.0.1:43110/basic.html` worked with `--allow-private-network`.
- `--dump text`, `--dump links`, `--dump markdown`, `--eval`, and `--screenshot` all produced expected output.
- Screenshot of a deterministic 1280×720 fixture was a valid PNG; Pillow confirmed the 200×50 orange block contained exactly 10,000 pixels.
- On the test machine `example.com` resolved to `198.18.0.92`, so `--allow-private-network` was required; without it Obscura's SSRF guard rejected the request.

## 2. Official Obscura stdio MCP

- `initialize` returned server info `obscura-mcp` version `0.3.0`.
- `tools/list` returned 38 tools; `--slim` returned 9 tools.
- End-to-end tools passed: navigate, snapshot, click, fill, select option, wait for selector/text, evaluate, markdown, console messages, screenshot (PNG), PDF, tab new/list/switch, and close.
- `browser_extract` requires an object `schema` mapping field names to CSS selectors (not a JSON Schema). With the correct shape it returned expected values.

## 3. DSH wrapper (`mcp-wrapper.mjs`)

Direct stdio end-to-end test through the wrapper:

- `initialize` / `tools/list`: 38 tools.
- `browser_extract` with `{ "schema": { "title": "#page-title", "incrementType": "#increment@type", "options[]": "#country option" } }` returned the expected title, attribute, and array.
- `browser_evaluate` with a 7-second Promise returned `slow-ok`, confirming the default timeout was raised to 30 seconds.
- `browser_press_key`:
  - Backspace changed `Ada` to `Ad`;
  - single character `x` produced `Adx`;
  - Enter submitted the form and produced `saved: true`;
  - Tab moved focus to `SELECT#country`.
- `browser_links` on a page with links returned JSON Lines `{text, href}`; `limit` and `internal_only` worked.
- `browser_pdf` saved a 96,278-byte file beginning with `%PDF-` and returned a `resource_link` with a `file:///D:/...` URI.
- `browser_screenshot` returned PNG images (42,840 bytes on a form fixture; 39,704 bytes on a Chinese fixture with `C:\Windows\Fonts` loaded).
- Without `--font-dir C:\Windows\Fonts`, Chinese text rendered as empty boxes; with the Windows font directory it rendered correctly.

## 4. DSH Host plugin registration

- Installed the bundle into an isolated DSH profile and verified `--dump-config` contained:

```yaml
# == @local/dsh-obscura
- id: obscura-mcp
  name: '@local/dsh-obscura'
  config: {}
```

- Started an isolated DSH Web instance and observed the process chain:

```text
DSH server
  -> DeepSeek Harness.exe ...\dsh-obscura\mcp-wrapper.mjs
    -> obscura.exe mcp --allow-private-network --font-dir C:\WINDOWS\Fonts
```

- With `OBSCURA_DEBUG_LOG` enabled, the wrapper recorded the DSH MCP client traffic:

```text
in <- server/discover
in <- initialize
in <- notifications/initialized
in <- tools/list
child tools/list: 38 tools
```

This confirms the Host plugin mounted, the DSH MCP client initialized, and all 38 tools were discovered.

## Not verified

- A real desktop-profile agent turn calling `mcp__obscura__browser_*` after a DSH restart. The direct wrapper E2E covers the same MCP tool calls, and the isolated DSH instance covers registration.
- The isolated web-template profile's Plugins page had disabled controls because it lacked the desktop `profileContext`; it was not used as evidence of the desktop Plugins UI.
- Linux/macOS runtime behavior; only Windows was tested.
