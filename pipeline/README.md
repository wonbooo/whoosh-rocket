# Deskling 透明视频管线

在应用根目录使用 Bun 运行。依赖 FFmpeg、FFprobe 和 libvpx-vp9，打包时由应用的运行时准备脚本复制管线源码。绿幕制作流程最初来自 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet)（MIT）。

## 导入宠物和添加动作

两个入口共用 `import`。只扫描所选目录的第一层，同名动作不能混用不同格式。若文件夹内是 MP4，透明成片在下一级 WEBM 文件夹，选择 WEBM 文件夹即可使用已验收素材。

| 选择         | CLI              | 处理                                                                                                    |
| ------------ | ---------------- | ------------------------------------------------------------------------------------------------------- |
| 自动（默认） | `--mode auto`    | 透明 VP9 WebM 逐帧校验后原样复制。合格的 720p 绿幕 MP4 抠像编码一次。其余 MP4 和透明 MOV 适配高清画布。 |
| 统一高清     | `--mode hd`      | 包括 WebM 在内的所有输入统一为 1280×720，VP9 Alpha，CRF 18。                                            |
| 统一轻量     | `--mode compact` | 包括 WebM 在内的所有输入统一为 640×360，VP9 Alpha，CRF 30。                                             |

```powershell
bun pipeline/cli.ts import --input "D:\素材\WEBM" --out "D:\播放\anim" --mode auto --strict
bun pipeline/cli.ts import --input "D:\素材\绿幕" --out "D:\播放\compact" --mode compact
bun pipeline/cli.ts check --strict "D:\播放\anim\待机呼吸休闲.webm"
```

- 自动直通会解码检查，保留文件字节、分辨率、帧率、元数据和透明通道。不会因为校验失败自动改用有损转码。macOS 播放端仍按原流程另建 HEVC Alpha 副本。
- 输入和输出使用不同文件夹。整批验证完成后才将暂存结果移到输出目录。默认保护已有同名文件，CLI 明确传入 `--force` 可覆盖。
- `check` 和 `import` 的 `--strict` 要求解码后首尾帧像素一致。普通模式可用于入睡、醒来等非循环动作。转码前已闭环的透明视频在适配尺寸后还会复查闭环。
- `FFMPEG_PATH` 和 `FFPROBE_PATH` 可指定二进制路径。也可以使用本地 `.tools/ffmpeg*/bin` 或 PATH。

## 素材与验收

纯绿幕建议用 #00FF00、16∶9、1280×720、24 fps。镜头保持固定，待机头顶约在画高 20%，脚底约在 85%。道具和特效都应在安全区内。循环动作要使用相同的首尾姿势。

`matte.ts` 按红蓝通道与绿色缺口估算覆盖率，反解前景色，抑制绿边。轮廓使用局部透明度和邻域色彩修复，4:2:0 色度按覆盖率加权，向外填充边缘色。淡入淡出的道具会按连通区域估算覆盖率，亮点和柔光单独保留透明度。单一绿底无法唯一还原所有半透明颜色。绿色道具、渐变背景或严重压缩的视频优先使用已有透明素材。

`check.ts` 解码全部帧，拒绝损坏文件、帧数异常、透明背景或实体丢失、明显绿幕残留。前景范围以 Alpha ≥ 28 计算，成片四周至少各留 10%。`normalize.ts` 对整段使用同一缩放和偏移，合并所有帧的前景边界后再适配。原片中已经出画的内容无法恢复。检查动作、道具和烟雾等视觉细节时还应在深色与浅色底上对照原素材。

## 分步制作

工作区为 `pipeline/work/<pack>/`，可用 `DESKLING_PIPELINE_WORK` 重定向。默认包为 `lulu`。换过抠像算法后第一次运行分步命令应加 `--force`，以更新之前的缓存。

| 命令        | 输入和输出                                                           |
| ----------- | -------------------------------------------------------------------- |
| `chroma`    | `source/*.mp4` 逐帧抠像到 `step02/*.webm`                            |
| `pr`        | `pr/*.mov` 的透明母版转为 WebM，同名结果优先使用                     |
| `normalize` | `step02` 到高清 `step03`，记录测量值到 `params.json`                 |
| `encode`    | `step03` 到轻量 `step04`，校验后默认复制至 `public/pets/<pack>/anim` |
| `all`       | 按顺序执行上述分步命令，制作轻量播放包                               |
| `check`     | 传入文件路径时检查指定文件，否则检查 `step04`                        |

```powershell
bun pipeline/cli.ts all --pack lulu --force --no-install
bun pipeline/cli.ts check --pack lulu --strict
```

`--no-install` 让 `encode` 或 `all` 只在工作区生成文件。需要保留已有 WebM 时使用 `import --mode auto`。
