"""Build the offline V20 frontend from the repository's versioned baseline."""
from pathlib import Path
from zipfile import ZipFile
import shutil

HERE = Path(__file__).resolve().parent.parent
ROOT = HERE.parent
DIST = HERE / "frontend"
if DIST.exists():
    shutil.rmtree(DIST)
DIST.mkdir()
with ZipFile(ROOT / "roques-quest-v16.zip") as archive:
    for member in archive.infolist():
        target = (DIST / member.filename).resolve()
        if not target.is_relative_to(DIST.resolve()):
            raise ValueError("Unsafe archive member")
    archive.extractall(DIST)
for name in ("index.html", "styles.css", "manifest.webmanifest", "sw.js"):
    shutil.copy2(ROOT / name, DIST / name)
shutil.copytree(ROOT / "src", DIST / "src", dirs_exist_ok=True)
shutil.copytree(ROOT / "assets", DIST / "assets", dirs_exist_ok=True)
shutil.copytree(HERE / "overlay", DIST, dirs_exist_ok=True)
for name in ("index.html", "src/main.js", "src/adapters/desktopStorage.js", "assets/ui/icon-roque-512.png", "vendor/phaser/phaser.min.js"):
    assert (DIST / name).stat().st_size > 0
print("Prepared offline Roque's Quest V20 desktop frontend")
