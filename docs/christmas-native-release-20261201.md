# Christmas native release - 2026-12-01

Source: `244d72b`, following the Christmas storefront/menu release on main.
This release does not change payment, order, authentication or privacy behavior.
The Menu Navideno collection preserves prices and existing real promotions.

## Versions and delivery

- Android: `com.sanmartinsr.app`, version `1.2.18`, versionCode `21`.
- iOS: `com.sanmartinsr.app`, version `1.0.3`, build `11`.
- Android build: https://github.com/sanmartincomanda/sanmartindelivery/actions/runs/46717986082
- iOS build: https://github.com/sanmartincomanda/sanmartindelivery/actions/runs/46718006932
- Google Play: production update submitted, 100% rollout within the existing
  country configuration. Managed publishing remains disabled. Submission
  confirmation: `1 cambio enviado a revision`; final console state
  `Cambios en revision` after quick checks completed.
- App Store: signed build uploaded, processed successfully, selected and
  submitted. Final state: `Pendiente de revision`, version `1.0.3 (11)`.
  Automatic release remains selected; current ratings and reviewer account
  are preserved. Reviewer notes explain the seasonal collection and prohibit
  confirming a real order during review.

The existing published versions remain available while the stores review the
updates. Uploading or submitting is not approval or public availability.

## Verification

- Web production build and web-release, retail-home/catalog-order,
  store-editorial, manual-route and store-collections tests passed locally.
- Native access, Google/Apple authentication, iOS configuration/branding,
  delivery branding, box-sales/UI/announcement, retail interactions/profile,
  and category tests passed. Tests do not place real orders or payments.
- Order-coupons (16 tests), product promotions and promotion-share passed:
  discounts apply to eligible products, not delivery, and are not doubled.
- Corrected an outdated source assertion in testBoxAnnouncement: seasonal
  collections now precede boxes; boxes still precede ordinary promotions.
  Kept the checks for ordering, stock, popup caps and preservation of boxes.
- Android CI passed all release gates and verified AAB/APK signatures.
- iOS CI passed release gates, archive/export signature and bundled native
  authentication checks; App Store processing completed successfully.
- Google validation: zero blocking errors, no lost supported devices. One
  existing R8/deobfuscation warning remains; optimization was not changed.
- Confirmed the APK includes both optimized Christmas WebP images and menu SVG.
- No physical iPhone/Android test was performed during this submission.

## Local Android artifacts

Parent workspace: `releases/navidad-20261201/android-1.2.18/`.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| apk/release/app-release.apk | 16317165 | b7d99713f0f00be79a941548bb61869646b0dc4245fc3d4d5e145ac2e8a7d064 |
| bundle/release/app-release.aab | 15848794 | 8583c8569b1bc0cfa377c7581e20bfbf97f10b826b277f8585c40828670d82ac |

Signing credentials are not included in this document or the repository.

## Local iOS artifact

Parent workspace: `releases/navidad-20261201/ios-1.0.3-11/App.ipa`.
Size: 16,174,095 bytes.
SHA-256: `dff6a886d2096d25f5be25bdebedd6faadd311e099235cdd36979a0994f2231d`.
