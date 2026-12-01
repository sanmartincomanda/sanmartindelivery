import assert from 'node:assert/strict';
import { get, ref, runTransaction } from 'firebase/database';
import { ensureAuthenticatedFirebaseSession, getAuthenticatedFirebaseDatabase } from './firebaseScriptAuth.mjs';
import { CHRISTMAS_MENU_2026 } from '../src/services/storeSeasonalCampaigns.js';

// Add only the requested empty selection. Never overwrite the administrator's edits.
try {
  await ensureAuthenticatedFirebaseSession();
  const db = getAuthenticatedFirebaseDatabase();
  const campaignRef = ref(db, `storeProductPromotions/${CHRISTMAS_MENU_2026.id}`);
  const existing = (await get(campaignRef)).val();
  if (existing) {
    console.log('EXISTS: existing Christmas menu preserved; no writes.');
  } else if (!process.argv.includes('--apply')) {
    console.log('DRY RUN: ready to create empty menu, normal prices, Granada/Nindiri, December 2026.');
  } else {
    const result = await runTransaction(campaignRef, current => current ? undefined : CHRISTMAS_MENU_2026,
      { applyLocally: false });
    if (result.committed) {
      const saved = (await get(campaignRef)).val();
      assert.equal(saved.type, 'collection');
      assert.equal(saved.discountPct, 0);
      assert.equal(saved.theme, 'christmas');
      assert.equal(saved.productCodes?.length || 0, 0);
      assert.deepEqual(saved.branchIds, CHRISTMAS_MENU_2026.branchIds);
      console.log('CREATED: empty Christmas menu verified. No catalog, price or order changes.');
    } else {
      console.log('PRESERVED: another administrator created the campaign first.');
    }
  }
  process.exit(0);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
