/** 两个导入入口共用。只有明确选择统一尺寸才会重新编码已有的透明 WebM。 */
export type ImportMode = 'auto' | 'hd' | 'compact';

interface Props {
  mode: ImportMode;
  onChange: (mode: ImportMode) => void;
  disabled: boolean;
}

export function VideoImportMode({ mode, onChange, disabled }: Props) {
  return (
    <label className="flex flex-wrap items-center gap-2 text-[12px]">
      <span className="font-medium">视频处理</span>
      <select
        className="cute-input max-w-full text-[12px]"
        value={mode}
        onChange={(event) => onChange(event.currentTarget.value as ImportMode)}
        disabled={disabled}
      >
        <option value="auto">自动 · 透明 WebM 原画直通，其他转高清</option>
        <option value="hd">统一高清 · 1280 × 720</option>
        <option value="compact">统一轻量 · 640 × 360</option>
      </select>
      <span className="text-[11px] opacity-70">
        {mode === 'auto'
          ? '逐帧校验，合格 WebM 保留原文件。'
          : '统一尺寸会重新编码所有视频，包含透明 WebM。'}
      </span>
    </label>
  );
}
