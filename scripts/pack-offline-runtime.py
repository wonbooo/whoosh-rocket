"""Pack first-run deskling resources into an offline zip."""

from __future__ import annotations

import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APPDATA = Path(os.environ["APPDATA"]) / "com.whoosh.rocket"
OUT = Path(os.environ.get("USERPROFILE", str(Path.home()))) / "Downloads" / "咻咻小火箭-桌宠离线资源.zip"
VENDOR_VERSION = "1.2.12"

NODE = Path(r"C:\Program Files\nodejs\node.exe")
BUN = Path(os.environ["APPDATA"]) / "npm" / "node_modules" / "bun" / "bin" / "bun.exe"
FFMPEG_DIR = APPDATA / "runtime" / "ffmpeg"
PETS = APPDATA / "pets" / "lulu"
FREELM = ROOT / "src-tauri" / "resources" / "freellmapi"


def add_file(zf: zipfile.ZipFile, source: Path, arcname: str) -> None:
    if not source.is_file():
        raise FileNotFoundError(source)
    zf.write(source, arcname.replace("\\", "/"))


def add_tree(zf: zipfile.ZipFile, source: Path, prefix: str) -> None:
    if not source.is_dir():
        raise FileNotFoundError(source)
    for path in source.rglob("*"):
        if path.is_file():
            arcname = f"{prefix}/{path.relative_to(source).as_posix()}"
            zf.write(path, arcname)


def main() -> None:
    missing = [
        path
        for path in [
            NODE,
            BUN,
            FFMPEG_DIR / "ffmpeg.exe",
            FFMPEG_DIR / "ffprobe.exe",
            PETS / "pet.jsonc",
            FREELM / "server-dist" / "index.js",
            FREELM / "package.json",
        ]
        if not path.exists()
    ]
    if missing:
        raise SystemExit("缺少资源：\n" + "\n".join(str(path) for path in missing))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        OUT.unlink()

    readme = (
        "咻咻小火箭桌宠离线资源包\n"
        "\n"
        "用法：打开应用后，在「准备桌宠」窗口点击「导入资源包」，选择本 zip。\n"
        "导入成功后不必再联网下载宠物素材、Node、Bun、ffmpeg 和 FreeLLMAPI。\n"
    )

    with zipfile.ZipFile(OUT, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as zf:
        zf.writestr("README.txt", readme)
        add_tree(zf, PETS, "pets/lulu")
        add_file(zf, NODE, "runtime/node/node.exe")
        add_file(zf, BUN, "runtime/bun/bun.exe")
        add_file(zf, FFMPEG_DIR / "ffmpeg.exe", "runtime/ffmpeg/ffmpeg.exe")
        add_file(zf, FFMPEG_DIR / "ffprobe.exe", "runtime/ffmpeg/ffprobe.exe")
        add_tree(zf, FREELM, f"freellmapi/vendor-{VENDOR_VERSION}")

    size_mb = OUT.stat().st_size / (1024 * 1024)
    print(f"wrote {OUT} ({size_mb:.1f} MB)")


if __name__ == "__main__":
    main()
