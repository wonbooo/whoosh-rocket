"""Validate the offline resource bundle in a disposable app directory."""

import hashlib
import os
import runpy
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch


class OfflinePackageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        with patch.dict(os.environ, APPDATA=str(self.root), USERPROFILE=str(self.root)):
            module = runpy.run_path(str(Path(__file__).with_name("pack-offline-runtime.py")))
        self.pack = module["main"]
        env = self.pack.__globals__
        env.update(NODE=self.root / "node.exe", BUN=self.root / "bun.exe",
                   FREELM=self.root / "vendor")
        self.out = env["OUT"]
        self.vendor = env["FREELM"]
        self.files = {
            "runtime/node/node.exe": env["NODE"],
            "runtime/bun/bun.exe": env["BUN"],
            "runtime/ffmpeg/ffmpeg.exe": env["FFMPEG_DIR"] / "ffmpeg.exe",
            "runtime/ffmpeg/ffprobe.exe": env["FFMPEG_DIR"] / "ffprobe.exe",
            "pets/lulu/pet.jsonc": env["PETS"] / "pet.jsonc",
            "pets/lulu/sprite.webp": env["PETS"] / "sprite.webp",
            "freellmapi/vendor-1.2.12/package.json": self.vendor / "package.json",
            "freellmapi/vendor-1.2.12/server-dist/index.js": self.vendor / "server-dist/index.js",
        }
        for name, path in self.files.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(name, encoding="utf-8")

    def test_pack_is_self_contained_without_local_settings(self):
        for name in [".env", ".Env.local", "SETTINGS.json", "freeapi.db", "freeapi.db-wal"]:
            (self.vendor / "server-dist" / name).write_text("private", encoding="utf-8")
        self.pack()
        checksum = self.out.with_suffix(".zip.sha256").read_text(encoding="utf-8")
        self.assertEqual(checksum, f"{hashlib.sha256(self.out.read_bytes()).hexdigest()}  {self.out.name}\n")
        with zipfile.ZipFile(self.out) as package:
            self.assertCountEqual(package.namelist(), [*self.files, "README.txt"])
            for name in self.files:
                self.assertEqual(package.read(name).decode(), name)

    def test_missing_resource_or_failed_write_preserves_previous_bundle(self):
        self.pack()
        checksum = self.out.with_suffix(".zip.sha256")
        previous = self.out.read_bytes(), checksum.read_bytes()
        with patch.object(zipfile.ZipFile, "write", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.pack()
        self.files["runtime/node/node.exe"].unlink()
        with self.assertRaisesRegex(SystemExit, "node.exe"):
            self.pack()
        self.assertEqual(previous, (self.out.read_bytes(), checksum.read_bytes()))


if __name__ == "__main__":
    unittest.main()
