import json
import sys
from pathlib import Path

def get_config_path() -> Path:
    if getattr(sys, 'frozen', False):
        exe_dir = Path(sys.executable).parent
        exe_dir_cfg = exe_dir / "config.json"
        if exe_dir_cfg.exists():
            return exe_dir_cfg
        try:
            test_file = exe_dir / ".cfg_write_test"
            test_file.touch()
            test_file.unlink()
            return exe_dir_cfg
        except Exception:
            pass
    else:
        cwd_cfg = Path.cwd() / "config.json"
        if cwd_cfg.exists():
            return cwd_cfg
        pkg_parent_cfg = Path(__file__).resolve().parent.parent / "config.json"
        if pkg_parent_cfg.exists():
            return pkg_parent_cfg

    user_cfg_dir = Path.home() / ".torrentcreator"
    user_cfg_dir.mkdir(parents=True, exist_ok=True)
    return user_cfg_dir / "config.json"

CONFIG_PATH = get_config_path()

DEFAULT_CONFIG = {
    "theme": "dark",
    "use_meta_proxy": True,
    "meta_proxy_url": "https://agrita.ru",
    "meta_proxy_token": "",
    "kinopoisk_api_key": "",
    "tmdb_api_key": "",
    "tmdb_proxy": "",
    "screenshots_count": 12,
    "screenshots_release_count": 4,
    "image_host": "fastpic",
    "fastpic_jpeg_quality": 98,
    "preview_size": 320,
    "default_tracker": "kinozal",
    "ffmpeg_path": ""
}

def load_config() -> dict:
    if not CONFIG_PATH.exists():
        save_config(DEFAULT_CONFIG)
        return DEFAULT_CONFIG.copy()
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            merged = DEFAULT_CONFIG.copy()
            merged.update(data)
            return merged
    except Exception:
        return DEFAULT_CONFIG.copy()

def save_config(cfg: dict) -> bool:
    try:
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
        return True
    except Exception as e:
        print(f"Error saving config: {e}")
        return False
