use super::*;
use std::io::Write;

#[test]
fn component_selection_does_not_force_ai_or_video() {
    let office = Components {
        pets: false,
        ai: false,
        video: false,
    };
    assert!(office.validate().is_err());
    let ai = Components { ai: true, ..office };
    assert!(ai.validate().is_ok());
    assert!(!ai.needs_ffmpeg());
    assert!(Components {
        video: true,
        ..office
    }
    .needs_ffmpeg());
}
fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("deskling-test-{name}-{}", rand::random::<u64>()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn write_zip(path: &Path, files: &[(&str, &[u8])]) {
    let file = File::create(path).unwrap();
    let mut writer = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default();
    for (name, bytes) in files {
        writer.start_file(*name, options).unwrap();
        writer.write_all(bytes).unwrap();
    }
    writer.finish().unwrap();
}

#[test]
fn extracts_pack_with_chinese_names() {
    let root = scratch("extract");
    let zip_path = root.join("pack.zip");
    write_zip(
        &zip_path,
        &[("pet.jsonc", b"{}"), ("anim/写代码.webm", b"x")],
    );
    let dest = root.join("out");
    extract_all(&zip_path, &dest).unwrap();
    assert!(dest.join("pet.jsonc").is_file());
    assert!(dest.join("anim/写代码.webm").is_file());
    assert_eq!(find_pack_root(&dest).unwrap(), dest);
    validate_pack(&dest).unwrap();
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn normalizes_backslash_zip_entries() {
    let entry = safe_zip_entry("anim\\写代码.webm").unwrap();
    assert_eq!(entry, PathBuf::from("anim").join("写代码.webm"));
    assert!(safe_zip_entry("../evil").is_none());
    assert!(safe_zip_entry("/abs").is_none());

    let root = scratch("backslash");
    let zip_path = root.join("pack.zip");
    write_zip(&zip_path, &[("pet.jsonc", b"{}"), ("anim\\a.webm", b"x")]);
    let dest = root.join("out");
    extract_all(&zip_path, &dest).unwrap();
    assert!(dest.join("anim").join("a.webm").is_file());
    validate_pack(&dest).unwrap();
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn finds_pack_root_in_single_subdirectory() {
    let root = scratch("subdir");
    fs::create_dir_all(root.join("lulu/anim")).unwrap();
    fs::write(root.join("lulu/pet.jsonc"), "{}").unwrap();
    fs::write(root.join("lulu/anim/a.webm"), "x").unwrap();
    let found = find_pack_root(&root).unwrap();
    assert_eq!(found, root.join("lulu"));
    validate_pack(&found).unwrap();
    assert!(find_pack_root(&root.join("lulu/anim")).is_err());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn extracts_named_files_from_nested_zip() {
    let root = scratch("named");
    let zip_path = root.join("node.zip");
    write_zip(
        &zip_path,
        &[
            ("node-v22.13.0-win-x64/node.exe", b"exe"),
            ("node-v22.13.0-win-x64/LICENSE", b"license"),
        ],
    );
    let dest = root.join("out");
    extract_named(
        &zip_path,
        &[
            ("node.exe", dest.join("node.exe"), true),
            ("LICENSE", dest.join("LICENSE.txt"), false),
            ("missing.txt", dest.join("missing.txt"), false),
        ],
    )
    .unwrap();
    assert_eq!(fs::read(dest.join("node.exe")).unwrap(), b"exe");
    assert_eq!(fs::read(dest.join("LICENSE.txt")).unwrap(), b"license");
    assert!(!dest.join("missing.txt").exists());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn runtime_sources_match_platform() {
    let sources = runtime_sources();
    for url in [
        sources.node.url,
        sources.bun.url,
        sources.ffmpeg.url,
        sources.ffprobe.url,
    ] {
        assert!(url.starts_with("https://"), "{url}");
    }
    for asset in [&sources.bun, &sources.ffmpeg, &sources.ffprobe] {
        let digest = sources::tool_digest(asset.url).unwrap();
        assert_eq!(digest.len(), 64);
        assert!(digest.chars().all(|c| c.is_ascii_hexdigit()));
    }
    assert!(sources::tool_digest("https://example.org/new.zip").is_err());
    assert_eq!(sources.node.entry, runtime_exe("node"));
    assert_eq!(sources.bun.entry, runtime_exe("bun"));
    assert_eq!(sources.ffmpeg.entry, runtime_exe("ffmpeg"));
    assert_eq!(sources.ffprobe.entry, runtime_exe("ffprobe"));
}

#[test]
fn extracts_node_from_tar_gz() {
    let root = scratch("tar");
    let archive_path = root.join("node.tar.gz");
    let file = File::create(&archive_path).unwrap();
    let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::default());
    let mut builder = tar::Builder::new(encoder);
    for (name, bytes) in [
        ("node-v22.13.0-linux-x64/bin/node", &b"node-binary"[..]),
        ("node-v22.13.0-linux-x64/LICENSE", &b"license"[..]),
    ] {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o755);
        header.set_cksum();
        builder.append_data(&mut header, name, bytes).unwrap();
    }
    let encoder = builder.into_inner().unwrap();
    encoder.finish().unwrap();

    let dest = root.join("out").join("node");
    extract_tar_gz_named(&archive_path, "node", &dest).unwrap();
    assert_eq!(fs::read(dest).unwrap(), b"node-binary");
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn extracts_single_binary_from_gzip() {
    let root = scratch("gz");
    let archive_path = root.join("ffmpeg.gz");
    let mut encoder = flate2::write::GzEncoder::new(
        File::create(&archive_path).unwrap(),
        flate2::Compression::default(),
    );
    encoder.write_all(b"ffmpeg-binary").unwrap();
    encoder.finish().unwrap();

    let dest = root.join("out").join("ffmpeg");
    gunzip_to(&archive_path, &dest).unwrap();
    assert_eq!(fs::read(dest).unwrap(), b"ffmpeg-binary");
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn extracts_freellmapi_vendor() {
    let root = scratch("freellmapi");
    let archive_path = root.join("fla.tgz");
    let encoder = flate2::write::GzEncoder::new(
        File::create(&archive_path).unwrap(),
        flate2::Compression::default(),
    );
    let mut builder = tar::Builder::new(encoder);
    for (name, bytes) in [
        ("package/vendor/server-dist/index.js", &b"server"[..]),
        ("package/vendor/node_modules/a/index.js", &b"dep"[..]),
        ("package/vendor/LICENSE", &b"mit"[..]),
        ("package/vendor/client-dist/index.html", &b"ui"[..]),
        ("package/LICENSE", &b"wrapper"[..]),
        ("package/lib/index.js", &b"ignored"[..]),
    ] {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        builder.append_data(&mut header, name, bytes).unwrap();
    }
    let encoder = builder.into_inner().unwrap();
    encoder.finish().unwrap();

    let dest = root.join("out");
    fs::create_dir_all(&dest).unwrap();
    extract_freellmapi_tarball(&archive_path, &dest).unwrap();
    assert!(dest.join("package/vendor/server-dist/index.js").is_file());
    assert!(dest
        .join("package/vendor/node_modules/a/index.js")
        .is_file());
    assert!(dest.join("package/vendor/LICENSE").is_file());
    assert!(dest.join("package/LICENSE").is_file());
    assert!(dest.join("package/vendor/client-dist/index.html").is_file());
    assert!(!dest.join("package/lib").exists());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn sha256_hex_is_stable() {
    let root = scratch("sha");
    let file = root.join("a.bin");
    fs::write(&file, b"abc").unwrap();
    assert_eq!(
        sha256_file(&file).unwrap(),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn resolves_relative_asset_urls_against_manifest() {
    assert_eq!(
        resolve_asset_url(
            "https://github.com/o/r/releases/download/pets-v1.0.0/manifest.json",
            "lulu-1.0.0.zip"
        ),
        "https://github.com/o/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip"
    );
    let absolute = "https://example.com/a.zip";
    assert_eq!(
        resolve_asset_url("https://github.com/o/r/manifest.json", absolute),
        absolute
    );
}

#[test]
fn falls_back_to_manifest_directory_for_broken_urls() {
    assert_eq!(
        fallback_asset_url(
            "https://github.com/o/r/releases/download/pets-v1.0.0/manifest.json",
            "https://github.com/missing/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip"
        )
        .as_deref(),
        Some("https://github.com/o/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip")
    );
    assert_eq!(
        fallback_asset_url(
            "https://github.com/o/r/releases/download/pets-v1.0.0/manifest.json",
            "https://github.com/o/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip"
        ),
        None
    );
    assert_eq!(
        fallback_asset_url("C:\\assets\\manifest.json", "https://example.com/a.zip"),
        None
    );
}

#[test]
fn finds_offline_pack_layout() {
    let root = scratch("offline-layout");
    fs::create_dir_all(root.join("pets/lulu/anim")).unwrap();
    fs::write(root.join("pets/lulu/pet.jsonc"), "{}").unwrap();
    fs::write(root.join("pets/lulu/anim/a.webm"), "x").unwrap();
    fs::create_dir_all(root.join("runtime/node")).unwrap();
    fs::write(root.join("runtime/node/node.exe"), "n").unwrap();
    fs::create_dir_all(root.join("freellmapi/vendor-1.2.12/server-dist")).unwrap();
    fs::write(
        root.join("freellmapi/vendor-1.2.12/server-dist/index.js"),
        "ok",
    )
    .unwrap();
    fs::write(root.join("freellmapi/vendor-1.2.12/package.json"), "{}").unwrap();

    assert_eq!(offline_root(&root), root);
    assert_eq!(
        find_offline_pet(&root).unwrap(),
        root.join("pets").join("lulu")
    );
    assert_eq!(
        find_offline_vendor(&root).unwrap(),
        root.join("freellmapi").join("vendor-1.2.12")
    );

    let wrapped = scratch("offline-wrap");
    copy_dir(&root, &wrapped.join("bundle")).unwrap();
    assert_eq!(offline_root(&wrapped), wrapped.join("bundle"));
    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&wrapped);
}

#[test]
fn ignores_no_invalid_entries_and_supports_cancellation() {
    let temp = tempfile::tempdir().unwrap();
    let zip = temp.path().join("test.zip");
    let output = temp.path().join("out");
    write_zip(&zip, &[("a", b"one"), ("A", b"two")]);
    assert!(extract_all(&zip, &output).is_err());
    assert!(unpack(&zip, &output, &AtomicBool::new(true))
        .unwrap_err()
        .contains("取消"));
}
