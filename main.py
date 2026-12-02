import os
import sys
from pathlib import Path
import webview
from backend.app_api import AppAPI
from backend.config_manager import load_config


def get_resource_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent


def main():
    base_dir = get_resource_dir()
    html_path = base_dir / "frontend" / "index.html"

    os.environ.setdefault("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--disable-gpu --disable-gpu-shader-disk-cache")

    config = load_config()
    api = AppAPI()

    window = webview.create_window(
        title="TorrentCreator",
        url=str(html_path.resolve()),
        js_api=api,
        width=1100,
        height=750,
        min_size=(900, 600),
        background_color="#12141a" if config.get("theme") == "dark" else "#f4f6fa"
    )

    api.set_window(window)
    icon_path = base_dir / "assets" / "icon.ico"
    webview.start(debug=False, icon=str(icon_path.resolve()) if icon_path.exists() else None)


if __name__ == "__main__":
    main()
