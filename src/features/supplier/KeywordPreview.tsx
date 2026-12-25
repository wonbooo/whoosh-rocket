import { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { RangePager } from '@/components/shared/RangePager';
import { keywordPreview } from './aftersaleKeywords';
import type { AftersaleMonth } from './aftersaleQuality';

export function KeywordPreview({
  months,
  onStart,
}: {
  months: AftersaleMonth[];
  onStart: (force: boolean) => void;
}) {
  const [force, setForce] = useState(false);
  const [page, setPage] = useState(0);
  const texts = useMemo(() => keywordPreview(months, force), [months, force]);
  const current = Math.max(0, Math.min(page, Math.ceil(texts.length / 50) - 1));
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={force}
          onChange={(e) => {
            setForce(e.target.checked);
            setPage(0);
          }}
        />
        重新解析全部（含已完成项）
      </label>
      <div key={current} className="max-h-64 space-y-2 overflow-auto text-sm">
        {texts.length ? (
          texts.slice(current * 50, (current + 1) * 50).map((text, index) => (
            <p key={index} className="break-all">
              {index + 1}. {text}
            </p>
          ))
        ) : (
          <p>没有待发送的问题描述。</p>
        )}
      </div>
      <RangePager
        page={current}
        size={50}
        count={texts.length}
        label="待发送描述"
        onPage={setPage}
      />
      <Button disabled={!texts.length} onClick={() => onStart(force)}>
        {force ? '重新解析全部' : '仅解析未完成项'}（{texts.length} 条）
      </Button>
    </>
  );
}
