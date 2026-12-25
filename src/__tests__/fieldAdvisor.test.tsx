import { invoke } from '@tauri-apps/api/core';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { FieldAdvisor } from '@/features/analysis/FieldAdvisor';
import type { FieldCatalog } from '@/features/analysis/catalog';
import type { Dataset } from '@/features/analysis/types';
import { useKingdeeStore } from '@/store/useKingdeeStore';

const catalog: FieldCatalog = {
  formId: 'SAL_SaleOrder',
  formName: '销售订单',
  fields: [
    {
      key: 'FMaterialId',
      name: '物料',
      entity: '工厂代码',
      kind: 'lookup',
      lookupFormId: 'BD_MATERIAL',
      options: [],
    },
    {
      key: 'FQty',
      name: '数量',
      entity: '明细',
      kind: 'number',
      lookupFormId: null,
      options: [],
    },
    {
      key: 'FDate',
      name: '订单日期',
      entity: '表头',
      kind: 'date',
      lookupFormId: null,
      options: [],
    },
  ],
};
const dataset: Dataset = {
  id: 'ds-secret',
  name: '内部看板',
  formId: catalog.formId,
  chartType: 'bar',
  aggregation: 'sum',
  dimension: { field: 'FDate', display: 'value' },
  series: null,
  seriesCases: [],
  measure: { field: '', display: 'value' },
  columns: [],
  filters: [{ field: 'FBillNo', operator: 'eq', value: '私人订单号' }],
  limit: 20,
};
const destination = 'https://mock.example · 模型 demo';
const response =
  '{"dimension":"FMaterialId","measure":"FQty","aggregation":"sum"}';
const answer = vi.fn();
const apply = vi.fn();
const close = vi.fn();
const panel = (source = catalog) => (
  <FieldAdvisor
    dataset={{ ...dataset, formId: source.formId }}
    mode="chart"
    catalog={source}
    onApply={apply}
    onClose={close}
  />
);
let enabled: string;

beforeEach(() => {
  vi.clearAllMocks();
  enabled = '';
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  useKingdeeStore.setState({
    acctName: crypto.randomUUID(),
    username: '内部账号',
    orgId: 4,
    sessionId: 'private-session',
    serverUrl: 'https://erp.example/',
  });
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case 'db_list':
        return [
          [
            'enabled',
            String((args as { namespace: string }).namespace).startsWith(
              'analysis-fields-ai@',
            )
              ? enabled
              : destination,
          ],
        ];
      case 'db_put':
      case 'freelm_cancel':
        return;
      case 'freelm_destination':
        return destination;
      case 'freelm_complete':
        return answer(args);
      default:
        throw Error(cmd);
    }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useKingdeeStore.getState().clearSession();
  localStorage.clear();
});
const permission = () =>
  screen.findByRole('checkbox', { name: /允许为当前账号/ });
const recommend = () => screen.getByRole('button', { name: '推荐字段' });

it('供应商授权不覆盖字段推荐，必须手动启用、推荐和采用，默认没有目标输入框', async () => {
  answer.mockResolvedValueOnce(response);
  render(panel());
  const checkbox = await permission();
  expect(checkbox).not.toBeChecked();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(recommend()).toBeDisabled();
  fireEvent.click(checkbox);
  await waitFor(() => expect(recommend()).toBeEnabled());
  expect(invoke).toHaveBeenCalledWith(
    'db_put',
    expect.objectContaining({
      namespace: expect.stringMatching(/^analysis-fields-ai@/),
      value: destination,
    }),
  );
  expect(answer).not.toHaveBeenCalled();
  fireEvent.click(recommend());
  const accept = await screen.findByRole('button', { name: '采用推荐' });
  expect(answer).toHaveBeenCalledTimes(1);
  const payload = answer.mock.calls[0][0];
  expect(payload.purpose).toBe('analysis-fields');
  expect(payload.user + payload.system).not.toMatch(
    /内部账号|内部看板|private-session|私人订单号|erp.example|工厂代码/,
  );
  expect(apply).not.toHaveBeenCalled();
  expect(screen.getByText('数量合计')).toBeVisible();
  fireEvent.click(accept);
  expect(apply).toHaveBeenCalledWith(
    expect.objectContaining({
      dimension: { field: 'FMaterialId', display: 'name' },
      measure: { field: 'FQty', display: 'value' },
      filters: dataset.filters,
    }),
  );
});

it('模型给出的错误字段不写入，重试成功后停用许可也不会回填', async () => {
  enabled = destination;
  answer
    .mockResolvedValueOnce('{"dimension":"unknown","aggregation":"count"}')
    .mockResolvedValueOnce(response);
  render(panel());
  const checkbox = await permission();
  await waitFor(() => expect(recommend()).toBeEnabled());
  fireEvent.click(recommend());
  expect(await screen.findByRole('alert')).toHaveTextContent('没有得到');
  expect(screen.queryByText('采用推荐')).toBeNull();
  fireEvent.click(screen.getByText('重新推荐'));
  await screen.findByText('采用推荐');
  fireEvent.click(checkbox);
  await waitFor(() => expect(screen.queryByText('采用推荐')).toBeNull());
  expect(apply).not.toHaveBeenCalled();
});

it.each(['表单变更', '关闭窗口', '停用推荐', '切换账号'])(
  '%s 会取消进行中的推荐并忽略迟到响应',
  async (action) => {
    enabled = destination;
    let resolve!: (value: string) => void;
    answer.mockImplementationOnce(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
    );
    const view = render(panel());
    const checkbox = await permission();
    await waitFor(() => expect(recommend()).toBeEnabled());
    fireEvent.click(recommend());
    await screen.findByText('取消请求');
    if (action === '表单变更')
      view.rerender(panel({ ...catalog, formId: 'NEW_Form' }));
    if (action === '关闭窗口') view.unmount();
    if (action === '停用推荐') fireEvent.click(checkbox);
    if (action === '切换账号')
      act(() => {
        useKingdeeStore.setState({ acctName: '另一账套' });
      });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('freelm_cancel', {
        rid: answer.mock.calls[0][0].rid,
      }),
    );
    await act(async () => resolve(response));
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByText('采用推荐')).toBeNull();
    expect(answer).toHaveBeenCalledTimes(1);
  },
);
