const services = new Set([
  'Kingdee.BOS.WebApi.ServicesStub.AuthService.ValidateUser',
  'Kingdee.BOS.ServiceFacade.ServicesStub.Account.AccountService.GetDataCenterList',
  ...[
    'ExecuteBillQuery',
    'BillQuery',
    'QueryBusinessInfo',
    'QueryGroupInfo',
    'View',
    'Save',
    'BatchSave',
    'Draft',
    'Submit',
    'Audit',
    'WorkflowAudit',
    'UnAudit',
    'Delete',
    'Allocate',
    'ExcuteOperation',
    'Push',
    'SwitchOrg',
    'GetSysReportData',
  ].map((name) => 'Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.' + name),
]);

export function allowedDevOrigin(
  host: string | undefined,
  origin: string | undefined,
) {
  return (
    (host === 'localhost:5173' ||
      host === '127.0.0.1:5173' ||
      host === '[::1]:5173') &&
    origin === 'http://' + host
  );
}

/** Vite 只向本地开发者配置的唯一服务目录转发。请求不能更改协议、域名、端口或路径。 */
export function configuredDestination(base: string, target: string | null) {
  if (!base || !target) return null;
  try {
    const root = new URL(base);
    if (
      !['https:', 'http:'].includes(root.protocol) ||
      root.search ||
      root.hash ||
      root.username ||
      root.password
    )
      return null;
    const prefix = root.href.replace(/\/+$/, '') + '/';
    const suffix = '.common.kdsvc';
    if (!target.startsWith(prefix) || !target.endsWith(suffix)) return null;
    return services.has(target.slice(prefix.length, -suffix.length))
      ? target
      : null;
  } catch {
    return null;
  }
}
