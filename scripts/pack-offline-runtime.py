"""Pack first-run deskling resources into an offline zip."""

from __future__ import annotations

import hashlib
import os
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APPDATA = Path(os.environ["APPDATA"]) / "com.whoosh.rocket"
OUT = Path(os.environ.get("USERPROFILE", str(Path.home()))) / "Downloads" / "咻咻小火箭-桌宠离线资源.zip"
VENDOR_VERSION = "1.2.12"


def runtime_tool(name: str, fallback: Path) -> Path:
    bundled = APPDATA / "runtime" / name / f"{name}.exe"
    if bundled.is_file():
        return bundled
    return Path(shutil.which(f"{name}.exe") or fallback)


NODE = runtime_tool("node", Path(r"C:\Program Files\nodejs\node.exe"))
BUN = runtime_tool("bun", Path(os.environ["APPDATA"]) / "npm" / "node_modules" / "bun" / "bin" / "bun.exe")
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
    if source.is_symlink() or source.is_junction():
        raise ValueError(f"不打包链接目录 {source}")
    for path in source.rglob("*"):
        if path.is_symlink() or path.is_junction():
            raise ValueError(f"不打包链接文件 {path}")
        name = path.name.casefold()
        if name == "settings.json" or name.startswith((".env", "freeapi.db")):
            continue
        if path.is_file():
            arcname = f"{prefix}/{path.relative_to(source).as_posix()}"
            zf.write(path, arcname)


def use_utf8_stdio() -> None:
    """输出含中文，避免在非 UTF-8 控制台（如 CI 的 cp1252）上抛 UnicodeEncodeError。"""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors="replace")
        except (OSError, ValueError):
            pass


def main() -> None:
    use_utf8_stdio()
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
        if not path.is_file()
    ]
    if missing:
        raise SystemExit("缺少资源：\n" + "\n".join(str(path) for path in missing))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUT.parent) as stage:
        package = Path(stage) / OUT.name
        build_archive(package)
        digest = hashlib.sha256()
        with package.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        checksum = package.with_suffix(".zip.sha256")
        checksum.write_text(f"{digest.hexdigest()}  {OUT.name}\n", encoding="utf-8")
        os.replace(package, OUT)
        os.replace(checksum, OUT.with_suffix(".zip.sha256"))
    size_mb = OUT.stat().st_size / (1024 * 1024)
    print(f"wrote {OUT} ({size_mb:.1f} MB) and .sha256")


def build_archive(package: Path) -> None:

    readme = (
        "咻咻小火箭桌宠离线资源包\n"
        "\n"
        "将同名 .zip.sha256 文件与压缩包放在一起。打开「本机诊断」里的组件管理，勾选功能后点击「导入资源包」。\n"
        "导入成功后不必再联网下载宠物素材、Node、Bun、ffmpeg 和 FreeLLMAPI。\n"
    )

    with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as zf:
        zf.writestr("README.txt", readme)
        add_tree(zf, PETS, "pets/lulu")
        add_file(zf, NODE, "runtime/node/node.exe")
        add_file(zf, BUN, "runtime/bun/bun.exe")
        add_file(zf, FFMPEG_DIR / "ffmpeg.exe", "runtime/ffmpeg/ffmpeg.exe")
        add_file(zf, FFMPEG_DIR / "ffprobe.exe", "runtime/ffmpeg/ffprobe.exe")
        add_tree(zf, FREELM, f"freellmapi/vendor-{VENDOR_VERSION}")


if __name__ == "__main__":
    main()
