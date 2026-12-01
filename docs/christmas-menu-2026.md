# Christmas menu and seasonal storefront

## Administration

AdminTV > Marketing > Promociones (Promos de tienda) > Menu Navideno.
Campaign type: `collection` (Seleccion sin descuento). Add/remove catalog
products, edit the title, order, dates or active switch, then save. Prices remain
the current branch prices. Existing real promotions may still apply to products;
membership in a collection never creates a discount or changes a coupon.

The empty `menu_navideno_2026` campaign is created for Granada and Nindiri, from
2026-12-01 00:00 to 2027-01-01 00:00 America/Managua. The public home shows an
honest empty-menu state until the administrator selects products. Nothing is
automatically added, activated or repriced in the catalog.

## Data and compatibility

Existing RTDB `storeProductPromotions/{id}` gains optional fields:
- `type`: `discount` (legacy/default) or `collection`.
- `theme`: empty string or `christmas`.

Collections save `discountPct: 0` and zero per-product assignments. Legacy apps
ignore these campaigns because they do not have positive discounts. Updated apps
show collections as home rails and synthetic `selection-{id}` categories.
No new backend endpoints, database rules, polling or listeners were added.
The existing campaign listener supplies the new data. Dates, branch scoping,
inactive/deleted flags govern menu and seasonal decorations together.

`npm run store:seed:christmas-menu` previews creation;
`npm run store:seed:christmas-menu -- --apply` uses a transaction to create only
when absent. It will not overwrite administrative edits.

## Visual changes

Blue Christmas hero, serving-suggestion illustration, HTML headline and CTA;
SVG pine/red ribbon and restrained hanging ornaments on home section titles.
Product photos, product cards, checkout, account and orders remain unchanged.
WebP assets are 46,920 bytes (768 px) and 146,164 bytes (1536 px); no external
image request or animation library. Reduced motion disables ornamental motion.

## Verification (2026-12-01)

- Production web build passed (existing >500 kB bundle warnings remain).
- Passed: store-collections, store-product-promotions, web-release, retail-home,
  retail-catalog-order, store-editorial, manual-route, retail-interactions,
  retail-profile, store-categories, promotion-share, box-sales, order-coupons,
  store-access. All are automated; no real orders or payments.
- New tests cover zero discounts even with stale discount fields, ordinary
  promotions alongside collections, empty saves, invalid discount rejection,
  branch restrictions, exact start/end boundaries, inactive/deleted selections,
  missing/inactive products, selected product order and menu-first home rails.
- Real browser: local storefront at effective CSS widths 360, 390, 430, 1280.
  Checked hero and headings, no horizontal overflow, empty menu, back/category
  navigation, normal-price product added to cart, cart preserved after selecting
  menu, subtotal unchanged, then removed the test cart item. No order submitted.
- Corrected inherited heading color/font conflict discovered visually. Fixed
  React 18 fetchpriority attribute warning.
- Admin component mounted in JSDOM: select/remove products, submit zero-discount
  collection, open menu shortcut, return to normal discount controls. No live
  administrative product changes were used for QA.
- Android/iOS web bundles and google-auth, apple-auth, ios-config tests passed.
  These are not signed APK/AAB/IPA packages or store submissions.

Remaining: real-device iOS/Android testing and store submissions are separate
from a successful web deployment. No test customer order is needed to add the
menu. Admin save logic is tested with an in-memory database, not by altering
production product selections for QA.

## Published verification

Created the empty campaign using the authenticated existing admin service, then
verified the stored zero discount, empty membership and branch scope. Production
storefront in Granada and Nindiri shows the menu first and the Christmas hero.
Opened live AdminTV > Marketing > Promociones > Menu Navideno: active, visible,
zero products, selection-without-discount type, editable dates/theme. Did not
save trial selections or change prices. Release 97b8984 was verified on both
custom domains after the Netlify production deployment; GitHub main is updated.
