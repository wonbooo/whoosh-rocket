"""Pack first-run deskling resources into an offline zip."""

from __future__ import annotations

import hashlib
import os
import platform
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def app_data() -> Path:
    if sys.platform == "win32":
        return Path(os.environ["APPDATA"])
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support"
    return Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))


APPDATA = Path(os.environ.get("WHOOSH_APP_DATA", app_data() / "com.whoosh.rocket"))
SUFFIX = ".exe" if sys.platform == "win32" else ""
MACHINE = {"arm64": "aarch64", "amd64": "x86_64"}.get(platform.machine().lower(), platform.machine().lower())
SYSTEM = {"win32": "windows", "darwin": "macos", "linux": "linux"}[sys.platform]
FILE = "咻咻小火箭-桌宠离线资源" + ("" if SUFFIX else f"-{SYSTEM}-{MACHINE}") + ".zip"
OUT = Path(os.environ.get("WHOOSH_DOWNLOADS", Path.home() / "Downloads")) / FILE
VENDOR_VERSION = "1.2.12"


def runtime_tool(name: str, fallback: Path) -> Path:
    tool = name + SUFFIX
    bundled = APPDATA / "runtime" / name / tool
    if bundled.is_file():
        return bundled
    return Path(shutil.which(tool) or fallback)


NODE = runtime_tool("node", Path(r"C:\Program Files\nodejs\node.exe") if SUFFIX else Path("/usr/local/bin/node"))
BUN = runtime_tool("bun", APPDATA.parent / "npm/node_modules/bun/bin/bun.exe" if SUFFIX else Path.home() / ".bun/bin/bun")
FFMPEG_DIR = APPDATA / "runtime" / "ffmpeg"


def ffmpeg_tool(name: str) -> Path:
    tool = name + SUFFIX
    own = FFMPEG_DIR / tool
    return own if own.is_file() else Path(shutil.which(tool) or own)


PETS = APPDATA / "pets" / "lulu"
FREELM = ROOT / "src-tauri" / "resources" / "freellmapi"


def add_file(zf: zipfile.ZipFile, source: Path, arcname: str) -> None:
    if not source.is_file():
        raise FileNotFoundError(source)
    zf.write(source, arcname.replace("\\", "/"))


def add_tree(zf: zipfile.ZipFile, source: Path, prefix: str) -> None:
    if not source.is_dir():
        raise FileNotFoundError(source)
    if source.is_symlink() or getattr(source, "is_junction", lambda: False)():
        raise ValueError(f"不打包链接目录 {source}")
    for path in source.rglob("*"):
        if path.is_symlink() or getattr(path, "is_junction", lambda: False)():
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
            ffmpeg_tool("ffmpeg"),
            ffmpeg_tool("ffprobe"),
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
        zf.writestr("whoosh-platform.txt", f"{SYSTEM}-{MACHINE}")
        add_tree(zf, PETS, "pets/lulu")
        add_file(zf, NODE, "runtime/node/node" + SUFFIX)
        add_file(zf, BUN, "runtime/bun/bun" + SUFFIX)
        add_file(zf, ffmpeg_tool("ffmpeg"), "runtime/ffmpeg/ffmpeg" + SUFFIX)
        add_file(zf, ffmpeg_tool("ffprobe"), "runtime/ffmpeg/ffprobe" + SUFFIX)
        add_tree(zf, FREELM, f"freellmapi/vendor-{VENDOR_VERSION}")


if __name__ == "__main__":
    main()
