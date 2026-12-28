//! Exercise the locked updater without opening a window or contacting a release server.
use serde_json::{json, Value};
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri_plugin_updater::UpdaterExt;

fn fixture() -> tauri::App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.package_info_mut().version = "0.0.0".parse().unwrap();
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), config["plugins"]["updater"].clone());
    mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap()
}

#[test]
fn rejects_foreign_packages_and_skips_current_version() {
    let app = fixture();
    let updater = app.updater().unwrap();
    let mut manifest = json!({
        "version": "0.0.0",
        "platforms": { "unsupported": { "url": "https://example.invalid/file", "signature": "unused" } }
    });
    assert!(updater.restore_update(manifest.clone()).unwrap().is_none());
    manifest["version"] = json!("1.2.3");
    assert!(updater.restore_update(manifest).is_err());
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
#[test]
#[ignore = "requires the packaged Unix application and the local Tauri CLI"]
fn installs_signed_unix_package_in_a_temporary_workspace() {
    use std::{fs, os::unix::fs::PermissionsExt, path::PathBuf, process::Command};

    let app = fixture();
    let version = env!("CARGO_PKG_VERSION");
    let root = tempfile::tempdir().unwrap();
    let work = root.path();
    let data = work.join("workspace");
    fs::write(&data, "preserve").unwrap();
    let build = std::env::var_os("CARGO_TARGET_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("target"));
    let (asset, destination, bundle, target) = if cfg!(target_os = "macos") {
        (
            build.join("universal-apple-darwin/release/bundle/macos/咻咻小火箭.app.tar.gz"),
            work.join("咻咻小火箭.app/Contents/MacOS/whoosh-rocket"),
            "app",
            format!("darwin-{}", std::env::consts::ARCH),
        )
    } else {
        (
            build.join(format!(
                "release/bundle/appimage/whoosh-rocket_{version}_amd64.AppImage"
            )),
            work.join("whoosh-rocket.AppImage"),
            "appimage",
            "linux-x86_64-appimage".to_owned(),
        )
    };
    fs::create_dir_all(destination.parent().unwrap()).unwrap();
    fs::write(&destination, b"old").unwrap();
    fs::set_permissions(&destination, fs::Permissions::from_mode(0o755)).unwrap();

    // Sign a disposable copy. The release signing key is never sent to this job.
    let package = work.join("update.bin");
    fs::copy(&asset, &package).unwrap();
    let signer = || {
        let mut cli = Command::new("node");
        cli.arg("../node_modules/@tauri-apps/cli/tauri.js")
            .arg("signer")
            .env_remove("TAURI_SIGNING_PRIVATE_KEY")
            .env_remove("TAURI_SIGNING_PRIVATE_KEY_PATH")
            .env("TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "");
        cli
    };
    let key = work.join("test.key");
    assert!(signer()
        .args(["generate", "--ci", "-w"])
        .arg(&key)
        .output()
        .unwrap()
        .status
        .success());
    assert!(signer()
        .args(["sign", "--app-version", version, "-f"])
        .arg(&key)
        .arg(&package)
        .output()
        .unwrap()
        .status
        .success());
    let public = fs::read_to_string(work.join("test.key.pub")).unwrap();
    let signature = fs::read_to_string(work.join("update.bin.sig")).unwrap();
    let mut builder = app
        .updater_builder()
        .pubkey(public.trim())
        .executable_path(&destination);
    if cfg!(target_os = "linux") {
        // This test executable has no bundle marker. The packaged binary's
        // native marker is tested independently by check-unix-packages.sh.
        assert!(tauri::utils::platform::bundle_type().is_none());
        builder = builder.target(&target);
    }
    let updater = builder.build().unwrap();
    let manifest = json!({
        "version": version,
        "platforms": { (target): {
            "url": "https://example.invalid/update.bin",
            "signature": signature.trim()
        }}
    });
    let update = updater.restore_update(manifest.clone()).unwrap().unwrap();
    let bytes = fs::read(package).unwrap();
    let mut wrong_version = manifest;
    wrong_version["version"] = json!("100.0.0");
    let mismatched = updater.restore_update(wrong_version).unwrap().unwrap();
    assert!(mismatched.install(&bytes).is_err());
    assert!(update.install(b"corrupt").is_err());
    assert_eq!(fs::read(&destination).unwrap(), b"old");
    update.install(&bytes).unwrap();
    assert_eq!(fs::read_to_string(data).unwrap(), "preserve");
    assert!(destination.is_file());
    #[cfg(target_os = "linux")]
    assert!(
        fs::read(&destination).unwrap() == bytes,
        "AppImage bytes changed during installation"
    );
    #[cfg(target_os = "macos")]
    assert!(Command::new("codesign")
        .args(["--verify", "--strict"])
        .arg(work.join("咻咻小火箭.app"))
        .status()
        .unwrap()
        .success());
    let output = Command::new(destination)
        .arg("--print-update-info")
        .env("APPIMAGE_EXTRACT_AND_RUN", "1")
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    assert_eq!(
        String::from_utf8(output.stdout).unwrap().trim(),
        format!("{version} {bundle}")
    );
}
