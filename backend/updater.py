import os
import re
import sys
import tempfile
import subprocess
import requests

GITHUB_REPO = "atitoff-dotcom/TorrentCreator"
GITHUB_API_LATEST = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
GITHUB_RELEASES_URL = f"https://github.com/{GITHUB_REPO}/releases"


def _parse_version(ver: str) -> tuple[int, ...]:
    nums = re.findall(r"\d+", str(ver or ""))
    return tuple(int(n) for n in nums) if nums else (0,)


def check_for_updates(current_version: str) -> dict:
    """Проверяет наличие новой версии на GitHub Releases."""
    try:
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": f"TorrentCreator/{current_version}",
        }
        resp = requests.get(GITHUB_API_LATEST, headers=headers, timeout=10)
        if resp.status_code == 404:
            return {
                "success": True,
                "has_update": False,
                "current_version": current_version,
                "latest_version": current_version,
                "message": "Опубликованных релизов пока нет",
                "release_url": GITHUB_RELEASES_URL,
            }
        resp.raise_for_status()
        data = resp.json()

        tag = (data.get("tag_name") or "").strip()
        latest_ver = tag.lstrip("vV") or current_version
        has_update = _parse_version(latest_ver) > _parse_version(current_version)

        download_url = None
        asset_name = None
        for asset in data.get("assets", []):
            name = asset.get("name", "")
            if name.lower().endswith(".exe"):
                download_url = asset.get("browser_download_url")
                asset_name = name
                break

        return {
            "success": True,
            "has_update": has_update,
            "current_version": current_version,
            "latest_version": latest_ver,
            "release_url": data.get("html_url") or GITHUB_RELEASES_URL,
            "download_url": download_url,
            "asset_name": asset_name,
            "notes": (data.get("body") or "").strip(),
        }
    except Exception as e:
        return {
            "success": False,
            "has_update": False,
            "current_version": current_version,
            "error": str(e),
            "release_url": GITHUB_RELEASES_URL,
        }


def download_and_install_update(download_url: str, progress_callback=None) -> dict:
    """Скачивает установщик .exe во временную папку и запускает тихое обновление."""
    if not download_url:
        return {"success": False, "error": "Ссылка на установщик не найдена"}

    try:
        if progress_callback:
            progress_callback(5, "Подключение к GitHub...")

        resp = requests.get(
            download_url,
            stream=True,
            timeout=30,
            headers={"User-Agent": "TorrentCreator-Updater"},
        )
        resp.raise_for_status()

        total = int(resp.headers.get("content-length") or 0)
        filename = download_url.rstrip("/").split("/")[-1] or "TorrentCreator_Setup.exe"
        if not filename.lower().endswith(".exe"):
            filename = "TorrentCreator_Setup.exe"

        dest_path = os.path.join(tempfile.gettempdir(), filename)
        downloaded = 0

        with open(dest_path, "wb") as f:
            for chunk in resp.iter_content(chunk_size=65536):
                if not chunk:
                    continue
                f.write(chunk)
                downloaded += len(chunk)
                if total > 0 and progress_callback:
                    pct = min(98, int(downloaded * 100 / total))
                    mb_done = downloaded / (1024 * 1024)
                    mb_total = total / (1024 * 1024)
                    progress_callback(pct, f"Загрузка: {mb_done:.1f} / {mb_total:.1f} МБ")

        if progress_callback:
            progress_callback(100, "Запуск установщика...")

        if sys.platform == "win32":
            creationflags = (
                getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
                | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
            )
            subprocess.Popen(
                [dest_path, "/SILENT", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"],
                close_fds=True,
                creationflags=creationflags,
            )
            return {"success": True, "should_exit": True, "path": dest_path}

        return {"success": True, "should_exit": False, "path": dest_path}
    except Exception as e:
        return {"success": False, "error": str(e)}
