import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACKAGES_DIR = path.join(ROOT, "packages");
const DIST_DIR = path.join(ROOT, "dist");

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const sp = path.join(src, entry.name);
    const dp = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(sp, dp);
    else fs.copyFileSync(sp, dp);
  }
}

function buildManifest(base, target, slug) {
  const m = structuredClone(base);
  m.manifest_version = 3;
  m.homepage_url = `https://github.com/lorem111/hans-extensions/tree/main/packages/${slug}`;
  if (slug === "hf-vram-bar") m.homepage_url = "https://www.hans.ee/tools/vram";
  m.author = "Hans Kärtner (hans.ee)";

  if (target === "firefox") {
    m.browser_specific_settings = {
      gecko: {
        id: `${slug}@hans.ee`,
        strict_min_version: "140.0",
        data_collection_permissions: {
          required: ["none"]
        }
      }
    };
    if (m.background && m.background.service_worker) {
      m.background = { scripts: [m.background.service_worker], type: m.background.type || "module" };
    }
  } else {
    delete m.browser_specific_settings;
    if (m.background && m.background.scripts && m.background.scripts.length) {
      m.background = { service_worker: m.background.scripts[0], type: m.background.type || "module" };
    }
  }
  return m;
}

const slugs = fs.readdirSync(PACKAGES_DIR).filter((d) =>
  fs.existsSync(path.join(PACKAGES_DIR, d, "src", "manifest.base.json"))
).sort();

console.log(`Building ${slugs.length} extensions for Chrome + Firefox...`);
fs.mkdirSync(DIST_DIR, { recursive: true });

for (const slug of slugs) {
  const pkgSrc = path.join(PACKAGES_DIR, slug, "src");
  const baseManifest = JSON.parse(fs.readFileSync(path.join(pkgSrc, "manifest.base.json"), "utf8"));

  for (const target of ["chrome", "firefox"]) {
    const outDir = path.join(DIST_DIR, slug, target);
    fs.rmSync(outDir, { recursive: true, force: true });
    copyDir(pkgSrc, outDir);
    fs.rmSync(path.join(outDir, "manifest.base.json"), { force: true });
    const mf = buildManifest(baseManifest, target, slug);
    fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(mf, null, 2) + "\n");

    const zipPath = path.join(DIST_DIR, `${slug}-${target}.zip`);
    fs.rmSync(zipPath, { force: true });
    execSync(`cd "${outDir}" && zip -rq "${zipPath}" .`);
  }
  console.log(`  OK  ${slug} -> chrome.zip + firefox.zip`);
}
