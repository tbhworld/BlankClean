"""Build the two GitHub Pages editions from a public GitHub release JSON document."""
import html
import json
import os
import re
import shutil
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
repo = here.parents[1]
stable = Path(os.environ.get("BC_STABLE", repo))
output = Path(sys.argv[2])
project = json.loads(Path(sys.argv[1]).with_name("project.json").read_text())
release = json.loads(Path(sys.argv[1]).read_text())
tag = release["tag_name"]
base = "https://github.com/tbhworld/BlankClean"
if not re.fullmatch(r"v\d+\.\d+\.\d+", tag) or release["draft"] or release["prerelease"]:
    raise ValueError("Expected a published stable version")
extensions = {"mac": ".zip", "win": "-setup.exe", "linux": ".AppImage",
              "msi": ".msi", "deb": ".deb", "rpm": ".rpm", "sums": "SHA256SUMS"}
links = {}
for key, ending in extensions.items():
    matches = [a for a in release["assets"] if a["name"].endswith(ending)
               and a["state"] == "uploaded" and a["size"] > 0]
    if len(matches) != 1:
        raise ValueError(f"Expected one {ending} asset")
    name = matches[0]["name"]
    if not re.fullmatch(r"[a-zA-Z0-9._+-]+", name):
        raise ValueError("Invalid asset name")
    links[key] = f"{base}/releases/download/{tag}/{name}"
    if matches[0]["browser_download_url"] != links[key]:
        raise ValueError("Unexpected download location")

output.mkdir(parents=True, exist_ok=True)
(output / "ru").mkdir(exist_ok=True)
for path in ["style.css", "site.js", "icons.svg", "lucide-license.txt", "simple-icons-license.txt",
             "fonts", "blueprint.svg", "explore.css", "explore.js", "guides"]:
    src = here / path
    if src.is_dir():
        shutil.copytree(src, output / path, dirs_exist_ok=True)
    else:
        shutil.copy(src, output / path)
for path in ["ui/vacuum.svg", "ui/mark.png", "icons/icon.png", "docs/art/hero-dark-en.png",
             "docs/art/hero-dark-ru.png", "LICENSE"]:
    shutil.copy(repo / path, output / Path(path).name)
# Only ship public client files. Never copy a checkout or its .git directory.
for name in ("Sharkboy-j", "BuTema", "tbhworld"):
    shutil.copy(repo / f"docs/art/readme/{name}.svg", output)
for view in ("dreame-l50s", "roborock-zones"):
    for suffix in ("", "-ru"):
        image = f"{view}{suffix}.png"
        shutil.copy(repo / "docs" / image, output / image)
demo = output / "demo"
demo.mkdir(exist_ok=True)
client = stable / "ui"
for asset in ("mark.png", "vacuum.svg", "robot.svg"):
    shutil.copy(client / asset, demo)
for notice in ("three.txt", "lucide.txt"):
    shutil.copy(stable / "licenses" / notice, demo / notice)
app = (stable / "ui/index.html").read_text()
if f"BlankClean {tag}" not in app:
    raise ValueError("Demo UI must match the stable release")
# Bundle the many small desktop resources in the order used by its HTML.
# This keeps the lazy-loaded frame to a handful of same-site requests.
for suffix, pattern, replacement in [
    ("js", r'<script defer src="([a-zA-Z0-9_./-]+\.js)"></script>', '<script defer src="client.js"></script>'),
    ("css", r'<link rel="stylesheet" href="([a-zA-Z0-9_./-]+\.css)" />', '<link rel="stylesheet" href="client.css">'),
]:
    paths = re.findall(pattern, app)
    if not paths or any(".." in path or path.startswith("/") for path in paths):
        raise ValueError("Invalid UI file list")
    joiner = "\n;\n" if suffix == "js" else "\n"
    (demo / f"client.{suffix}").write_text(joiner.join((client / path).read_text() for path in paths))
    first = re.search(pattern, app).start()
    app = app[:first] + replacement + re.sub(pattern, "", app[first:])
guard = """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
    <meta name="robots" content="noindex">
    <script src="playground.js"></script>
    <style>#modal, #connect, #addAnother, #addBot, #updateAlert {display:none!important}</style>"""
shutil.copy(here / "playground.js", demo)
(demo / "index.html").write_text(app.replace("<head>", "<head>\n    " + guard, 1))
models = []
for provider, source in [("local", "src/models.json"), ("dreame", "bridge/dreame_models.json"),
                         ("mova", "bridge/mova_models.json"), ("trouver", "bridge/trouver_models.json")]:
    for model, info in json.loads((stable / source).read_text()).items():
        # Mirror the profile check in src/xiaomi.rs. The account and device ID
        # are checked separately by the desktop app after QR sign-in.
        xiaomi = (provider == "local" and info.get("kind") == "miot"
                  and info.get("layout", "standard") == "standard"
                  and {"status", "battery"}.issubset(info.get("read", {})))
        layout = info.get("layout")
        if provider == "local":
            actions = info["actions"]
            features = [key for key in ("rooms", "zone", "drive") if key in actions]
            if info.get("map"):
                features.append("map")
        else:
            # Matches the cloud profile variants in ui/fleet.js.
            features = []
            if layout == "basic" and info.get("mapFormat"):
                features.append("map")
            elif layout != "basic":
                features.extend(["rooms", "map"])
                if layout not in {"l10", "l10s"}:
                    features.append("zone")
                if info.get("drive"):
                    features.append("drive")
        models.append([info["name"], model, provider, layout == "basic", xiaomi, features])
models.sort(key=lambda entry: (entry[0].lower(), entry[1]))
for lang in ["en", "ru"]:
    ru = lang == "ru"
    prefix = "../" if ru else "./"
    suffix = "-ru" if ru else ""
    for view in ["overview", "map", "activity", "health"]:
        shutil.copy(repo / "docs" / (view + suffix + ".png"), output)
    page = (here / "index.html").read_text()
    page = re.sub(r"\[\[([^|\]]+)\|([^\]]+)\]\]", lambda m: m.group(2 if ru else 1), page)
    page = re.sub(r"@icon:([\w-]+)@", lambda m:
                  '<svg class="icon" aria-hidden="true"><use href="@root@icons.svg#'
                  + m[1] + '"></use></svg>', page)
    for k, v in {**links, "tag": tag, "repo": base, "release": f"{base}/releases/tag/{tag}",
                 "version": tag.removesuffix(".0"), "count": f"{len(models):,}".replace(",", " " if ru else ","), "lang": lang, "root": prefix, "suffix": suffix,
                 "guide": "#русский" if ru else "", "route": "ru/" if ru else ""}.items():
        page = page.replace("@"+k+"@", html.escape(v, quote=True))
    if re.search(r"@[a-z]+@|\[\[[^\]]+\|", page.replace("@models@", "").replace("@project@", "")):
        raise ValueError("Unresolved field")
    def encode(data):
        return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    page = page.replace("@models@", encode(models)).replace("@project@", encode(project))
    (output / ("ru" if ru else "") / "index.html").write_text(page)
print(f"Built {tag} in English and Russian, {len(models)} profiles, {len(links)} download links")
