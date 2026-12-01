import { isStoreProductCollection, isStorePromotionInWindow, isStorePromotionForBranch } from '../../services/storeProductPromotionCore.js';

export const collectionCategoryId = id => `selection-${id}`;

// Membership is independent of pricing: a product may also have a genuine discount campaign.
export function getRetailCollections(promotions = [], products = [], branchId, now = Date.now()) {
  const byCode = new Map(products.filter(product => product.active !== false).map(product => [product.code, product]));
  return promotions.filter(promotion => isStoreProductCollection(promotion) &&
    isStorePromotionInWindow(promotion, now) && isStorePromotionForBranch(promotion, branchId))
    .map(promotion => ({ ...promotion, categoryId: collectionCategoryId(promotion.id),
      products: (promotion.productCodes || []).map(code => byCode.get(code)).filter(Boolean) }))
    .sort((a, b) => Number(b.theme === 'christmas') - Number(a.theme === 'christmas') || a.sortOrder - b.sortOrder);
}

export const getCollectionSections = collections => collections.map(collection => ({
  id: `collection-${collection.id}`, title: collection.title, collection: true,
  theme: collection.theme, kicker: collection.theme === 'christmas' ? 'Para compartir' : 'Nuestra selección',
  products: collection.products, targetCategory: collection.categoryId, targetSubcategory: 'todas',
  actionLabel: 'Ver menú',
}));
