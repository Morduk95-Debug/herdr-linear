"""Install the Herdr mod without writing credentials or changing the active layout."""

import os
import shutil
import tempfile
from datetime import datetime
from pathlib import Path

name = "linear-dashboard"
source = Path(__file__).resolve().parent / "mods" / name
home = Path(os.environ.get("HERDR_APP_HOME") or Path.home() / ".config/herdr-app")
target = home / "mods" / name
if not (home / "AGENTS.md").is_file():
    raise SystemExit("Herdr configuration was not found. Start Herdr once first.")

with tempfile.TemporaryDirectory(prefix=".linear-install-", dir=home) as folder:
    stage = Path(folder) / name
    shutil.copytree(source, stage, ignore=shutil.ignore_patterns("__pycache__", "gpui-kit.d.ts", "jsconfig.json"))
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        if target.is_symlink():
            raise SystemExit("The target is a symlink. Install into its source instead.")
        backup = home / "backups" / f"linear-dashboard-{datetime.now():%Y%m%d-%H%M%S-%f}"
        backup.parent.mkdir(parents=True, exist_ok=True)
        target.rename(backup)
        try:
            stage.rename(target)
        except OSError:
            backup.rename(target)
            raise
        print(f"Previous version: {backup}")
    else:
        stage.rename(target)
print("Open Linear in Herdr's command palette.")
