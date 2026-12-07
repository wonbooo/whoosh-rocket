import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UpdateOffer } from '@/components/shared/UpdateOffer';

describe('UpdateOffer', () => {
  it('asks before installing and starts the update after confirm', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <UpdateOffer
        version="0.0.5"
        notes="修复到货合格率。"
        open
        busy={false}
        status="正在下载…"
        error=""
        onOpenChange={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText('发现新版本 0.0.5')).toBeInTheDocument();
    expect(screen.getByText('修复到货合格率。')).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '确定' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
