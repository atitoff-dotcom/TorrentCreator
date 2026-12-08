from PyInstaller.utils.hooks import copy_metadata

# -*- mode: python ; coding: utf-8 -*-

a = Analysis(
    ['main.py'],
    pathex=[],
    binaries=[],
    datas=[('frontend', 'frontend'), ('assets', 'assets')] + copy_metadata('torrentcreator'),
    hiddenimports=['webview', 'clr', 'pythonnet', 'pymediainfo', 'torf', 'mss', 'uiautomation', 'comtypes', 'socks'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

a.datas = [d for d in a.datas if 'config.json' not in d[0].lower()]

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='TorrentCreator',
    debug=False,
    strip=False,
    upx=True,
    console=False,
    icon='assets/icon.ico',
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    name='TorrentCreator',
)
