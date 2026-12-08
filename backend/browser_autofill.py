"""
Модуль автозаполнения форм в уже открытом окне браузера через Win32 API и Windows UI Automation.
Не требует флагов запуска браузера, портов отладки или расширений.
"""

import ctypes
import sys
import time
from ctypes import wintypes

if sys.platform == "win32":
    import uiautomation as auto


def _find_window_by_keywords(keywords: list[str], exclude_substrings: list[str] = None) -> tuple[int, str] | tuple[None, None]:
    """Ищет видимое окно верхнего уровня, в заголовке которого встречаются все ключевые слова."""
    if sys.platform != "win32":
        return None, None

    exclude_substrings = [s.lower() for s in (exclude_substrings or ["TorrentCreator"])]
    kw_lower = [k.lower() for k in keywords if k]
    matches: list[tuple[int, str]] = []

    user32 = ctypes.windll.user32
    EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def callback(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title:
            return True
        t_low = title.lower()
        if any(ex in t_low for ex in exclude_substrings):
            return True
        if all(k in t_low for k in kw_lower):
            matches.append((hwnd, title))
        return True

    user32.EnumWindows(EnumWindowsProc(callback), 0)
    if not matches:
        return None, None
    return matches[0]


def _wake_browser_accessibility(hwnd: int):
    """Будит дерево доступности (Accessibility) в Chromium (Chrome/Edge/Yandex/Brave/Opera) и Firefox."""
    user32 = ctypes.windll.user32
    targets = [hwnd]
    for cls_name in ("Chrome_RenderWidgetHostHWND", "MozillaCompositorWindowClass", "Intermediate D3D Window"):
        child_h = user32.FindWindowExW(hwnd, 0, cls_name, None)
        if child_h:
            targets.append(child_h)
    for target_h in targets:
        user32.SendMessageTimeoutW(target_h, 0x003D, 0, 1, 2, 1000, None)
        user32.SendMessageTimeoutW(target_h, 0x003D, 0, -4, 2, 1000, None)
    time.sleep(0.35)


def _activate_window(hwnd: int):
    """Разворачивает окно (если свернуто) и выводит его на передний план."""
    user32 = ctypes.windll.user32
    SW_RESTORE = 9
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    fg_hwnd = user32.GetForegroundWindow()
    cur_tid = ctypes.windll.kernel32.GetCurrentThreadId()
    fg_tid = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
    if fg_tid and fg_tid != cur_tid:
        user32.AttachThreadInput(fg_tid, cur_tid, True)
        user32.SetForegroundWindow(hwnd)
        user32.BringWindowToTop(hwnd)
        user32.AttachThreadInput(fg_tid, cur_tid, False)
    else:
        user32.SetForegroundWindow(hwnd)
        user32.BringWindowToTop(hwnd)
    time.sleep(0.3)
    _wake_browser_accessibility(hwnd)


def _find_active_document(win_ctrl):
    """Находит активный DocumentControl веб-страницы (игнорируя фоновые вкладки с нулевым размером)."""
    docs = []

    def walk(node, depth: int):
        if depth > 16:
            return
        try:
            if node.ControlTypeName == "DocumentControl":
                r = node.BoundingRectangle
                if r and r.width() > 200 and r.height() > 200:
                    docs.append(node)
            child = node.GetFirstChildControl()
            while child:
                walk(child, depth + 1)
                child = child.GetNextSiblingControl()
        except Exception:
            pass

    walk(win_ctrl, 0)
    if not docs:
        return win_ctrl
    named = [d for d in docs if (d.Name or "").strip()]
    return named[-1] if named else docs[-1]


def _paste_text_into_control(ctrl, text: str) -> bool:
    """Фокусирует элемент UIA, очищает его и вставляет текст через буфер обмена (Ctrl+V)."""
    if not text:
        return False
    try:
        try:
            ctrl.ScrollIntoView()
        except Exception:
            pass
        time.sleep(0.06)
        ctrl.Click(simulateMove=False)
        time.sleep(0.08)

        auto.SetClipboardText(text)
        time.sleep(0.06)
        ctrl.SendKeys("{Ctrl}a{Delete}", waitTime=0.05)
        ctrl.SendKeys("{Ctrl}v", waitTime=0.08)
        time.sleep(0.08)
        return True
    except Exception as e:
        print(f"[UIA] Ошибка вставки в элемент: {e}", flush=True)
        return False


def _collect_web_controls(doc_ctrl, max_depth: int = 28):
    """Собирает поля ввода (Edit) и кликабельные элементы внутри активного веб-документа."""
    edits = []
    buttons = []

    def walk(node, depth: int):
        if depth > max_depth:
            return
        try:
            ctype = node.ControlTypeName
            if ctype == "EditControl":
                rect = node.BoundingRectangle
                name_low = (node.Name or "").lower()
                if rect and rect.width() > 40 and rect.height() > 10:
                    if "адрес" not in name_low and "address" not in name_low:
                        edits.append(node)
            elif ctype in ("ButtonControl", "RadioButtonControl", "HyperlinkControl", "TextControl", "GroupControl"):
                name = (node.Name or "").strip()
                if name:
                    buttons.append((node, name))
        except Exception:
            return

        try:
            child = node.GetFirstChildControl()
            while child:
                walk(child, depth + 1)
                child = child.GetNextSiblingControl()
        except Exception:
            pass

    walk(doc_ctrl, 0)
    return edits, buttons


def _switch_kinozal_extended_mode(doc_ctrl) -> bool:
    """Находит и нажимает вкладку-кнопку «Расширенный режим» на странице загрузки Кинозала."""
    _, buttons = _collect_web_controls(doc_ctrl, max_depth=28)
    for ctrl, name in buttons:
        low = name.lower().strip()
        if low == "расширенный режим" or "расширенный режим" in low:
            try:
                try:
                    ctrl.ScrollIntoView()
                except Exception:
                    pass
                time.sleep(0.05)
                ctrl.Click(simulateMove=False)
                time.sleep(0.45)
                return True
            except Exception:
                pass
    return False


def autofill_kinozal(kz_fields: dict, window_keywords: list[str] = None) -> dict:
    """Находит уже открытое окно браузера с формой Кинозала и заполняет её поля."""
    if sys.platform != "win32":
        return {"success": False, "error": "Автозаполнение открытого окна браузера поддерживается только в Windows."}

    keywords = window_keywords or ["Залить раздачу", "Кинозал"]
    hwnd, win_title = _find_window_by_keywords(keywords)
    if not hwnd:
        hwnd, win_title = _find_window_by_keywords(["Кинозал", "раздач"])
    if not hwnd:
        return {
            "success": False,
            "error": "Не найдено открытое окно браузера с заголовком «Залить раздачу :: Кинозал». Откройте страницу заливки раздачи в браузере и повторите."
        }

    with auto.UIAutomationInitializerInThread():
        _activate_window(hwnd)
        win_ctrl = auto.ControlFromHandle(hwnd)
        if not win_ctrl or not win_ctrl.Exists(1.0):
            return {"success": False, "error": "Не удалось получить доступ к окну браузера."}

        doc_ctrl = _find_active_document(win_ctrl)

        # Сразу в самом начале переключаем страницу в «Расширенный режим»
        if _switch_kinozal_extended_mode(doc_ctrl):
            _wake_browser_accessibility(hwnd)
            doc_ctrl = _find_active_document(win_ctrl)

        edits, _ = _collect_web_controls(doc_ctrl)

        # Отфильтровываем узкую строку поиска по сайту в правом верхнем углу (~8-15% ширины окна),
        # оставляя только широкие поля основной формы (>= 45% ширины документа).
        doc_w = doc_ctrl.BoundingRectangle.width() if doc_ctrl and doc_ctrl.BoundingRectangle else 0
        min_w = max(320, int(doc_w * 0.45)) if doc_w > 200 else 500
        form_edits = [e for e in edits if e.BoundingRectangle.width() >= min_w]

        if len(form_edits) < 2:
            form_edits = edits

        if len(form_edits) < 2:
            return {
                "success": False,
                "error": f"Окно «{win_title}» найдено, но поля формы не обнаружены. Убедитесь, что открыта форма заливки раздачи."
            }

        # Сортируем поля строго сверху вниз по координате Y
        form_edits.sort(key=lambda e: e.BoundingRectangle.top)

        # Первые 6 широких полей сверху вниз в «Расширенном режиме»:
        # 0: Название раздачи
        # 1: Постер URL
        # 2: 1. Предварительное описание
        # 3: 2. Описание / Сюжет
        # 4: 3. Технические данные
        # 5: 4. Оформление / скриншоты
        f5 = kz_fields.get("field5") or kz_fields.get("screens_links") or ""
        values_ordered = [
            kz_fields.get("title_full", ""),
            kz_fields.get("poster_url", ""),
            kz_fields.get("pre_description", ""),
            kz_fields.get("plot", ""),
            kz_fields.get("techdata", ""),
            f5,
        ]

        filled = 0
        for idx, val in enumerate(values_ordered):
            if idx >= len(form_edits):
                break
            if val:
                if _paste_text_into_control(form_edits[idx], val):
                    filled += 1

        return {
            "success": filled > 0,
            "filled_count": filled,
            "message": f"Окно «{win_title}» найдено! Заполнено полей: {filled} из {len([v for v in values_ordered if v])}."
        }


def autofill_rutracker(ru_title: str, ru_bbcode: str, forum_id: int = 313, window_keywords: list[str] = None) -> dict:
    """Находит уже открытое окно браузера с формой создания темы RuTracker и заполняет её."""
    if sys.platform != "win32":
        return {"success": False, "error": "Автозаполнение открытого окна браузера поддерживается только в Windows."}

    keywords = window_keywords or ["RuTracker"]
    hwnd, win_title = _find_window_by_keywords(keywords)
    if not hwnd:
        hwnd, win_title = _find_window_by_keywords(["Начать новую тему"])
    if not hwnd:
        return {
            "success": False,
            "error": "Не найдено открытое окно браузера с вкладкой RuTracker. Откройте страницу создания новой темы в браузере и повторите."
        }

    with auto.UIAutomationInitializerInThread():
        _activate_window(hwnd)
        win_ctrl = auto.ControlFromHandle(hwnd)
        if not win_ctrl or not win_ctrl.Exists(1.0):
            return {"success": False, "error": "Не удалось получить доступ к окну браузера."}

        doc_ctrl = _find_active_document(win_ctrl)
        edits, _ = _collect_web_controls(doc_ctrl)

        doc_w = doc_ctrl.BoundingRectangle.width() if doc_ctrl and doc_ctrl.BoundingRectangle else 0
        min_w = max(320, int(doc_w * 0.40)) if doc_w > 200 else 450
        wide_edits = [e for e in edits if e.BoundingRectangle.width() >= min_w]
        if len(wide_edits) < 2:
            wide_edits = edits

        if len(wide_edits) < 2:
            return {
                "success": False,
                "error": f"Окно «{win_title}» найдено, но поля заголовка и сообщения не обнаружены. Откройте страницу создания новой темы."
            }

        wide_edits.sort(key=lambda e: e.BoundingRectangle.top)
        body_ctrl = max(wide_edits, key=lambda e: e.BoundingRectangle.height())
        above_body = [e for e in wide_edits if e.BoundingRectangle.top < body_ctrl.BoundingRectangle.top]
        title_ctrl = above_body[-1] if above_body else wide_edits[0]

        filled = 0
        if ru_title and _paste_text_into_control(title_ctrl, ru_title):
            filled += 1
        if ru_bbcode and _paste_text_into_control(body_ctrl, ru_bbcode):
            filled += 1

        return {
            "success": filled > 0,
            "filled_count": filled,
            "message": f"Окно «{win_title}» найдено! Заполнено полей: {filled}."
        }
