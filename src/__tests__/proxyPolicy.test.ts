import {
  allowedDevOrigin,
  configuredDestination,
} from '../../scripts/kingdee-proxy';
const base = 'https://company.example/k3cloud/';
const query =
  'Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.BillQuery.common.kdsvc';
it('allows only the locally configured Kingdee server and method', () => {
  expect(configuredDestination(base, base + query)).toBe(base + query);
  expect(configuredDestination('', base + query)).toBeNull();
  for (const target of [
    'https://other.example/' + query,
    base + 'unknown.common.kdsvc',
    base + 'nested/' + query,
    base + query + '?v=2',
  ])
    expect(configuredDestination(base, target)).toBeNull();
});
it('requires a matching loopback development origin', () => {
  expect(allowedDevOrigin('localhost:5173', 'http://localhost:5173')).toBe(
    true,
  );
  expect(allowedDevOrigin('localhost:5173', undefined)).toBe(false);
  expect(allowedDevOrigin('localhost:5173', 'https://company.example')).toBe(
    false,
  );
  expect(allowedDevOrigin('company.example', 'http://company.example')).toBe(
    false,
  );
});
