//! 同卷暂存，先验证所有选择的组件，全部就绪后才替换。
//! 操作系统拒绝替换某个文件时按反向顺序恢复旧版本。
use super::*;
use tempfile::TempDir;

pub(super) fn copy_dir(src: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|error| format!("创建目录失败：{error}"))?;
    for entry in fs::read_dir(src).map_err(|error| format!("读取目录失败：{error}"))? {
        let entry = entry.map_err(|error| format!("读取目录失败：{error}"))?;
        let from = entry.path();
        let to = dest.join(entry.file_name());
        if from.is_symlink() {
            return Err("组件目录不能包含符号链接".into());
        }
        if from.is_dir() {
            copy_dir(&from, &to)?;
        } else {
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
            }
            fs::copy(&from, &to).map_err(|error| format!("复制文件失败：{error}"))?;
        }
    }
    Ok(())
}

struct Staged {
    temp: TempDir,
    target: PathBuf,
    existed: bool,
}
impl Staged {
    fn prepare(src: &Path, target: PathBuf) -> Result<Self, String> {
        let parent = target.parent().ok_or("组件安装位置无效")?;
        fs::create_dir_all(parent).map_err(|e| format!("创建安装目录失败：{e}"))?;
        if target.is_symlink() {
            return Err("不替换指向其他位置的组件".into());
        }
        let temp = tempfile::Builder::new()
            .prefix(".whoosh-")
            .tempdir_in(parent)
            .map_err(|e| format!("无法暂存组件：{e}"))?;
        let incoming = temp.path().join("incoming");
        if src.is_dir() {
            copy_dir(src, &incoming)?;
        } else {
            fs::copy(src, &incoming).map_err(|e| format!("暂存组件失败：{e}"))?;
        }
        let existed = target.exists();
        Ok(Self {
            temp,
            target,
            existed,
        })
    }
    fn swap(&self) -> std::io::Result<()> {
        if self.existed {
            fs::rename(&self.target, self.temp.path().join("previous"))?;
        }
        fs::rename(self.temp.path().join("incoming"), &self.target)
    }
    fn restore(self) -> Result<(), String> {
        let previous = self.temp.path().join("previous");
        let incoming = self.temp.path().join("incoming");
        if !incoming.exists()
            && self.target.exists()
            && fs::rename(&self.target, &incoming).is_err()
        {
            return Err(format!(
                "无法移回新组件，旧文件在 {}",
                self.temp.keep().display()
            ));
        }
        if previous.exists() && fs::rename(&previous, &self.target).is_err() {
            return Err(format!(
                "无法恢复旧组件，请检查 {}",
                self.temp.keep().display()
            ));
        }
        Ok(())
    }
}

fn swap_all(mut staged: Vec<Staged>) -> Result<(), String> {
    for (index, item) in staged.iter().enumerate() {
        if let Err(error) = item.swap() {
            let mut errors = vec![format!("安装失败，请关闭正在使用组件的程序后重试。{error}")];
            for installed in staged.drain(..=index).rev() {
                if let Err(reason) = installed.restore() {
                    errors.push(reason);
                }
            }
            return Err(errors.join("。"));
        }
    }
    Ok(())
}

pub(super) fn install(files: Vec<(PathBuf, PathBuf)>, cancel: &AtomicBool) -> Result<(), String> {
    let mut staged = Vec::new();
    for (from, to) in files {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        staged.push(Staged::prepare(&from, to)?);
    }
    if cancel.load(Ordering::SeqCst) {
        return Err("已取消".into());
    }
    swap_all(staged)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restores_both_components_on_late_failure() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("download");
        fs::write(&file, "new").unwrap();
        let one = dir.path().join("one");
        let two = dir.path().join("two");
        fs::write(&one, "before one").unwrap();
        fs::write(&two, "before two").unwrap();
        let a = Staged::prepare(&file, one.clone()).unwrap();
        let b = Staged::prepare(&file, two.clone()).unwrap();
        fs::remove_file(b.temp.path().join("incoming")).unwrap();
        assert!(swap_all(vec![a, b]).is_err());
        assert_eq!(fs::read_to_string(one).unwrap(), "before one");
        assert_eq!(fs::read_to_string(two).unwrap(), "before two");
    }
    #[test]
    fn only_installs_when_all_sources_are_ready() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("download");
        fs::write(&file, "new").unwrap();
        let one = dir.path().join("one");
        let two = dir.path().join("two");
        let pending = vec![
            (file.clone(), one.clone()),
            (dir.path().join("missing"), two.clone()),
        ];
        assert!(install(pending, &AtomicBool::new(false)).is_err());
        assert!(!one.exists() && !two.exists());
        assert!(install(vec![(file.clone(), one.clone())], &AtomicBool::new(true)).is_err());
        assert!(!one.exists());
        install(vec![(file, one.clone())], &AtomicBool::new(false)).unwrap();
        assert_eq!(fs::read_to_string(one).unwrap(), "new");
    }
}
