# QA & Security Audit Report — hans-extensions (v1.0.0)

**Date:** 2026-12-19
**Build targets:** 8 extensions × 2 browsers = **16 Manifest V3 `.zip` packages** (`dist/*-{chrome,firefox}.zip`)

## Summary Matrix

| Extension | Manifest Name (<=45 chars) | Mozilla `addons-linter` | JS Syntax (`node --check`) | Security Audit (`0 innerHTML/eval/CDN`) | Icons (`16/32/48/128`) | `STORE.md` + `1280×800` Promo | Live Chrome Popup Render |
|---|---|---:|---:|---:|---:|---:|---:|
| `clean-copy-llm` | Clean Copy for LLMs (19) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `ai-chat-exporter` | AI Chat Vault: Export AI Chats to Markdown (42) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `clean-url-md` | Clean URL & Markdown Link Copier (32) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `default-google-account` | Default Google Account Switcher (31) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `dev-sites-bar` | Dev Sites Status Bar (20) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `hf-vram-bar` | HF VRAM & llama.cpp Bar (23) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `substack-md` | substack-md: Newsletter to Markdown (35) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |
| `table-to-md` | Table to Markdown & CSV Copier (30) | PASS (0 err, 0 warn) | PASS | PASS | PASS | PASS | PASS |

## Security & Store Compliance Notes
- **Zero `<all_urls>` host permissions** across all 8 extensions.
- **Zero `innerHTML`, `outerHTML`, `eval()`, `new Function()`, `document.write()`, or remote script URLs.**
- **100% local execution, zero telemetry** — covered by `https://www.hans.ee/privacy-extensions`.
- **Upload pacing note:** Upload all 8 Firefox AMO zips right away; stagger Chrome Web Store uploads (2–3 per week) to avoid automated review throttling.
