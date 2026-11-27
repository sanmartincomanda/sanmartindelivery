# Coupon pricing in order details and SICAR

Release: 2026-11-26. Scope: product coupon/customer discounts, not delivery.

- Firebase order items keep their pre-coupon product prices and subtotal.
  `descuentoCupon` is applied once to that subtotal. The UI and order text show
  the net unit price and line amount using the same cent allocation helper.
- SICAR quotations now include the discount in product detail prices. Delivery
  SKUs and complimentary items are excluded. Allocation happens before merging
  a purchased SKU with a reward using the same SKU.
- New quotations have footer marker `[CSM-P1]` and the existing `sicarQuote`
  metadata gains boolean `lineDiscountsIncluded`. Quote readback does not
  subtract the discount again. No database schema or rules migration is needed.
- Weight edits recalculate percentage/fixed discounts. Repricing only changes
  pricing fields, under a transaction and a quantity/amount concurrency check;
  it does not overwrite the operator's quantities or customer.
- Legacy quotations without the marker keep their original behavior. No
  delivered/historical orders are repaired automatically by this release.
- No coupons are activated or edited. No payment integration is enabled.

Verification: `npm run test:order-coupons` exercises percentage/fixed/100%
discounts, delivery exclusion, rewards, duplicate SKUs, mixed boxes, rounding,
weighing, quote insert/readback, legacy compatibility and rendered order details.
Run the standard web release gates as documented in AGENTS.md as well.

The local bridge must be restarted when idle after installing the module.
`GET /api/sicar/health` exposes
`quoteSync.couponPricingVersion = 2026-11-26-product-lines-v1` as a deployment
check. Restarting only the bridge lets its existing supervisor recover it.
Do not create real orders for deployment verification.
