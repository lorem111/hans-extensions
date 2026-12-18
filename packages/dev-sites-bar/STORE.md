# Dev Sites Status Bar — Store Listing

## Title
Dev Sites Status Bar — Localhost & Dev Service Monitor

## Summary (≤132 chars)
Monitor localhost & dev servers: live up/down status, latency, one-click open, and a tiny floating HUD on local pages.

## Full Description
Dev Sites Status Bar keeps an eye on every local dev server you run — so you never again refresh a dead tab wondering whether Vite crashed, the API is still booting, or Docker forgot to start.

The MV3 successor to the classic "localhplugin", rebuilt from scratch: zero dependencies, zero tracking, zero remote code.

WHAT IT DOES
• Live status for every configured site — online/offline with millisecond latency
• Background checks every minute, plus instant "Refresh All" on demand
• Toolbar badge shows how many services are down at a glance
• Starter presets: localhost:3000, localhost:5173 (Vite), localhost:8080
• Add any URL — type "localhost:4000", ":4000", or a full https:// address
• Quick-Add Current Tab in one click
• Open any service in a new tab straight from the popup
• Optional compact, collapsible floating status HUD on localhost and 127.0.0.1 pages — see every service's health without leaving your app, with the current site highlighted

HOW IT WORKS
Each site is checked with a lightweight HEAD request (no cache, no cookies, 4-second timeout). A response means "online"; a network error or timeout means "offline". Nothing is downloaded or parsed.

PERMISSIONS
• storage — saves your site list and latest status locally
• alarms — schedules the one-minute background check
• activeTab — reads the current tab's address only when you click Quick-Add
• localhost / 127.0.0.1 host access — checks local dev servers and shows the HUD on local pages only
• Optional host access — requested per-host only if you add a non-local site (e.g. a staging server); you can decline and status checks still work

DESIGN
A matte obsidian interface with emerald status signals and monospace numbers, built to sit quietly next to your editor.

## Privacy
Dev Sites Status Bar collects no data. Your site list and status results are stored only in your browser's local extension storage. The extension sends HEAD requests exclusively to the URLs you configure, never to any analytics, telemetry, or third-party server. No accounts, no cookies, no tracking, no remote code.

## Keywords
localhost, dev server, status monitor, uptime, developer tools, vite, webpack, next.js, react, port monitor, local development, health check, latency, web developer, devtools

## Category
Developer Tools

## Support / Homepage
https://www.hans.ee/extensions
