import io
import os
import re
import subprocess
import shutil
import base64
from pathlib import Path
from PIL import Image, ImageStat
import requests

import sys
def _get_cache_dir() -> Path:
    if getattr(sys, "frozen", False):
        exe_cache = Path(sys.executable).parent / "cache" / "screenshots"
        try:
            exe_cache.mkdir(parents=True, exist_ok=True)
            t = exe_cache / ".w"
            t.touch()
            t.unlink()
            return exe_cache
        except Exception:
            return Path.home() / ".torrentcreator" / "cache" / "screenshots"
    return Path(__file__).resolve().parent.parent / "cache" / "screenshots"
CACHE_DIR = _get_cache_dir()

SUBPROCESS_EXTRA = {}
if os.name == "nt":
    SUBPROCESS_EXTRA["creationflags"] = subprocess.CREATE_NO_WINDOW

def get_ffmpeg_cmd() -> str:
    try:
        from backend.ffmpeg_manager import get_ffmpeg_path
        p = get_ffmpeg_path()
        return p if p else "ffmpeg"
    except Exception:
        return "ffmpeg"

def get_video_duration_seconds(file_path: str) -> float:
    """Получает точную длительность видео в секундах через ffprobe/ffmpeg"""
    cmd = [
        get_ffmpeg_cmd(), "-i", file_path
    ]
    try:
        proc = subprocess.run(cmd, stderr=subprocess.PIPE, stdout=subprocess.PIPE, text=True, errors="ignore", **SUBPROCESS_EXTRA)
        match = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.?\d*)", proc.stderr)
        if match:
            h, m, s = match.groups()
            return int(h) * 3600 + int(m) * 60 + float(s)
    except Exception as e:
        print(f"Error getting duration: {e}")
    return 0.0

def is_frame_too_dark(image_path: Path, threshold: float = 18.0) -> bool:
    """Проверяет, не является ли кадр слишком темным (черный экран/смена сцены)"""
    try:
        with Image.open(image_path) as img:
            gray = img.convert('L')
            stat = ImageStat.Stat(gray)
            return stat.mean[0] < threshold
    except Exception:
        return False

def format_timestamp(seconds: float) -> str:
    s = int(seconds)
    h = s // 3600
    m = (s % 3600) // 60
    sec = s % 60
    if h > 0:
        return f"{h:02d}:{m:02d}:{sec:02d}"
    return f"{m:02d}:{sec:02d}"

_TONEMAP_FILTER_CACHE = {}

def detect_video_hdr(file_path: str) -> dict:
    """Определяет, является ли видео HDR (HDR10 / HDR10+ / Dolby Vision / HLG)"""
    info = {"is_hdr": False, "is_hlg": False, "is_dovi": False}
    try:
        from pymediainfo import MediaInfo
        mi = MediaInfo.parse(str(file_path))
        for track in mi.tracks:
            if track.track_type == "Video":
                hdr_fmt = str(getattr(track, "hdr_format", "") or getattr(track, "hdr_format_commercial", "") or "").lower()
                trc = str(getattr(track, "transfer_characteristics", "") or "").lower()
                prim = str(getattr(track, "colour_primaries", "") or "").lower()
                is_sdr_trc = any(x in trc for x in ("709", "601", "170m", "470", "srgb", "iec 61966"))
                if "dolby vision" in hdr_fmt or "dvhe" in hdr_fmt or "dvh1" in hdr_fmt:
                    info["is_dovi"] = True
                    info["is_hdr"] = True
                if "hlg" in hdr_fmt or "arib std-b67" in trc or "hlg" in trc:
                    info["is_hlg"] = True
                    info["is_hdr"] = True
                if "pq" in trc or "2084" in trc:
                    info["is_hdr"] = True
                elif not is_sdr_trc and (hdr_fmt or "bt.2020" in prim):
                    info["is_hdr"] = True
                return info
    except Exception:
        pass

    # Fallback через вывод ffmpeg -i
    try:
        proc = subprocess.run(
            [get_ffmpeg_cmd(), "-i", file_path],
            stderr=subprocess.PIPE, stdout=subprocess.PIPE, text=True, errors="ignore", **SUBPROCESS_EXTRA
        )
        stderr_low = proc.stderr.lower()
        if "dolby vision" in stderr_low or "dovi" in stderr_low:
            info["is_dovi"] = True
            info["is_hdr"] = True
        if "arib-std-b67" in stderr_low or "hlg" in stderr_low:
            info["is_hlg"] = True
            info["is_hdr"] = True
        if "bt2020" in stderr_low or "smpte2084" in stderr_low:
            info["is_hdr"] = True
    except Exception:
        pass
    return info

def get_hdr_tonemap_vf(ffmpeg_bin: str, is_hlg: bool = False) -> str:
    """Возвращает оптимальный фильтр FFmpeg для преобразования HDR -> SDR (bt.2390 через libplacebo, либо zscale+mobius)"""
    cache_key = (ffmpeg_bin, is_hlg)
    if cache_key in _TONEMAP_FILTER_CACHE:
        return _TONEMAP_FILTER_CACHE[cache_key]

    filters_out = ""
    try:
        proc = subprocess.run(
            [ffmpeg_bin, "-hide_banner", "-filters"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="ignore", timeout=5, **SUBPROCESS_EXTRA
        )
        filters_out = proc.stdout.lower()
    except Exception:
        pass

    if "libplacebo" in filters_out:
        vf = "libplacebo=tonemapping=bt.2390:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv"
    elif "zscale" in filters_out and "tonemap" in filters_out:
        in_trc = "arib-std-b67" if is_hlg else "smpte2084"
        vf = (
            f"zscale=t=linear:npl=100:tin={in_trc}:pin=bt2020:min=bt2020nc,"
            "format=gbrpf32le,"
            "zscale=p=bt709,"
            "tonemap=tonemap=mobius:desat=0,"
            "zscale=t=bt709:m=bt709:r=tv,"
            "format=yuv420p"
        )
    else:
        vf = ""

    _TONEMAP_FILTER_CACHE[cache_key] = vf
    return vf

def extract_single_frame(file_path: str, timestamp_sec: float, output_path: Path, vf_filter: str = "", keyframes_only: bool = True) -> bool:
    """Извлекает одиночный кадр по таймкоду (по умолчанию только ключевые I-кадры, с тонмаппингом HDR -> SDR при необходимости)"""
    ffmpeg_bin = get_ffmpeg_cmd()
    timeout_sec = 25 if vf_filter else 10

    def _run(only_key: bool) -> bool:
        cmd = [ffmpeg_bin, "-ss", str(timestamp_sec)]
        if only_key:
            cmd.extend(["-skip_frame", "nokey"])
        cmd.extend(["-i", file_path, "-frames:v", "1"])
        if vf_filter:
            cmd.extend(["-vf", vf_filter])
        cmd.extend(["-q:v", "2", str(output_path), "-y"])
        try:
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout_sec, **SUBPROCESS_EXTRA)
            return res.returncode == 0 and output_path.exists()
        except Exception as e:
            print(f"Error extracting frame at {timestamp_sec}: {e}")
            return False

    if _run(keyframes_only):
        return True
    if keyframes_only:
        return _run(False)
    return False

def generate_screenshots(file_path: str, count: int = 12, start_offset_ratio: float = 0.05, end_offset_ratio: float = 0.07) -> list:
    """Генерирует набор скриншотов с равномерным распределением и пропуском темных сцен"""
    p = Path(file_path)
    if not p.exists():
        raise FileNotFoundError(f"Файл не найден: {file_path}")

    # Создаем папку для скриншотов текущего релиза
    release_cache = CACHE_DIR / re.sub(r'[^\w\-_\.]', '_', p.stem)
    if release_cache.exists():
        shutil.rmtree(release_cache, ignore_errors=True)
    release_cache.mkdir(parents=True, exist_ok=True)

    duration = get_video_duration_seconds(file_path)
    if duration <= 10:
        duration = 3600  # Fallback если не удалось определить

    start_sec = duration * start_offset_ratio
    end_sec = duration * (1.0 - end_offset_ratio)
    available_range = max(10, end_sec - start_sec)

    hdr_info = detect_video_hdr(file_path)
    vf_filter = ""
    if hdr_info.get("is_hdr"):
        vf_filter = get_hdr_tonemap_vf(get_ffmpeg_cmd(), is_hlg=hdr_info.get("is_hlg", False))
        if vf_filter:
            print(f"HDR detected ({hdr_info}) -> applying tonemap: {vf_filter}")

    step = available_range / (count + 1)
    results = []

    for i in range(count):
        target_time = start_sec + (i + 1) * step
        out_name = f"screen_{i+1:02d}.png"
        out_file = release_cache / out_name

        # Пробуем снять кадр, если слишком темный — сдвигаем на 4 секунды вперед
        success = extract_single_frame(file_path, target_time, out_file, vf_filter=vf_filter)
        if success and is_frame_too_dark(out_file) and (target_time + 4 < end_sec):
            extract_single_frame(file_path, target_time + 4, out_file, vf_filter=vf_filter)

        if out_file.exists():
            # Генерируем легкое JPEG-превью (до 360px) для WebView, чтобы не перегружать рендерер полноразмерными PNG
            try:
                with Image.open(out_file) as img:
                    img_rgb = img.convert("RGB")
                    img_rgb.thumbnail((360, 360), Image.Resampling.LANCZOS)
                    buf = io.BytesIO()
                    img_rgb.save(buf, format="JPEG", quality=78, optimize=True)
                    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
                results.append({
                    "id": i + 1,
                    "file_path": str(out_file),
                    "timestamp": format_timestamp(target_time),
                    "data_url": f"data:image/jpeg;base64,{b64}"
                })
            except Exception as e:
                print(f"Error encoding preview: {e}")

    return results

# --- Модуль загрузки на Fastpic ---
MAX_FASTPIC_BYTES = int(24.0 * 1024 * 1024)  # Лимит FastPic 25.0 MB (берем 24.0 MB с запасом)

def _prepare_fastpic_payload(p: Path):
    """Возвращает (filename, file_bytes, mime_type). Если PNG > 24 MB, сжимает в 4:4:4 JPEG."""
    raw_bytes = p.read_bytes()
    if len(raw_bytes) <= MAX_FASTPIC_BYTES:
        mime = "image/jpeg" if p.suffix.lower() in (".jpg", ".jpeg") else "image/png"
        return p.name, raw_bytes, mime

    try:
        from backend.config_manager import load_config
        base_q = int(load_config().get("fastpic_jpeg_quality", 98))
    except Exception:
        base_q = 98

    qualities = [q for q in (base_q, 95, 90, 85) if q <= base_q] or [95, 90, 85]
    jpeg_bytes = raw_bytes
    with Image.open(io.BytesIO(raw_bytes)) as img:
        img_rgb = img.convert("RGB")
        for q in qualities:
            buf = io.BytesIO()
            img_rgb.save(buf, format="JPEG", quality=q, subsampling=0, optimize=True)
            jpeg_bytes = buf.getvalue()
            if len(jpeg_bytes) <= MAX_FASTPIC_BYTES:
                return f"{p.stem}.jpg", jpeg_bytes, "image/jpeg"

    return f"{p.stem}.jpg", jpeg_bytes, "image/jpeg"

def upload_to_fastpic(image_path: str, preview_size: int = 320) -> dict:
    """Загружает изображение на Fastpic.org через публичный API (превью 320px без надписей)"""
    import time
    p = Path(image_path)
    if not p.exists():
        return {"error": "Файл не найден"}

    try:
        upload_name, file_bytes, mime_type = _prepare_fastpic_payload(p)
    except Exception as e:
        return {"error": f"Ошибка подготовки изображения: {e}"}

    thumb_px = str(int(preview_size or 320))
    url = "https://fastpic.org/upload?api=1"
    data = {
        "method": "upload",
        "check_thumb": "no",
        "thumb_text": "",
        "thumb_size": thumb_px,
        "size": thumb_px,
        "uploading": "1"
    }
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    }

    last_error = "Не удалось распарсить ответ Fastpic"
    for attempt in range(3):
        try:
            files = {"file1": (upload_name, io.BytesIO(file_bytes), mime_type)}
            resp = requests.post(url, files=files, data=data, headers=headers, timeout=60)
            if resp.status_code == 200:
                text = resp.text
                img_match = re.search(r"<imagepath>(.*?)</imagepath>", text)
                thumb_match = re.search(r"<thumbpath>(.*?)</thumbpath>", text)
                if img_match and thumb_match:
                    full_url = img_match.group(1).strip()
                    thumb_url = thumb_match.group(1).strip()
                    bb_code = f"[url={full_url}][img]{thumb_url}[/img][/url]"
                    return {
                        "success": True,
                        "full_url": full_url,
                        "thumb_url": thumb_url,
                        "bb_code": bb_code
                    }
                err_match = re.search(r"<error>(.*?)</error>", text, re.S)
                if err_match:
                    last_error = f"Fastpic: {err_match.group(1).strip()}"
                else:
                    last_error = f"Некорректный ответ Fastpic (HTTP {resp.status_code})"
            else:
                last_error = f"HTTP {resp.status_code} от Fastpic"
        except Exception as e:
            last_error = f"Ошибка сети при загрузке на Fastpic: {e}"

        if attempt < 2:
            time.sleep(1.5)

    return {"error": last_error}
