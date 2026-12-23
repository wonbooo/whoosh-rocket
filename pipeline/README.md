# Deskling 素材管线

从 AI 生成的绿幕视频，到能直接播放的 640×360 透明 WebM。脚本用 Bun + TypeScript，只依赖 `ffmpeg` / `ffprobe`。

移植自 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的素材链（MIT），去掉了水印填充和 GIF 预览。管线只产出 WebM；macOS 首启再由应用把 WebM 转成 HEVC-with-Alpha `.mov`（见 [`../macos/`](../macos/)），因为 WKWebView 不支持 WebM alpha。

## 依赖

- Bun 1.4.2
- `ffmpeg` 与 `ffprobe`，需要带 `libvpx-vp9`（标准完整版都有）。查找顺序：
  1. `FFMPEG_PATH` / `FFPROBE_PATH` 环境变量；
  2. `apps/deskling/.tools/ffmpeg*/bin/`；
  3. 仓库根 `.tools/ffmpeg*/bin/`；
  4. `PATH`。

Windows 可以 `winget install Gyan.FFmpeg`，或下载 [gyan.dev essentials build](https://www.gyan.dev/ffmpeg/builds/) 解压到 `apps/deskling/.tools/`（该目录已在 `.gitignore` 里）。

## 目录

```
apps/deskling/
  pipeline/                 本管线
    work/<pack>/            工作区（不入库）
      source/               绿幕源视频 *.mp4
      pr/                   可选：手工抠像的透明 *.mov
      step02/               抠像后的透明 WebM
      step03/               归一化母版 2176×1224 + params.json
      step04/               640×360 播放变体
  public/pets/<pack>/anim/  encode 默认安装到这里
```

## 命令

在 `apps/deskling` 下执行：

```powershell
bun pipeline/cli.ts <命令> [--pack lulu] [--force] [--no-install]
```

| 命令        | 作用                                                  |
| ----------- | ----------------------------------------------------- |
| `chroma`    | `source/*.mp4` → `step02/*.webm`，HSV 绿幕抠像        |
| `pr`        | `pr/*.mov` → `step02/*.webm`，手工抠像覆盖同名结果    |
| `normalize` | `step02` → `step03`，统一站立高度、水平居中、脚底对齐 |
| `encode`    | `step03` → `step04`，转 640×360 并默认安装进宠物包    |
| `check`     | 检查 alpha 通道；默认检查 `step04`，也可传文件        |
| `all`       | 有源视频就抠像，有 mov 就导入，然后归一化 + 转码      |

选项：

- `--pack <id>`：宠物包 id，默认 `default`，对应 `public/pets/<id>/`。
- `--force`：忽略已有产物全部重做；默认按「输出存在且比源新」跳过。
- `--no-install`：`encode` 只写 `step04/`，不复制到 `public/pets/<pack>/anim/`。

`bun run pipeline -- <命令>` 也可以（package.json 里的 `pipeline` 脚本）。

## 制作流程

### 1. 生成绿幕源视频

每段动作一个 10 秒 mp4：

- 16:9，推荐 1280×720，纯绿幕背景 `#00FF00`；
- 角色位置与大小固定，头顶约 20%、脚底约 85%；
- 动作全程不出画，首尾帧回到标准正面站立；
- 命名与动画名一致，建议 ASCII：`idle-1.mp4`、`play-2.mp4`。

睡觉是三段接力：入睡 `sleep-start`、循环 `sleep-loop`、醒来 `sleep-end`。循环段首尾帧必须完全相同；入睡和循环段结尾不要回站立，只有醒来段回站立。

dsh-pet 的提示词配方可以直接参考：
`https://github.com/PC2005-cloud/dsh-pet/blob/main/prompts/桌面宠物%2010%20秒动作提示词.md`。

### 2. 抠像

把 mp4 放进 `pipeline/work/<pack>/source/`，跑：

```powershell
bun pipeline/cli.ts chroma --pack lulu
```

抠像只认绿色色相：饱和度/明度达标且色相在 70°–170° 的像素变透明，边界留 6° 渐变；蓝、白、红等颜色不会被误抠。参数在 `pipeline/config.ts` 的 `CHROMA`。

### 3. 手工抠像（可选）

含第三方物品、透明边缘复杂的动作，自动抠像可能残边。可以在 PR 里手工抠好，导出带 alpha 的 `.mov`（如 ProRes 4444 with Alpha）放进 `pipeline/work/<pack>/pr/`，跑：

```powershell
bun pipeline/cli.ts pr --pack lulu
```

同名结果会覆盖 `step02` 里的自动抠像版本，后续步骤不变。

### 4. 归一化

```powershell
bun pipeline/cli.ts normalize --pack lulu
```

- 站立高度统一为 900px；
- 水平中心按非透明像素 x 的中位数（防止手里的道具把包围盒中心拉偏）；
- 脚底对齐到距画布底 100px 的位置；
- 画布 2176×1224（16:9 且宽高为偶数，避免 yuv420p 编码裁掉一行），不裁剪动作，底部空透明区域直接丢掉。
- 每段视频的测量结果写入 `step03/params.json`，方便复查。

画布与目标高度在 `pipeline/config.ts`。

### 5. 转码

```powershell
bun pipeline/cli.ts encode --pack lulu
```

输出 640×360、VP9-alpha、CRF 40 的播放变体到 `step04/`，默认复制进 `public/pets/<pack>/anim/`。每段转完会自动抽帧检查 alpha，丢了会报错。

不想覆盖宠物包目录时加 `--no-install`。

### 6. 登记到宠物配置

文件名就是动画名（不带扩展名）。在 `public/pets/<pack>/pet.jsonc` 的 `animations` 里登记：

```jsonc
"animations": {
  "idle": ["idle-1", "idle-2"],
  "clicks": ["click-1"],
  "drag": ["drag-1"],
  "turn": ["turn-1"],
  "moves": {
    "default": { "minDist": 60, "maxDist": 240 },
    "actions": [{ "name": "walk-1" }]
  },
  "categories": [
    { "id": "玩耍", "weight": 20, "actions": ["play-1", "play-2"] }
  ],
  "labels": { "click-1": "打个招呼", "play-1": "玩耍" },
  "sleep": {
    "start": "sleep-start",
    "loop": "sleep-loop",
    "end": "sleep-end"
  }
}
```

`animations.labels` 只影响右键「动作」子菜单的显示名，不影响播放；没写的动作继续显示动画名。顶层加 `"menu": { "actions": false }` 可以隐藏这个预览子菜单（睡觉入口会移到顶层，仍然可用）。

自播的权重在 `animationWeights`：`idle` / `turn` / `move` 是百分比，剩余概率给 `categories`。只写进 `idle` 池的动作不会出现在右键「动作」子菜单；想手动点播就放进 `clicks` 或 `categories`。

## 检查与排错

```powershell
bun pipeline/cli.ts check public/pets/lulu/anim/待机呼吸休闲.webm
```

- **alpha LOST**：解码端必须用 `libvpx-vp9`（脚本已处理）；若手工转码，注意 `-pix_fmt yuva420p`。
- **ffmpeg 起不来**：设置 `FFMPEG_PATH` / `FFPROBE_PATH`，或确认 `.tools` 下的目录名以 `ffmpeg` 开头。
- **内容可能超出画布**：归一化时的警告；动作幅度太大，考虑调低 `TARGET_HEIGHT` 或重生成动作。
- **绿边**：调 `CHROMA` 的饱和度/羽化，或走手工抠像路线。
- **画面出现横向错位/条纹**：旧版 ffmpeg 在「大画布 + 半透明 alpha」的 overlay/scale filter 图上多线程会错行；管线已固定 `-filter_threads 1` / `-filter_complex_threads 1`。自己写 ffmpeg 命令时也加上这两个参数。

## 与 dsh-pet 素材链的差异

| dsh-pet                          | Deskling                                                           |
| -------------------------------- | ------------------------------------------------------------------ |
| `watermark_step01.py` 去固定水印 | 不做；源视频有固定水印请先去水印再放入 `source/`                   |
| `chroma_step02.py`（numpy）      | `pipeline/chroma.ts`（TS 逐像素，同一套 HSV 规则）                 |
| `pr_import_step02.py`            | `pipeline/pr.ts`                                                   |
| `normalize_step03.py`            | `pipeline/normalize.ts`（尺寸/帧率用 ffprobe 探测）                |
| `encode_thumbs.py`               | `pipeline/encode.ts`                                               |
| GIF 预览                         | 不做；HEVC/mov 由 macOS 首启转换（`../macos/`），管线仍只产出 WebM |

工作区默认顺序处理；素材多时可以开多个终端按包并行，或后续加 worker。断点续跑默认开启，重做单段时删掉对应 `step02/03/04` 文件即可（或 `--force`）。

> 注意：`apps/deskling/.gitignore` 忽略了 `public/pets/lulu/` 和 `public/pets/*/anim/*.webm`；Lulu 的示例素材来自 dsh-pet，CC BY-NC-SA，不随仓库提交，由首次启动从 GitHub Releases 下载。素材管线在本地重新生成的产物同样不会进入 Git。

## 从任意文件夹导入

设置页的「导入新宠物」会调用：

```powershell
bun pipeline/cli.ts import --pack import-<id> --input <视频文件夹> --out <应用数据宠物目录>/anim --force
```

- `mp4` 走自动绿幕抠像，`mov` 走手工 alpha 导入，`webm` 直接进入归一化。
- 输出只有 640×360 的播放变体；中间文件在 `pipeline/work/import-<id>`（导入完成后会由应用清理）。
- 文件名去掉扩展名后就是动画名；导入向导会按文件名猜角色，生成 `pet.jsonc`。
- 需要 Bun 与 ffmpeg；ffmpeg 查找规则同上面的环境变量说明。
