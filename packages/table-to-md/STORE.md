# Table to Markdown & CSV — SEC, Wikipedia & Web Table Copier

## Store listing title
Table to Markdown & CSV — SEC, Wikipedia & Web Table Copier

## Summary (≤132 characters)
Copy any web table as Markdown, CSV or TSV in one click. Handles colspan/rowspan and SEC financial numbers. 100% local.

## Full description
Turn any HTML table into clean, ready-to-paste data — without retyping, broken columns or messy spreadsheets.

Open the popup and every visible table on the page is listed with its title, a header preview and its size (e.g. `14 × 6`). Hover a table to highlight it on the page, click to scroll straight to it, then copy it in the format you need with a single click.

**One-click exports per table**
• Copy Markdown — GitHub-Flavored pipe table with aligned, right-justified numeric columns. Perfect for GitHub, Notion, Obsidian, docs and LLM prompts.
• Copy CSV — strict RFC 4180 (proper quoting, CRLF line breaks).
• Copy TSV — pastes directly into Excel, Google Sheets and Numbers with columns intact.
• Download .csv — UTF-8 with BOM so Excel opens accents and currency symbols correctly.

**Built for real-world tables**
• colspan & rowspan handled cleanly: merged cells are expanded into a correct rectangular grid, multi-row headers are combined ("Year Ended December 31, 2023").
• SEC / EDGAR filings: split cells like `$` | `1,234` | `)` are merged automatically, layout-only spacer columns are removed.
• Clean numbers (optional): `$ (1,234.50)` → `-1234.50`, `12.5 %` → `12.5%`, thousands separators removed — ready for formulas.
• Wikipedia: optional stripping of reference markers like `[1]`, `[a]`, `[citation needed]`; hidden sort keys are ignored.
• Whitespace normalised: non-breaking spaces, zero-width characters and line breaks are cleaned up.
• Spreadsheet-safe: cells that could be interpreted as formulas are neutralised in CSV/TSV.

**On-page click-to-copy picker**
Toggle the picker, choose MD / CSV / TSV, then simply click any table on the page to copy it. Press Esc to exit.

**Private by design**
No account, no servers, no analytics. Everything runs locally in your browser, only when you open the popup.

## Privacy note
Table to Markdown & CSV does not collect, store, transmit or sell any personal data. It reads table content from the current tab only after you click the toolbar icon (via the `activeTab` permission) and processes it entirely on your device. Copied data goes only to your clipboard or a file you choose to download. The `storage` permission saves three local preferences (picker format, "clean numbers", "strip refs"). No remote code, no external requests, no tracking.

**Permissions**
• `activeTab` — access the current tab only when you open the extension.
• `scripting` — run the local table parser in that tab.
• `storage` — remember your preferences locally.

## Keywords
table to markdown, html table to csv, copy table, table to excel, tsv, google sheets, markdown table generator, sec edgar, 10-k, financial statements, wikipedia tables, web scraper, data extraction, csv export, gfm, table copier, spreadsheet, rowspan colspan
