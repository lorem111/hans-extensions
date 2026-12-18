import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");
const zips = fs.readdirSync(DIST_DIR).filter((f) => f.endsWith("-firefox.zip")).sort();

let failed = 0;
for (const z of zips) {
  const zp = path.join(DIST_DIR, z);
  try {
    const out = execSync(`npx --no-install addons-linter --output=json "${zp}"`, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
    const res = JSON.parse(out);
    const errs = res.summary?.errors ?? 0;
    const warns = res.summary?.warnings ?? 0;
    console.log(`${errs === 0 ? "PASS" : "FAIL"} ${z} | errors=${errs} warnings=${warns}`);
    if (errs > 0) {
      failed++;
      for (const e of res.errors || []) console.log("   ERR:", e.code, e.file, e.line, e.message);
    }
  } catch (err) {
    failed++;
    const raw = (err.stdout || err.stderr || "").toString();
    try {
      const res = JSON.parse(raw);
      console.log(`FAIL ${z} | errors=${res.summary?.errors} warnings=${res.summary?.warnings}`);
      for (const e of res.errors || []) console.log("   ERR:", e.code, e.file, e.line, e.message);
    } catch {
      console.log(`FAIL ${z}:`, raw.slice(0, 400));
    }
  }
}
process.exit(failed ? 1 : 0);
