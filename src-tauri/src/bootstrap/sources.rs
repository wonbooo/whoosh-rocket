pub(super) const NODE_VERSION: &str = "24.22.0";
pub(super) const BUN_VERSION: &str = "1.4.2";

/// npm `dsh-freellmapi` tarball 的 sha256（版本见 freellmapi::VENDOR_VERSION）。
pub(super) const FREELMAPI_SHA256: &str =
    "bf31675b30cb2afb3559f5b65bf92a20651fa7bd0586c268716dca987bb49554";

/// 下载的运行时产物格式。
/// Windows 只用到 `Zip`，`TarGz` / `Gzip` 是 macOS / Linux 的下载格式。
#[allow(dead_code)]
#[derive(Clone, Copy)]
pub(super) enum ArchiveKind {
    Zip,
    /// Node 官方 macOS / Linux 包是 .tar.gz。
    TarGz,
    /// ffmpeg-static 的单独二进制是 .gz（不是 tar）。
    Gzip,
}

pub(super) struct AssetSource {
    pub(super) url: &'static str,
    pub(super) kind: ArchiveKind,
    /// 压缩包里要取出的文件名。
    pub(super) entry: &'static str,
}

pub(super) struct RuntimeSources {
    pub(super) node: AssetSource,
    pub(super) bun: AssetSource,
    pub(super) ffmpeg: AssetSource,
    pub(super) ffprobe: AssetSource,
}

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
pub(super) fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v24.22.0/node-v24.22.0-win-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "node.exe",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-windows-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun.exe",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
            kind: ArchiveKind::Zip,
            entry: "ffmpeg.exe",
        },
        // gyan 的 zip 里同时有 ffprobe；和 ffmpeg 共用同一个下载文件。
        ffprobe: AssetSource {
            url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
            kind: ArchiveKind::Zip,
            entry: "ffprobe.exe",
        },
    }
}

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
pub(super) fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v24.22.0/node-v24.22.0-darwin-arm64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-darwin-aarch64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-darwin-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
pub(super) fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v24.22.0/node-v24.22.0-darwin-x64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-darwin-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-darwin-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
pub(super) fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v24.22.0/node-v24.22.0-linux-x64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-linux-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-linux-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
pub(super) fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v24.22.0/node-v24.22.0-linux-arm64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-linux-aarch64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-linux-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(not(any(
    all(target_os = "windows", target_arch = "x86_64"),
    all(
        target_os = "macos",
        any(target_arch = "aarch64", target_arch = "x86_64")
    ),
    all(
        target_os = "linux",
        any(target_arch = "x86_64", target_arch = "aarch64")
    ),
)))]
compile_error!("Deskling 目前只支持 Windows x64、macOS x64/arm64、Linux x64/arm64");

// https://nodejs.org/dist/v24.22.0/SHASUMS256.txt
pub(super) fn node_digest(url: &str) -> Result<&'static str, String> {
    match url.rsplit('/').next().unwrap_or_default() {
        "node-v24.22.0-win-x64.zip" => {
            Ok("f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3")
        }
        "node-v24.22.0-darwin-arm64.tar.gz" => {
            Ok("6a9724d9b50a5f22b4816cded441b5a8d9ddae546191a5e5b7efa5a5e2ee26d5")
        }
        "node-v24.22.0-darwin-x64.tar.gz" => {
            Ok("495e3f273c645f3c4677d438304cdfc701729ea5dec5728f5c8e76a2dece4b91")
        }
        "node-v24.22.0-linux-arm64.tar.gz" => {
            Ok("b7e7991d5407815adfa74a2a9cd4db683552c8ce32ff4a295c22e972849c3f5d")
        }
        "node-v24.22.0-linux-x64.tar.gz" => {
            Ok("28ea0a438de9a13bd7891fd758eee6c7819ee8af5442dfd8d45bd65e56d4228c")
        }
        _ => Err("当前系统没有已核对的 Node 发布包".into()),
    }
}
// Checksums from the release asset digest for oven-sh/bun bun-v1.4.2,
// eugeneware/ffmpeg-static b6.1.1 and GyanD/codexffmpeg 9.1.
pub(super) fn tool_digest(url: &str) -> Result<&'static str, String> {
    match url {
        "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-darwin-aarch64.zip"=>Ok("90987a3a16d7db556d886ac3d551e7b6d3edf0a1cf43acaed622e8676be1d12f"),
        "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-darwin-x64.zip"=>Ok("80520d7e17526308c9185d261679ac6d27798d3803a0e9f7ff9121ab8affb012"),
        "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-linux-aarch64.zip"=>Ok("54328bbc2d9c8e0c9f892c544d66c57a83b84139e34909e5ee81758f1ac8fda7"),
        "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-linux-x64.zip"=>Ok("36368faef7527875d5ffa52e53cd48021741f2a83eb6208a8dd64068d422a913"),
        "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-windows-x64.zip"=>Ok("ce4c17497b2f29712a99d3d53f028de28cd42e3bacb8589599e7f000e49b6405"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-arm64.gz"=>Ok("8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-x64.gz"=>Ok("929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-arm64.gz"=>Ok("754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz"=>Ok("bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-darwin-arm64.gz"=>Ok("d986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-darwin-x64.gz"=>Ok("d4da574d6e2e197bd259b47d69cf262df9e312af24ad960444f6d806d3d4c186"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-linux-arm64.gz"=>Ok("2ab6aba60ee84412dff9188720703376cb4e7aaf7e0b5e43aa8249f2acae5bf8"),
        "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-linux-x64.gz"=>Ok("25d9b6ccb05e3d9de9e04e31e2506d8dd7f9f0418981965ac6df12e8d3afd067"),
        "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip"=>Ok("b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"),
        _=> Err("组件版本缺少校验值，请更新应用".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn digest_matches_only_the_pinned_archive() {
        let src = runtime_sources().node;
        assert!(src.url.starts_with("https://nodejs.org/dist/"));
        assert!(src.url.contains(NODE_VERSION));
        assert_eq!(node_digest(src.url).unwrap().len(), 64);
        assert!(node_digest("some-other-version.zip").is_err());
    }
}
