# hans-extensions

Eight small, zero-tracking Manifest V3 browser extensions built for **Chrome** and **Firefox** — open-source, zero external dependencies, minimal permissions, and passing Mozilla `addons-linter` with `0 errors, 0 warnings`.

Tools & projects: **[hans.ee/tools](https://www.hans.ee/tools)** · **[Local LLM VRAM Calculator](https://www.hans.ee/tools/vram)** · **[Projects](https://www.hans.ee/projects)** · **[Privacy Policy](https://www.hans.ee/privacy-extensions)**

| # | Slug | Name | Permissions | Chrome + Firefox Zips |
|---|---|---|---|---|
| 1 | `clean-copy-llm` | Clean Copy for LLMs | `activeTab`, `scripting`, `storage` | `dist/clean-copy-llm-{chrome,firefox}.zip` |
| 2 | `ai-chat-exporter` | AI Chat Vault: Export AI Chats to Markdown | `activeTab`, `scripting`, `storage` | `dist/ai-chat-exporter-{chrome,firefox}.zip` |
| 3 | `dev-sites-bar` | Dev Sites Status Bar | `storage`, `alarms`, `activeTab`, `localhost` | `dist/dev-sites-bar-{chrome,firefox}.zip` |
| 4 | `clean-url-md` | Clean URL & Markdown Link Copier | `activeTab`, `tabs`, `storage` | `dist/clean-url-md-{chrome,firefox}.zip` |
| 5 | `substack-md` | substack-md: Newsletter to Markdown | `activeTab`, `scripting`, `storage` | `dist/substack-md-{chrome,firefox}.zip` |
| 6 | `hf-vram-bar` | HF VRAM & llama.cpp Bar | `storage` (content script on `huggingface.co`) | `dist/hf-vram-bar-{chrome,firefox}.zip` |
| 7 | `table-to-md` | Table to Markdown & CSV Copier | `activeTab`, `scripting`, `storage` | `dist/table-to-md-{chrome,firefox}.zip` |
| 8 | `default-google-account` | Default Google Account Switcher | `storage`, `declarativeNetRequest` | `dist/default-google-account-{chrome,firefox}.zip` |

## Build & Verify
```bash
npm install
npm run build   # builds 16 MV3 zips (Chrome + Firefox) into dist/
npm run lint    # runs official Mozilla addons-linter across all 8 Firefox zips
```

## Store Assets
Each `packages/<slug>/` folder includes:
- `src/` — MV3 source + `icons/icon-{16,32,48,128}.png`
- `STORE.md` — Chrome Web Store & Firefox AMO listing copy
- `promo-1280x800.png` — Store promotional hero screenshot (`1280×800`)

## License
MIT
