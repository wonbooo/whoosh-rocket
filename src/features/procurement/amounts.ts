import { num, type Row } from './model';
// Calculate unit prices to eight places and round line amounts half up to cents.
// Inputs are parsed as decimal strings so that e.g. 10.075 is not rounded down by binary floats.
const scale = 100000000n;
function fixed(value: string) {
  if (num(value) == null) return;
  const [whole, places = ''] = value.trim().split('.');
  if (!/^\d+$/.test(whole) || !/^[0-9]{0,8}0*$/.test(places)) return;
  const n = BigInt(whole) * scale + BigInt(places.slice(0, 8).padEnd(8, '0'));
  const normalized = String(Number(value));
  if (
    !normalized.includes('e') &&
    n !==
      BigInt(normalized.split('.')[0]) * scale +
        BigInt((normalized.split('.')[1] || '').slice(0, 8).padEnd(8, '0'))
  )
    return;
  return n;
}
const divide = (n: bigint, base: bigint) => (n + base / 2n) / base;
// 供应资料与下单中心使用相同的 8 位十进制数，按行在分位四舍五入。
// 负数按原金额反向冲销，避免 10.075 和 -10.075 分别舍入成不同绝对值。
export function lineAmount(quantity: number, unitPrice: number) {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice))
    return Number.NaN;
  if (Number.isInteger(quantity) && Number.isInteger(unitPrice))
    return quantity * unitPrice;
  const units = (n: number) => {
    const raw = String(Math.abs(n));
    const [whole, fraction = ''] = (
      raw.includes('e') ? Math.abs(n).toFixed(8) : raw
    ).split('.');
    if (whole.includes('e')) return;
    return BigInt(whole) * scale + BigInt(fraction.slice(0, 8).padEnd(8, '0'));
  };
  const q = units(quantity),
    p = units(unitPrice);
  if (q == null || p == null) return Number.NaN;
  const cents = divide(q * p, (scale * scale) / 100n);
  return ((quantity * unitPrice < 0 ? -1 : 1) * Number(cents)) / 100;
}
export function calcPrice(r: Row) {
  const grossBasis = r.basis === '含税';
  const price = num(r.price),
    tax = num(r.tax),
    qty = num(r.qty),
    freight = num(r.freight || '0');
  if (
    !qty ||
    !price ||
    (!grossBasis && r.basis !== '未税') ||
    (r.tax && (tax == null || tax > 100)) ||
    (!grossBasis && tax == null) ||
    freight == null ||
    !r.currency ||
    r.priceSource === '临时估价'
  )
    return;
  const cost = fixed(r.price),
    count = fixed(r.qty),
    rate = fixed(r.tax || '0'),
    fee = fixed(r.freight || '0');
  if (!cost || !count || rate == null || fee == null || fee % 1000000n !== 0n)
    return;
  const basis = 100n * scale,
    factor = basis + rate;
  const grossUnits = grossBasis ? cost : divide(cost * factor, basis);
  const netUnits = grossBasis ? divide(cost * basis, factor) : cost;
  const cents = divide(grossUnits * count, (scale * scale) / 100n);
  const gross = Number(grossUnits) / 1e8,
    net = tax == null ? undefined : Number(netUnits) / 1e8;
  if (
    !gross ||
    gross > 1e12 ||
    net === 0 ||
    cents <= 0n ||
    !Number.isSafeInteger(Number(cents + fee / 1000000n))
  )
    return;
  return { gross, net, tax, freight, amount: Number(cents) / 100 };
}

export function validQuantity(value: string) {
  return !!fixed(value);
}
