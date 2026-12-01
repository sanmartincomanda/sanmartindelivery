const clampDiscountPct = (value) =>
  Number(Math.min(100, Math.max(0, Number(value || 0) || 0)).toFixed(2));

export const isStoreProductCollection = (promotion = {}) => promotion.type === 'collection';

export const isStorePromotionInWindow = (promotion = {}, now = Date.now()) => {
  if (promotion.active === false || promotion.deleted === true) return false;
  const startsAt = promotion.startsAt ? Date.parse(promotion.startsAt) : 0;
  const endsAt = promotion.endsAt ? Date.parse(promotion.endsAt) : 0;
  if (Number.isNaN(startsAt) || Number.isNaN(endsAt)) return false;
  return (!startsAt || now >= startsAt) && (!endsAt || now < endsAt);
};

export const isStorePromotionForBranch = (promotion = {}, branchId = '') => {
  const branches = normalizeStoreProductPromotionCodes(promotion.branchIds).map((id) => id.toLowerCase());
  return branches.length === 0 || branches.includes(String(branchId || '').trim().toLowerCase());
};

export const normalizePromotionSealImage = (value = '') => {
  const path = String(value || '').trim();
  // Campaign artwork stays on our hosting; do not introduce third-party tracking.
  return /^\/tienda\/promotions\/[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(path) ? path : '';
};

export const normalizeStoreProductPromotionCodes = (value) => {
  const source = Array.isArray(value)
    ? value
    : String(value || '')
        .split(/[\n,;]+/);

  return Array.from(
    new Set(
      source
        .map((entry) => String(entry || '').trim())
        .filter(Boolean)
    )
  );
};

export const normalizeStoreProductDiscountAssignments = (
  value,
  productCodes = [],
  fallbackDiscountPct = 0
) => {
  const rawAssignments = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.entries(value).map(([code, assignment]) =>
          assignment && typeof assignment === 'object'
            ? { ...assignment, code: assignment.code || assignment.productCode || code }
            : { code, discountPct: assignment }
        )
      : [];
  const assignmentByCode = new Map();

  rawAssignments.forEach((assignment) => {
    const code = String(assignment?.code ?? assignment?.productCode ?? '').trim();
    if (!code) {
      return;
    }

    assignmentByCode.set(code, {
      code,
      discountPct: clampDiscountPct(
        assignment?.discountPct ?? assignment?.percentage ?? assignment?.value ?? 0
      ),
    });
  });

  const orderedCodes = normalizeStoreProductPromotionCodes([
    ...normalizeStoreProductPromotionCodes(productCodes),
    ...assignmentByCode.keys(),
  ]);
  const fallback = clampDiscountPct(fallbackDiscountPct);

  return orderedCodes.map((code) =>
    assignmentByCode.get(code) || {
      code,
      discountPct: fallback,
    }
  );
};

export const getStoreProductPromotionDiscountPct = (promotion = {}, code = '') => {
  // Editorial collections never alter prices, even if an old editor left discount fields behind.
  if (isStoreProductCollection(promotion)) return 0;
  const cleanCode = String(code || '').trim();
  if (!cleanCode) {
    return 0;
  }

  const assignment = normalizeStoreProductDiscountAssignments(
    promotion.productDiscounts,
    promotion.productCodes,
    promotion.discountPct
  ).find((entry) => entry.code === cleanCode);

  return assignment?.discountPct || 0;
};

export const getStoreProductPromotionDiscountRange = (promotion = {}) => {
  if (isStoreProductCollection(promotion)) return { minimum: 0, maximum: 0, varies: false };
  const assignments = normalizeStoreProductDiscountAssignments(
    promotion.productDiscounts,
    promotion.productCodes,
    promotion.discountPct
  );
  const values = assignments
    .map((assignment) => clampDiscountPct(assignment.discountPct))
    .filter((discountPct) => discountPct > 0);

  if (values.length === 0) {
    return {
      minimum: 0,
      maximum: 0,
      varies: false,
    };
  }

  const minimum = Math.min(...values);
  const maximum = Math.max(...values);

  return {
    minimum,
    maximum,
    varies: minimum !== maximum,
  };
};
