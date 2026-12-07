---
bump: patch
---

### Fixed

- Open the interactive chat in the VS Code Webview and load its classic worker scripts, seeds and WASM through the extension's resource proxy.
- Bundle the VS Code worker sources for a single fetch and exclude app sources already compiled into the Webview bundles.
