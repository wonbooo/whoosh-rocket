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
    tauri_build::build()
}
