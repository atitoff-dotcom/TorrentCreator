import json
import re
import webview
from pathlib import Path
from backend.config_manager import load_config, save_config
from backend.mediainfo_reader import analyze_media
from backend.meta_fetcher import MetaFetcher, clean_title_from_filename

class AppAPI:
    def __init__(self, window=None):
        self._window = window
        self.current_media_data = None
        self.meta_fetcher = MetaFetcher()

    def get_app_version(self) -> str:
        """Возвращает текущую версию приложения из метаданных пакета или pyproject.toml"""
        try:
            from importlib.metadata import version
            return version("torrentcreator")
        except Exception:
            pass
        try:
            import tomllib
            pyproject = Path(__file__).resolve().parent.parent / "pyproject.toml"
            if pyproject.exists():
                with open(pyproject, "rb") as f:
                    return tomllib.load(f).get("project", {}).get("version", "1.0.7")
        except Exception:
            pass
        return "1.0.7"

    def set_window(self, window):
        self._window = window

    def select_file_dialog(self):
        """Открывает нативный диалог выбора MKV файла"""
        if not self._window:
            return None
        file_types = ('Video Files (*.mkv;*.mp4;*.avi)', 'All files (*.*)')
        try:
            dialog_type = webview.FileDialog.OPEN
        except AttributeError:
            dialog_type = webview.OPEN_DIALOG
        result = self._window.create_file_dialog(
            dialog_type,
            allow_multiple=False,
            file_types=file_types
        )
        if result and len(result) > 0:
            return result[0]
        return None

    def select_folder_dialog(self):
        """Открывает нативный диалог выбора папки"""
        if not self._window:
            return None
        try:
            dialog_type = webview.FileDialog.FOLDER
        except AttributeError:
            dialog_type = webview.FOLDER_DIALOG
        result = self._window.create_file_dialog(
            dialog_type,
            allow_multiple=False
        )
        if result and len(result) > 0:
            return result[0]
        return None

    def process_media_file(self, file_path: str):
        """Анализирует медиафайл и возвращает структурированный словарь"""
        try:
            data = analyze_media(file_path)
            clean_info = clean_title_from_filename(data.get("filename", ""))
            data["clean_query"] = clean_info.get("query")
            data["year_guess"] = clean_info.get("year")
            self.current_media_data = data
            return data
        except Exception as e:
            return {"error": str(e)}

    def get_config(self):
        """Возвращает настройки приложения"""
        return load_config()

    def save_config(self, cfg: dict):
        """Сохраняет настройки приложения"""
        current = load_config()
        current.update(cfg)
        res = save_config(current)
        self.meta_fetcher.reload_config()
        return res

    def search_metadata(self, query: str, year: str = None):
        """Поиск фильма/сериала в Кинопоиске и TMDb (Кинопоиск в приоритете)"""
        try:
            results = []
            clean_q = (query or "").strip()
            if not clean_q:
                return {"results": [], "no_keys": False}

            self.meta_fetcher.reload_config()
            has_kp = self.meta_fetcher.has_kinopoisk_access()
            has_tmdb = self.meta_fetcher.has_tmdb_access()

            # Если прокси отключён и пользователь не настроил ни один из ключей поисковых систем
            if not has_kp and not has_tmdb:
                return {"results": [], "no_keys": True}

            # Если строка состоит только из цифр (номер файла/диска вроде 00034, 01) - не ищем онлайн
            if clean_q.isdigit() and len(clean_q) <= 5:
                return {"results": [], "no_keys": False}

            # 1. Проверяем, не ссылка ли это на Кинопоиск (например, kinopoisk.ru/film/161023/)
            kp_url_match = re.search(r'kinopoisk\.ru/(?:film|series)/(\d+)', clean_q)
            if kp_url_match:
                film_id = int(kp_url_match.group(1))
                det = self.meta_fetcher.get_kinopoisk_details(film_id)
                if det:
                    return {
                        "results": [{
                            "source": "kinopoisk",
                            "id": film_id,
                            "kinopoisk_id": film_id,
                            "title_ru": det.get("title_ru"),
                            "title_orig": det.get("title_orig"),
                            "year": det.get("year"),
                            "poster_url": det.get("poster_url"),
                            "rating_kinopoisk": det.get("kinopoisk_rating"),
                            "overview": det.get("plot", "")[:120]
                        }],
                        "no_keys": False
                    }

            # 2. Если доступен Кинопоиск (через прокси или свой ключ) — ищем в первую очередь на Кинопоиске!
            if has_kp:
                kp_results = self.meta_fetcher.search_kinopoisk(clean_q)
                results.extend(kp_results)

            # 3. Затем дополняем результатами TMDb
            if has_tmdb:
                tmdb_results = self.meta_fetcher.search_tmdb(clean_q, year)
                results.extend(tmdb_results)

            return {"results": results, "no_keys": False}
        except Exception as e:
            print(f"Error searching metadata: {e}")
            return {"results": [], "no_keys": False}

    def get_metadata_details(self, source: str, item_id: int, is_series: bool = False):
        """Получает полные детали фильма/сериала"""
        try:
            if source == "tmdb":
                return self.meta_fetcher.get_tmdb_details(item_id, is_series)
            elif source == "kinopoisk":
                return self.meta_fetcher.get_kinopoisk_details(item_id)
            return {}
        except Exception as e:
            print(f"Error getting metadata details: {e}")
            return {}

    def make_screenshots(self, file_path: str, count: int = 12):
        """Снимает набор скриншотов из видеофайла"""
        try:
            from backend.screenshot_maker import generate_screenshots
            return generate_screenshots(file_path, count)
        except Exception as e:
            return {"error": str(e)}

    def get_screenshot_full(self, file_path: str):
        """Возвращает полноразмерный скриншот с диска в виде data URL"""
        try:
            import base64
            from pathlib import Path
            from PIL import Image

            p = Path(file_path)
            if not p.is_file():
                return {"error": "Файл скриншота не найден"}

            raw = p.read_bytes()
            ext = p.suffix.lower()
            mime = "image/jpeg" if ext in (".jpg", ".jpeg") else "image/png"
            width, height = 0, 0
            try:
                with Image.open(p) as img:
                    width, height = img.size
            except Exception:
                pass

            b64 = base64.b64encode(raw).decode("ascii")
            return {
                "data_url": f"data:{mime};base64,{b64}",
                "width": width,
                "height": height,
                "size_kb": round(len(raw) / 1024, 1),
                "name": p.name,
            }
        except Exception as e:
            return {"error": str(e)}

    def upload_single_screenshot(self, image_path: str, preview_size: int = None):
        """Загружает один скриншот на фотохостинг Fastpic"""
        try:
            from backend.screenshot_maker import upload_to_fastpic
            sz = int(preview_size or load_config().get("preview_size", 320))
            return upload_to_fastpic(image_path, sz)
        except Exception as e:
            return {"error": str(e)}

    def upload_screenshots(self, image_paths: list, preview_size: int = None):
        """Загружает список изображений на фотохостинг"""
        try:
            from backend.screenshot_maker import upload_to_fastpic
            sz = int(preview_size or load_config().get("preview_size", 320))
            uploaded = []
            for path in image_paths:
                res = upload_to_fastpic(path, sz)
                if res.get("success"):
                    uploaded.append(res)
            return uploaded
        except Exception as e:
            return {"error": str(e)}

    def create_torrent(self, tracker_type: str = "rutracker"):
        """Создает .torrent файл для текущего медиафайла"""
        if not self.current_media_data or not self.current_media_data.get("file_path"):
            return {"error": "Медиафайл не выбран"}
        try:
            from backend.torrent_builder import build_torrent
            return build_torrent(self.current_media_data["file_path"], tracker_type)
        except Exception as e:
            return {"error": str(e)}

    def upload_mediainfo_paste(self):
        """Загружает текстовый отчёт MediaInfo текущего файла на Rentry и возвращает URL"""
        if not self.current_media_data or not self.current_media_data.get("raw_mediainfo"):
            return {"error": "Медиафайл не проанализирован"}
        
        cached_url = self.current_media_data.get("info_file_url")
        if cached_url:
            return {"success": True, "url": cached_url}

        from backend.mediainfo_reader import upload_mediainfo_paste
        url = upload_mediainfo_paste(self.current_media_data["raw_mediainfo"])
        if url:
            self.current_media_data["info_file_url"] = url
            return {"success": True, "url": url}
        return {"error": "Не удалось загрузить инфо-файл на сервис"}

    def generate_release_data(self, release_opts: dict, uploaded_screens: list = None):
        """Формирует заголовки, BB-код RuTracker и поля Kinozal"""
        try:
            from backend.templates import build_rutracker_title, build_rutracker_bbcode, build_kinozal_fields
            meta = release_opts.get("meta") or {}
            media = self.current_media_data or {}
            screens = uploaded_screens or []

            # Автоматическая загрузка инфо-файла MediaInfo на Rentry, если ссылка еще не была указана
            info_url = release_opts.get("info_file_url") or media.get("info_file_url")
            if not info_url and media.get("raw_mediainfo"):
                from backend.mediainfo_reader import upload_mediainfo_paste
                info_url = upload_mediainfo_paste(media["raw_mediainfo"])
                if info_url:
                    media["info_file_url"] = info_url
                    release_opts["info_file_url"] = info_url

            ru_title = build_rutracker_title(meta, media, release_opts)
            ru_bbcode = build_rutracker_bbcode(meta, media, release_opts, screens)
            kz_fields = build_kinozal_fields(meta, media, release_opts, screens)

            from backend.rules_kinozal import validate_kinozal_release
            kz_val = validate_kinozal_release(kz_fields)

            payload = {
                "rutracker_title": ru_title,
                "rutracker_bbcode": ru_bbcode,
                "kinozal_fields": kz_fields,
                "kinozal_validation": kz_val,
                "info_file_url": info_url or ""
            }
            return payload
        except Exception as e:
            return {"error": str(e)}

    def open_browser_url(self, url: str):
        """Открывает URL в браузере по умолчанию"""
        import webbrowser
        webbrowser.open(url)
        return True

    def set_theme(self, theme_name: str):
        """Обновляет тему оформления в конфиге"""
        cfg = load_config()
        cfg["theme"] = theme_name
        save_config(cfg)
        return True

    def publish_kinozal(self, release_opts: dict, uploaded_screens: list = None):
        """Открывает Кинозал в браузере и автоматически заполняет все поля раздачи"""
        try:
            payload = self.generate_release_data(release_opts, uploaded_screens)
            if "error" in payload:
                return payload
            from backend.browser_autofill import autofill_kinozal
            kz_fields = payload.get("kinozal_fields") or {}
            res = autofill_kinozal(kz_fields)
            if isinstance(res, dict) and payload.get("info_file_url"):
                res["info_file_url"] = payload["info_file_url"]
            return res
        except Exception as e:
            return {"error": str(e)}

    def publish_rutracker(self, release_opts: dict, uploaded_screens: list = None, forum_id: int = 313):
        """Открывает RuTracker в браузере и автоматически заполняет тему и BB-код"""
        try:
            payload = self.generate_release_data(release_opts, uploaded_screens)
            if "error" in payload:
                return payload
            from backend.browser_autofill import autofill_rutracker
            ru_title = payload.get("rutracker_title") or ""
            ru_bbcode = payload.get("rutracker_bbcode") or ""
            res = autofill_rutracker(ru_title, ru_bbcode, forum_id)
            if isinstance(res, dict) and payload.get("info_file_url"):
                res["info_file_url"] = payload["info_file_url"]
            return res
        except Exception as e:
            return {"error": str(e)}

    def check_ffmpeg_status(self):
        """Проверяет наличие и версию FFmpeg в системе"""
        from backend.ffmpeg_manager import check_ffmpeg_version
        return check_ffmpeg_version()

    def select_ffmpeg_file(self):
        """Открывает диалог выбора исполняемого файла ffmpeg"""
        if not self._window:
            return {"found": False, "error": "Окно не инициализировано"}
        import sys
        if sys.platform == "win32":
            file_types = ('Executable Files (*.exe)', 'All files (*.*)')
        else:
            file_types = ('All files (*.*)',)

        try:
            dialog_type = webview.FileDialog.OPEN
        except AttributeError:
            dialog_type = webview.OPEN_DIALOG

        result = self._window.create_file_dialog(
            dialog_type,
            allow_multiple=False,
            file_types=file_types
        )
        if result and len(result) > 0:
            selected_path = result[0]
            from backend.ffmpeg_manager import check_ffmpeg_version
            status = check_ffmpeg_version(selected_path)
            if status.get("found"):
                cfg = load_config()
                cfg["ffmpeg_path"] = status["path"]
                save_config(cfg)
            return status
        return {"found": False, "cancelled": True}

    def download_ffmpeg(self):
        """Автоматически скачивает и настраивает статический бинарник FFmpeg"""
        from backend.ffmpeg_manager import download_and_extract_ffmpeg

        def on_progress(pct: int, msg: str):
            if self._window:
                try:
                    js_payload = json.dumps(str(msg), ensure_ascii=False)
                    self._window.evaluate_js(f'if (window.onFfmpegDownloadProgress) window.onFfmpegDownloadProgress({int(pct)}, {js_payload});')
                except Exception:
                    pass

        return download_and_extract_ffmpeg(progress_callback=on_progress)

    def validate_kinozal_release(self, fields: dict):
        """Валидирует данные раздачи по эталонным правилам Кинозала"""
        try:
            from backend.rules_kinozal import validate_kinozal_release
            return validate_kinozal_release(fields)
        except Exception as e:
            return {"is_valid": False, "errors": [{"title": "Ошибка валидатора", "message": str(e)}], "warnings": []}

    def auto_fix_kinozal_release(self, fields: dict):
        """Применяет автоматические исправления к полям раздачи"""
        try:
            from backend.rules_kinozal import auto_fix_kinozal_release
            return auto_fix_kinozal_release(fields)
        except Exception as e:
            return fields

    def get_kinozal_rules_help(self):
        """Возвращает структурированный каталог правил для справочника (Help)"""
        try:
            from backend.rules_kinozal import get_kinozal_rules_catalog
            return get_kinozal_rules_catalog()
        except Exception as e:
            return []

    def export_kinozal_rules_doc(self):
        """Генерирует официальный эталонный Регламент правил в Markdown"""
        try:
            from backend.rules_kinozal import export_rules_to_markdown
            return export_rules_to_markdown()
        except Exception as e:
            return f"Ошибка экспорта: {e}"

    def check_for_updates(self):
        """Проверяет наличие новой версии на GitHub Releases."""
        from backend.updater import check_for_updates
        return check_for_updates(self.get_app_version())

    def install_update(self, download_url: str):
        """Скачивает и запускает установщик обновления."""
        import json
        import threading
        from backend.updater import download_and_install_update

        def on_progress(pct: int, msg: str):
            if self._window:
                try:
                    js_payload = json.dumps(str(msg), ensure_ascii=False)
                    self._window.evaluate_js(
                        f'if (window.onUpdateDownloadProgress) window.onUpdateDownloadProgress({int(pct)}, {js_payload});'
                    )
                except Exception:
                    pass

        res = download_and_install_update(download_url, progress_callback=on_progress)
        if res.get("success") and res.get("should_exit"):
            def _close_later():
                import os
                import time
                time.sleep(0.4)
                os._exit(0)
            threading.Thread(target=_close_later, daemon=True).start()
        return res
