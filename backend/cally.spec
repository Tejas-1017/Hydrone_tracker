# PyInstaller: one folder, windowless (no console flashes from the reminder task).
from PyInstaller.utils.hooks import collect_all, collect_data_files, collect_submodules

datas = [("migrations", "migrations"), ("../frontend/dist", "ui")]
binaries, hidden = [], []

# Native libraries and data these packages load at runtime.
for package in ("vosk", "piper_tts", "faster_whisper", "ctranslate2", "onnxruntime", "av", "tokenizers"):
    d, b, h = collect_all(package)
    datas += d
    binaries += b
    hidden += h

datas += collect_data_files("tzdata") + collect_data_files("alembic")
hidden += collect_submodules("uvicorn") + collect_submodules("tzdata")
hidden += ["_webrtcvad", "logging.config", "sqlalchemy.dialects.sqlite"]

a = Analysis(
    ["run_cally.py"],
    pathex=["."],
    binaries=binaries,
    datas=datas,
    hiddenimports=hidden,
    excludes=["torch", "tensorflow", "matplotlib", "tkinter", "pytest"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="cally-backend", console=False, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="cally-backend", upx=False)
