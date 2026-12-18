# Default Google Account Switcher — Store Listing

## Title
Default Google Account Switcher

## Summary (≤132 chars)
Open Gmail, Drive, Docs, Calendar, Meet & more in your chosen Google account. Zero flicker, no content scripts, no tracking.

## Full Description
Tired of Gmail, Drive or Calendar always opening in your personal account when you wanted work (or the other way around)? Default Google Account Switcher sends plain Google app links straight to the account you choose — before the page even loads.

**How it works**
The extension uses the browser's native declarativeNetRequest engine to rewrite un-indexed Google app root URLs (like `mail.google.com` or `drive.google.com`) to your chosen account index (`/u/N/` or `?authuser=N`). There are no content scripts, no page injection and no visible flicker or double load.

**Never overrides explicit links**
If a link already contains `/u/N/` or `?authuser=…`, it is left completely untouched. Shared document links (`/document/d/…`) are never modified — only app home pages.

**Features**
- Master on/off toggle (badge shows OFF when paused)
- Global default account: 0–5
- Custom labels per account (e.g. "0 · Personal", "1 · Work")
- Per-service overrides — Global, Off, or a specific account — for:
  - Gmail
  - Google Drive
  - Docs / Sheets / Slides / Forms
  - Google Calendar
  - Google Meet
  - Search Console
  - Google Cloud Console
  - Colab
- Sleek dark popup, keyboard accessible
- Works on Chrome and Firefox (Manifest V3)

**Account numbers**
The index is the order of accounts in Google's account switcher: the first account you signed in to is 0, the next is 1, and so on.

## Privacy
This extension collects no data. It makes no network requests of its own, includes no analytics, and has no remote code. Your settings (enabled state, account index, labels, per-service overrides) are stored locally in your browser via `storage.local` and never leave your device. URL rewriting happens entirely inside the browser's built-in declarativeNetRequest engine — the extension never reads page content, cookies, or browsing history.

**Permissions explained**
- `declarativeNetRequest` — to redirect Google app home URLs to your chosen account.
- `storage` — to save your preferences locally.
- Host access to the 8 listed Google app domains only — required by the browser for redirects on those sites. No other sites are accessed.

## Keywords
google account, default account, gmail account switcher, multiple google accounts, authuser, drive, google docs, calendar, meet, search console, cloud console, colab, work account, personal account, productivity
