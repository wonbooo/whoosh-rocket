use std::path::Path;
use tauri::utils::{config::BundleType, platform::bundle_type};

// The updater installs into the containing directory if the executable is
// outside a real Mac bundle. Never offer that operation for a loose binary.
fn is_macos_app(exe: &Path) -> bool {
    let Some(dir) = exe.parent() else {
        return false;
    };
    dir.ends_with("Contents/MacOS")
        && dir
            .ancestors()
            .nth(2)
            .and_then(Path::extension)
            .is_some_and(|ext| ext == "app")
}

fn supported_bundle(
    os: &str,
    arch: &str,
    bundle: Option<BundleType>,
    exe: &Path,
    image: Option<&Path>,
) -> Option<BundleType> {
    use BundleType::*;
    match (os, arch, bundle) {
        // Keep the existing x64 Windows channel for legacy unmarked builds.
        ("windows", "x86_64", None | Some(Nsis)) => Some(Nsis),
        ("macos", "x86_64" | "aarch64", Some(App)) if is_macos_app(exe) => Some(App),
        ("linux", "x86_64", Some(kind @ (Deb | Rpm))) => Some(kind),
        // A binary copied out of an AppImage must not replace itself with
        // a complete image. Use the same APPIMAGE path as Tauri.
        ("linux", "x86_64", Some(AppImage)) if image.is_some_and(Path::is_file) => Some(AppImage),
        _ => None,
    }
}

#[tauri::command]
pub fn desktop_update_bundle() -> Option<BundleType> {
    supported_bundle(
        std::env::consts::OS,
        std::env::consts::ARCH,
        bundle_type(),
        &std::env::current_exe().ok()?,
        std::env::var_os("APPIMAGE").as_deref().map(Path::new),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use BundleType::*;

    #[test]
    fn macos_requires_a_real_bundle_layout_on_a_supported_architecture() {
        let app = Path::new("/Applications/咻咻小火箭.app/Contents/MacOS/whoosh-rocket");
        for arch in ["x86_64", "aarch64"] {
            assert_eq!(
                supported_bundle("macos", arch, Some(App), app, None),
                Some(App)
            );
        }
        for path in [
            "target/debug/app",
            "foo/Contents/MacOS/bin",
            "foo.app/other/bin",
        ] {
            assert_eq!(
                supported_bundle("macos", "aarch64", Some(App), Path::new(path), None),
                None
            );
        }
    }

    #[test]
    fn linux_requires_the_original_format_and_image_path() {
        let exe = std::env::current_exe().unwrap();
        for kind in [Deb, Rpm] {
            assert_eq!(
                supported_bundle("linux", "x86_64", Some(kind.clone()), &exe, None),
                Some(kind)
            );
        }
        for kind in [None, Some(Pacman), Some(AppImage)] {
            assert_eq!(supported_bundle("linux", "x86_64", kind, &exe, None), None);
        }
        assert_eq!(
            supported_bundle("linux", "x86_64", Some(AppImage), &exe, Some(&exe)),
            Some(AppImage)
        );
        assert_eq!(
            supported_bundle("linux", "aarch64", Some(Deb), &exe, None),
            None
        );
        assert_eq!(
            supported_bundle("windows", "x86_64", Some(Nsis), &exe, None),
            Some(Nsis)
        );
    }
}
