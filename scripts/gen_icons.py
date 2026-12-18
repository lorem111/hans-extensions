import os, sys, shutil, tempfile, subprocess

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

def make_icons(out_dir, svg_inner):
    os.makedirs(out_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="ext-icon-")
    try:
        html = f"""<!doctype html><html><head><style>
*{{margin:0;padding:0;box-sizing:border-box}}
html,body{{width:256px;height:256px;overflow:hidden;background:transparent}}
.box{{width:256px;height:256px;border-radius:56px;background:linear-gradient(145deg,#141419 0%,#09090B 100%);
  border:6px solid rgba(52,211,153,0.42);display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden}}
.glow{{position:absolute;inset:-40px;background:radial-gradient(circle at 78% 22%, rgba(52,211,153,0.32), transparent 58%)}}
svg{{width:156px;height:156px;position:relative;z-index:2}}
</style></head><body><div class="box"><div class="glow"></div>
<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">{svg_inner}</svg>
</div></body></html>"""
        hp = os.path.join(tmp, "icon.html")
        p256 = os.path.join(tmp, "icon256.png")
        udir = os.path.join(tmp, "profile")
        open(hp, "w").write(html)
        subprocess.run([
            CHROME, "--headless=new", "--disable-gpu", "--no-sandbox",
            f"--user-data-dir={udir}",
            "--window-size=256,256", "--force-device-scale-factor=1", "--hide-scrollbars",
            "--default-background-color=00000000",
            f"--screenshot={p256}", f"file://{hp}"
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for sz in (16, 32, 48, 128):
            subprocess.run(["sips", "-z", str(sz), str(sz), p256, "--out", os.path.join(out_dir, f"icon-{sz}.png")],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    make_icons(sys.argv[1], sys.argv[2])
