import os
import sys
from pathlib import Path
import json
import webview
from webview.dom import DOMEventHandler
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
        width=1280,
        height=820,
        min_size=(1060, 680),
        background_color="#12141a" if config.get("theme") == "dark" else "#f4f6fa"
    )

    def on_drop(e):
        files = e.get("dataTransfer", {}).get("files", [])
        if files:
            full_path = files[0].get("pywebviewFullPath")
            if full_path:
                p = Path(full_path)
                if p.is_file() and p.suffix.lower() == ".mkv":
                    window.evaluate_js(f"window.handleDroppedPath && window.handleDroppedPath({json.dumps(str(p))})")
                else:
                    window.evaluate_js("window.hideLoader && window.hideLoader(); window.showStatus && window.showStatus('Поддерживаются только видеофайлы формата .mkv', 'error')")

    def bind_dnd(win):
        win.dom.document.events.drop += DOMEventHandler(on_drop, prevent_default=True, stop_propagation=True)

    api.set_window(window)
    icon_path = base_dir / "assets" / "icon.ico"
    webview.start(bind_dnd, window, debug=False, icon=str(icon_path.resolve()) if icon_path.exists() else None)


if __name__ == "__main__":
    main()
