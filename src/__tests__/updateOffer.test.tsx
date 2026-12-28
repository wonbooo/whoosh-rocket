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
        bundle="app"
        step="download"
        status=""
        error=""
        onOpenChange={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText('发现新版本 0.0.5')).toBeInTheDocument();
    expect(screen.getByText('修复到货合格率。')).toBeInTheDocument();
    expect(screen.getByText(/应用程序/)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '下载并更新' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
