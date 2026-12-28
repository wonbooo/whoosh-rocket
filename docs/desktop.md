# 桌面端安装、构建和自检

## 选择版本

打开 [GitHub Releases 最新版本](https://github.com/wonbooo/whoosh-rocket/releases/latest)，在 **Assets** 里按系统选一个安装包。同一版本的 `SHA256SUMS.txt` 列出了各附件的 SHA-256 校验值。下载后可用 Windows 的 `Get-FileHash`、macOS 的 `shasum -a 256` 或 Linux 的 `sha256sum` 加文件名计算，再与清单中同名文件所在行比对。

| 环境              | 交付形式                                                 | 关闭后恢复                         |
| ----------------- | -------------------------------------------------------- | ---------------------------------- |
| Windows x64       | 选择以 `_x64-setup.exe` 结尾的安装包                     | 任务栏、通知区或再次启动           |
| macOS 13.5 及以上 | Apple 芯片与 Intel 通用的 DMG 或 `.app.zip`              | 程序坞或菜单栏图标                 |
| Linux x86_64      | DEB、RPM、AppImage，依赖 GTK 3 和 WebKitGTK 4.1 桌面环境 | 窗口列表、再次启动或支持的系统托盘 |

点主窗口的关闭按钮会请求最小化。Windows、Linux 常用 Alt + F4，macOS 可用 ⌘ W。桌宠和已开启的工作提醒会继续运行。要结束所有进程，请点主窗口右上角电源按钮，或在托盘菜单里选 **彻底退出** 并确认。macOS 还可按 ⌘ Q。搜索功能用 Ctrl + K，Mac 用 ⌘ K。

手动替换前，先用 **系统设置 → 备份与恢复** 备份工作区，再彻底退出运行中的旧版。应用标识仍为 `com.whoosh.rocket`。新设备按应用提示处理本机授权、系统时间及凭据授权。更换平台或机器不会随安装包迁移账号、密码及本机授权。

**只读试用**。未登录金蝶也能使用虚构示例。真实业务核对前建议用受保护的连接和只读账号，并在 **系统设置** 或 **账套核对** 开启本次运行的只读保护。最小化和切换账号不解除，按账套勾选登录时自动开启后，退出重启并登录该账套会重新开启，其他账套不会自动解除保护。各业务页见[库存与采购分析操作说明](operations.md)。

## 自动更新

**如果 Mac 或 Linux 上还在使用 v0.0.12 或更早版本**，旧版没有更新入口。请从 [GitHub Releases](https://github.com/wonbooo/whoosh-rocket/releases/latest) 下载 v0.0.13 或更新版本的完整安装包，按下文对应系统的步骤手动升级一次。之后可以在应用内更新。Windows 继续使用原更新入口。

1. 进入工作台时自动检查新版。保持运行且没有新版时，每 6 小时复查一次。检查失败会在 30 分钟后重试，也可随时点顶部的向上箭头重查。
2. 看到新版提示后，先保存草稿，等下单等任务完成。点向上箭头，查看版本和本机安装提示，选择 **下载并更新**。选择 **稍后再说** 可继续工作。
3. 下载完成后应用会核对签名和版本。如果这时又有未完成的工作，先处理提示中的任务，回来点 **继续安装**。安装期间请保持电脑开机。重启后到 **本机诊断** 核对应用版本。

| 使用的安装包          | 更新时需要注意什么                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| macOS 通用 DMG 或 ZIP | 把应用拖到“应用程序”再打开。Intel 和 Apple 芯片共用通用更新包。请勿直接从只读 DMG 里运行。           |
| Linux DEB 或 RPM      | 保持原安装格式。系统可能要求管理员授权。授权失败时可重新授权，或下载同格式的包用系统软件管理器升级。 |
| Linux AppImage        | 原位替换当前 AppImage，所在目录须可写。更新后原文件名可能还带旧版本号，以“本机诊断”中的版本为准。    |
| Windows x64           | 安装程序会负责退出和重启。                                                                           |

如果显示 **已安装，待重启**，请保存工作后点 **立即重启**。也可以点击电源按钮彻底退出并重新打开。若显示 **需手动更新**，请下载本机适用的完整安装包。请保留验签保护，下载或签名校验持续失败时先核对网络和正式版本。

`latest.json`、`.sig` 和 `.app.tar.gz` 供 [Tauri 更新器](https://v2.tauri.app/plugin/updater/) 使用。日常手动安装只需选上表中的安装文件。更新签名用于核对软件来源和版本，macOS 的 Apple 开发者签名与公证另行处理。

## Windows

将完整 ZIP 解压到新目录，保留 resources、runtime、voice 与 whoosh-rocket.exe 的相对位置。确认 WebView2 可用，双击 whoosh-rocket.exe。试用 ZIP 无须安装，也没有正式发行签名。不要在压缩包预览中直接运行单个 EXE。

开发使用 Node 24（含 npm）、Bun 1.4.1、Rust stable MSVC、Visual Studio C++ 构建工具和系统 tar。运行以下命令可在工作目录生成未打包的本机可执行文件。

```powershell
bun install --frozen-lockfile
bun run tauri build --no-bundle
```

## macOS

### 安装正式版本

优先选择以 `_macos-universal.dmg` 结尾的文件，打开后把“咻咻小火箭”拖入“应用程序”。也可以解压同版本的 `_macos-universal.app.zip`，将其中的应用移至“应用程序”。两种文件都兼容 Apple 芯片和 Intel。当前采用临时签名，未经 Apple 公证，系统可能提示无法验证开发者。请核对来源、校验值及所在组织的安装要求。

### 从 GitHub Actions 下载开发构建

1. 在仓库的 **Actions → macOS universal** 中选中与目标提交对应的成功运行。推送分支或打开拉取请求会触发构建。自动构建使用 Intel 运行机。遇到运行机排队，可点 **Run workflow**，选中目标分支并把构建机改为 **Apple Silicon**。两种运行机都构建并检查两种架构。[工作流源码](../.github/workflows/macos.yml)列出了工具版本与校验步骤。
2. 从页面底部 **Artifacts** 下载以 `whoosh-rocket-macos-universal-` 开头的产物。需要登录 GitHub 并有仓库读取权限。开发构建保留 14 天。正式安装包请从 Releases 下载。
3. 解压外层归档，在包含 `SHA256SUMS.txt` 的目录运行 `shasum -a 256 -c SHA256SUMS.txt`。全部通过后使用 DMG 安装，或解压 `whoosh-rocket-universal.app.zip` 得到应用。

### 在 Mac 上生成通用安装包

准备 Xcode 和有效的 macOS SDK、Swift 编译器、Node 24（含 npm）、Bun 1.4.1 和通过 rustup 安装的 Rust stable（至少 1.95）。先在终端确认以下命令可用。第一次构建需联网下载编译目标、前后端依赖与可选组件的程序文件。可参考 [Tauri 开发环境](https://v2.tauri.app/start/prerequisites/)。

```bash
xcrun --sdk macosx --find swiftc
node --version
npm --version
bun --version
rustup show active-toolchain
```

在源码根目录的终端执行以下命令。

```bash
bash scripts/build-unix.sh
```

脚本安装锁定依赖，准备 aarch64-apple-darwin 和 x86_64-apple-darwin 两个 Rust 目标。构建时用 Swift 和 AVFoundation 编译两种架构的透明 HEVC 转换程序，再用 lipo 合并。最后运行 Tauri 的 universal-apple-darwin 构建，并检查主程序与转换程序的双架构切片、麦克风说明、签名、内置资源及磁盘映像。默认输出在以下目录。

- 应用程序位于 `src-tauri/target/universal-apple-darwin/release/bundle/macos/咻咻小火箭.app`。
- 磁盘映像位于 `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`。

安装时打开已核验的 DMG，把应用拖入“应用程序”。脚本默认使用本地临时签名。面向其他人分发时须单独准备适用的 Apple 签名与公证流程，参考 [Tauri macOS 签名](https://v2.tauri.app/distribute/sign/macos/) 和 [应用包](https://v2.tauri.app/distribute/macos-application-bundle/)。仅编译检查无法覆盖真实设备的钥匙串、麦克风、透明视频、程序坞恢复及签名提示。

## Linux

### 安装和运行

交付的三个包面向 x86_64。优先用发行版的包管理器安装本机依赖。下列命令按所用格式三选一，文件名按实际版本替换。

**Debian 或 Ubuntu**

```bash
sudo apt install ./whoosh-rocket_0.0.13_amd64.deb
whoosh-rocket
```

**支持所需依赖的 RPM 发行版**

```bash
sudo dnf install ./whoosh-rocket-0.0.13-1.x86_64.rpm
whoosh-rocket
```

RPM 包声明了 GTK 3、WebKitGTK 4.1 和 Ayatana AppIndicator 3 的动态库依赖。请让包管理器解析。可查阅 [Fedora Ayatana AppIndicator 包](https://packages.fedoraproject.org/pkgs/libayatana-appindicator/libayatana-appindicator-gtk3/)。

**AppImage**

```bash
chmod +x ./whoosh-rocket_0.0.13_amd64.AppImage
./whoosh-rocket_0.0.13_amd64.AppImage
```

如果运行环境无法挂载 FUSE，可使用包内的解压运行选项 `./whoosh-rocket_0.0.13_amd64.AppImage --appimage-extract-and-run`。安装包构建使用 Ubuntu 22.04 作为基线。较旧系统、图形驱动和桌面服务仍可能影响兼容性，见 [Tauri AppImage 打包说明](https://v2.tauri.app/distribute/appimage/)。

- **桌面环境**。同时有 X11 和 Wayland 时，默认优先可用的 X11 或 XWayland。纯 Wayland 下保留可点击窗口，桌宠的全局鼠标追踪、精确定位和窗口最小化能力取决于合成器。显式设置的 GDK_BACKEND 会被保留。
- **凭据和托盘**。建议使用有会话 D-Bus、已解锁 Secret Service 密钥环和中文字体的图形桌面。托盘不显示时，可从窗口列表或再次启动恢复。退出可使用工作台内的电源按钮。
- **图形与媒体**。没有 WebGL 2 时，仓库可切换二维货位，主题使用静态图。桌宠视频还需要兼容的 WebKitGTK 和 GStreamer 解码器。系统工具缺失时，先在“本机诊断”确认各组件是否可用。

### 本机构建

除 Node 24（含 npm）、Bun 1.4.1、Rust stable 1.95 及以上和系统 tar 外，还需开发库与打包工具。以 Ubuntu 22.04 为例，其他发行版请对照 [Tauri Linux 依赖](https://v2.tauri.app/start/prerequisites/)。

```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev pkg-config patchelf rpm libarchive-tools desktop-file-utils
bash scripts/build-unix.sh
```

默认输出在 `src-tauri/target/release/bundle/` 下的 deb、rpm 和 appimage 目录。只构建 DEB 可在装好依赖后执行 `bun run tauri:build`。如设置了 CARGO_TARGET_DIR，实际产物位于该目录下。

## 导出及可选组件

Windows、macOS 和 Linux 的模板下载、工作台导出与授权文件另存为都会打开系统保存对话框。写入完成后显示保存路径，取消或写入失败时会单独提示。浏览器版只提示已发起下载，请在下载列表中查看结果。若同名文件正被其他程序占用，可换个文件名重试。

桌宠默认可关闭，数据分析不依赖麦克风、模型或视频组件。若希望在 macOS 或 Linux 上使用本机语音输入，请自行准备支持中文的 [whisper.cpp](https://github.com/ggml-org/whisper.cpp) 模型、whisper-cli 和支持相应录音输入的 [FFmpeg](https://ffmpeg.org/ffmpeg-devices.html)。启动应用的进程需能读取下列环境变量。

| 变量                 | 用途                                         |
| -------------------- | -------------------------------------------- |
| WHOOSH_WHISPER_MODEL | 设置为本机多语言模型的绝对路径以启用离线识别 |
| WHOOSH_WHISPER_CLI   | 可选，设置为 whisper-cli 的绝对路径          |
| DESKLING_FFMPEG      | 可选，设置为支持录音的 ffmpeg 绝对路径       |

手动点语音输入才会录音。macOS 走 AVFoundation 的默认麦克风，Linux 使用 PulseAudio 或兼容服务。录音默认 8 秒，暂存本机，识别或取消后清理。设置了本地模型时，失败会显示原因，不会再把本次语音交给 Web Speech。未配置时按系统与 WebView 能力提供语音识别，可能依赖在线服务。也可以直接键入文字。Windows 保留系统语音识别回退。

桌宠离线资源可在已准备完整依赖的同平台、同架构机器上运行 `python3 scripts/pack-offline-runtime.py` 生成。请连同 .zip.sha256 保留。当前版本会检查新包的平台和架构标记。旧版无标记的包仍需自行核对兼容性。资源包含可执行文件，只使用可信来源。

## 验收清单

1. 先离线打开虚构示例，切换三维和二维，选择货位或图谱节点，展开大图，再按 Esc 返回。确认筛选保留。
2. 导出示例 Excel、PNG、PDF，分别验证取消保存、中文路径和已存在的同名文件。用示例文件再导入核对行数。
3. 关闭主窗口，检查应用仍在运行。使用窗口列表、程序坞或再次启动恢复。最后通过电源按钮明确退出。
4. 在已安装完依赖的构建目录运行 `bash scripts/check-unix-packages.sh` 校验生成的包。GitHub Actions 分别构建并检查 Linux 和 macOS 安装包，提供 Mac 通用包下载。分支推送不会创建 Release。
5. 实际部署前分别验收目标桌面、系统凭据库、导出路径、可选麦克风和视频转换。按需在有授权的测试环境核实表单字段。无需操作真实业务单据。
