import { webcrypto } from 'node:crypto';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { vi, expect, it, beforeEach, afterEach } from 'vitest';
import Orders from '@/pages/Orders';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import {
  currentWorkspace,
  loadWorkspace,
} from '@/features/procurement/workspace';
import { scenarios } from '@/features/procurement/model';
import { saveSheets } from '@/features/office/files';
import { due } from './procurementFixtures';

vi.mock('@/features/office/files', async (original) => ({
  ...(await original<typeof import('@/features/office/files')>()),
  saveSheets: vi.fn(async () => true),
}));

beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('离线下单不可访问网络');
    }),
  );
  vi.clearAllMocks();
  localStorage.clear();
  useKingdeeStore.setState((s) => ({
    sessionId: null,
    orgId: null,
    generation: s.generation + 1,
  }));
  await loadWorkspace(true);
});
afterEach(async () => {
  cleanup();
  await currentWorkspace();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
async function open(path = '/orders') {
  const page = render(
    <MemoryRouter initialEntries={[path]}>
      <Suspense fallback={<p>加载中</p>}>
        <Orders />
      </Suspense>
    </MemoryRouter>,
  );
  await act(() => vi.dynamicImportSettled());
  return page;
}
const control = async (name: string) =>
  screen.findByRole('button', { name }, { timeout: 4000 });
async function click(target: string | HTMLElement) {
  const element = typeof target === 'string' ? await control(target) : target;
  await waitFor(() => expect(element).toBeEnabled());
  await act(async () => {
    fireEvent.click(element);
  });
  // 等待编辑、核对等按需加载的页面，再开始下一次控件查找的计时。
  await act(() => vi.dynamicImportSettled());
}

it(
  '默认下单入口可从剪贴板编辑、撤销和恢复版本，刷新后仅保留本机草稿',
  { timeout: 20000 },
  async () => {
    const page = await open();
    await click('粘贴表格');
    expect(
      screen.getByRole('heading', { name: '下单中心' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('option').length).toBe(
      Object.keys(scenarios).length,
    );
    fireEvent.change(screen.getByLabelText('粘贴表格内容'), {
      target: {
        value:
          '物料编码\t数量\t单位编码\t交货日期\t供应商编码\t仓库\n0005\t12\tEX\t' +
          due +
          '\tS01\tW01',
      },
    });
    await click('识别并添加');
    const field = '第 1 行数量';
    fireEvent.doubleClick(await control(field));
    const editor = screen.getByLabelText(field);
    fireEvent.change(editor, { target: { value: '14' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(await control(field)).toHaveTextContent('14');
    await click('撤销');
    expect(await control(field)).toHaveTextContent('12');
    await click('重做');
    await click('保存版本');
    await waitFor(async () =>
      expect(
        (await currentWorkspace()).drafts[0].versions.at(-1)?.rows[0],
      ).toMatchObject({ material: '0005', qty: '14' }),
    );
    page.unmount();
    await loadWorkspace(true);
    await open();
    await click('继续编辑');
    expect(await control(field)).toHaveTextContent('14');
    await click('查看离线预检');
    expect(await control('在线核验')).toBeDisabled();
    await click('查看分单与预算');
    await click(
      within(screen.getByRole('navigation', { name: '下单步骤' })).getByRole(
        'button',
        { name: /核对创建/ },
      ),
    );
    expect(
      await screen.findByRole('button', { name: /创建 1 张采购订单/ }),
    ).toBeDisabled();
  },
);
it('线下申请仅允许导出复核稿，模板和说明匹配当前场景', async () => {
  await open();
  await control('手工录入');
  fireEvent.change(screen.getByLabelText(/业务场景/), {
    target: { value: 'transfer' },
  });
  await click('下载模板与示例');
  expect(vi.mocked(saveSheets).mock.calls[0][1].map((s) => s.name)).toEqual([
    '库存调拨申请',
    '填写示例',
    '填写说明',
  ]);
  await click('新增明细');
  await control('查看离线预检');
  await click(
    within(screen.getByRole('navigation', { name: '下单步骤' })).getByRole(
      'button',
      { name: /核对创建/ },
    ),
  );
  await click('导出线下申请');
  expect(vi.mocked(saveSheets).mock.calls[1][1]).toHaveLength(6);
  expect(screen.queryByRole('button', { name: /创建 \d+ 张/ })).toBeNull();
});
it('保留原快捷导入路由，返回下单中心后可选择新场景', async () => {
  await open('/orders?kind=packaging');
  expect(
    await screen.findByText(/仅导入首张表/, {}, { timeout: 4000 }),
  ).toBeInTheDocument();
  await click(screen.getByRole('link', { name: '下单中心' }));
  expect(await control('手工录入')).toBeInTheDocument();
});
