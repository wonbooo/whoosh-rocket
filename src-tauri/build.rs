fn main() {
    // 安装包资源需要 runtime/pipeline；直接 cargo 构建时先放一个占位文件。
    let pipeline = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("runtime")
        .join("pipeline");
    if !pipeline.exists() {
        let _ = std::fs::create_dir_all(&pipeline);
    }
    if !pipeline.join("cli.ts").exists() {
        let _ = std::fs::write(pipeline.join(".keep"), b"");
    }
    let hevc = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("runtime")
        .join("hevc-alpha");
    if !hevc.exists() {
        let _ = std::fs::write(&hevc, b"");
    }
    println!("cargo:rerun-if-changed=command_names.rs");
    let manifest = tauri_build::AppManifest::new().commands(include!("command_names.rs"));
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("generate window permission manifest")
}
