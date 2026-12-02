# Сборка и выпуск релизов TorrentCreator

В проекте используется связка **PyInstaller (`onedir`) + Inno Setup 6**.  
Единственный источник номера версии — файл **`pyproject.toml`**.

---

## 1. Выпуск новой версии через GitHub Actions (автоматически)

1. **Обновите версию в `pyproject.toml`:**
   ```toml
   [project]
   name = "torrentcreator"
   version = "1.0.8"
   ```
   > Эта версия автоматически подставится в окно «О программе» внутри приложения, в имя файла установщика (`TorrentCreator_Setup_1.0.8.exe`) и в свойства инсталлятора Windows.

2. **Добавьте описание изменений в `CHANGELOG.md`** (на русском языке, формат заголовка должен точно совпадать с тегом):
   ```markdown
   ## [v1.0.8] - 2026-12-02
   ### Добавлено
   - ...
   ### Исправлено
   - ...
   ### Улучшено/Сборка
   - ...
   ```

3. **Зафиксируйте изменения и отправьте тег `vX.Y.Z` на GitHub:**
   ```bash
   git add .
   git commit -m "Release v1.0.8"
   git tag -a v1.0.8 -m "Релиз v1.0.8"
   git push origin main --tags
   ```

4. **Дождитесь завершения workflow:**
   - GitHub Actions запустит задачу **Build & Release Windows Installer (PyInstaller + Inno Setup)** на `windows-latest`.
   - Соберёт бандл PyInstaller и скомпилирует `TorrentCreator_Setup_1.0.8.exe` через Inno Setup 6.
   - Автоматически создаст **GitHub Release** с описанием из `CHANGELOG.md` и прикрепит готовый установщик.

---

## 2. Тестовая сборка на GitHub без создания тега

1. Откройте репозиторий на GitHub → вкладка **Actions**.
2. Выберите **Build & Release Windows Installer (PyInstaller + Inno Setup)**.
3. Нажмите **Run workflow** → **Run workflow**.
4. После завершения скачайте готовый `.exe` из раздела **Artifacts** (`TorrentCreator-Windows-Installer`).

---

## 3. Локальная сборка на Windows

Для локальной сборки нужны **Python 3.10+** (в `.venv`) и **Inno Setup 6** (`ISCC.exe`).

Запустите в PowerShell из корня проекта:
```powershell
powershell -ExecutionPolicy Bypass -File build_pyinstaller.ps1
```

Результаты появятся в папке `dist/`:
- `dist\TorrentCreator\` — собранное приложение (режим `onedir`).
- `dist\TorrentCreator_Setup_<версия>.exe` — готовый установочный файл.

---

## 4. Важные особенности сборки

- **`config.json` не входит в установщик:** ни PyInstaller (`TorrentCreator.spec`), ни Inno Setup (`installer.iss`) не упаковывают локальный `config.json` с вашими API-ключами.
- **Где хранятся настройки пользователя:**
  - При установке в `Program Files` (без прав записи в папку программы) — в `%USERPROFILE%\.torrentcreator\config.json` (настройки сохраняются при обновлении программы).
  - В портативном режиме (если папка с `TorrentCreator.exe` доступна для записи) — рядом с исполняемым файлом.
