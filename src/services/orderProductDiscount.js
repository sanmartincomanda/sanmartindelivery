const money = (value) => Number(Number(value || 0).toFixed(2));
const positive = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
const DELIVERY_CODES = new Set(['00171', '00172', '00247', '00248', '00249']);

export const isDiscountableProduct = (item = {}) =>
  !DELIVERY_CODES.has(String(item.codigo ?? item.code ?? '').trim()) &&
  !['delivery', 'reward'].includes(String(item.sourceType || '').trim().toLowerCase()) && !item.isReward && !item.isDelivery;

export function calculateOrderProductDiscount(order = {}, subtotal = 0) {
  const base = money(positive(subtotal));
  const benefit = order.discountBenefit || {};
  const coupon = order.cupon || {};
  const source = String(benefit.source || '').trim().toLowerCase();
  const couponType = String(coupon.type || '').trim().toLowerCase();
  if (base <= 0 || ['promotion', 'none'].includes(source)) return 0;
  if (source === 'customer') {
    return String(benefit.type || '').trim().toLowerCase() === 'percent'
      ? money(base * Math.min(positive(benefit.percent), 100) / 100)
      : money(Math.min(positive(benefit.amount), base));
  }
  if (couponType === 'percent') return money(base * Math.min(positive(coupon.value), 100) / 100);
  // The face value, not a previously capped discount, survives changes in weight.
  if (couponType === 'amount') return money(Math.min(positive(coupon.value), base));
  return money(Math.min(positive(order.descuentoCupon), base));
}

export function allocateProductDiscount(totals = [], discount = 0) {
  const cents = totals.map((value) => Math.round(positive(value) * 100));
  const base = cents.reduce((sum, value) => sum + value, 0);
  const target = Math.min(base, Math.round(positive(discount) * 100));
  if (!base || !target) return cents.map(() => 0);
  const shares = cents.map((value) => Math.floor(target * value / base));
  let remainder = target - shares.reduce((sum, value) => sum + value, 0);
  // Largest remainder allocation keeps the invoice exact to the cent.
  const ranked = cents.map((value, index) => ({ index, remainder: (target * value) % base }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of ranked) {
    if (remainder <= 0) break;
    if (shares[index] < cents[index]) { shares[index] += 1; remainder -= 1; }
  }
  return shares.map((value) => value / 100);
}

export function getDiscountedProductLines(items = [], discount = 0) {
  const totals = items.map((item) => isDiscountableProduct(item)
    ? money(item.subtotal ?? positive(item.cantidad ?? item.quantity) * positive(item.precioUnitario ?? item.price)) : 0);
  const shares = allocateProductDiscount(totals, discount);
  return items.map((item, index) => {
    const quantity = positive(item.cantidadReal ?? item.cantidad ?? item.quantity);
    const net = money(positive(item.subtotal ?? totals[index]) - shares[index]);
    return { ...item, descuentoProducto: shares[index], subtotalConDescuento: net,
      precioUnitarioConDescuento: quantity > 0 ? Number((net / quantity).toFixed(6)) : 0 };
  });
}
