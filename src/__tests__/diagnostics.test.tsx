import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { privateNamespace, useKingdeeStore } from '@/store/useKingdeeStore';
import { createRecord } from '@/lib/persistedRecord';
import { migrateLegacy } from '@/features/diagnostics/migrate';
import {
  exportDiagnostics,
  noteIssue,
  noteQuery,
  noteSource,
  useDiagnostics,
} from '@/store/useDiagnostics';
import Diagnostics from '@/pages/Diagnostics';

beforeEach(() => {
  localStorage.clear();
  useKingdeeStore.setState({
    serverUrl: 'https://test.company.example',
    password: '!password!',
    username: 'user-01',
    acctName: 'account-A',
  });
  useKingdeeStore
    .getState()
    .setSession('session-private', 'real-name', 44, 'org-private');
});
it('limits errors in memory, resets on identity change and copies only a whitelisted preview', async () => {
  const user = userEvent.setup();
  for (let i = 0; i < 54; i++)
    noteIssue('连接', '请求', '请检查网络和连接配置');
  noteQuery();
  noteSource('检验', true);
  expect(useDiagnostics.getState().issues).toHaveLength(40);
  const preview = exportDiagnostics('1', true, true);
  expect(preview).not.toMatch(
    /user-01|real-name|session-private|password|test.company|account-A|org-private/,
  );
  render(<Diagnostics />);
  await user.click(screen.getByRole('button', { name: '预览脱敏诊断' }));
  const content = screen.getByRole('textbox', {
    name: '脱敏诊断内容',
  }) as HTMLTextAreaElement;
  expect(content.value).not.toMatch(
    /user-01|real-name|session-private|password|test.company|account-A|org-private/,
  );
  await user.click(screen.getByRole('button', { name: '复制诊断' }));
  await waitFor(() => expect(screen.getByText('已复制')).toBeInTheDocument());
  expect(await navigator.clipboard.readText()).toBe(content.value);
});
it('clears query history on disconnect', () => {
  noteQuery();
  noteSource('到货', false);
  noteIssue('连接', '请求', '请检查网络和连接配置');
  useKingdeeStore.getState().clearSession();
  expect(useDiagnostics.getState()).toMatchObject({
    issues: [],
    lastQuery: '',
    sources: {},
  });
});
it('refuses to claim damaged or initialized data, removes surplus columns and never copies to a second account', async () => {
  const base = 'supplier-aftersale',
    source = createRecord(base);
  const target = createRecord(privateNamespace(base));
  const migrate = () =>
    migrateLegacy(base, useKingdeeStore.getState().generation);
  await source.set('months', 'not valid');
  await expect(migrate()).rejects.toThrow();
  expect(source.get('migrated-account-v1')).toBeNull();
  const month = {
    month: '2026-01',
    events: [
      {
        supplier: '甲',
        description: '手机号 13312345678',
        quantity: 2,
        companyPay: null,
        factoryPay: null,
        category: '漏气',
        pending: false,
      },
    ],
    sheet: { headers: ['买家'], rows: [['private-name']] },
  };
  await source.set('months', JSON.stringify([month]));
  await expect(migrate()).resolves.toMatch(/1 个/);
  expect(target.get('months')).not.toMatch(/private-name|13312345678/);
  expect(source.get('months')).toContain('private-name');
  await expect(migrate()).rejects.toThrow(/初始化/);
  useKingdeeStore.getState().setSession('other', 'other', 55);
  await expect(migrate()).rejects.toThrow(/其他账号/);
  expect(createRecord(privateNamespace(base)).get('months')).toBeNull();
});
it('migrates valid legacy board settings once with a revision check', async () => {
  const generation = useKingdeeStore.getState().generation;
  const source = createRecord('analysis');
  await source.set('hiddenTemplates', '["old-template"]');
  await expect(migrateLegacy('analysis', generation)).resolves.toContain(
    '已迁移',
  );
  await expect(migrateLegacy('analysis', generation)).rejects.toThrow(/未覆盖/);
  expect(
    createRecord(privateNamespace('analysis')).get('workspace-v2'),
  ).toContain('old-template');
  useKingdeeStore.getState().clearSession();
  await expect(migrateLegacy('analysis', generation)).rejects.toThrow(/登录/);
});

it('无组织的登录不能认领旧记录', async () => {
  useKingdeeStore.getState().setSession('no-org', 'buyer');
  await expect(
    migrateLegacy('analysis', useKingdeeStore.getState().generation),
  ).rejects.toThrow('组织未确认');
  expect(createRecord('analysis').get('migrated-account-v1')).toBeNull();
});
