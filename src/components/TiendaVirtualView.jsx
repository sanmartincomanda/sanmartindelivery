import React, { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { getGoogleAuthErrorMessage } from '../services/googleSignIn.js';
import { getStoreLoginErrorMessage } from '../services/storeLoginAttempt.js';
import { cartCoverageNoticeKey, createCoverageNoticeGate } from '../services/storeCoverageNotice.js';
import { Capacitor } from '@capacitor/core';
import { canUseAppleSignIn, getAppleAuthErrorMessage } from '../services/appleSignIn.js';
import RetailProductCard from './storefront/RetailProductCard';
import RetailFoodStory from './storefront/RetailFoodStory';
import { ChristmasHero, ChristmasTitle } from './storefront/RetailChristmas';
import RetailChristmasBanner from './storefront/RetailChristmasBanner.jsx';
import { getChristmasBannerIndex } from './storefront/retailChristmasBanner.js';
import { getRetailCollections, getCollectionSections } from './storefront/retailCollections';
import RetailPromoSeal from './storefront/RetailPromoSeal';
import RetailSearchBox from './storefront/RetailSearchBox';
import RetailQuickActions from './storefront/RetailQuickActions';
import RetailProfile from './storefront/RetailProfile';
import { BOX_CATEGORY_ID, describeBoxContents, orderBoxProductsForDisplay, resolveBoxAvailability } from '../services/storeBoxSales';
import { BOX_ANNOUNCEMENT_ID, BOX_HOME_SECTION_ID, boxAnnouncementDay, getBoxAnnouncementProducts } from '../services/storeBoxAnnouncement.js';
import RetailBoxSalesAnnouncement from './storefront/RetailBoxSalesAnnouncement';
import StorePopupAdModal from './storefront/StorePopupAdModal';
import { getStorePopupTargetProduct, isStorePopupTargetAvailable } from '../services/storePopupTarget.js';
import { STORE_POPUP_AD_VIEW_COUNT_KEY, readStorePopupAdViewCounts, canShowStorePopupAd, claimStorePopupAd, syncStorePopupAdExposure } from '../services/storePopupExposure.js';
import useBoxSalesAnnouncement from './storefront/useBoxSalesAnnouncement';
import PromotionShareButton from './storefront/PromotionShareButton';
import { getRetailHomeSections, getRetailHomeSectionProducts, getRetailHomeSectionTitle, isRetailHomePromotion, isRetailHomeCarousel } from './storefront/retailHomePromotions';
import RetailProductRail from './storefront/RetailProductRail';
import { orderRetailCategoryProducts } from './storefront/retailCatalogOrder.js';
import { RetailHomeContext, RetailHomeButton, RetailBackActions } from './storefront/RetailHomeNavigation';
import { GOOGLE_PLAY_STORE_URL, APP_STORE_URL, getHeaderAppDownload, RETAIL_EDITORIAL_TARGETS, isRetailBurgerProduct, isRetailBurgerSearch, isRetailGoldSection } from './storefront/retailEditorial';
import RetailCheckout from './storefront/RetailCheckout';
import { useOnlineStatus, useRetailNavigation, useRetailFocusLayers } from './storefront/useRetailNavigation';
import { createPortal } from 'react-dom';
import { equalTo, get, onValue, orderByChild, query as databaseQuery, ref, update } from 'firebase/database';
import { database } from '../firebase';
import {
  QUICK_WEIGHTS,
  STORE_PAYMENT_OPTIONS,
} from '../data/tiendaVirtual';
import { STORE_SUBCATEGORY_CANONICALS } from '../data/storeSubcategoryRules';
import {
  compareCatalogProducts,
  fetchActiveStoreCatalogHttp,
  fetchStoreCatalogMetaHttp,
  getProductMinQuantity,
  getProductQuantityStep,
  isUnitMeasure,
  mergeCatalogProducts,
  resolveCatalogProductForBranch,
} from '../services/storeCatalog';
import {
  mergeStoreCategories,
  STORE_CATEGORIES_PATH,
} from '../services/storeCategories';
import {
  calculateCouponDiscount,
  isStoreCouponExpired,
  mergeStoreCoupons,
  normalizeStoreCoupon,
  normalizeCouponUsageLimit,
  normalizeCouponCode,
  STORE_COUPONS_PATH,
} from '../services/storeCoupons';
import {
  applyStoreProductPromotionsToCatalog,
  isStorePromotionForBranch,
  getStoreProductPromotionDiscountRange,
  mergeStoreProductPromotions,
  isStoreProductPromotionActive,
  STORE_PRODUCT_PROMOTIONS_PATH,
} from '../services/storeProductPromotions';
import {
  readStoreJsonCache,
  STORE_CATALOG_CACHE_KEY,
  STORE_CATALOG_CACHE_VERSION,
  STORE_CATEGORIES_CACHE_KEY,
  STORE_CATEGORIES_CACHE_VERSION,
  STORE_COUPONS_CACHE_KEY,
  STORE_COUPONS_CACHE_VERSION,
  STORE_POPUP_ADS_CACHE_KEY,
  STORE_POPUP_ADS_CACHE_VERSION,
  STORE_PRODUCT_PROMOTIONS_CACHE_KEY,
  STORE_PRODUCT_PROMOTIONS_CACHE_VERSION,
  unwrapStoreCache,
  writeStoreVersionedCache,
} from '../services/storeCache';
import {
  buildGoogleMapsAddressUrl,
  buildGoogleMapsEmbedUrl,
  buildGoogleMapsPlaceUrl,
  getBrowserLocation,
  getBrowserLocationErrorMessage,
  hasLocation,
  normalizeLocation,
  reverseGeocodeLocation,
  searchLocationCandidates,
} from '../services/geo';
import {
  hasGoogleMapsApiKey,
  importGoogleMapsLibrary,
} from '../services/googleMaps';
import {
  buildStoreOperationClosedMessage,
  buildStoreOperationScheduleRows,
  calculateStoreDeliveryQuote,
  DEFAULT_STORE_DELIVERY_SETTINGS,
  formatStoreDeliveryDistance,
  getStoreOperationStatus,
  STORE_FREE_DELIVERY_PROMOTION,
  subscribeStoreDeliverySettings,
} from '../services/storeDeliverySettings';
import {
  canCreatePoketPaylink,
  isPoketPaymentReady,
  isPoketPaymentConfirmed,
  isPoketPaymentOrder,
  openPoketPaylink,
  preparePoketPaylink,
  refreshPoketPaymentStatus,
} from '../services/poketPaylinks';
import {
  buildStoreBranchPath,
  DEFAULT_STORE_BRANCH_ID,
  getStoreBranchIdFromPathname,
  getStoreBranchById,
  getStoreBranchDeliverySettings,
  mergeStoreBranches,
  STORE_BRANCH_SELECTION_KEY,
  subscribeStoreBranches,
} from '../services/storeBranches';
import {
  buildStoreWelcomeCouponReservationState,
  claimStoreWelcomeCoupon,
  getStoreWelcomeCouponEffectiveStatus,
  isStoreWelcomeCouponCoupon,
  normalizeStoreWelcomeCoupon,
  STORE_WELCOME_COUPON_AMOUNT,
  STORE_WELCOME_COUPON_MINIMUM,
} from '../services/storeWelcomeCoupon';
import {
  isStorePopupAdVisible,
  mergeStorePopupAds,
  STORE_POPUP_ADS_PATH,
} from '../services/storePopupAds';
import PoketPaymentBadge, { PoketLogo } from './PoketPaymentBadge';
import {
  cleanStorePhone,
  completeExistingStoreUserProfile,
  loginStoreUserWithGoogle,
  loginStoreUserWithApple,
  loginStoreUser,
  registerStoreUser,
  requestStorePasswordReset,
  sanitizeStoreUser,
  updateStoreUserProfile,
} from '../services/storeUsers';
import {
  createStoreAddressDraft,
  getDefaultStoreAddress,
  normalizeStoreAddresses,
} from '../services/storeAddresses';
import {
  requestStoreAccountDeletion,
  STORE_ACCOUNT_DELETION_URL,
  STORE_PRIVACY_URL,
} from '../services/storeLegal';
import {
  buildStoreCheckoutItems,
  buildStoreDiscountSnapshot,
  getStoreCartOriginalSubtotal,
  resolveStoreDiscountBenefit,
  STORE_DISCOUNT_SOURCE,
} from '../services/storeDiscounts';
import { applyStoreImageFallback, getStoreImageUrl } from '../services/storeImageCdn';
import {
  isPickupOrder,
  ORDER_FULFILLMENT_DELIVERY,
  ORDER_FULFILLMENT_PICKUP,
  ORDER_FULFILLMENT_ROUTE_SAN_MARTIN,
  subscribeOrdersForStoreUser,
  formatOrderNumber,
  formatWeight,
  STORE_CHANNEL,
} from '../services/orders';
import {
  getRouteSanMartinQuote,
  getRouteSanMartinSchedule,
  getRouteSanMartinShortfall,
  getRouteSanMartinSlots,
  ROUTE_SAN_MARTIN_MINIMUM_CORDOBAS,
  isRouteSanMartinEnabled,
  ROUTE_SAN_MARTIN_PAUSED_MESSAGE,
} from '../services/routeSanMartin';
import { STORE_COUPON_ARCHIVE_USAGE_PATH } from '../services/orderArchive';
import { onFirebaseAuthChange, signOutCurrentUser, getCurrentAuthUser } from '../services/authRoles';
import StoreRewardsSheet, { StoreRewardsSummaryCard } from './StoreRewardsSheet';
import GoldInvoiceClaimSheet from './gold/GoldInvoiceClaimSheet';
import GoldInvoiceScanner from './gold/GoldInvoiceScanner';
import { clearPendingGoldClaim, readPendingGoldClaim, savePendingGoldClaim } from '../services/goldClaimLink';
import { fetchGoldProgramStatus, GOLD_PROGRAM_OFF } from '../services/goldInvoiceApi';
import { subscribeGoldPendingInvoices } from '../services/goldMembership';
import {
  FirstOrderRewardCheckoutCard,
  FirstOrderRewardLine,
  FirstOrderRewardProgress,
  FirstOrderRewardSelector,
} from './FirstOrderRewardExperience';
import StoreBranchSelector, { StoreBranchButton } from './StoreBranchSelector';
import {
  buildStoreRewardRedemptionSnapshot,
  calculateEarnedRewardPoints,
  DEFAULT_STORE_REWARD_SETTINGS,
  ensureStoreRewardAccount,
  mergeStoreRewards,
  normalizeStoreRewardAccount,
  reserveStoreRewardPoints,
  STORE_REWARD_REDEMPTION_CART_LABEL,
  subscribeStoreRewardAccount,
  subscribeStoreRewardSettings,
  subscribeStoreRewardTransactions,
  subscribeStoreRewards,
} from '../services/storeRewards';
import { getFailedOrderRewardMessage, releaseRewardAfterFailedOrder } from '../services/storeRewardRelease.js';
import {
  checkFirstOrderRewardEligibility,
  confirmFirstOrderReward,
  getCampaignItems,
  getCampaignTiers,
  getFirstOrderRewardCampaign,
  releaseFirstOrderReward,
  reserveFirstOrderReward,
  subscribeStoreIncentiveConfig,
} from '../services/storeIncentives';
import {
  buildIncentiveProgress,
  getAvailableIncentiveItems,
} from '../services/storeIncentiveCore';
import { SAN_MARTIN_STORE_CSS_VARS, SAN_MARTIN_THEME } from '../styles/sanMartinTheme';
import '../styles/storefrontPublic.css';
import '../styles/storefrontCustomerApp.css';
import '../styles/storefrontBrand2026.css';
import '../styles/storefrontCategoryIcons.css';
import '../styles/storefrontRefinement2026.css';
import '../styles/storefrontRetail.css';
import '../styles/storefrontEditorial.css';
import '../styles/storefrontInteractions.css';
import './storefront/retailProfile.css';
import { BacCardSheet, BacOrderPayment } from './storefront/BacCardPayment';
import {
  BAC_ONLINE_PAYMENT,
  bacManaguaDate,
  bacScheduleAllowed,
  computeBacReserve,
  isBacOnlinePayment,
  isBacPaymentWaiting,
} from '../services/bacPaymentCore';
import { fetchBacAvailability } from '../services/bacPayments';

const LOGO_PATH = '/tienda/branding/logo-mark.svg';
const PRODUCT_PLACEHOLDER_PATH = '/tienda/branding/product-placeholder.svg';
const STORE_THEME = SAN_MARTIN_THEME;
const STORE_CATEGORY_ICON_BY_KEY = Object.freeze({
  venta_por_cajas: '/tienda/categorias/icons/cajas.svg',
  todos: '/tienda/categorias/icons/todos.png',
  res: '/tienda/categorias/icons/res.png',
  pollo: '/tienda/categorias/icons/pollo.png',
  cerdo: '/tienda/categorias/icons/cerdo.png',
  abarroteria: '/tienda/categorias/icons/abarroteria.png',
  congelados: '/tienda/categorias/icons/congelados.png',
  mariscos: '/tienda/categorias/icons/mariscos.png',
  refrigerados: '/tienda/categorias/icons/refrigerados.png',
});
const STORE_SESSION_KEY = 'sanmartin_store_user';
const STORE_ORDER_UPDATE_ACK_KEY = 'sanmartin_store_order_update_ack';
const STORE_FALLBACK_WHATSAPP_NUMBER = '50584657949';
const DELIVERY_SERVICE_ITEM_CODES = new Set(['00171', '00172', '00247', '00248', '00249']);
const ORDER_PROGRESS_STEPS = [
  { key: 'preparando', label: 'Preparando', icon: 'prep' },
  { key: 'en_camino', label: 'En camino', icon: 'driver' },
  { key: 'entregado', label: 'Entregado', icon: 'done' },
];
const PICKUP_ORDER_PROGRESS_STEPS = [
  { key: 'preparando', label: 'Preparando', icon: 'prep' },
  { key: 'pickup', label: 'Pickup listo', icon: 'pickup' },
  { key: 'entregado', label: 'Recogido', icon: 'done' },
];
const MAP_PICKER_DEFAULT_LOCATION = normalizeLocation({
  lat: 11.9299,
  lng: -85.956,
  label: 'Granada, Nicaragua',
});
const MAP_PICKER_TILE_SIZE = 256;
const MAP_PICKER_WIDTH = 360;
const MAP_PICKER_HEIGHT = 260;
const QUANTITY_EPSILON = 0.00001;
const STORE_STORY_DURATION_MS = 10000;
const STORE_GROUP_PAGE_SIZE = 5;
const STORE_CASH_PAYMENT = 'EFECTIVO';
const STORE_MOBILE_NAV_BREAKPOINT = 820;
const STORE_MOBILE_SCROLL_OFFSET = 96;
const STORE_ACTIVITY_HISTORY_MS = 92 * 24 * 60 * 60 * 1000;
const STORE_COMBOS_CATEGORY_ID = 'promociones';
const isDeliveryServiceItem = (item = {}) => {
  const code = String(item?.codigo || item?.code || '').trim();
  const name = String(item?.nombre || item?.name || '').trim().toLowerCase();
  return DELIVERY_SERVICE_ITEM_CODES.has(code) || name.includes('servicio a domicilio');
};
const EMPTY_STORE_AUTH_FORM = {
  nombre: '',
  email: '',
  telefono: '',
  password: '',
  confirmPassword: '',
  direccion: '',
  referencia: '',
  nombreDireccion: 'Casa',
  ubicacion: null,
};

const resolveStoreLoginCredentials = (value = '') => {
  const cleanValue = String(value || '').trim();

  if (!cleanValue) {
    return { email: '', telefono: '' };
  }

  return cleanValue.includes('@')
    ? { email: cleanValue, telefono: '' }
    : { email: '', telefono: cleanValue };
};

const normalizeCheckoutPayment = (value) => {
  const cleanValue = String(value || '').trim().toUpperCase();

  // Before TARJETA: the BAC online card is not the POS on delivery.
  if (isBacOnlinePayment(cleanValue)) return BAC_ONLINE_PAYMENT;
  if (cleanValue.includes('EFECTIVO')) return 'EFECTIVO';
  if (cleanValue.includes('TRANSFER')) return 'TRANSFERENCIA';
  if (cleanValue.includes('LINK')) return 'LINK DE PAGO';
  if (cleanValue.includes('TARJETA') || cleanValue.includes('POS')) return 'TARJETA';

  return STORE_CASH_PAYMENT;
};

const getPaymentMeta = (payment) => {
  const value = normalizeCheckoutPayment(payment);
  const meta = {
    TARJETA: {
      icon: 'card',
      title: 'POS / TARJETA',
      detail: 'Pago con POS',
    },
    TRANSFERENCIA: {
      icon: 'bank',
      title: 'Transferencia',
      detail: 'Bancaria',
    },
    'LINK DE PAGO': {
      icon: 'link',
      title: 'Poket',
      detail: 'Link de pago seguro',
    },
    [BAC_ONLINE_PAYMENT]: {
      icon: 'card',
      title: 'Tarjeta en línea',
      detail: 'Visa, Mastercard o Amex con BAC',
    },
    EFECTIVO: {
      icon: 'cash',
      title: 'Efectivo',
      detail: 'Pago al recibir',
    },
  };

  return {
    value,
    ...(meta[value] || meta.EFECTIVO),
  };
};

const normalizeStorePriorityText = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

const getStoreCategoryKey = (category = {}) => {
  const categoryKey = normalizeStorePriorityText(category.id || category.label).replace(/\s+/g, '-');
  const categoryDescriptor = normalizeStorePriorityText(`${category.id || ''} ${category.label || ''}`);

  if (categoryKey === 'promociones' || categoryKey === 'combos' || categoryDescriptor.includes('combo')) {
    return 'combos';
  }

  if (STORE_CATEGORY_ICON_BY_KEY[categoryKey]) {
    return categoryKey;
  }

  return (
    Object.keys(STORE_CATEGORY_ICON_BY_KEY).find((key) => categoryDescriptor.includes(key)) || 'todos'
  );
};

const getStoreCategoryIconPath = (category = {}) => {
  if (category.collection) return '/tienda/categorias/icons/menu-navideno.svg';
  const categoryKey = getStoreCategoryKey(category);
  return STORE_CATEGORY_ICON_BY_KEY[categoryKey] || '';
};

function StoreCategoryIcon({ category }) {
  const iconPath = getStoreCategoryIconPath(category);

  if (iconPath) {
    return (
      <span
        className="store-category-symbol store-category-symbol-image"
        style={{ '--store-category-icon-url': `url("${iconPath}")` }}
        aria-hidden="true"
      />
    );
  }

  return (
    <svg className="store-category-symbol" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M18 23h28l-2.4 28H20.4L18 23Z" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <path d="M24 24c0-6 3.6-11 8-11s8 5 8 11" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M25 34h14M25 42h14" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

const getStoreOrderTimestampMs = (order = {}) => {
  const directTimestamp = Number(
    order.timestamp ||
      order.createdAt ||
      order.createdAtMs ||
      order.fechaMs ||
      order.timestampMs ||
      order.ingresoMs ||
      0
  );

  if (Number.isFinite(directTimestamp) && directTimestamp > 0) {
    return directTimestamp;
  }

  const dateCandidates = [
    order.fechaIso,
    order.fechaISO,
    order.createdAtIso,
    order.fecha,
    [order.fecha, order.hora].filter(Boolean).join(' '),
  ].filter(Boolean);

  for (const candidate of dateCandidates) {
    const parsed = Date.parse(String(candidate));
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return 0;
};

const formatStoreOrderActivityDate = (order = {}) => {
  const timestamp = getStoreOrderTimestampMs(order);

  if (!timestamp) {
    return String(order.fecha || 'Fecha no disponible');
  }

  return new Intl.DateTimeFormat('es-NI', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
};

const STORE_ALL_PRODUCTS_PRIORITY_GROUPS = [
  { category: 'res', subcategory: 'linea diaria', title: 'Res · Linea Diaria' },
  { category: 'res', subcategory: 'linea gold', title: 'Res · Linea Gold' },
  { category: 'res', subcategory: 'linea parrillera', title: 'Res · Linea Parrillera' },
  {
    category: 'res',
    subcategory: 'linea practica y tortas hamburguesa',
    title: 'Res · Linea Practica',
  },
  { category: 'pollo', subcategory: 'pollo', title: 'Pollo · Pollo' },
  { category: 'cerdo', subcategory: 'cerdo', title: 'Cerdo · Cerdo' },
  ...(STORE_SUBCATEGORY_CANONICALS.abarroteria || []).map((subcategory) => ({
    category: 'abarroteria',
    subcategory,
    title: `Abarroteria - ${subcategory}`,
    kicker: 'Top 5 mas vendido',
    homeLimit: STORE_GROUP_PAGE_SIZE,
  })),
  { category: 'mariscos', subcategory: 'mariscos', title: 'Mariscos' },
  { category: 'congelados', subcategory: 'otros congelados', title: 'Congelados · Otros congelados' },
  { category: 'refrigerados', subcategory: 'embutidos', title: 'Refrigerados · Embutidos' },
];

const STORE_ALL_PRODUCTS_PRIORITY_INDEX = new Map(
  STORE_ALL_PRODUCTS_PRIORITY_GROUPS.map(({ category, subcategory }, index) => [
    `${normalizeStorePriorityText(category)}::${normalizeStorePriorityText(subcategory)}`,
    index,
  ])
);

const getStoreAllProductsPriority = (product = {}) => {
  const priorityKey = `${normalizeStorePriorityText(product?.category)}::${normalizeStorePriorityText(product?.subcategory)}`;
  if (STORE_ALL_PRODUCTS_PRIORITY_INDEX.has(priorityKey)) {
    return STORE_ALL_PRODUCTS_PRIORITY_INDEX.get(priorityKey);
  }

  return Number.MAX_SAFE_INTEGER;
};

const getStoreGeneralCatalogTailPriority = (product = {}) => {
  const normalizedCategory = normalizeStorePriorityText(product?.category);
  const normalizedSubcategory = normalizeStorePriorityText(product?.subcategory);

  if (normalizedCategory === 'res' && normalizedSubcategory === 'productos industriales') {
    return 2;
  }

  if (normalizedSubcategory.includes('otros')) {
    return 1;
  }

  return 0;
};

const STORE_RES_SUBCATEGORY_PRIORITY = [
  'linea gold',
  'linea diaria',
  'linea parrillera',
  'linea practica y tortas hamburguesa',
  'linea selecta',
];

const STORE_SEARCH_CATEGORY_PRIORITY = [
  'res',
  'pollo',
  STORE_COMBOS_CATEGORY_ID,
  'cerdo',
  'congelados',
  'mariscos',
  'refrigerados',
  'abarroteria',
];

const STORE_SEARCH_CATEGORY_PRIORITY_INDEX = new Map(
  STORE_SEARCH_CATEGORY_PRIORITY.map((value, index) => [normalizeStorePriorityText(value), index])
);

const STORE_RES_SUBCATEGORY_PRIORITY_INDEX = new Map(
  STORE_RES_SUBCATEGORY_PRIORITY.map((value, index) => [value, index])
);

const getStoreCategoryDisplayLabel = (category = {}) => {
  const categoryId = String(category?.id || '').trim().toLowerCase();
  const label = String(category?.label || '').trim();

  if (categoryId === STORE_COMBOS_CATEGORY_ID || normalizeStorePriorityText(label) === 'promociones') {
    return 'Promociones';
  }

  return label;
};

const isStoreComboProduct = (product = {}) =>
  normalizeStorePriorityText(product?.category) === STORE_COMBOS_CATEGORY_ID;

const getStoreSearchCategoryPriority = (product = {}) => {
  const categoryKey = normalizeStorePriorityText(product?.category);
  if (STORE_SEARCH_CATEGORY_PRIORITY_INDEX.has(categoryKey)) {
    return STORE_SEARCH_CATEGORY_PRIORITY_INDEX.get(categoryKey);
  }

  return Number.MAX_SAFE_INTEGER;
};

const getStoreGroupActionLabel = (section = {}) => {
  const explicitLabel = String(section?.actionLabel || '').trim();
  if (explicitLabel) {
    return explicitLabel;
  }

  const title = String(section?.title || '').trim();
  if (!title) {
    return 'Ver seccion';
  }

  const titleParts = title.split(/\s[·-]\s/).map((value) => String(value || '').trim()).filter(Boolean);
  const targetLabel = titleParts.length > 1 ? titleParts[titleParts.length - 1] : title;
  return `Ver ${targetLabel}`;
};

const orderStoreSubcategories = (categoryId, subcategories = []) => {
  const list = Array.isArray(subcategories) ? [...subcategories] : [];
  if (normalizeStorePriorityText(categoryId) !== 'res') {
    return list;
  }

  const originalIndexMap = new Map(
    list.map((subcategory, index) => [normalizeStorePriorityText(subcategory), index])
  );

  return [...list].sort((left, right) => {
    const leftKey = normalizeStorePriorityText(left);
    const rightKey = normalizeStorePriorityText(right);
    const leftPriority = STORE_RES_SUBCATEGORY_PRIORITY_INDEX.has(leftKey)
      ? STORE_RES_SUBCATEGORY_PRIORITY_INDEX.get(leftKey)
      : Number.MAX_SAFE_INTEGER;
    const rightPriority = STORE_RES_SUBCATEGORY_PRIORITY_INDEX.has(rightKey)
      ? STORE_RES_SUBCATEGORY_PRIORITY_INDEX.get(rightKey)
      : Number.MAX_SAFE_INTEGER;

    if (leftPriority !== rightPriority) {
      return leftPriority - rightPriority;
    }

    return Number(originalIndexMap.get(leftKey) || 0) - Number(originalIndexMap.get(rightKey) || 0);
  });
};

const formatCurrency = (value) => `C$ ${Number(value || 0).toFixed(2)}`;
const getStoreDiscountBenefitLabel = (benefit = {}) => {
  if (benefit?.source === STORE_DISCOUNT_SOURCE.CUSTOMER) {
    return `${benefit.label || 'Descuento especial'}${Number(benefit.percent || 0) > 0 ? ` ${benefit.percent}%` : ''}`;
  }
  if (benefit?.source === STORE_DISCOUNT_SOURCE.COUPON) {
    return benefit.label || 'Cupon';
  }
  if (benefit?.source === STORE_DISCOUNT_SOURCE.PROMOTION) {
    return 'Promocion de tienda';
  }
  return '';
};
const formatPromotionPercent = (value) => `${Number(value || 0).toFixed(2).replace(/\.00$/, '')}%`;
const hasDiscountedStorePrice = (product = {}) =>
  Number(product?.hasSpecialPromotion ? product?.originalPrice : 0) > Number(product?.price || 0);

const getRewardCartPreview = (selectedReward = null) => {
  if (!selectedReward?.rewardName) {
    return null;
  }

  const rewardItems = Array.isArray(selectedReward.items) ? selectedReward.items : [];
  const previewImage =
    String(selectedReward.image || '').trim() ||
    String(rewardItems[0]?.productImage || '').trim() ||
    LOGO_PATH;

  return {
    image: previewImage,
    title: STORE_REWARD_REDEMPTION_CART_LABEL,
    subtitle: String(selectedReward.rewardName || '').trim(),
    detail:
      rewardItems.length > 0
        ? rewardItems
            .map((item) => `${Math.max(1, Number(item.quantity || 1))} x ${item.productName || item.productCode || 'Premio'}`)
            .join(' · ')
        : '',
  };
};

const buildCoverageErrorMessage = (deliveryQuote) => {
  if (!deliveryQuote || deliveryQuote.reason !== 'out_of_coverage') {
    return '';
  }

  return `Solo atendemos dentro de ${formatStoreDeliveryDistance(
    deliveryQuote.coverageRadiusKm
  )} desde la tienda. Tu ubicacion esta a ${formatStoreDeliveryDistance(
    deliveryQuote.distanceKm
  )}.`;
};

const buildStoreDeliverySummary = (deliveryQuote) => {
  if (!deliveryQuote) {
    return {
      title: 'Servicio a domicilio',
      message: 'Guarda el punto exacto para calcular el envio.',
      tone: 'neutral',
    };
  }

  if (deliveryQuote.isPickup) {
    return {
      title: 'Pickup en tienda',
      message: 'Retiras en tienda sin costo de envio.',
      tone: 'pickup',
    };
  }

  if (deliveryQuote.reason === 'missing_store_location') {
    return {
      title: 'Servicio a domicilio',
      message: 'La tienda aun no tiene configurada su ubicacion base para calcular envio.',
      tone: 'warning',
    };
  }

  if (deliveryQuote.reason === 'missing_destination') {
    return {
      title: 'Servicio a domicilio',
      message: 'Guarda tu punto exacto para calcular el costo del envio.',
      tone: 'neutral',
    };
  }

  if (deliveryQuote.reason === 'out_of_coverage') {
    return {
      title: 'Fuera de cobertura',
      message: buildCoverageErrorMessage(deliveryQuote),
      tone: 'error',
    };
  }

  if (deliveryQuote.deliveryFree) {
    return {
      title: 'Servicio a domicilio',
      message: `Promocion activa solo por hoy ${STORE_FREE_DELIVERY_PROMOTION.date.split('-').reverse().join('/')}.`,
      tone: 'active',
    };
  }

  return {
    title: 'Servicio a domicilio',
    message: `Distancia estimada ${formatStoreDeliveryDistance(
      deliveryQuote.distanceKm
    )}. Envio ${formatCurrency(deliveryQuote.totalFee)} con IVA incluido.`,
    tone: 'active',
  };
};

const findWelcomeCouponHeroImage = (products = []) => {
  const normalizedProducts = Array.isArray(products) ? products : [];
  const exactProduct =
    normalizedProducts.find(
      (product) =>
        String(product?.image || '').trim() &&
        String(product?.code || '').trim() === '00005'
    ) ||
    normalizedProducts.find((product) => {
      const text = `${product?.name || ''} ${product?.description || ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      return String(product?.image || '').trim() && (text.includes('flap/s') || text.includes('flap'));
    });

  if (exactProduct?.image) {
    return exactProduct.image;
  }

  const prioritizedProduct = normalizedProducts.find((product) => {
    const text = `${product?.category || ''} ${product?.subcategory || ''} ${product?.name || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return (
      String(product?.image || '').trim() &&
      (text.includes('new york') ||
        text.includes('rib eye') ||
        text.includes('t-bone') ||
        text.includes('parrill') ||
        text.includes('res'))
    );
  });

  return prioritizedProduct?.image || '';
};

const getWelcomeCouponCartMessage = (welcomeCoupon = null, totalAmount = 0) => {
  const normalized = normalizeStoreWelcomeCoupon(welcomeCoupon);
  if (!normalized) {
    return '';
  }

  if (normalized.expiresAt > 0 && Date.now() > normalized.expiresAt) {
    return 'Tu cupon de bienvenida ya vencio.';
  }

  if (Number(totalAmount || 0) < Number(normalized.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM)) {
    return `Disponible desde ${formatCurrency(normalized.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM)} de compra.`;
  }

  return `Listo para descontarte ${formatCurrency(normalized.amount || STORE_WELCOME_COUPON_AMOUNT)} en este pedido.`;
};

const formatCouponExpiryLabel = (timestamp = 0) => {
  const numeric = Number(timestamp || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return '';
  }

  return new Intl.DateTimeFormat('es-NI', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(numeric));
};

const isCanceledOrderStatus = (status) => {
  const normalized = normalizeStorePriorityText(status);
  return normalized.includes('cancel') || normalized.includes('anulad');
};

const getInitialCatalogState = () => {
  const cachedCatalog = unwrapStoreCache(
    readStoreJsonCache(STORE_CATALOG_CACHE_KEY),
    STORE_CATALOG_CACHE_VERSION
  );
  const hasCachedCatalog =
    Boolean(cachedCatalog.data) &&
    typeof cachedCatalog.data === 'object' &&
    Object.keys(cachedCatalog.data).length > 0;

  return {
    catalog: hasCachedCatalog ? mergeCatalogProducts(cachedCatalog.data) : [],
    loading: !hasCachedCatalog,
  };
};

const getInitialStoreCollection = (cacheKey, cacheVersion, mergeCollection, fallbackValue) => {
  const cachedCollection = unwrapStoreCache(readStoreJsonCache(cacheKey), cacheVersion);
  const hasCachedCollection =
    Boolean(cachedCollection.data) &&
    typeof cachedCollection.data === 'object' &&
    Object.keys(cachedCollection.data).length > 0;

  if (hasCachedCollection) {
    return mergeCollection(cachedCollection.data);
  }

  return fallbackValue;
};

const getStorePopupViewerKey = (userKey = '') => {
  const cleanUserKey = String(userKey || '').trim();
  return cleanUserKey ? `user:${cleanUserKey}` : 'guest';
};

const isUnitProduct = (product) => isUnitMeasure(product?.unit);

const getQuantityStep = (product) => getProductQuantityStep(product);

const getMinQuantity = (product) => getProductMinQuantity(product);

const clampQuantity = (value, product) => {
  const step = getQuantityStep(product);
  const minQuantity = getMinQuantity(product);
  const rounded = Math.round(Number(value || 0) / step) * step;
  if (rounded <= 0) {
    return 0;
  }

  return Number(Math.max(rounded, minQuantity).toFixed(3));
};

const isValidQuantityStep = (value, product) => {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue) || numberValue <= 0) {
    return true;
  }

  const minQuantity = getMinQuantity(product);
  if (numberValue < minQuantity - QUANTITY_EPSILON) {
    return false;
  }

  const step = getQuantityStep(product);
  const steps = (numberValue - minQuantity) / step;
  return Math.abs(steps - Math.round(steps)) < QUANTITY_EPSILON;
};

const formatStoreQuantity = (quantity, unit) =>
  String(unit).toLowerCase() === 'unidad' ? String(Number(quantity || 0)) : formatWeight(quantity);

const getQuickQuantities = (product, currentQuantity = 0) => {
  if (!product) {
    return QUICK_WEIGHTS;
  }

  const minQuantity = getMinQuantity(product);
  const step = getQuantityStep(product);
  const totalOptions = isUnitProduct(product) ? 4 : 5;
  const normalizedCurrentQuantity = clampQuantity(currentQuantity, product);
  const currentIndex =
    normalizedCurrentQuantity > 0
      ? Math.max(0, Math.round((normalizedCurrentQuantity - minQuantity) / step))
      : 0;
  const lastIndex = Math.max(totalOptions - 1, currentIndex);

  return Array.from({ length: lastIndex + 1 }, (_, index) =>
    Number((minQuantity + index * step).toFixed(3))
  );
};

const getQuantityRuleMessage = (product) => {
  if (product.boxSale) return `Cada caja contiene ${product.boxSale.poundsPerBox} lb a C$${Number(product.boxSale.pricePerPound).toFixed(2)} por lb. ${describeBoxContents(product.boxSale)}${product.boxSale.type === 'mixed' ? '. ' : ''}Elegí cajas completas.`;
  const minQuantity = getMinQuantity(product);
  const step = getQuantityStep(product);
  const minLabel = `${formatStoreQuantity(minQuantity, product?.unit)} ${product?.unit || ''}`.trim();
  const stepLabel = `${formatStoreQuantity(step, product?.unit)} ${product?.unit || ''}`.trim();

  if (!isUnitProduct(product) && step === 1) {
    return `Se vende desde ${minLabel} y solo permite pesos cerrados en incrementos de ${stepLabel}.`;
  }

  return `Se vende desde ${minLabel} en incrementos de ${stepLabel}.`;
};

const clampLatitude = (value) => Math.max(-85, Math.min(85, Number(value) || 0));

const normalizeLongitude = (value) => {
  const numeric = Number(value) || 0;
  return ((((numeric + 180) % 360) + 360) % 360) - 180;
};

const locationToWorldPoint = (location, zoom) => {
  const scale = MAP_PICKER_TILE_SIZE * 2 ** zoom;
  const lat = clampLatitude(location?.lat);
  const lng = normalizeLongitude(location?.lng);
  const sinLat = Math.sin((lat * Math.PI) / 180);

  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale,
  };
};

const worldPointToLocation = (x, y, zoom) => {
  const scale = MAP_PICKER_TILE_SIZE * 2 ** zoom;
  const lng = normalizeLongitude((x / scale) * 360 - 180);
  const mercatorY = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(mercatorY));

  return normalizeLocation({
    lat,
    lng,
    label: 'Punto seleccionado en mapa',
    updatedAt: Date.now(),
  });
};

const removeTextAccents = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const LOCATION_ADDRESS_PLACEHOLDERS = [
  '',
  'ubicacion guardada desde el mapa',
  'ubicacion seleccionada en el mapa',
  'punto seleccionado en mapa',
];

const shouldAutofillAddress = (value) =>
  LOCATION_ADDRESS_PLACEHOLDERS.includes(removeTextAccents(value).trim());

const createEmptyDeliveryDraft = () => ({
  nombre: '',
  direccion: '',
  referencia: '',
  ubicacion: null,
});

const createUserDeliveryDraft = (user = {}) => ({
  id: String(user?.id || '').trim(),
  nombre: String(user?.nombre || user?.nombreDireccion || 'Casa').trim(),
  direccion: String(user?.direccion || '').trim(),
  referencia: String(user?.referencia || '').trim(),
  ubicacion: normalizeLocation(user?.ubicacion),
});

const normalizeCustomerOrderStatus = (status) => {
  const normalizedStatus = removeTextAccents(status || 'Pendiente');

  if (normalizedStatus.includes('cancel')) {
    return 'cancelado';
  }

  if (normalizedStatus.includes('anulad')) {
    return 'cancelado';
  }

  if (normalizedStatus.includes('enviado')) {
    return 'enviado';
  }

  if (normalizedStatus.includes('entregado')) {
    return 'entregado';
  }

  if (normalizedStatus.includes('preparado')) {
    return 'preparado';
  }

  if (normalizedStatus.includes('preparacion')) {
    return 'preparando';
  }

  return 'pendiente';
};

const isFinalCustomerOrder = (order = {}) =>
  ['cancelado', 'entregado'].includes(normalizeCustomerOrderStatus(order.estado));

const isSameStoreCustomerOrder = (left, right) => {
  if (!left || !right) {
    return false;
  }

  if (left.firebaseKey && right.firebaseKey) {
    return left.firebaseKey === right.firebaseKey;
  }

  if (left.orderNumber && right.orderNumber) {
    return String(left.orderNumber) === String(right.orderNumber);
  }

  return (
    left.id !== undefined &&
    right.id !== undefined &&
    String(left.id) === String(right.id) &&
    String(left.storeBranchId || 'granada') === String(right.storeBranchId || 'granada')
  );
};

const resolveActiveStoreCustomerOrder = (orders = [], createdOrder = null) => {
  const listedOrders = Array.isArray(orders) ? orders : [];
  const liveCreatedOrder = createdOrder
    ? listedOrders.find((order) => isSameStoreCustomerOrder(order, createdOrder))
    : null;
  const liveOrCreatedOrder = liveCreatedOrder || createdOrder;

  if (liveOrCreatedOrder && !isFinalCustomerOrder(liveOrCreatedOrder)) {
    return liveOrCreatedOrder;
  }

  return listedOrders.find((order) => !isFinalCustomerOrder(order)) || null;
};

const getFulfillmentTypeLabel = (fulfillmentType) =>
  fulfillmentType === ORDER_FULFILLMENT_PICKUP
    ? 'Pickup en tienda'
    : fulfillmentType === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN
      ? 'Ruta San Martin'
      : 'Entrega a domicilio';

const getOrderProgressSteps = (order = {}) =>
  isPickupOrder(order) ? PICKUP_ORDER_PROGRESS_STEPS : ORDER_PROGRESS_STEPS;

const getShortPersonName = (name, fallback) => {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return fallback;
  }

  const [firstName] = cleanName.split(/\s+/);
  return firstName || fallback;
};

const getCustomerDriverName = (order = {}, fallback = 'Por asignar') => {
  const publicName = String(order.repartidorPublico || order.entregadoPorPublico || order.repartidor || '').trim();
  return publicName || fallback;
};

const getCustomerStatusMeta = (order = {}) => {
  const statusKey = normalizeCustomerOrderStatus(order.estado);
  const riderName = getCustomerDriverName(order, 'Jordin');
  const pickupOrder = isPickupOrder(order);
  const orderStoreName = String(order.storeBranchName || 'Carnes San Martin Granada').trim();

  const statusMeta = {
    pendiente: {
      accent: '#ef4444',
      soft: '#fff1f2',
      emoji: '🧾',
      label: 'Pedido recibido',
      message: 'Recibimos tu pedido. Ya esta en la fila de cocina y te iremos avisando cada paso.',
      progress: 1,
    },
    preparando: {
      accent: '#f59e0b',
      soft: '#fffbeb',
      emoji: '👨‍🍳',
      label: 'En cocina',
      message: 'Nuestro equipo ya esta preparando tu pedido con cuidado.',
      progress: 2,
    },
    preparado: {
      accent: '#10b981',
      soft: '#ecfdf5',
      emoji: '✅',
      label: pickupOrder ? 'Listo para recoger' : 'Pedido listo',
      message: pickupOrder
        ? 'Tu pedido ya esta listo para recoger en tienda.'
        : 'Tu pedido ya esta listo. Estamos coordinando la salida para entregarlo con cuidado.',
      progress: 3,
    },
    enviado: {
      accent: '#2563eb',
      soft: '#eff6ff',
      emoji: '🏍️',
      label: 'En camino',
      message: `${riderName} lleva tu pedido en camino.`,
      progress: 4,
    },
    entregado: {
      accent: '#16a34a',
      soft: '#f0fdf4',
      emoji: 'OK',
      label: pickupOrder ? 'Pedido recogido' : 'Pedido entregado',
      message: pickupOrder
        ? `Tu pedido ya fue recogido. Gracias por comprar en ${orderStoreName}.`
        : `Tu pedido fue entregado. Gracias por comprar en ${orderStoreName}.`,
      progress: pickupOrder ? 4 : 5,
    },
    cancelado: {
      accent: '#64748b',
      soft: '#f8fafc',
      emoji: 'ℹ️',
      label: 'Pedido cancelado',
      message: 'Este pedido fue cancelado. Si necesitas ayuda, escribenos por WhatsApp.',
      progress: 0,
    },
  };

  return statusMeta[statusKey] || statusMeta.pendiente;
};

const getCustomerStatusMetaV2 = (order = {}) => {
  const statusKey = normalizeCustomerOrderStatus(order.estado);
  const pickupOrder = isPickupOrder(order);
  const riderName = getCustomerDriverName(order, 'Por asignar');
  const orderStoreName = String(order.storeBranchName || 'Carnes San Martin Granada').trim();
  const preparingMeta = {
    accent: '#9f1239',
    soft: '#fff1f2',
    visual: 'prep',
    label: statusKey === 'pendiente' ? 'Pedido recibido' : 'Preparando tu pedido',
    message: statusKey === 'pendiente'
      ? 'Ya enviamos tu pedido a la tienda.'
      : 'Nuestro equipo está preparando tu pedido.',
    progress: 1,
  };

  if (statusKey === 'cancelado') {
    return {
      accent: '#64748b',
      soft: '#f8fafc',
      visual: 'cancel',
      label: 'Pedido cancelado',
      message: 'Este pedido fue cancelado. Si necesitas ayuda, escribenos por WhatsApp.',
      progress: 0,
    };
  }

  if (isBacPaymentWaiting(order)) {
    return {
      accent: '#b45309',
      soft: '#fffbeb',
      visual: 'prep',
      label: 'Esperando tu tarjeta',
      message: 'Tu pedido pasa a la tienda cuando tu banco autorice la tarjeta.',
      progress: 0,
    };
  }

  if (statusKey === 'entregado') {
    return {
      accent: '#16a34a',
      soft: '#f0fdf4',
      visual: 'done',
      label: pickupOrder ? 'Pedido recogido' : 'Pedido entregado',
      message: pickupOrder
        ? `Entregado - tu pedido fue recogido. Gracias por comprar en ${orderStoreName}.`
        : `Entregado - tu pedido fue entregado. Gracias por comprar en ${orderStoreName}.`,
      progress: 3,
    };
  }

  if (statusKey === 'enviado') {
    return {
      accent: '#2563eb',
      soft: '#eff6ff',
      visual: 'driver',
      label: pickupOrder ? 'Pickup listo' : 'Driver en camino',
      message: pickupOrder
        ? 'Tu pedido esta listo para recoger en tienda.'
        : `Driver - ${riderName} tiene tu pedido en camino.`,
      progress: 2,
    };
  }

  if (statusKey === 'preparado') {
    return {
      accent: '#16a34a',
      soft: '#f0fdf4',
      visual: pickupOrder ? 'pickup' : 'done',
      label: pickupOrder ? 'Pickup listo' : 'Pedido listo',
      message: pickupOrder
        ? 'Tu pedido esta listo para recoger en tienda.'
        : 'Tu pedido esta listo. Estamos coordinando la entrega.',
      progress: pickupOrder ? 2 : 1,
    };
  }

  return preparingMeta;
};

const buildOrderItemsMessage = (order = {}) => {
  if (!Array.isArray(order.items) || order.items.length === 0) {
    return order.pedido || 'Sin detalle de productos';
  }

  const visibleItems = order.items.filter((item) => !isDeliveryServiceItem(item));

  return visibleItems
    .map((item) => {
      const quantity = formatStoreQuantity(item.cantidad, item.unidad);
      const nameLine = [
        '*',
        quantity,
        item.unidad || '',
        item.nombre || '',
        item.codigo ? `[${item.codigo}]` : '',
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      const lines = [nameLine];

      if (item.descripcion) {
        lines.push(`  Descripcion: ${item.descripcion}`);
      }

      if (Number(item.subtotal || 0) > 0) {
        lines.push(`  Subtotal: ${formatCurrency(item.subtotal)}`);
      }

      return lines.join('\n');
    })
    .join('\n');
};

const buildOrderWhatsAppMessage = (order = {}, currentUser = {}) => {
  const customerName = currentUser?.nombre || order.cliente || 'Cliente';
  const customerPhone = currentUser?.telefono || order.telefono || '';
  const orderNumber = formatOrderNumber(order);
  const storeName = String(order.storeBranchName || 'Carnes San Martin Granada').trim();
  const totalLabel = order?.totalAproximado === false ? 'Total actualizado' : 'Total aproximado';
  const fulfillmentLabel = getFulfillmentTypeLabel(
    order.fulfillmentType || ORDER_FULFILLMENT_DELIVERY
  );

  return [
    `Hola ${storeName}.`,
    'Tengo este pedido en linea',
    `Pedido #${orderNumber}`,
    `Cliente: ${customerName}`,
    customerPhone ? `Telefono: ${customerPhone}` : '',
    `Tipo: ${fulfillmentLabel}`,
    order.scheduledDeliveryDate ? `Entrega programada: ${order.scheduledDeliveryDate}` : '',
    `Estado actual: ${order.estado || 'Pendiente'}`,
    `${totalLabel}: ${formatCurrency(order.total)}`,
    'Productos:',
    buildOrderItemsMessage(order),
    order?.firstOrderReward?.itemName
      ? `Regalia de primera compra: ${order.firstOrderReward.itemName} [${order.firstOrderReward.sku || '-'}] - C$0.00`
      : '',
    order?.totalAproximado === false
      ? ''
      : 'Nota: El total puede *variar* por el peso exacto de cada producto.',
  ]
    .filter(Boolean)
    .join('\n');
};

const buildOrderWhatsAppLink = (order, currentUser) =>
  `https://wa.me/${String(order?.storeBranchWhatsapp || STORE_FALLBACK_WHATSAPP_NUMBER).replace(/\D/g, '')}?text=${encodeURIComponent(
    buildOrderWhatsAppMessage(order, currentUser)
  )}`;

const readStoreOrderUpdateAcknowledgements = () => {
  if (typeof window === 'undefined') {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(STORE_ORDER_UPDATE_ACK_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    console.error('No se pudieron leer las aceptaciones de actualizacion del pedido:', error);
    return {};
  }
};

const writeStoreOrderUpdateAcknowledgements = (acknowledgements = {}) => {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(
      STORE_ORDER_UPDATE_ACK_KEY,
      JSON.stringify(acknowledgements && typeof acknowledgements === 'object' ? acknowledgements : {})
    );
  } catch (error) {
    console.error('No se pudieron guardar las aceptaciones de actualizacion del pedido:', error);
  }
};

const getStoreOrderUpdateRevision = (order = {}) => {
  const explicitRevision = String(order?.sicarQuote?.customerUpdateRevision || '').trim();

  if (explicitRevision) {
    return explicitRevision;
  }

  return '';
};

const buildStoreOrderUpdateAckKey = (order = {}) =>
  String(order?.firebaseKey || order?.id || '').trim();

const hasPendingStoreOrderUpdateReview = (order = {}, acknowledgements = {}) => {
  if (!order || order.totalAproximado !== false || isFinalCustomerOrder(order)) {
    return false;
  }

  const revision = getStoreOrderUpdateRevision(order);
  const ackKey = buildStoreOrderUpdateAckKey(order);
  if (!revision || !ackKey) {
    return false;
  }

  return String(acknowledgements?.[ackKey] || '').trim() !== revision;
};

const buildOrderUpdateReviewWhatsAppMessage = (order = {}, currentUser = {}) => {
  const orderNumber = formatOrderNumber(order);
  const customerName = currentUser?.nombre || order.cliente || 'Cliente';
  const storeName = String(order.storeBranchName || 'Carnes San Martin Granada').trim();
  const lines = [
    `Hola ${storeName}.`,
    `No acepto el cambio del pedido #${orderNumber}.`,
    `Cliente: ${customerName}`,
    '',
    'Detalle actualizado recibido:',
    buildOrderItemsMessage(order),
    '',
    `Total actualizado: ${formatCurrency(order.total)}`,
    '',
    'Necesito revisar este pedido, por favor.',
  ];

  return lines.filter(Boolean).join('\n');
};

const buildOrderUpdateReviewWhatsAppLink = (order = {}, currentUser = {}) =>
  `https://wa.me/${String(order?.storeBranchWhatsapp || STORE_FALLBACK_WHATSAPP_NUMBER).replace(/\D/g, '')}?text=${encodeURIComponent(
    buildOrderUpdateReviewWhatsAppMessage(order, currentUser)
  )}`;

export default function TiendaVirtualView({
  onCreateOrder,
  mode = 'public',
  publicStoreUrl = 'https://tienda.sanmartinsr.com',
  surface = 'web',
}) {
  const directBranchRouteId =
    typeof window !== 'undefined' ? getStoreBranchIdFromPathname(window.location.pathname) : '';
  const allowsDirectGuestCatalog = mode !== 'dashboard' && Boolean(directBranchRouteId);
  const [catalogState] = useState(() => getInitialCatalogState());
  const [catalog, setCatalog] = useState(() => catalogState.catalog);
  const [catalogLoading, setCatalogLoading] = useState(() => catalogState.loading);
  const [categoryMediaReady, setCategoryMediaReady] = useState(false);
  const [categories, setCategories] = useState(() =>
    getInitialStoreCollection(
      STORE_CATEGORIES_CACHE_KEY,
      STORE_CATEGORIES_CACHE_VERSION,
      mergeStoreCategories,
      mergeStoreCategories()
    )
  );
  const [coupons, setCoupons] = useState(() =>
    getInitialStoreCollection(
      STORE_COUPONS_CACHE_KEY,
      STORE_COUPONS_CACHE_VERSION,
      mergeStoreCoupons,
      []
    )
  );
  const [productPromotions, setProductPromotions] = useState(() =>
    getInitialStoreCollection(
      STORE_PRODUCT_PROMOTIONS_CACHE_KEY,
      STORE_PRODUCT_PROMOTIONS_CACHE_VERSION,
      mergeStoreProductPromotions,
      []
    )
  );
  const [popupAds, setPopupAds] = useState(() =>
    getInitialStoreCollection(
      STORE_POPUP_ADS_CACHE_KEY,
      STORE_POPUP_ADS_CACHE_VERSION,
      (value) => mergeStorePopupAds(value, { includeDefaults: true }),
      mergeStorePopupAds({}, { includeDefaults: true })
    )
  );
  const [cart, setCart] = useState({});
  const [popupAdsLoading, setPopupAdsLoading] = useState(true);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [welcomeCouponOpen, setWelcomeCouponOpen] = useState(false);
  const [popupAdOpen, setPopupAdOpen] = useState(false);
  const [openedPopupAdId, setOpenedPopupAdId] = useState('');
  const [popupAdViewCounts, setPopupAdViewCounts] = useState(() => readStorePopupAdViewCounts());
  useEffect(() => {
    const refresh = event => {
      if (event.type !== 'storage' || event.key === STORE_POPUP_AD_VIEW_COUNT_KEY || event.key === null) {
        setPopupAdViewCounts(readStorePopupAdViewCounts());
      }
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const [welcomeCouponActionBusy, setWelcomeCouponActionBusy] = useState(false);
  const [quantityNotice, setQuantityNotice] = useState('');
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [quickTarget, setQuickTarget] = useState('');
  const [activeCategory, setActiveCategory] = useState('todos');
  const [activeSubcategory, setActiveSubcategory] = useState('todas');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedProductQuantity, setSelectedProductQuantity] = useState(0);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isMobileLayout, setIsMobileLayout] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 1180 : false
  );
  const [isPhoneLayout, setIsPhoneLayout] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= STORE_MOBILE_NAV_BREAKPOINT : false
  );
  const [acceptedOrderUpdateRevisions, setAcceptedOrderUpdateRevisions] = useState(() =>
    readStoreOrderUpdateAcknowledgements()
  );
  const [dismissedOrderUpdateRevision, setDismissedOrderUpdateRevision] = useState('');
  const [currentUser, setCurrentUser] = useState(() => {
    if (typeof window === 'undefined') {
      return null;
    }

    try {
      return JSON.parse(window.localStorage.getItem(STORE_SESSION_KEY) || 'null');
    } catch (error) {
      console.error('No se pudo leer la sesion de tienda:', error);
      return null;
    }
  });
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState(() => ({ ...EMPTY_STORE_AUTH_FORM }));
  const [authProviderDraft, setAuthProviderDraft] = useState(null);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authLocating, setAuthLocating] = useState(false);
  // Miembro Gold: an invoice QR opened from the till display (goldClaimLink.js).
  // With a pending invoice the store shows it first, and asks for the account
  // only when the customer wants to add the points.
  const [goldClaimToken, setGoldClaimToken] = useState(() => (mode === 'dashboard' ? '' : readPendingGoldClaim()));
  const [goldScannerOpen, setGoldScannerOpen] = useState(false);
  const [goldProgram, setGoldProgram] = useState(GOLD_PROGRAM_OFF);
  const [goldPendingInvoices, setGoldPendingInvoices] = useState([]);
  const [authSheetOpen, setAuthSheetOpen] = useState(
    () => mode !== 'dashboard' && !currentUser && !allowsDirectGuestCatalog && !goldClaimToken
  );
  const [authPromptDismissed, setAuthPromptDismissed] = useState(
    () => Boolean(currentUser) || allowsDirectGuestCatalog || Boolean(goldClaimToken)
  );
  const [pendingAuthIntent, setPendingAuthIntent] = useState('');
  const [customerOrders, setCustomerOrders] = useState([]);
  const [couponHistoryOrders, setCouponHistoryOrders] = useState([]);
  const [couponHistoryReady, setCouponHistoryReady] = useState(false);
  const [archivedCouponUsage, setArchivedCouponUsage] = useState({});
  const [archivedCouponUsageReady, setArchivedCouponUsageReady] = useState(false);
  const [customer, setCustomer] = useState({
    nombre: '',
    telefono: '',
    direccion: '',
    referencia: '',
    metodoPago: STORE_CASH_PAYMENT,
    cambioPara: '',
  });
  const [fulfillmentType, setFulfillmentType] = useState(ORDER_FULFILLMENT_DELIVERY);
  const [deliveryMode, setDeliveryMode] = useState('perfil');
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState('');
  const [alternateDelivery, setAlternateDelivery] = useState(() => createEmptyDeliveryDraft());
  const [alternateLocating, setAlternateLocating] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState(null);
  const [orderSuccessOpen, setOrderSuccessOpen] = useState(false);
  // BAC card payments: shown only when the server says this customer can use them.
  const [bacAvailability, setBacAvailability] = useState({ available: false, userKey: '', checkedAt: 0 });
  const [bacSheet, setBacSheet] = useState(null);
  const [rewardsOpen, setRewardsOpen] = useState(false);
  const [rewardDefinitions, setRewardDefinitions] = useState({});
  const [rewardSettings, setRewardSettings] = useState(DEFAULT_STORE_REWARD_SETTINGS);
  const [deliverySettings, setDeliverySettings] = useState(DEFAULT_STORE_DELIVERY_SETTINGS);
  const [deliverySettingsReady, setDeliverySettingsReady] = useState(false);
  const [storeBranches, setStoreBranches] = useState(() => mergeStoreBranches());
  const [storeBranchesReady, setStoreBranchesReady] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState(() => {
    if (typeof window === 'undefined') {
      return DEFAULT_STORE_BRANCH_ID;
    }

    return (
      getStoreBranchIdFromPathname(window.location.pathname) ||
      window.localStorage.getItem(STORE_BRANCH_SELECTION_KEY) ||
      DEFAULT_STORE_BRANCH_ID
    );
  });
  const [branchSelectorOpen, setBranchSelectorOpen] = useState(false);
  const [branchSelectorMode, setBranchSelectorMode] = useState('list');
  const [nearestBranchCandidate, setNearestBranchCandidate] = useState(null);
  const [branchLocation, setBranchLocation] = useState(null);
  const [branchLocating, setBranchLocating] = useState(false);
  const [rewardAccount, setRewardAccount] = useState(() => normalizeStoreRewardAccount({}, ''));
  const [rewardTransactions, setRewardTransactions] = useState([]);
  const [selectedRewardRedemption, setSelectedRewardRedemption] = useState(null);
  const [rewardActionBusy, setRewardActionBusy] = useState(false);
  const [rewardsReturnTarget, setRewardsReturnTarget] = useState('');
  const [incentiveConfig, setIncentiveConfig] = useState({ campaigns: [], tiers: [], items: [] });
  const [firstOrderEligibility, setFirstOrderEligibility] = useState(null);
  const [, setFirstOrderEligibilityLoading] = useState(false);
  const [selectedFirstOrderGift, setSelectedFirstOrderGift] = useState(null);
  const [firstOrderGiftOpen, setFirstOrderGiftOpen] = useState(false);
  const [firstOrderGiftNotice, setFirstOrderGiftNotice] = useState('');
  const [firstOrderGiftCelebrate, setFirstOrderGiftCelebrate] = useState(false);
  const [storeClosedNoticeOpen, setStoreClosedNoticeOpen] = useState(false);
  const [groupVisibleCounts, setGroupVisibleCounts] = useState({});
  const [mobileNavSection, setMobileNavSection] = useState('home');
  const [retailCheckoutStep, setRetailCheckoutStep] = useState('cart');
  const [profileView, setProfileView] = useState('information');
  const [retailOrderId, setRetailOrderId] = useState('');
  const [goldView, setGoldView] = useState('rewards');
  const [catalogLimits, setCatalogLimits] = useState({});
  const [retailActivityFilter, setRetailActivityFilter] = useState('active');
  const [currentTimeMs, setCurrentTimeMs] = useState(() => Date.now());
  const [routeSlotId, setRouteSlotId] = useState('');
  const quantityNoticeTimeoutRef = useRef(null);
  const autoAppliedCouponRef = useRef('');
  const autoClaimingWelcomeCouponRef = useRef('');
  const popupAdSessionRef = useRef('');
  const coverageNoticeGateRef = useRef(null);
  if (!coverageNoticeGateRef.current) coverageNoticeGateRef.current = createCoverageNoticeGate();
  const [cartCoverageNotice, setCartCoverageNotice] = useState(null);
  const authAttemptRef = useRef(false);
  const firstOrderTierRef = useRef('');
  const pageTopRef = useRef(null);
  const filtersPanelRef = useRef(null);

  const deferredQuery = useDeferredValue(query);
  const catalogFilterKey = JSON.stringify([activeCategory, activeSubcategory, deferredQuery]);
  const catalogVisibleCount = catalogLimits[catalogFilterKey] || 24;
  const isDashboard = mode === 'dashboard';
  const usePublicStorefrontDesign = !isDashboard;
  const showAppDownloadLinks = !isDashboard &&
    !(typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.());
  const headerAppDownload = getHeaderAppDownload(typeof navigator === 'undefined' ? undefined : navigator);
  const pickupFlow = fulfillmentType === ORDER_FULFILLMENT_PICKUP;
  const showMobileBottomNav = !isDashboard;
  const online = useOnlineStatus();
  useRetailFocusLayers(!isDashboard);
  const { back: retailBack, home: retailHome } = useRetailNavigation({
    enabled: !isDashboard,
    snapshot: {
      tab: mobileNavSection, category: activeCategory, subcategory: activeSubcategory, search: query,
      product: selectedProduct?.code || '', productQuantity: selectedProductQuantity,
      checkout: checkoutOpen, checkoutStep: retailCheckoutStep,
      profile: profileOpen, profileView, rewards: rewardsOpen, auth: authSheetOpen, authMode,
      orders: ordersOpen, order: retailOrderId, goldView, hours: storeClosedNoticeOpen, branch: branchSelectorOpen,
      success: orderSuccessOpen, gift: firstOrderGiftOpen, welcome: welcomeCouponOpen, popup: popupAdOpen,
    },
    restore: (view) => {
      setMobileNavSection(view.tab || 'home');
      setActiveCategory(view.category || 'todos');
      setActiveSubcategory(view.subcategory || 'todas');
      setQuery(view.search || '');
      setSelectedProduct(view.product ? activeProducts.find((item) => item.code === view.product) || null : null);
      if (view.product) setSelectedProductQuantity(Number(view.productQuantity || 0));
      setCheckoutOpen(Boolean(view.checkout));
      setRetailCheckoutStep(view.checkoutStep || 'cart');
      setProfileOpen(Boolean(view.profile));
      setProfileView(view.profileView || 'information');
      setRewardsOpen(Boolean(view.rewards));
      setAuthSheetOpen(Boolean(view.auth));
      if (view.authMode) setAuthMode(view.authMode);
      setOrdersOpen(Boolean(view.orders));
      setRetailOrderId(view.order || '');
      setGoldView(view.goldView || 'rewards');
      setStoreClosedNoticeOpen(Boolean(view.hours));
      setBranchSelectorOpen(Boolean(view.branch));
      setOrderSuccessOpen(Boolean(view.success));
      setFirstOrderGiftOpen(Boolean(view.gift));
      setWelcomeCouponOpen(Boolean(view.welcome));
      setPopupAdOpen(Boolean(view.popup && openedPopupAdId) && openedPopupAdId !== BOX_ANNOUNCEMENT_ID);
    },
  });

  const selectedBranch = useMemo(
    () => getStoreBranchById(storeBranches, selectedBranchId, allowsDirectGuestCatalog),
    [allowsDirectGuestCatalog, selectedBranchId, storeBranches]
  );
  const activeDeliverySettings = useMemo(
    () => getStoreBranchDeliverySettings(selectedBranch, deliverySettings),
    [deliverySettings, selectedBranch]
  );
  const storeBrandTitle = selectedBranch?.brandTitle || 'Delivery Carnes San Martin Granada';
  const rewardProgramName = `Miembro Gold San Martin ${selectedBranch?.shortName || 'Granada'}`;

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setCurrentTimeMs(Date.now());
    }, 60000);

    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !currentUser) {
      return;
    }

    const url = new URL(window.location.href);
    if (url.searchParams.get('poket') !== 'return') {
      return;
    }

    setOrdersOpen(true);
    url.searchParams.delete('poket');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [currentUser]);

  useEffect(() => {
    if (catalogLoading) return undefined;

    let idleId;
    const timeoutId = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(() => setCategoryMediaReady(true), { timeout: 1800 });
        return;
      }
      setCategoryMediaReady(true);
    }, 450);

    return () => {
      window.clearTimeout(timeoutId);
      if (idleId && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [catalogLoading]);

  useEffect(() => {
    let cancelled = false;

    const loadCatalog = async () => {
      const cachedCatalog = unwrapStoreCache(
        readStoreJsonCache(STORE_CATALOG_CACHE_KEY),
        STORE_CATALOG_CACHE_VERSION
      );

      try {
        let remoteUpdatedAt = 0;
        let canReuseCache = false;

        if (cachedCatalog.data) {
          const remoteMeta = await fetchStoreCatalogMetaHttp();
          remoteUpdatedAt = Number(remoteMeta?.updatedAt || 0);
          canReuseCache =
            cachedCatalog.updatedAt > 0 &&
            remoteUpdatedAt > 0 &&
            cachedCatalog.updatedAt >= remoteUpdatedAt;
        }

        if (canReuseCache) {
          if (!cancelled) {
            startTransition(() => {
              setCatalog(mergeCatalogProducts(cachedCatalog.data));
              setCatalogLoading(false);
            });
          }
          return;
        }

        const remoteCatalog = (await fetchActiveStoreCatalogHttp()) || {};

        writeStoreVersionedCache(
          STORE_CATALOG_CACHE_KEY,
          STORE_CATALOG_CACHE_VERSION,
          remoteCatalog,
          remoteUpdatedAt || Date.now()
        );

        if (!cancelled) {
          startTransition(() => {
            setCatalog(mergeCatalogProducts(remoteCatalog));
            setCatalogLoading(false);
          });
        }
      } catch (error) {
        console.error('No se pudo cargar el catalogo de tienda:', error);

        if (!cancelled) {
          if (cachedCatalog.data) {
            startTransition(() => {
              setCatalog(mergeCatalogProducts(cachedCatalog.data));
            });
          }
          setCatalogLoading(false);
        }
      }
    };

    loadCatalog();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadProductPromotions = async () => {
      try {
        const snapshot = await get(ref(database, STORE_PRODUCT_PROMOTIONS_PATH));
        const remotePromotions = snapshot.val() || {};
        writeStoreVersionedCache(
          STORE_PRODUCT_PROMOTIONS_CACHE_KEY,
          STORE_PRODUCT_PROMOTIONS_CACHE_VERSION,
          remotePromotions
        );
        if (!cancelled) {
          startTransition(() => {
            setProductPromotions(mergeStoreProductPromotions(remotePromotions));
          });
        }
      } catch (error) {
        console.error('No se pudieron cargar las promociones especiales de tienda:', error);
      }
    };

    loadProductPromotions();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeStoreDeliverySettings(
      (settings) => {
        setDeliverySettings(settings);
        setDeliverySettingsReady(true);
      },
      (error) => {
        console.error('No se pudo cargar la configuracion de entrega:', error);
        setDeliverySettings(DEFAULT_STORE_DELIVERY_SETTINGS);
        setDeliverySettingsReady(true);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeStoreBranches(
      (branches) => {
        setStoreBranches(branches);
        setStoreBranchesReady(true);
      },
      (error) => {
        console.error('No se pudieron cargar las sucursales:', error);
        setStoreBranches(mergeStoreBranches());
        setStoreBranchesReady(true);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeStoreIncentiveConfig(
      setIncentiveConfig,
      (error) => {
        console.error('No se pudo cargar la campaña de regalo de primera compra:', error);
        setIncentiveConfig({ campaigns: [], tiers: [], items: [] });
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!selectedBranch?.id || selectedBranch.id === selectedBranchId) {
      return;
    }

    setSelectedBranchId(selectedBranch.id);
  }, [selectedBranch?.id, selectedBranchId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !selectedBranch?.id) {
      return;
    }

    window.localStorage.setItem(STORE_BRANCH_SELECTION_KEY, selectedBranch.id);

    const isNativeRuntime = Boolean(window.Capacitor?.isNativePlatform?.());
    if (!isDashboard && !isNativeRuntime) {
      const nextPath = buildStoreBranchPath(selectedBranch.id);
      if (window.location.pathname !== nextPath) {
        window.history.replaceState(window.history.state, '', `${nextPath}${window.location.search}${window.location.hash}`);
      }
    }

    if (!isDashboard && selectedBranch.shortName) {
      document.title = `Delivery Carnes San Martin ${selectedBranch.shortName}`;
    }
  }, [isDashboard, selectedBranch?.id, selectedBranch?.shortName]);

  useEffect(() => {
    const unsubscribe = subscribeStoreRewardSettings(
      (settings) => {
        setRewardSettings(settings);
      },
      (error) => {
        console.error('No se pudo cargar la configuracion de recompensas:', error);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeStoreRewards(
      (rewardMap) => {
        setRewardDefinitions(rewardMap && typeof rewardMap === 'object' ? rewardMap : {});
      },
      (error) => {
        console.error('No se pudieron cargar los premios del Club San Martin:', error);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadCategories = async () => {
      try {
        const snapshot = await get(ref(database, STORE_CATEGORIES_PATH));
        const remoteCategories = snapshot.val() || {};
        writeStoreVersionedCache(
          STORE_CATEGORIES_CACHE_KEY,
          STORE_CATEGORIES_CACHE_VERSION,
          remoteCategories
        );
        if (!cancelled) {
          startTransition(() => {
            setCategories(mergeStoreCategories(remoteCategories));
          });
        }
      } catch (error) {
        console.error('No se pudieron cargar las categorias de tienda:', error);
      }
    };

    loadCategories();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadCoupons = async () => {
      try {
        const snapshot = await get(
          databaseQuery(ref(database, STORE_COUPONS_PATH), orderByChild('active'), equalTo(true))
        );
        const remoteCoupons = snapshot.val() || {};
        writeStoreVersionedCache(
          STORE_COUPONS_CACHE_KEY,
          STORE_COUPONS_CACHE_VERSION,
          remoteCoupons
        );
        if (!cancelled) {
          startTransition(() => {
            setCoupons(mergeStoreCoupons(remoteCoupons));
          });
        }
      } catch (error) {
        console.error('No se pudieron cargar los cupones de tienda:', error);
      }
    };

    loadCoupons();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadPopupAds = async () => {
      try {
        const snapshot = await get(ref(database, STORE_POPUP_ADS_PATH));
        const remotePopupAds = snapshot.val() || {};
        writeStoreVersionedCache(
          STORE_POPUP_ADS_CACHE_KEY,
          STORE_POPUP_ADS_CACHE_VERSION,
          remotePopupAds
        );
        if (!cancelled) {
          setPopupAds(mergeStorePopupAds(remotePopupAds, { includeDefaults: true }));
        }
      } catch (error) {
        console.error('No se pudieron cargar los anuncios popup de tienda:', error);
      } finally {
        if (!cancelled) setPopupAdsLoading(false);
      }
    };

    loadPopupAds();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const handleResize = () => {
      setIsMobileLayout(window.innerWidth <= 1180);
      setIsPhoneLayout(window.innerWidth <= STORE_MOBILE_NAV_BREAKPOINT);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !showMobileBottomNav) {
      return undefined;
    }

    const updateMobileNavSection = () => {
      setMobileNavSection((current) => {
        return ['categories', 'catalog', 'search', 'activity', 'profile'].includes(current) ? current : 'home';
      });
    };

    updateMobileNavSection();
    window.addEventListener('scroll', updateMobileNavSection, { passive: true });

    return () => window.removeEventListener('scroll', updateMobileNavSection);
  }, [showMobileBottomNav]);

  useEffect(
    () => () => {
      if (quantityNoticeTimeoutRef.current) {
        window.clearTimeout(quantityNoticeTimeoutRef.current);
      }
    },
    []
  );

  useEffect(() => {
    if (!currentUser) {
      setCustomerOrders([]);
      return undefined;
    }

    const cleanUserKey = String(currentUser.key || '').trim();
    if (!cleanUserKey) {
      setCustomerOrders([]);
      return undefined;
    }

    const unsubscribe = subscribeOrdersForStoreUser(
      cleanUserKey,
      (orders) => {
        setCustomerOrders(orders);
      },
      (error) => {
        console.error('No se pudieron cargar los pedidos del cliente:', error);
        setCustomerOrders([]);
      },
      0
    );

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser?.key) {
      setRewardAccount(normalizeStoreRewardAccount({}, ''));
      return undefined;
    }

    ensureStoreRewardAccount(currentUser.key).catch((error) => {
      console.error('No se pudo preparar la cuenta de Miembro Gold San Martin:', error);
    });

    const unsubscribe = subscribeStoreRewardAccount(
      currentUser.key,
      (account) => {
        setRewardAccount(account);
      },
      (error) => {
        console.error('No se pudo cargar el saldo del Club San Martin:', error);
        setRewardAccount(normalizeStoreRewardAccount({}, currentUser.key));
      }
    );

    return () => unsubscribe();
  }, [currentUser?.key]);

  // Miembro Gold invoice points: the server is asked only when the Gold screen
  // opens, never on home. Off (or any error) keeps the screen as it was.
  useEffect(() => {
    if (mode === 'dashboard' || !rewardsOpen || !currentUser?.key) return undefined;
    let active = true;
    fetchGoldProgramStatus().then((status) => {
      if (active) setGoldProgram(status);
    });
    return () => {
      active = false;
    };
  }, [mode, rewardsOpen, currentUser?.key]);

  useEffect(() => {
    if (!goldProgram.enabled || !rewardsOpen || !currentUser?.key) {
      setGoldPendingInvoices((current) => (current.length ? [] : current));
      return undefined;
    }
    return subscribeGoldPendingInvoices(currentUser.key, setGoldPendingInvoices, () => setGoldPendingInvoices([]));
  }, [goldProgram.enabled, rewardsOpen, currentUser?.key]);

  useEffect(() => {
    if (!currentUser?.key) {
      setRewardTransactions([]);
      return undefined;
    }

    const unsubscribe = subscribeStoreRewardTransactions(
      currentUser.key,
      (transactions) => {
        setRewardTransactions(Array.isArray(transactions) ? transactions : []);
      },
      (error) => {
        console.error('No se pudo cargar el historial de puntos:', error);
        setRewardTransactions([]);
      }
    );

    return () => unsubscribe();
  }, [currentUser?.key]);

  useEffect(() => {
    if (!currentUser) {
      setCouponHistoryOrders([]);
      setCouponHistoryReady(true);
      setArchivedCouponUsage({});
      setArchivedCouponUsageReady(true);
      return undefined;
    }

    const cleanUserKey = String(currentUser.key || '').trim();
    if (!cleanUserKey) {
      setCouponHistoryOrders([]);
      setCouponHistoryReady(true);
      return undefined;
    }

    setCouponHistoryReady(false);

    const unsubscribe = subscribeOrdersForStoreUser(
      cleanUserKey,
      (orders) => {
        setCouponHistoryOrders(orders);
        setCouponHistoryReady(true);
      },
      (error) => {
        console.error('No se pudo cargar el historial de cupones del cliente:', error);
        setCouponHistoryOrders([]);
        setCouponHistoryReady(true);
      },
      0
    );

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setArchivedCouponUsage({});
      setArchivedCouponUsageReady(true);
      return undefined;
    }

    const cleanUserKey = String(currentUser.key || '').trim();
    if (!cleanUserKey) {
      setArchivedCouponUsage({});
      setArchivedCouponUsageReady(true);
      return undefined;
    }

    let cancelled = false;
    setArchivedCouponUsageReady(false);

    get(ref(database, `${STORE_COUPON_ARCHIVE_USAGE_PATH}/${cleanUserKey}`))
      .then((snapshot) => {
        if (cancelled) {
          return;
        }

        const counts = snapshot.val();
        setArchivedCouponUsage(counts && typeof counts === 'object' ? counts : {});
        setArchivedCouponUsageReady(true);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }

        console.error('No se pudo cargar el uso archivado de cupones:', error);
        setArchivedCouponUsage({});
        setArchivedCouponUsageReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setSelectedSavedAddressId('');
      return;
    }

    const defaultAddress = getDefaultStoreAddress(currentUser);

    setCustomer((current) => ({
      ...current,
      nombre: currentUser.nombre || '',
      telefono: currentUser.telefono || '',
      direccion: defaultAddress?.direccion || currentUser.direccion || '',
      referencia: defaultAddress?.referencia || currentUser.referencia || '',
    }));
    setSelectedSavedAddressId(defaultAddress?.id || '');
    setDeliveryMode('perfil');
    setAlternateDelivery(createEmptyDeliveryDraft());
  }, [currentUser]);

  const activeProductPromotions = useMemo(
    () =>
      productPromotions
        .filter((promotion) => isStoreProductPromotionActive(promotion, currentTimeMs) && isStorePromotionForBranch(promotion, selectedBranch?.id))
        .sort((left, right) => {
          if (Number(left.sortOrder || 0) !== Number(right.sortOrder || 0)) {
            return Number(left.sortOrder || 0) - Number(right.sortOrder || 0);
          }

          return (
            getStoreProductPromotionDiscountRange(right).maximum -
            getStoreProductPromotionDiscountRange(left).maximum
          );
        }),
    [currentTimeMs, productPromotions, selectedBranch?.id]
  );

  const activeProducts = useMemo(
    () => {
      const branchCatalog = catalog.map(product => resolveCatalogProductForBranch(product, selectedBranch?.id));
      const byCode = new Map(branchCatalog.map(product => [product.code, product]));
      return applyStoreProductPromotionsToCatalog(
        branchCatalog.map(product => resolveBoxAvailability(product, byCode)).filter((product) => {
          if (product.active === false) {
            return false;
          }

          const branchIds = Array.isArray(product.branchIds)
            ? product.branchIds
            : String(product.branchIds || '')
                .split(',')
                .map((branchId) => branchId.trim())
                .filter(Boolean);

          return branchIds.length === 0 || branchIds.includes(selectedBranch?.id);
        }),
        activeProductPromotions,
        currentTimeMs
      );
    },
    [activeProductPromotions, catalog, currentTimeMs, selectedBranch?.id]
  );

  const retailCollections = useMemo(() => getRetailCollections(productPromotions, activeProducts, selectedBranch?.id, currentTimeMs),
    [productPromotions, activeProducts, selectedBranch?.id, currentTimeMs]);
  const christmasCollection = retailCollections.find(collection => collection.theme === 'christmas');

  const storeRewards = useMemo(
    () => mergeStoreRewards(rewardDefinitions, activeProducts),
    [activeProducts, rewardDefinitions]
  );

  const categoryOptions = useMemo(
    () => {
      const orderedCategories = categories
        .filter((category) => category.active !== false)
        .map((category) => ({
          ...category,
          label: getStoreCategoryDisplayLabel(category),
        }))
        .sort((left, right) => {
          const leftIsPromotions = String(left?.id || '').trim().toLowerCase() === 'promociones';
          const rightIsPromotions = String(right?.id || '').trim().toLowerCase() === 'promociones';

          if (leftIsPromotions && !rightIsPromotions) {
            return -1;
          }

          if (!leftIsPromotions && rightIsPromotions) {
            return 1;
          }

          return 0;
        });

      return [{ id: 'todos', label: 'Todos', subcategories: [] },
        ...retailCollections.map(collection => ({ id: collection.categoryId, label: collection.title,
          collection: true, productCodes: collection.products.map(product => product.code), subcategories: [] })),
        ...orderedCategories];
    },
    [categories, retailCollections]
  );

  const selectedCategory = useMemo(
    () => categoryOptions.find((category) => category.id === activeCategory) || categoryOptions[0],
    [activeCategory, categoryOptions]
  );

  useEffect(() => {
    if (!categoryOptions.some((category) => category.id === activeCategory)) {
      setActiveCategory('todos');
      setActiveSubcategory('todas');
    }
  }, [activeCategory, categoryOptions]);

  const subcategoryOptions = useMemo(() => {
    if (activeCategory === 'todos' || selectedCategory?.collection) {
      return [];
    }

    const officialSubcategories = selectedCategory?.subcategories || [];
    const productSubcategories = activeProducts
      .filter((product) => {
        if (activeCategory === 'promociones') {
          return product.promo || product.category === 'promociones' || product.hasSpecialPromotion;
        }

        return product.category === activeCategory;
      })
      .map((product) => product.subcategory)
      .filter(Boolean);

    return Array.from(new Set([...officialSubcategories, ...productSubcategories]));
  }, [activeCategory, activeProducts, selectedCategory]);

  const orderedSubcategoryOptions = useMemo(
    () => orderStoreSubcategories(activeCategory, subcategoryOptions),
    [activeCategory, subcategoryOptions]
  );

  useEffect(() => {
    if (activeCategory === 'todos') {
      if (activeSubcategory !== 'todas') {
        setActiveSubcategory('todas');
      }
      return;
    }

    // Public "Todos" is a real filter; forcing a subcategory also traps history back.
    if (!isDashboard && activeSubcategory === 'todas') return;

    if (orderedSubcategoryOptions.length === 0) {
      if (activeSubcategory !== 'todas') {
        setActiveSubcategory('todas');
      }
      return;
    }

    const hasActiveSubcategory = orderedSubcategoryOptions.some(
      (subcategory) =>
        normalizeStorePriorityText(subcategory) === normalizeStorePriorityText(activeSubcategory)
    );

    if (!hasActiveSubcategory || activeSubcategory === 'todas') {
      setActiveSubcategory(orderedSubcategoryOptions[0]);
    }
  }, [activeCategory, activeSubcategory, isDashboard, orderedSubcategoryOptions]);

  const categoryProductCounts = useMemo(() => {
    const counts = {};

    categoryOptions.forEach((category) => {
      if (category.id === 'todos') {
        counts[category.id] = activeProducts.length;
        return;
      }

      counts[category.id] = activeProducts.filter((product) => {
        if (category.collection) return category.productCodes.includes(product.code);
        if (category.id === 'promociones') {
          return product.promo || product.category === 'promociones' || product.hasSpecialPromotion;
        }

        return product.category === category.id;
      }).length;
    });

    return counts;
  }, [activeProducts, categoryOptions]);

  const subcategoryProductCounts = useMemo(() => {
    if (activeCategory === 'todos') {
      return {};
    }

    const scopedProducts = activeProducts.filter((product) => {
      if (selectedCategory?.collection) return selectedCategory.productCodes.includes(product.code);
      if (activeCategory === 'promociones') {
        return product.promo || product.category === 'promociones' || product.hasSpecialPromotion;
      }

      return product.category === activeCategory;
    });

    const counts = { todas: scopedProducts.length };

    orderedSubcategoryOptions.forEach((subcategory) => {
      counts[subcategory] = scopedProducts.filter(
        (product) => String(product.subcategory || '').toLowerCase() === subcategory.toLowerCase()
      ).length;
    });

    return counts;
  }, [activeCategory, activeProducts, orderedSubcategoryOptions, selectedCategory]);

  const filteredProducts = useMemo(() => {
    const normalizedQuery = normalizeStorePriorityText(deferredQuery);
    const hasActiveSearch = normalizedQuery.length > 0;
    const burgerSearch = !isDashboard && isRetailBurgerSearch(deferredQuery);

    const matchingProducts = activeProducts.filter((product) => {
      const matchesCategory =
        activeCategory === 'todos' ||
        (activeCategory === 'promociones' &&
          (product.promo || product.category === 'promociones' || product.hasSpecialPromotion)) ||
        (selectedCategory?.collection && selectedCategory.productCodes.includes(product.code)) ||
        product.category === activeCategory;

      const matchesSubcategory =
        activeSubcategory === 'todas' ||
        String(product.subcategory || '').toLowerCase() === activeSubcategory.toLowerCase();

      const matchesSearch =
        !hasActiveSearch ||
        (burgerSearch ? isRetailBurgerProduct(product) : normalizeStorePriorityText(
          [
            product.code,
            product.name,
            product.description,
            product.category,
            product.categoryLabel,
            product.subcategory,
          ].join(' ')
        ).includes(normalizedQuery));

      return matchesCategory && matchesSubcategory && matchesSearch;
    });

    if (selectedCategory?.collection) {
      return matchingProducts.sort((a, b) => selectedCategory.productCodes.indexOf(a.code) - selectedCategory.productCodes.indexOf(b.code));
    }
    if (activeCategory === BOX_CATEGORY_ID) {
      return orderBoxProductsForDisplay(matchingProducts);
    }

    if (activeCategory !== 'todos') {
      return orderRetailCategoryProducts(matchingProducts, {
        category: activeCategory,
        subcategory: activeSubcategory,
        query: deferredQuery,
        isDashboard,
        subcategoryOrder: orderedSubcategoryOptions,
      });
    }

    return [...matchingProducts].sort((left, right) => {
      if (hasActiveSearch) {
        const categoryPriorityDifference =
          getStoreSearchCategoryPriority(left) - getStoreSearchCategoryPriority(right);

        if (categoryPriorityDifference !== 0) {
          return categoryPriorityDifference;
        }
      }

      const priorityDifference =
        getStoreAllProductsPriority(left) - getStoreAllProductsPriority(right);

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      const tailPriorityDifference =
        getStoreGeneralCatalogTailPriority(left) - getStoreGeneralCatalogTailPriority(right);

      if (tailPriorityDifference !== 0) {
        return tailPriorityDifference;
      }

      return compareCatalogProducts(left, right);
    });
  }, [activeCategory, activeProducts, activeSubcategory, deferredQuery, isDashboard, orderedSubcategoryOptions, selectedCategory]);

  const hasActiveStoreSearch = deferredQuery.trim().length > 0;
  const showSearchResultsAsFlatList = activeCategory === 'todos' && hasActiveStoreSearch;

  const boxSalesEnabled = categories.find(category => category.id === BOX_CATEGORY_ID)?.active !== false;
  const boxSalesProducts = useMemo(
    () => boxSalesEnabled ? getBoxAnnouncementProducts(activeProducts) : [],
    [activeProducts, boxSalesEnabled]
  );

  const groupedAllProductsSections = useMemo(() => {
    if (activeCategory !== 'todos') {
      return [];
    }

    const productPromotionSections = activeProductPromotions
      .filter(promotion => promotion.type !== 'collection')
      .map((promotion) => ({
        ...promotion,
        products: filteredProducts.filter(
          (product) => product.specialPromotion?.id === promotion.id
        ),
      }))
      .filter((promotion) => promotion.products.length > 0)
      .map((promotion) => {
        const discountRange = getStoreProductPromotionDiscountRange(promotion);

        return {
          id: `promo-${promotion.id}`,
          title: promotion.title,
          endsAt: promotion.endsAt,
          kicker: discountRange.varies
            ? 'Promocion especial - descuentos por producto'
            : `Promocion especial - ${formatPromotionPercent(discountRange.maximum)} OFF`,
          subtitle: `${promotion.products.length} productos`,
          products: promotion.products,
        };
      });

    const boxProducts = boxSalesEnabled ? getBoxAnnouncementProducts(filteredProducts) : [];
    const boxCodes = new Set(boxProducts.map(product => product.code));
    const boxSection = boxProducts.length ? {
      id: BOX_HOME_SECTION_ID, title: 'Venta por caja', kicker: 'Cajas completas',
      products: boxProducts, category: BOX_CATEGORY_ID, targetCategory: BOX_CATEGORY_ID,
      targetSubcategory: 'todas', actionLabel: 'Ir a comprar',
    } : null;
    const promotedProductCodeSet = new Set(
      productPromotionSections.flatMap((section) =>
        section.products.map((product) => String(product.code || '').trim())
      )
    );
    const comboProducts = filteredProducts.filter((product) => {
      const productCode = String(product.code || '').trim();
      return isStoreComboProduct(product) && !promotedProductCodeSet.has(productCode);
    });
    const comboProductCodeSet = new Set(comboProducts.map((product) => String(product.code || '').trim()));

    const groupedProducts = STORE_ALL_PRODUCTS_PRIORITY_GROUPS.map((group) => ({
      ...group,
      products: [],
    }));
    const remainingProducts = [];

    filteredProducts.forEach((product) => {
      const productCode = String(product.code || '').trim();
      if (boxCodes.has(productCode) || promotedProductCodeSet.has(productCode) || comboProductCodeSet.has(productCode)) {
        return;
      }

      const priorityIndex = getStoreAllProductsPriority(product);
      if (priorityIndex < groupedProducts.length) {
        const group = groupedProducts[priorityIndex];
        const homeLimit = Number(group.homeLimit || 0);

        if (homeLimit > 0 && group.products.length >= homeLimit) {
          remainingProducts.push(product);
          return;
        }

        group.products.push(product);
        return;
      }

      remainingProducts.push(product);
    });

    const regularSections = groupedProducts
      .filter((group) => group.products.length > 0)
      .map((group) => ({
        id: `${group.category}-${group.subcategory}`,
        title: group.title,
        kicker: group.kicker || 'Prioridad tienda',
        subtitle: `${group.products.length} productos`,
        products: group.products,
        category: group.category,
        subcategory: group.subcategory,
        targetCategory: group.category,
        targetSubcategory: group.subcategory,
      }));

    const comboSection =
      comboProducts.length > 0
        ? {
            id: 'store-home-combos',
            title: 'Promociones',
            kicker: 'Combos de tienda',
            subtitle: `${comboProducts.length} productos`,
            products: comboProducts,
            category: STORE_COMBOS_CATEGORY_ID,
            targetCategory: STORE_COMBOS_CATEGORY_ID,
            targetSubcategory: 'todas',
            actionLabel: 'Ver promociones',
          }
        : null;

    if (remainingProducts.length > 0) {
      regularSections.push({
        id: 'otros-productos',
        title: 'Catalogo general',
        kicker: 'Catalogo general',
        subtitle: `${remainingProducts.length} productos`,
        products: remainingProducts,
      });
    }

    const visibleCodes = new Set(filteredProducts.map(product => product.code));
    const collectionSections = getCollectionSections(retailCollections).map(section => ({
      ...section, products: section.products.filter(product => visibleCodes.has(product.code)),
    }));
    return [...collectionSections, ...(boxSection ? [boxSection] : []), ...productPromotionSections, ...(comboSection ? [comboSection] : []), ...regularSections];
  }, [activeCategory, activeProductPromotions, boxSalesEnabled, filteredProducts, retailCollections]);

  const visibleHomeSections = getRetailHomeSections(groupedAllProductsSections, isDashboard);
  const homeHasGoldSection = visibleHomeSections.some(isRetailGoldSection);
  const christmasBannerIndex = getChristmasBannerIndex(visibleHomeSections);

  useEffect(() => {
    if (activeCategory !== 'todos') {
      setGroupVisibleCounts({});
      return;
    }

    setGroupVisibleCounts((current) => {
      const next = {};

      groupedAllProductsSections.forEach((section) => {
        const currentVisible = Number(current[section.id] || STORE_GROUP_PAGE_SIZE);
        next[section.id] = Math.max(
          STORE_GROUP_PAGE_SIZE,
          Math.min(currentVisible, section.products.length)
        );
      });

      return next;
    });
  }, [activeCategory, groupedAllProductsSections]);

  const activeCustomerOrder = useMemo(
    () => resolveActiveStoreCustomerOrder(customerOrders, createdOrder),
    [createdOrder, customerOrders]
  );
  const activeCustomerOrderUpdateRevision = useMemo(
    () => getStoreOrderUpdateRevision(activeCustomerOrder),
    [activeCustomerOrder]
  );
  const pendingOrderUpdateReview = useMemo(() => {
    if (
      !activeCustomerOrder ||
      !hasPendingStoreOrderUpdateReview(activeCustomerOrder, acceptedOrderUpdateRevisions)
    ) {
      return null;
    }

    if (
      dismissedOrderUpdateRevision &&
      dismissedOrderUpdateRevision === activeCustomerOrderUpdateRevision
    ) {
      return null;
    }

    if (isPoketPaymentOrder(activeCustomerOrder)) {
      if (!isPoketPaymentReady(activeCustomerOrder) || isPoketPaymentConfirmed(activeCustomerOrder)) {
        return null;
      }
    }

    return activeCustomerOrder;
  }, [
    acceptedOrderUpdateRevisions,
    activeCustomerOrder,
    activeCustomerOrderUpdateRevision,
    dismissedOrderUpdateRevision,
  ]);

  const hasTrackedOrder = Boolean(activeCustomerOrder);
  const mobileStandalonePageActive =
    showMobileBottomNav && ['categories', 'activity', 'profile'].includes(mobileNavSection);
  const customerOrdersLastThreeMonths = useMemo(() => {
    const cutoff = Number(currentTimeMs || Date.now()) - STORE_ACTIVITY_HISTORY_MS;

    return (Array.isArray(customerOrders) ? customerOrders : []).filter((order) => {
      const timestamp = getStoreOrderTimestampMs(order);
      return !timestamp || timestamp >= cutoff;
    });
  }, [customerOrders, currentTimeMs]);

  useEffect(() => {
    if (!pendingOrderUpdateReview) {
      return;
    }

    if (showMobileBottomNav) {
      setMobileNavSection('activity');
      return;
    }

    setOrdersOpen(true);
  }, [pendingOrderUpdateReview, showMobileBottomNav]);

  useEffect(() => {
    if (!activeCustomerOrderUpdateRevision) {
      setDismissedOrderUpdateRevision('');
      return;
    }

    if (dismissedOrderUpdateRevision && dismissedOrderUpdateRevision !== activeCustomerOrderUpdateRevision) {
      setDismissedOrderUpdateRevision('');
    }
  }, [activeCustomerOrderUpdateRevision, dismissedOrderUpdateRevision]);

  const cartItems = useMemo(
    () =>
      activeProducts
        .filter((product) => Number(cart[product.code] || 0) > 0)
        .map((product) => {
          const cantidad = Number(cart[product.code] || 0);
          const specialPromotion =
            product.specialPromotion && typeof product.specialPromotion === 'object'
              ? {
                  id: String(product.specialPromotion.id || '').trim(),
                  title: String(product.specialPromotion.title || '').trim(),
                  discountPct: Number(product.specialPromotion.discountPct || 0),
                }
              : null;
          const originalUnitPrice = Number(
            product.hasSpecialPromotion ? product.originalPrice || product.price : product.price
          );

          return {
            codigo: product.code,
            ...(product.boxSale ? { boxSale: product.boxSale } : {}),
            nombre: product.name,
            descripcion: product.description,
            unidad: product.unit,
            cantidad,
            precioUnitario: product.price,
            precioUnitarioOriginal: Number(originalUnitPrice.toFixed(2)),
            precioFijo: Boolean(product.hasSpecialPromotion || product.boxSale),
            promocionEspecial: specialPromotion,
            subtotal: Number((cantidad * product.price).toFixed(2)),
            image: product.image,
            minQuantity: getMinQuantity(product),
            quantityStep: getQuantityStep(product),
          };
        }),
    [activeProducts, cart]
  );

  const originalProductTotal = useMemo(
    () => getStoreCartOriginalSubtotal(cartItems),
    [cartItems]
  );

  const firstOrderCampaign = useMemo(
    () => getFirstOrderRewardCampaign(incentiveConfig, selectedBranch?.id, currentTimeMs),
    [currentTimeMs, incentiveConfig, selectedBranch?.id]
  );
  const firstOrderTiers = useMemo(
    () => getCampaignTiers(incentiveConfig, firstOrderCampaign?.id),
    [firstOrderCampaign?.id, incentiveConfig]
  );
  const firstOrderItems = useMemo(
    () => getCampaignItems(incentiveConfig, firstOrderCampaign?.id),
    [firstOrderCampaign?.id, incentiveConfig]
  );
  const firstOrderProgress = useMemo(
    () => buildIncentiveProgress(firstOrderTiers, originalProductTotal),
    [firstOrderTiers, originalProductTotal]
  );
  const availableFirstOrderGifts = useMemo(
    () =>
      getAvailableIncentiveItems(firstOrderItems, firstOrderProgress.currentTier?.id, {
        branchId: selectedBranch?.id,
        now: currentTimeMs,
      }),
    [currentTimeMs, firstOrderItems, firstOrderProgress.currentTier?.id, selectedBranch?.id]
  );
  const firstOrderRewardEnabled = Boolean(
    currentUser?.key && firstOrderCampaign && firstOrderEligibility?.eligible === true
  );

  useEffect(() => {
    if (!currentUser?.key || !firstOrderCampaign?.id || !selectedBranch?.id) {
      setFirstOrderEligibility(null);
      setSelectedFirstOrderGift(null);
      firstOrderTierRef.current = '';
      return undefined;
    }

    let cancelled = false;
    let retryTimer = null;
    setFirstOrderEligibilityLoading(true);
    setFirstOrderEligibility(null);

    const loadEligibility = async (allowRetry = true) => {
      try {
        const result = await checkFirstOrderRewardEligibility({
          campaignId: firstOrderCampaign.id,
          branchId: selectedBranch.id,
        });
        if (!cancelled) setFirstOrderEligibility(result);
      } catch (error) {
        if (allowRetry && /sesion|session|inicia/i.test(String(error?.message || ''))) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            loadEligibility(false);
          }, 700);
          return;
        }
        if (!cancelled) {
          console.warn('No se pudo verificar el regalo de primera compra:', error);
          setFirstOrderEligibility({ eligible: false, reason: 'verification_failed' });
        }
      } finally {
        if (!cancelled && !retryTimer) setFirstOrderEligibilityLoading(false);
      }
    };

    loadEligibility();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [currentUser?.key, currentUser?.telefono, firstOrderCampaign?.id, selectedBranch?.id]);

  useEffect(() => {
    if (!firstOrderRewardEnabled || !firstOrderProgress.currentTier?.id) {
      if (!firstOrderProgress.currentTier?.id) setSelectedFirstOrderGift(null);
      firstOrderTierRef.current = '';
      return;
    }

    const selectedStillAvailable = selectedFirstOrderGift
      ? availableFirstOrderGifts.some((item) => item.id === selectedFirstOrderGift.id)
      : true;
    if (!selectedStillAvailable) {
      setSelectedFirstOrderGift(null);
      setFirstOrderGiftNotice(
        'Tu carrito cambio. Elige nuevamente entre los regalos disponibles para tu compra actual.'
      );
      setFirstOrderGiftOpen(true);
    }

    const tierId = firstOrderProgress.currentTier.id;
    if (firstOrderTierRef.current === tierId || availableFirstOrderGifts.length === 0) {
      return;
    }

    const previousTierId = firstOrderTierRef.current;
    firstOrderTierRef.current = tierId;
    const celebrationKey = `csm_first_reward_${currentUser.key}_${firstOrderCampaign.id}_${tierId}`;
    const celebrated = typeof window !== 'undefined' && window.sessionStorage.getItem(celebrationKey) === '1';
    if (!celebrated) {
      window.sessionStorage.setItem(celebrationKey, '1');
      setFirstOrderGiftNotice(
        previousTierId
          ? 'Desbloqueaste nuevas opciones de regalo.'
          : 'Gracias por estrenar nuestra App. Elige uno para agregar gratis a tu pedido.'
      );
      setFirstOrderGiftCelebrate(true);
      setFirstOrderGiftOpen(true);
      window.navigator?.vibrate?.(20);
    }
  }, [
    availableFirstOrderGifts,
    currentUser?.key,
    firstOrderCampaign?.id,
    firstOrderProgress.currentTier?.id,
    firstOrderRewardEnabled,
    selectedFirstOrderGift,
  ]);

  const discountBenefit = useMemo(
    () =>
      resolveStoreDiscountBenefit({
        items: cartItems,
        coupon: appliedCoupon,
        couponDiscount: calculateCouponDiscount(appliedCoupon, originalProductTotal),
        customerDiscount: currentUser?.customerDiscount,
      }),
    [appliedCoupon, cartItems, currentUser?.customerDiscount, originalProductTotal]
  );

  const checkoutCartItems = useMemo(
    () => buildStoreCheckoutItems(cartItems, discountBenefit),
    [cartItems, discountBenefit]
  );

  const couponDiscount =
    discountBenefit.source === STORE_DISCOUNT_SOURCE.COUPON
      ? discountBenefit.orderLevelDiscount
      : 0;
  const discountedProductTotal = discountBenefit.finalSubtotal;

  const couponUsageByCode = useMemo(() => {
    const counts = {};

    Object.entries(archivedCouponUsage || {}).forEach(([code, value]) => {
      const normalizedCode = normalizeCouponCode(code);
      if (!normalizedCode) {
        return;
      }

      counts[normalizedCode] = Number(value || 0);
    });

    couponHistoryOrders.forEach((order) => {
      if (isCanceledOrderStatus(order?.estado)) {
        return;
      }

      const code = normalizeCouponCode(order?.cupon?.code);
      if (!code) {
        return;
      }

      counts[code] = Number(counts[code] || 0) + 1;
    });

    return counts;
  }, [archivedCouponUsage, couponHistoryOrders]);

  const couponUsageReady = couponHistoryReady && archivedCouponUsageReady;
  const welcomeCoupon = useMemo(
    () => normalizeStoreWelcomeCoupon(currentUser?.welcomeCoupon),
    [currentUser?.welcomeCoupon]
  );
  const welcomeCouponPersonalCoupon = useMemo(
    () => normalizeStoreCoupon(welcomeCoupon?.coupon || {}),
    [welcomeCoupon?.coupon]
  );
  const availableCoupons = useMemo(() => {
    const couponMap = new Map();

    coupons.forEach((coupon) => {
      const normalizedCoupon = normalizeStoreCoupon(coupon);
      if (normalizedCoupon.code) {
        couponMap.set(normalizedCoupon.code, normalizedCoupon);
      }
    });

    if (welcomeCouponPersonalCoupon.code) {
      couponMap.set(welcomeCouponPersonalCoupon.code, welcomeCouponPersonalCoupon);
    }

    return Array.from(couponMap.values());
  }, [coupons, welcomeCouponPersonalCoupon]);
  const welcomeCouponUsageCount = useMemo(
    () => Number(couponUsageByCode[normalizeCouponCode(welcomeCouponPersonalCoupon.code)] || 0),
    [couponUsageByCode, welcomeCouponPersonalCoupon.code]
  );
  const welcomeCouponStatus = useMemo(
    () => getStoreWelcomeCouponEffectiveStatus(welcomeCoupon, welcomeCouponUsageCount),
    [welcomeCoupon, welcomeCouponUsageCount]
  );
  const welcomeCouponExpiryLabel = useMemo(
    () => formatCouponExpiryLabel(welcomeCoupon?.expiresAt),
    [welcomeCoupon?.expiresAt]
  );

  const getCouponUsageMessage = (coupon) => {
    const assignedUserKey = String(coupon?.assignedUserKey || '').trim();
    if (assignedUserKey && (!currentUser?.key || currentUser.key !== assignedUserKey)) {
      return currentUser?.key
        ? 'Este cupon pertenece a otra cuenta.'
        : 'Inicia sesion para usar este cupon.';
    }

    const limit = normalizeCouponUsageLimit(coupon?.maxUsesPerUser || 0);
    if (limit <= 0) {
      return isStoreCouponExpired(coupon) ? 'Este cupon ya vencio.' : '';
    }

    if (!currentUser?.key) {
      return 'Inicia sesion para usar este cupon.';
    }

    if (isStoreCouponExpired(coupon)) {
      return 'Este cupon ya vencio.';
    }

    if (
      isStoreWelcomeCouponCoupon(coupon) &&
      normalizeCouponCode(coupon?.code) === normalizeCouponCode(welcomeCoupon?.coupon?.code) &&
      welcomeCouponStatus === 'used'
    ) {
      return 'Este cupon ya fue utilizado en tu cuenta.';
    }

    if (!couponUsageReady) {
      return 'Estamos revisando tus cupones. Intenta nuevamente en unos segundos.';
    }

    const usedCount = Number(couponUsageByCode[normalizeCouponCode(coupon?.code)] || 0);
    if (usedCount < limit) {
      return '';
    }

    return limit === 1
      ? 'Este cupon ya fue utilizado en tu cuenta.'
      : `Este cupon ya alcanzo su limite de ${limit} usos en tu cuenta.`;
  };

  const applyResolvedCoupon = (coupon, options = {}) => {
    const normalizedCoupon = normalizeStoreCoupon(coupon);
    const allowBelowMinimum = options.allowBelowMinimum === true;
    const silent = options.silent === true;

    if (!normalizedCoupon.code || normalizedCoupon.active === false) {
      setAppliedCoupon(null);
      if (!silent) {
        setCouponMessage('Cupon no encontrado o inactivo.');
      }
      return false;
    }

    if (isStoreCouponExpired(normalizedCoupon)) {
      setAppliedCoupon(null);
      if (!silent) {
        setCouponMessage('Este cupon ya vencio.');
      }
      return false;
    }

    if (
      !allowBelowMinimum &&
      normalizedCoupon.minimum > 0 &&
      originalProductTotal < normalizedCoupon.minimum
    ) {
      setAppliedCoupon(null);
      if (!silent) {
        setCouponMessage(`Este cupon aplica desde ${formatCurrency(normalizedCoupon.minimum)}.`);
      }
      return false;
    }

    const usageMessage = getCouponUsageMessage(normalizedCoupon);
    if (usageMessage) {
      setAppliedCoupon(null);
      if (!silent) {
        setCouponMessage(usageMessage);
      }
      return false;
    }

    const discount = calculateCouponDiscount(normalizedCoupon, originalProductTotal);
    if (!allowBelowMinimum && discount <= 0) {
      setAppliedCoupon(null);
      if (!silent) {
        setCouponMessage('Este cupon no genera descuento para este pedido.');
      }
      return false;
    }

    setAppliedCoupon(normalizedCoupon);
    setCouponInput(normalizedCoupon.code);
    if (!silent) {
      const nextBenefit = resolveStoreDiscountBenefit({
        items: cartItems,
        coupon: normalizedCoupon,
        couponDiscount: discount,
        customerDiscount: currentUser?.customerDiscount,
      });

      if (nextBenefit.source === STORE_DISCOUNT_SOURCE.COUPON) {
        setCouponMessage(`Cupon aplicado: -${formatCurrency(discount)}.`);
      } else if (nextBenefit.source === STORE_DISCOUNT_SOURCE.CUSTOMER) {
        setCouponMessage(
          `Tu ${nextBenefit.label.toLowerCase()} de ${nextBenefit.percent}% te ahorra mas. El cupon no se usara.`
        );
      } else {
        setCouponMessage('La promocion de los productos te ahorra mas. El cupon no se usara.');
      }
    }
    autoAppliedCouponRef.current = normalizedCoupon.code;
    return true;
  };

  const selectedRewardDefinition = useMemo(
    () =>
      storeRewards.find((reward) => reward.id === String(selectedRewardRedemption?.rewardId || '').trim()) || null,
    [selectedRewardRedemption?.rewardId, storeRewards]
  );

  const activePopupAds = useMemo(
    () => popupAds.filter((popupAd) => isStorePopupAdVisible(popupAd, currentTimeMs) &&
      isStorePopupTargetAvailable(popupAd, activeProducts)),
    [currentTimeMs, popupAds, activeProducts]
  );
  const popupViewerKey = useMemo(
    () => getStorePopupViewerKey(currentUser?.key),
    [currentUser?.key]
  );
  const hasBlockingWelcomeCoupon = ['available', 'claimed'].includes(welcomeCouponStatus);
  const storeAdsBlocked = isDashboard || catalogLoading || popupAdsLoading || mobileNavSection !== 'home' ||
    activeCategory !== 'todos' || Boolean(query.trim()) || searchFocused || selectedProduct ||
    checkoutOpen || ordersOpen || profileOpen || rewardsOpen || authSheetOpen || authLoading ||
    orderSuccessOpen || firstOrderGiftOpen || welcomeCouponOpen || storeClosedNoticeOpen ||
    branchSelectorOpen || cartCoverageNotice || pendingOrderUpdateReview || !online ||
    Boolean(goldClaimToken) || goldScannerOpen;
  const popupAdCandidate = useMemo(() => {
    if (hasBlockingWelcomeCoupon) {
      return null;
    }

    return (
      activePopupAds.find(
        (popupAd) =>
          canShowStorePopupAd(popupAdViewCounts, popupViewerKey, popupAd, currentTimeMs)
      ) || null
    );
  }, [activePopupAds, hasBlockingWelcomeCoupon, popupAdViewCounts, popupViewerKey, currentTimeMs]);
  const dailyPopupCampaignActive = activePopupAds.some(ad => ad.oncePerDay);
  useEffect(() => {
    if (!currentUser?.key) return;
    activePopupAds.filter(ad => ad.oncePerDay).forEach(ad => {
      syncStorePopupAdExposure({ viewerKey: popupViewerKey, ad }).catch(error => {
        console.warn('No se pudo sincronizar la frecuencia del anuncio.', error);
      });
    });
  }, [currentUser?.key, popupViewerKey, activePopupAds]);
  const boxAnnouncementPending = useBoxSalesAnnouncement({
    enabled: !storeAdsBlocked && !popupAdCandidate && !popupAdOpen && !dailyPopupCampaignActive && boxSalesProducts.length > 0 &&
      !popupAdSessionRef.current.endsWith(`:${boxAnnouncementDay()}`),
    user: currentUser,
    onShow: () => {
      popupAdSessionRef.current = `${popupViewerKey}:${BOX_ANNOUNCEMENT_ID}:${boxAnnouncementDay()}`;
      setOpenedPopupAdId(BOX_ANNOUNCEMENT_ID);
      setPopupAdOpen(true);
    },
  });
  const openedPopupAd = useMemo(
    () => openedPopupAdId === BOX_ANNOUNCEMENT_ID
      ? boxSalesProducts.length > 0 ? {
          id: BOX_ANNOUNCEMENT_ID, title: 'Ventas por caja', image: boxSalesProducts[0].image,
          targetCategory: BOX_CATEGORY_ID, ctaLabel: 'Ir a comprar', active: true,
        } : null
      : activePopupAds.find((popupAd) => popupAd.id === openedPopupAdId) || null,
    [boxSalesProducts, openedPopupAdId, activePopupAds]
  );
  const welcomeCouponHeroImage = useMemo(
    () => findWelcomeCouponHeroImage(catalog),
    [catalog]
  );

  const savedAddresses = useMemo(() => normalizeStoreAddresses(currentUser || {}), [currentUser]);
  const selectedSavedAddress = useMemo(
    () =>
      savedAddresses.find((address) => address.id === selectedSavedAddressId) ||
      savedAddresses.find((address) => address.predeterminada) ||
      savedAddresses[0] ||
      null,
    [savedAddresses, selectedSavedAddressId]
  );
  const savedDeliveryAddress = useMemo(
    () => createUserDeliveryDraft(selectedSavedAddress || currentUser),
    [currentUser, selectedSavedAddress]
  );
  const savedAddressCoverageQuote = useMemo(
    () =>
      calculateStoreDeliveryQuote({
        settings: activeDeliverySettings,
        destination: savedDeliveryAddress?.ubicacion,
        fulfillmentType: ORDER_FULFILLMENT_DELIVERY,
      }),
    [activeDeliverySettings, savedDeliveryAddress?.ubicacion]
  );
  const showSavedAddressCoverageWarning = Boolean(
    currentUser &&
    hasLocation(savedDeliveryAddress?.ubicacion) &&
    savedAddressCoverageQuote?.reason === 'out_of_coverage'
  );
  const savedAddressRouteQuote = useMemo(
    () => getRouteSanMartinQuote({ branch: selectedBranch, destination: savedDeliveryAddress?.ubicacion }),
    [savedDeliveryAddress?.ubicacion, selectedBranch]
  );
  const granadaRouteBranch = useMemo(
    () => storeBranches.find((branch) => branch.id === 'granada' && branch.active !== false) || null,
    [storeBranches]
  );
  useEffect(() => {
    if (currentUser && showSavedAddressCoverageWarning && savedAddressRouteQuote.available &&
        fulfillmentType === ORDER_FULFILLMENT_DELIVERY) {
      setFulfillmentType(ORDER_FULFILLMENT_ROUTE_SAN_MARTIN);
    }
  }, [currentUser, fulfillmentType, savedAddressRouteQuote.available, showSavedAddressCoverageWarning]);
  const activeDeliveryAddress = deliveryMode === 'otra' ? alternateDelivery : savedDeliveryAddress;
  useEffect(() => {
    setCartCoverageNotice(null);
  }, [currentUser?.key, selectedBranch?.id, activeDeliveryAddress?.ubicacion?.lat, activeDeliveryAddress?.ubicacion?.lng, fulfillmentType]);
  const routeSanMartinFlow = fulfillmentType === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN;
  useEffect(() => {
    if (storeBranchesReady && routeSanMartinFlow && !isRouteSanMartinEnabled(selectedBranch)) {
      setFulfillmentType(ORDER_FULFILLMENT_DELIVERY);
      setRouteSlotId('');
    }
  }, [storeBranchesReady, routeSanMartinFlow, selectedBranch]);
  const routeSlots = useMemo(() => getRouteSanMartinSlots(new Date(currentTimeMs), 14, {
    branch: selectedBranch, destination: activeDeliveryAddress?.ubicacion,
  }), [currentTimeMs, selectedBranch, activeDeliveryAddress?.ubicacion]);
  useEffect(() => {
    if (routeSlotId && !routeSlots.some((slot) => slot.id === routeSlotId)) setRouteSlotId('');
  }, [routeSlotId, routeSlots]);
  const routeSanMartinQuote = useMemo(
    () => getRouteSanMartinQuote({ branch: selectedBranch, destination: activeDeliveryAddress?.ubicacion }),
    [activeDeliveryAddress?.ubicacion, selectedBranch]
  );
  const deliveryQuote = useMemo(
    () => routeSanMartinFlow
      ? {
          ...routeSanMartinQuote,
          reason: routeSanMartinQuote.available ? 'ruta_san_martin' : 'out_of_coverage',
          isPickup: false,
          deliveryFree: routeSanMartinQuote.available,
          promotionLabel: 'Ruta San Martin - envio gratis',
          promotionType: 'ruta_san_martin',
          feeKey: 'ruta_san_martin',
        }
      : calculateStoreDeliveryQuote({
        settings: activeDeliverySettings,
        destination: activeDeliveryAddress?.ubicacion,
        fulfillmentType,
      }),
    [activeDeliveryAddress?.ubicacion, activeDeliverySettings, fulfillmentType, routeSanMartinFlow, routeSanMartinQuote]
  );
  const deliverySummary = useMemo(
    () => routeSanMartinFlow
      ? {
          title: 'Ruta San Martin',
          message: routeSanMartinQuote.available
            ? 'Envio gratis con entrega programada. Si pedis antes de las 10 p. m., podes elegir manana por la tarde.'
            : !routeSanMartinQuote.serviceEnabled ? ROUTE_SAN_MARTIN_PAUSED_MESSAGE
              : 'Esta direccion no pertenece a una zona activa de Ruta San Martin o no tiene un pin valido.',
          tone: routeSanMartinQuote.available ? 'active' : 'error',
        }
      : buildStoreDeliverySummary(deliveryQuote),
    [deliveryQuote, routeSanMartinFlow, routeSanMartinQuote.available, routeSanMartinQuote.serviceEnabled]
  );
  const storeOperationStatus = useMemo(
    () => getStoreOperationStatus(activeDeliverySettings),
    [activeDeliverySettings]
  );
  const storeClosedMessage = useMemo(
    () => buildStoreOperationClosedMessage(activeDeliverySettings),
    [activeDeliverySettings]
  );
  const storeOperationScheduleRows = useMemo(
    () => buildStoreOperationScheduleRows(activeDeliverySettings),
    [activeDeliverySettings]
  );
  const deliveryFeeAmount = useMemo(() => {
    if (!deliveryQuote?.available || deliveryQuote.isPickup) {
      return 0;
    }

    return Number(deliveryQuote.totalFee || 0);
  }, [deliveryQuote]);
  const approximateTotalAmount = useMemo(
    () => Number((discountedProductTotal + deliveryFeeAmount).toFixed(2)),
    [deliveryFeeAmount, discountedProductTotal]
  );
  const deliveryFreeActive = Boolean(deliveryQuote?.available && deliveryQuote?.deliveryFree) && !pickupFlow;
  useEffect(() => {
    if (isDashboard || !checkoutOpen || !currentUser?.key) return undefined;
    if (bacAvailability.userKey === currentUser.key && Date.now() - bacAvailability.checkedAt < 10 * 60 * 1000) return undefined;
    let active = true;
    fetchBacAvailability().then((result) => {
      if (active) setBacAvailability({ ...result, userKey: currentUser.key, checkedAt: Date.now() });
    });
    return () => { active = false; };
  }, [bacAvailability.checkedAt, bacAvailability.userKey, checkoutOpen, currentUser?.key, isDashboard]);
  const bacCheckout = useMemo(() => {
    if (isDashboard || bacAvailability.available !== true || !currentUser?.key || bacAvailability.userKey !== currentUser.key) {
      return null;
    }
    const slotDate = routeSanMartinFlow ? routeSlots.find((slot) => slot.id === routeSlotId)?.deliveryDate : '';
    return {
      maxScheduleDays: bacAvailability.maxScheduleDays,
      scheduleOk: bacScheduleAllowed(slotDate, bacManaguaDate(), bacAvailability.maxScheduleDays),
      reserve: computeBacReserve({ total: approximateTotalAmount, items: checkoutCartItems }, bacAvailability.marginPercent),
    };
  }, [approximateTotalAmount, bacAvailability, checkoutCartItems, currentUser?.key, isDashboard, routeSanMartinFlow, routeSlotId, routeSlots]);
  useEffect(() => {
    if (!bacCheckout && isBacOnlinePayment(customer.metodoPago)) {
      setCustomer((current) => ({ ...current, metodoPago: STORE_CASH_PAYMENT }));
    }
  }, [bacCheckout, customer.metodoPago]);
  const deliveryOriginalFeeAmount = useMemo(() => {
    if (!deliveryQuote?.available || deliveryQuote.isPickup) {
      return 0;
    }

    return Number(deliveryQuote.originalTotalFee ?? deliveryQuote.totalFee ?? 0);
  }, [deliveryQuote]);
  const estimatedRewardPoints = useMemo(
    () => calculateEarnedRewardPoints(discountedProductTotal, rewardSettings),
    [discountedProductTotal, rewardSettings]
  );

  useEffect(() => {
    if (!deliverySettingsReady) {
      return;
    }

    if (storeOperationStatus?.open !== false) {
      setStoreClosedNoticeOpen(false);
    }
  }, [deliverySettingsReady, storeOperationStatus?.open]);

  const cartCount = cartItems.length;

  useEffect(() => {
    if (!currentUser?.key) {
      setWelcomeCouponOpen(false);
      autoAppliedCouponRef.current = '';
      autoClaimingWelcomeCouponRef.current = '';
      return;
    }

    if (
      ['available', 'claimed'].includes(welcomeCouponStatus) &&
      welcomeCoupon?.coupon?.code
    ) {
      setWelcomeCouponOpen(true);
      return;
    }

    if (['used', 'expired'].includes(welcomeCouponStatus)) {
      setWelcomeCouponOpen(false);
    }
  }, [currentUser?.key, welcomeCoupon?.coupon?.code, welcomeCouponStatus]);

  useEffect(() => {
    if (!popupAdOpen) {
      return;
    }

    if (welcomeCouponOpen || (hasBlockingWelcomeCoupon && openedPopupAdId !== BOX_ANNOUNCEMENT_ID) || pendingOrderUpdateReview || orderSuccessOpen) {
      setPopupAdOpen(false);
      setOpenedPopupAdId('');
    }
  }, [hasBlockingWelcomeCoupon, welcomeCouponOpen, openedPopupAdId, orderSuccessOpen, pendingOrderUpdateReview, popupAdOpen]);

  useEffect(() => {
    if (!popupAdCandidate?.id || popupAdOpen || hasBlockingWelcomeCoupon || storeAdsBlocked || boxAnnouncementPending) {
      return;
    }

    if (pendingOrderUpdateReview || orderSuccessOpen) {
      return;
    }

    const sessionKey = `${popupViewerKey}:${popupAdCandidate.id}:${boxAnnouncementDay()}`;
    if (popupAdSessionRef.current) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const next = await claimStorePopupAd({ viewerKey: popupViewerKey, ad: popupAdCandidate,
          isEligible: () => !cancelled && !popupAdSessionRef.current && document.visibilityState !== 'hidden',
        });
        if (!next || cancelled) return;
        popupAdSessionRef.current = sessionKey;
        setOpenedPopupAdId(popupAdCandidate.id);
        setPopupAdOpen(true);
        setPopupAdViewCounts(next);
      } catch (error) {
        console.warn('No se pudo registrar el anuncio; la compra sigue disponible.', error);
      }
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [
    hasBlockingWelcomeCoupon,
    orderSuccessOpen,
    pendingOrderUpdateReview,
    popupAdCandidate?.id,
    popupAdOpen,
    popupViewerKey,
    storeAdsBlocked,
    boxAnnouncementPending,
  ]);

  useEffect(() => {
    if (!popupAdOpen) {
      return;
    }

    if (!openedPopupAd || !isStorePopupAdVisible(openedPopupAd, currentTimeMs)) {
      setPopupAdOpen(false);
      setOpenedPopupAdId('');
    }
  }, [currentTimeMs, openedPopupAd, popupAdOpen]);

  useEffect(() => {
    const welcomeCouponCode = normalizeCouponCode(welcomeCouponPersonalCoupon.code);
    if (!currentUser?.key || !welcomeCouponCode) {
      return;
    }

    if (!['available', 'claimed'].includes(welcomeCouponStatus)) {
      return;
    }

    if (
      appliedCoupon?.code ||
      originalProductTotal < Number(welcomeCouponPersonalCoupon.minimum || STORE_WELCOME_COUPON_MINIMUM)
    ) {
      return;
    }

    if (autoAppliedCouponRef.current === welcomeCouponCode) {
      return;
    }

    if (welcomeCouponStatus === 'available') {
      if (autoClaimingWelcomeCouponRef.current === welcomeCouponCode) {
        return;
      }

      autoClaimingWelcomeCouponRef.current = welcomeCouponCode;

      claimStoreWelcomeCoupon({
        userKey: currentUser.key,
        welcomeCoupon,
      })
        .then((claimedCoupon) => {
          const nextUser = {
            ...currentUser,
            welcomeCoupon: claimedCoupon,
          };
          setCurrentUser(nextUser);
          persistStoreSession(nextUser);
          applyResolvedCoupon(claimedCoupon.coupon, { silent: true });
        })
        .catch((error) => {
          console.error('No se pudo activar automaticamente el cupon de bienvenida:', error);
        })
        .finally(() => {
          if (autoClaimingWelcomeCouponRef.current === welcomeCouponCode) {
            autoClaimingWelcomeCouponRef.current = '';
          }
        });

      return;
    }

    applyResolvedCoupon(welcomeCouponPersonalCoupon, { silent: true });
  }, [
    appliedCoupon?.code,
    currentUser?.key,
    currentUser,
    originalProductTotal,
    welcomeCoupon,
    welcomeCouponPersonalCoupon,
    welcomeCouponStatus,
  ]);

  useEffect(() => {
    if (selectedRewardRedemption && !selectedRewardDefinition) {
      setSelectedRewardRedemption(null);
    }
  }, [selectedRewardDefinition, selectedRewardRedemption]);

  useEffect(() => {
    if (!orderSuccessOpen || !createdOrder) {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setOrderSuccessOpen(false);
      setOrdersOpen(true);
    }, 1500);

    return () => window.clearTimeout(timeoutId);
  }, [createdOrder, orderSuccessOpen]);

  const activeFilterSummary = useMemo(() => {
    if (catalogLoading && catalog.length === 0) {
      return {
        title: 'Cargando catalogo',
        subtitle: 'Estamos preparando los productos de la tienda.',
      };
    }

    const currentCategoryLabel = selectedCategory?.label || 'Todos';
    const currentSubcategoryLabel =
      activeSubcategory === 'todas' ? 'Todas las subcategorias' : activeSubcategory;
    const categoryCount =
      activeCategory === 'todos'
        ? activeProducts.length
        : Number(subcategoryProductCounts.todas || 0);

    return {
      title: currentCategoryLabel,
      subtitle:
        activeCategory === 'todos'
          ? `${filteredProducts.length} productos en el catalogo`
          : `${currentSubcategoryLabel} · ${categoryCount} productos en categoria`,
    };
  }, [
    activeCategory,
    activeProducts.length,
    activeSubcategory,
    filteredProducts.length,
    selectedCategory,
    subcategoryProductCounts,
  ]);

  const showCatalogSkeleton = catalogLoading && catalog.length === 0;
  const retailCatalogTitle = mobileNavSection === 'search'
    ? (isRetailBurgerSearch(deferredQuery) ? 'Hamburguesas' : 'Resultados')
    : activeSubcategory === 'todas' ? activeFilterSummary.title
      : orderedSubcategoryOptions.find((subcategory) => normalizeStorePriorityText(subcategory) === normalizeStorePriorityText(activeSubcategory)) || activeSubcategory;

  useEffect(() => {
    if (cartItems.length === 0) {
      setCheckoutOpen(false);
    }
  }, [cartItems.length]);

  useEffect(() => {
    if (cartItems.length === 0 && appliedCoupon) {
      setAppliedCoupon(null);
      setCouponInput('');
      setCouponMessage('');
    }
  }, [appliedCoupon, cartItems.length]);

  useEffect(() => {
    if (!appliedCoupon) {
      return;
    }

    const refreshedCoupon = availableCoupons.find((coupon) => coupon.code === appliedCoupon.code);
    if (!refreshedCoupon || refreshedCoupon.active === false) {
      setAppliedCoupon(null);
      setCouponMessage('Este cupon ya no esta disponible.');
      return;
    }

    const usageMessage = getCouponUsageMessage(refreshedCoupon);
    if (usageMessage) {
      setAppliedCoupon(null);
      setCouponMessage(usageMessage);
      return;
    }

    if (JSON.stringify(refreshedCoupon) !== JSON.stringify(appliedCoupon)) {
      setAppliedCoupon(refreshedCoupon);
    }
  }, [appliedCoupon, availableCoupons, couponUsageByCode, couponUsageReady, currentUser]);

  useEffect(() => {
    if (!appliedCoupon) {
      return;
    }

    if (appliedCoupon.minimum > 0 && originalProductTotal < appliedCoupon.minimum) {
      setCouponMessage(`Este cupon aplica desde ${formatCurrency(appliedCoupon.minimum)}.`);
      return;
    }

    if (couponDiscount > 0) {
      setCouponMessage(`Cupon aplicado: -${formatCurrency(couponDiscount)}.`);
    } else if (discountBenefit.source === STORE_DISCOUNT_SOURCE.CUSTOMER) {
      setCouponMessage(
        `Tu ${discountBenefit.label.toLowerCase()} de ${discountBenefit.percent}% te ahorra mas. El cupon no se usara.`
      );
    } else if (discountBenefit.source === STORE_DISCOUNT_SOURCE.PROMOTION) {
      setCouponMessage('La promocion de los productos te ahorra mas. El cupon no se usara.');
    }
  }, [appliedCoupon, couponDiscount, discountBenefit, originalProductTotal]);

  const showQuantityNotice = (message) => {
    setQuantityNotice(message);

    if (quantityNoticeTimeoutRef.current) {
      window.clearTimeout(quantityNoticeTimeoutRef.current);
    }

    quantityNoticeTimeoutRef.current = window.setTimeout(() => {
      setQuantityNotice('');
      quantityNoticeTimeoutRef.current = null;
    }, 2000);
  };

  const updateQuantity = (code, nextValue) => {
    const product = activeProducts.find((item) => item.code === code) || catalog.find((item) => item.code === code);
    const numericValue = Number(nextValue);

    if (!Number.isFinite(numericValue)) {
      showQuantityNotice('Ingresa una cantidad valida.');
      return;
    }

    if (!isValidQuantityStep(numericValue, product)) {
      showQuantityNotice(getQuantityRuleMessage(product));
    }

    const nextQuantity = clampQuantity(numericValue, product);
    const location = normalizeLocation(activeDeliveryAddress?.ubicacion);
    const noticeKey = cartCoverageNoticeKey({
      userKey: currentUser?.key, authUid: getCurrentAuthUser()?.uid,
      branchId: selectedBranch?.id, location, reason: deliveryQuote?.reason,
      fulfillmentType, previousQuantity: cart[code], nextQuantity,
      ready: !isDashboard && storeBranchesReady && deliverySettingsReady,
    });
    if (coverageNoticeGateRef.current(noticeKey)) {
      const candidates = storeBranches.filter(branch => branch.active !== false && branch.id !== selectedBranch?.id)
        .map(branch => {
          const quote = calculateStoreDeliveryQuote({ settings: getStoreBranchDeliverySettings(branch, deliverySettings), destination: location, fulfillmentType: ORDER_FULFILLMENT_DELIVERY });
          return { branch, quote, distanceKm: Number(quote.distanceKm) };
        }).filter(candidate => candidate.quote.available)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      setCartCoverageNotice({ location, nearest: candidates[0] || null });
    }
    setCart((current) => ({
      ...current,
      [code]: nextQuantity,
    }));
  };

  const updateCustomer = (field, value) => {
    setCustomer((current) => ({
      ...current,
      [field]: field === 'metodoPago' ? normalizeCheckoutPayment(value) : value,
      ...(field === 'metodoPago' && normalizeCheckoutPayment(value) !== STORE_CASH_PAYMENT
        ? { cambioPara: '' }
        : {}),
    }));
  };

  const applyCoupon = () => {
    const code = normalizeCouponCode(couponInput);
    if (!code) {
      setCouponMessage('Ingresa un codigo de cupon.');
      return;
    }

    const coupon = availableCoupons.find((item) => item.code === code);
    if (!coupon) {
      setAppliedCoupon(null);
      setCouponMessage('Cupon no encontrado o inactivo.');
      return;
    }

    applyResolvedCoupon(coupon);
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponMessage('');
  };

  const updateAuthForm = (field, value) => {
    setAuthForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const openAuthSheet = (mode = 'login', intent = '') => {
    setAuthMode(mode);
    setAuthProviderDraft(null);
    setAuthError('');
    setAuthNotice('');
    setPendingAuthIntent(intent);
    setAuthSheetOpen(true);
  };

  const browseCatalogAsGuest = () => {
    setAuthPromptDismissed(true);
    setAuthSheetOpen(false);
    if (pendingAuthIntent === 'checkout') {
      setCheckoutOpen(false);
    }
    setPendingAuthIntent('');
    setAuthProviderDraft(null);
    setAuthError('');
    setAuthNotice('');
  };

  const closeAuthSheet = ({ force = false } = {}) => {
    if (!force && !currentUser && !isDashboard) {
      return;
    }

    setAuthSheetOpen(false);
    setPendingAuthIntent('');
    setAuthProviderDraft(null);
    setAuthError('');
    setAuthNotice('');
  };

  const fillAddressFromLocation = (currentAddress, location, fallback) => {
    if (!shouldAutofillAddress(currentAddress)) {
      return currentAddress;
    }

    return String(location?.label || fallback || 'Ubicacion guardada desde el mapa').trim();
  };

  const resolveLocationWithAddress = async (location) => {
    const normalized = normalizeLocation(location);
    if (!normalized) {
      return null;
    }

    try {
      return (await reverseGeocodeLocation(normalized)) || normalized;
    } catch (error) {
      console.error('No se pudo resolver la direccion del punto:', error);
      return normalized;
    }
  };

  const captureAuthLocation = async () => {
    setAuthLocating(true);
    setAuthError('');

    try {
      const location = await resolveLocationWithAddress(await getBrowserLocation());
      updateAuthForm('ubicacion', location);
      updateAuthForm('direccion', fillAddressFromLocation(authForm.direccion, location));
    } catch (error) {
      console.error('No se pudo obtener ubicacion:', error);
      setAuthError('No pudimos tomar tu ubicacion. Activa permisos o ajusta el punto manualmente.');
    } finally {
      setAuthLocating(false);
    }
  };

  const updateAlternateDelivery = (field, value) => {
    setAlternateDelivery((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const captureAlternateLocation = async () => {
    setAlternateLocating(true);

    try {
      const location = await resolveLocationWithAddress(await getBrowserLocation());
      setAlternateDelivery((current) => ({
        ...current,
        ubicacion: location,
        direccion: fillAddressFromLocation(current.direccion, location),
      }));
    } catch (error) {
      console.error('No se pudo obtener ubicacion alterna:', error);
      alert('No pudimos tomar la ubicacion de entrega. Activa permisos o ajusta el punto manualmente.');
    } finally {
      setAlternateLocating(false);
    }
  };

  const persistStoreSession = (user) => {
    setCurrentUser(user);
    setCreatedOrder(null);
    setAuthPromptDismissed(true);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORE_SESSION_KEY, JSON.stringify(user));
    }
  };

  const clearStoreSession = async () => {
    setCartCoverageNotice(null);
    setCurrentUser(null);
    setCreatedOrder(null);
    setOrderSuccessOpen(false);
    setCustomerOrders([]);
    setRewardTransactions([]);
    setRewardAccount(normalizeStoreRewardAccount({}, ''));
    setSelectedRewardRedemption(null);
    setDeliveryMode('perfil');
    setAlternateDelivery(createEmptyDeliveryDraft());
    setOrdersOpen(false);
    setRewardsOpen(false);
    setRewardsReturnTarget('');
    setCheckoutOpen(false);
    setProfileOpen(false);
    setMobileNavSection('home');
    setAuthSheetOpen(false);
    setWelcomeCouponOpen(false);
    setAuthProviderDraft(null);
    setAuthPromptDismissed(allowsDirectGuestCatalog);
    setPendingAuthIntent('');
    autoAppliedCouponRef.current = '';
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORE_SESSION_KEY);
    }
    await signOutCurrentUser().catch(() => {});
  };

  useEffect(() => {
    if (isDashboard) {
      return undefined;
    }

    return onFirebaseAuthChange((authUser) => {
      if (authUser && (!currentUser || currentUser.key === authUser.uid)) {
        return;
      }

      if (!authUser && !currentUser) {
        if (!allowsDirectGuestCatalog) {
          setAuthSheetOpen(true);
        }
        return;
      }

      setCurrentUser(null);
      setCreatedOrder(null);
      setCustomerOrders([]);
      setRewardTransactions([]);
      setRewardAccount(normalizeStoreRewardAccount({}, ''));
      setSelectedRewardRedemption(null);
      setOrdersOpen(false);
      setRewardsOpen(false);
      setRewardsReturnTarget('');
      setProfileOpen(false);
      setMobileNavSection('home');
      setAuthPromptDismissed(allowsDirectGuestCatalog);
      setAuthSheetOpen(!allowsDirectGuestCatalog);
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(STORE_SESSION_KEY);
      }
    });
  }, [allowsDirectGuestCatalog, currentUser, isDashboard]);

  useEffect(() => {
    if (isDashboard || !currentUser?.key) {
      return undefined;
    }

    const userKey = currentUser.key;
    return onValue(
      ref(database, `storeUsers/${userKey}`),
      (snapshot) => {
        if (!snapshot.exists()) {
          setCurrentUser(null);
          setCreatedOrder(null);
          setCustomerOrders([]);
          setRewardTransactions([]);
          setRewardAccount(normalizeStoreRewardAccount({}, ''));
          setSelectedRewardRedemption(null);
          setOrdersOpen(false);
          setRewardsOpen(false);
          setRewardsReturnTarget('');
          setProfileOpen(false);
          setAuthPromptDismissed(allowsDirectGuestCatalog);
          setAuthSheetOpen(!allowsDirectGuestCatalog);
          if (typeof window !== 'undefined') {
            window.localStorage.removeItem(STORE_SESSION_KEY);
          }
          signOutCurrentUser().catch(() => {});
          return;
        }

        const storedUser = sanitizeStoreUser(snapshot.val(), userKey);
        setCurrentUser((current) => {
          if (!current || current.key !== userKey) {
            return current;
          }

          const nextUser = {
            ...current,
            ...storedUser,
          };
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(STORE_SESSION_KEY, JSON.stringify(nextUser));
          }
          return nextUser;
        });
      },
      (error) => {
        console.warn('No se pudo actualizar el perfil activo de tienda:', error);
      }
    );
  }, [allowsDirectGuestCatalog, currentUser?.key, isDashboard]);

  useEffect(() => {
    if (isDashboard || allowsDirectGuestCatalog) {
      return undefined;
    }

    if (currentUser) {
      if (!authPromptDismissed) {
        setAuthPromptDismissed(true);
      }
      return undefined;
    }

    if (authPromptDismissed || authSheetOpen) {
      return undefined;
    }

    const openTimer = window.setTimeout(() => {
      openAuthSheet('login', 'welcome');
    }, 280);

    return () => {
      window.clearTimeout(openTimer);
    };
  }, [allowsDirectGuestCatalog, authPromptDismissed, authSheetOpen, currentUser, isDashboard]);

  const cancelCustomerOrder = async (order) => {
    if (!order?.firebaseKey) {
      alert('No pudimos encontrar este pedido para anularlo.');
      return;
    }

    const confirmCancel = window.confirm(
      `Quieres anular el pedido #${formatOrderNumber(order)}?`
    );

    if (!confirmCancel) {
      return;
    }

    const nowMs = Date.now();
    const now = new Date().toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' });
    const cancelPayload = {
      estado: 'Cancelado',
      canceladoPor: 'Cliente tienda virtual',
      canceladoOrigen: 'cliente',
      canceladoDetalle: 'Anulado por cliente desde la tienda virtual',
      timestampCancelado: now,
      timestampCanceladoMs: nowMs,
      timestampFinalizado: nowMs,
      timestamp: nowMs,
    };

    try {
      await update(ref(database, `orders/${order.firebaseKey}`), cancelPayload);
      if (order?.firstOrderReward?.reservationId) {
        await releaseFirstOrderReward({
          reservationId: order.firstOrderReward.reservationId,
        }).catch((releaseError) => {
          console.warn('La devolucion de inventario de la regalia quedo pendiente:', releaseError);
        });
      }
      setCreatedOrder((current) =>
        isSameStoreCustomerOrder(current, order) ? { ...current, ...cancelPayload } : current
      );
    } catch (error) {
      console.error('Error anulando pedido virtual:', error);
      alert('No se pudo anular el pedido. Intenta escribirnos por WhatsApp.');
    }
  };

  const handleStoreLogin = async (event) => {
    event.preventDefault();
    if (authAttemptRef.current) return;
    authAttemptRef.current = true;
    setAuthLoading(true);
    setAuthError('');
    setAuthNotice('');

    try {
      const credentials = resolveStoreLoginCredentials(authForm.email);
      const user = await loginStoreUser({
        email: credentials.email,
        telefono: credentials.telefono,
        password: authForm.password,
      });
      setAuthProviderDraft(null);
      persistStoreSession(user);
      const nextIntent = pendingAuthIntent;
      closeAuthSheet({ force: true });
      if (nextIntent === 'orders') {
        setOrdersOpen(true);
      }
      setAuthForm((current) => ({
        ...current,
        password: '',
        confirmPassword: '',
      }));
    } catch (error) {
      console.error('Error iniciando sesion de tienda:', error?.code || 'unknown');
      if (error.code === 'PROFILE_REQUIRED') {
        const authUser = error.authUser || {};
        setAuthProviderDraft({ provider: 'password', uid: authUser.uid });
        setAuthMode('register');
        setAuthForm((current) => ({
          ...current,
          nombre: authUser.nombre || current.nombre,
          email: authUser.email || current.email,
          telefono: authUser.telefono || current.telefono,
          password: '',
          confirmPassword: '',
        }));
        setAuthError('Tu cuenta ya existe, pero faltan datos de direccion y mapa. Completa el registro para terminarla.');
      } else {
        setAuthError(getStoreLoginErrorMessage(error) || 'Correo, telefono o contrasena incorrectos.');
      }
    } finally {
      authAttemptRef.current = false;
      setAuthLoading(false);
    }
  };

  const handleStorePasswordReset = async () => {
    const credentials = resolveStoreLoginCredentials(authForm.email);
    const email = String(credentials.email || '').trim();

    if (!email) {
      setAuthNotice('');
      setAuthError('Para recuperar tu contrasena, escribe tu correo electronico.');
      return;
    }

    setAuthLoading(true);
    setAuthError('');
    setAuthNotice('');

    try {
      await requestStorePasswordReset({ email });
      setAuthNotice('Te enviamos un correo para recuperar tu contrasena. Revisa tambien spam o promociones.');
    } catch (error) {
      console.error('Error enviando recuperacion de contrasena:', error);
      if (error.code === 'EMAIL_REQUIRED') {
        setAuthError('Para recuperar tu contrasena, escribe tu correo electronico.');
      } else {
        setAuthError('No pudimos enviar la recuperacion. Revisa el correo e intenta de nuevo.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleStoreSocialLogin = async (provider) => {
    if (authAttemptRef.current) return;
    authAttemptRef.current = true;
    setAuthLoading(true);
    setAuthError('');
    setAuthNotice('');

    try {
      const user = await (provider === 'apple' ? loginStoreUserWithApple() : loginStoreUserWithGoogle());
      setAuthProviderDraft(null);
      persistStoreSession(user);
      const nextIntent = pendingAuthIntent;
      closeAuthSheet({ force: true });
      if (nextIntent === 'orders') {
        setOrdersOpen(true);
      }
    } catch (error) {
      console.error('Error iniciando sesion:', provider, error?.code || 'unknown');
      if (error.code === 'PROFILE_REQUIRED') {
        const authUser = error.authUser || {};
        setAuthProviderDraft({ provider, uid: authUser.uid });
        setAuthMode('register');
        setAuthForm((current) => ({
          ...current,
          nombre: authUser.nombre || current.nombre,
          email: authUser.email || current.email,
          password: '',
          confirmPassword: '',
        }));
        setAuthError('Completa telefono, direccion y punto del mapa para terminar tu cuenta.');
      } else {
        setAuthError(getStoreLoginErrorMessage(error) || (provider === 'apple' ? getAppleAuthErrorMessage(error) : getGoogleAuthErrorMessage(error)));
      }
    } finally {
      authAttemptRef.current = false;
      setAuthLoading(false);
    }
  };

  const handleStoreRegister = async (event) => {
    event.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    setAuthNotice('');
    const isExistingAuthProfileCompletion = Boolean(authProviderDraft?.uid);

    if (!isExistingAuthProfileCompletion && authForm.password !== authForm.confirmPassword) {
      setAuthLoading(false);
      setAuthError('Las contrasenas no coinciden.');
      return;
    }

    if (!isExistingAuthProfileCompletion && String(authForm.password || '').trim().length < 6) {
      setAuthLoading(false);
      setAuthError('La contrasena debe tener al menos 6 caracteres.');
      return;
    }

    if (!hasLocation(authForm.ubicacion)) {
      setAuthLoading(false);
      setAuthError('Debes guardar el punto exacto en el mapa antes de crear la cuenta.');
      return;
    }

    if (!String(authForm.nombreDireccion || '').trim()) {
      setAuthLoading(false);
      setAuthError('Escribe un nombre para guardar la direccion, por ejemplo Casa o Casa de mama.');
      return;
    }

    try {
      const user = isExistingAuthProfileCompletion
        ? await completeExistingStoreUserProfile({
            ...authForm,
            provider: authProviderDraft?.provider || 'password',
          })
        : await registerStoreUser(authForm);
      setAuthProviderDraft(null);
      persistStoreSession(user);
      const nextIntent = pendingAuthIntent;
      closeAuthSheet({ force: true });
      if (nextIntent === 'orders') {
        setOrdersOpen(true);
      }
      setAuthForm({ ...EMPTY_STORE_AUTH_FORM });
    } catch (error) {
      console.error('Error registrando usuario de tienda:', error);
      if (error.code === 'USER_EXISTS') {
        setAuthError('Ese correo ya tiene cuenta. Inicia sesion.');
        setAuthMode('login');
      } else if (error.code === 'LOCATION_REQUIRED') {
        setAuthError('La ubicacion exacta en el mapa es obligatoria.');
      } else {
        setAuthError('Completa nombre, correo, telefono, direccion y el punto exacto del mapa.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleProfileSave = async (profile) => {
    if (!currentUser) {
      return;
    }

    setSubmitting(true);
    try {
      const nextUser = await updateStoreUserProfile(currentUser, profile);
      persistStoreSession(nextUser);
      setProfileOpen(false);
    } catch (error) {
      console.error('Error actualizando perfil:', error);
      alert(
        error.code === 'LOCATION_REQUIRED'
          ? 'Debes guardar la ubicacion exacta del mapa para actualizar tu perfil.'
          : 'No se pudo actualizar tu perfil.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccountDeletionRequest = async (reason = '') => {
    if (!currentUser) {
      throw new Error('Debes iniciar sesion para solicitar la eliminacion.');
    }

    setSubmitting(true);
    try {
      await requestStoreAccountDeletion(currentUser, reason);
      window.alert(
        'Recibimos tu solicitud. Cerraremos la sesion y procesaremos la eliminacion de tu cuenta en un plazo de hasta 30 dias.'
      );
      await clearStoreSession();
    } catch (error) {
      console.error('No se pudo solicitar la eliminacion de cuenta:', error);
      window.alert(
        error?.code === 'AUTH_REQUIRED'
          ? 'Por seguridad, inicia sesion nuevamente antes de solicitar la eliminacion.'
          : 'No pudimos registrar la solicitud. Tambien puedes solicitarla desde tienda.sanmartinsr.com/eliminar-cuenta.'
      );
      throw error;
    } finally {
      setSubmitting(false);
    }
  };

  const openProduct = (product, options = {}) => {
    const currentQuantity = Number(cart[product.code] || 0);
    const shouldStartWithMinimum = (options.prefillMinimum || !isDashboard) && currentQuantity <= 0;
    setSelectedProduct(product);
    setSelectedProductQuantity(shouldStartWithMinimum ? getMinQuantity(product) : currentQuantity);
  };

  const copyPublicLink = async () => {
    try {
      await navigator.clipboard.writeText(publicStoreUrl);
      alert('Enlace copiado.');
    } catch (error) {
      console.error('No se pudo copiar el enlace:', error);
      alert(publicStoreUrl);
    }
  };

  const scrollToStoreRef = (targetRef) => {
    if (typeof window === 'undefined') {
      return;
    }

    const targetNode = targetRef?.current;
    if (!targetNode) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const targetTop = targetNode.getBoundingClientRect().top + window.scrollY - STORE_MOBILE_SCROLL_OFFSET;
    window.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  };

  const openStoreGroupCatalog = (section = {}) => {
    const targetCategory = String(section?.targetCategory || section?.category || '').trim();
    const targetSubcategory = String(section?.targetSubcategory || section?.subcategory || '').trim();

    if (!targetCategory) {
      return;
    }

    setMobileNavSection('catalog');
    setQuery('');
    setActiveCategory(targetCategory);
    setActiveSubcategory(targetCategory === 'todos' ? 'todas' : targetSubcategory || 'todas');

    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        scrollToStoreRef(filtersPanelRef);
      }, 80);
    }
  };

  const openPopupAdTarget = () => {
    const targetProduct = getStorePopupTargetProduct(openedPopupAd, activeProducts);
    const targetCategory = String(openedPopupAd?.targetCategory || '').trim();
    const targetSubcategory = String(openedPopupAd?.targetSubcategory || '').trim();

    setPopupAdOpen(false);
    setOpenedPopupAdId('');

    if (openedPopupAd?.targetProductCode) {
      if (targetProduct) openProduct(targetProduct);
      else setQuantityNotice('Este producto ya no esta disponible en esta sucursal.');
      return;
    }

    if (!targetCategory) {
      return;
    }

    setQuery('');
    setActiveCategory(targetCategory);
    setActiveSubcategory(targetSubcategory || 'todas');
    setMobileNavSection('catalog');

    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        scrollToStoreRef(filtersPanelRef);
      }, 80);
    }
  };

  const openCustomerOrders = () => {
    if (!currentUser) {
      openAuthSheet('login', 'orders');
      return;
    }

    if (showMobileBottomNav) {
      setOrdersOpen(false);
      setProfileOpen(false);
      setRewardsOpen(false);
      setMobileNavSection('activity');
      scrollToStoreRef(pageTopRef);
      return;
    }

    setOrdersOpen(true);
  };

  const openProfilePanel = (view = 'information') => {
    if (currentUser) {
      setProfileView(typeof view === 'string' ? view : 'information');
      setProfileOpen(true);
      return;
    }

    openAuthSheet('login', 'guest');
  };

  const openBranchSelector = () => {
    setBranchSelectorMode('list');
    setNearestBranchCandidate(null);
    setBranchSelectorOpen(true);

    if (!branchLocation && !branchLocating) {
      setBranchLocating(true);
      getBrowserLocation()
        .then((location) => {
          if (location) {
            setBranchLocation(location);
          }
        })
        .catch(() => {})
        .finally(() => setBranchLocating(false));
    }
  };

  const selectStoreBranch = (branch, options = {}) => {
    if (!branch?.id) {
      return;
    }

    const changingBranch = branch.id !== selectedBranch?.id;
    const hasCartProducts = Object.values(cart).some((quantity) => Number(quantity || 0) > 0);
    if (
      changingBranch &&
      hasCartProducts &&
      options.skipConfirmation !== true &&
      typeof window !== 'undefined' &&
      !window.confirm('Al cambiar de tienda limpiaremos el carrito actual. ¿Deseas continuar?')
    ) {
      return;
    }

    if (changingBranch) {
      setSelectedBranchId(branch.id);
      setFulfillmentType(ORDER_FULFILLMENT_DELIVERY);
      setRouteSlotId('');
      setCart({});
      setAppliedCoupon(null);
      setCouponInput('');
      setCouponMessage('');
      setSelectedRewardRedemption(null);
      setSelectedProduct(null);
      setActiveCategory('todos');
      setActiveSubcategory('todas');
      setQuery('');

      if (typeof window !== 'undefined' && !window.Capacitor?.isNativePlatform?.()) {
        const nextPath = buildStoreBranchPath(branch.id);
        window.history.replaceState(window.history.state, '', `${nextPath}${window.location.search}${window.location.hash}`);
      }
    }

    setNearestBranchCandidate(null);
    setBranchSelectorOpen(false);
  };

  const keepCurrentBranchForAlternateAddress = () => {
    setDeliveryMode('otra');
    setNearestBranchCandidate(null);
    setBranchSelectorOpen(false);
  };

  const dismissOrderSuccess = () => {
    setOrderSuccessOpen(false);
    if (createdOrder) {
      if (isDashboard) setOrdersOpen(true);
      else {
        setOrdersOpen(false);
        setMobileNavSection('activity');
        setRetailOrderId(String(createdOrder.firebaseKey || createdOrder.id));
      }
    }
  };

  // Opened right after creating a BAC order, or from the order card to pay or
  // switch method. Leaving it shows the order, which keeps the same options.
  const openBacPayment = useCallback((order, mode = 'pay') => {
    if (order?.firebaseKey) setBacSheet({ order, mode });
  }, []);
  const closeBacSheet = (reason) => {
    const order = bacSheet?.order;
    setBacSheet(null);
    if (!order || reason === 'home' || isDashboard) return;
    setOrdersOpen(false);
    setMobileNavSection('activity');
    setRetailOrderId(String(order.firebaseKey || order.id));
  };

  const acceptPendingOrderUpdate = () => {
    if (!pendingOrderUpdateReview) {
      return;
    }

    const ackKey = buildStoreOrderUpdateAckKey(pendingOrderUpdateReview);
    const revision = getStoreOrderUpdateRevision(pendingOrderUpdateReview);
    if (!ackKey || !revision) {
      return;
    }

    setAcceptedOrderUpdateRevisions((current) => {
      const next = {
        ...(current || {}),
        [ackKey]: revision,
      };
      writeStoreOrderUpdateAcknowledgements(next);
      return next;
    });
    setDismissedOrderUpdateRevision('');
  };

  const handleRejectPendingOrderUpdate = () => {
    if (!pendingOrderUpdateReview) {
      return;
    }

    const revision = getStoreOrderUpdateRevision(pendingOrderUpdateReview);
    if (revision) {
      setDismissedOrderUpdateRevision(revision);
    }
  };

  const handleClaimWelcomeCoupon = async () => {
    if (!currentUser?.key || !welcomeCoupon) {
      setWelcomeCouponOpen(false);
      return;
    }

    setWelcomeCouponActionBusy(true);

    try {
      const claimedCoupon = await claimStoreWelcomeCoupon({
        userKey: currentUser.key,
        welcomeCoupon,
      });

      const nextUser = {
        ...currentUser,
        welcomeCoupon: claimedCoupon,
      };

      persistStoreSession(nextUser);
      setWelcomeCouponOpen(false);

      if (
        Number(originalProductTotal || 0) >= Number(claimedCoupon.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM)
      ) {
        applyResolvedCoupon(claimedCoupon.coupon);
      } else {
        setCouponInput(claimedCoupon.coupon.code || '');
        setCouponMessage(getWelcomeCouponCartMessage(claimedCoupon, originalProductTotal));
      }
    } catch (error) {
      console.error('No se pudo activar el cupon de bienvenida:', error);
      alert('No pudimos activar tu cupon en este momento. Intenta nuevamente.');
    } finally {
      setWelcomeCouponActionBusy(false);
    }
  };

  const openRewardsPanel = (options = {}) => {
    if (!currentUser) {
      openAuthSheet('login', 'rewards');
      return;
    }

    const shouldCloseCheckout = options.closeCheckout === true;
    setGoldView('rewards');
    const nextReturnTarget = shouldCloseCheckout ? 'checkout' : '';
    setRewardsReturnTarget(nextReturnTarget);
    if (shouldCloseCheckout) {
      setCheckoutOpen(false);
    }
    setRewardsOpen(true);
  };

  const closeGoldClaim = () => {
    clearPendingGoldClaim();
    setGoldClaimToken('');
    // A visitor who came only for the QR gets the usual welcome afterwards.
    if (!currentUser && !allowsDirectGuestCatalog && mode !== 'dashboard') setAuthPromptDismissed(false);
  };

  const openMembershipFromGoldClaim = () => {
    clearPendingGoldClaim();
    setGoldClaimToken('');
    openRewardsPanel();
  };

  const openGoldClaimFromScanner = useCallback((token) => {
    savePendingGoldClaim(token);
    setGoldScannerOpen(false);
    setGoldClaimToken(token);
  }, []);

  const closeRewardsPanel = () => {
    const shouldReturnToCheckout = rewardsReturnTarget === 'checkout';
    setRewardsOpen(false);
    setRewardsReturnTarget('');
    if (shouldReturnToCheckout) {
      setCheckoutOpen(true);
    }
  };

  const retailHomeBusy = submitting || authLoading || rewardActionBusy || welcomeCouponActionBusy;
  const goToRetailHome = () => {
    if (retailHomeBusy) return;
    setCartCoverageNotice(null);
    setRewardsReturnTarget('');
    setNearestBranchCandidate(null);
    retailHome();
  };

  useEffect(() => {
    if (quickTarget !== 'promotions' || mobileNavSection !== 'home') return undefined;
    const frame = requestAnimationFrame(() => {
      const section = pageTopRef.current?.querySelector('[data-retail-promotions="true"]');
      if (section) {
        section.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
        section.querySelector('h3')?.focus({ preventScroll: true });
      }
      setQuickTarget('');
    });
    return () => cancelAnimationFrame(frame);
  }, [quickTarget, mobileNavSection]);

  const handleMobileBottomNav = (target) => {
    const closeMobilePanels = () => {
      setOrdersOpen(false);
      setProfileOpen(false);
      setRewardsOpen(false);
    };

    if (target === 'home') {
      goToRetailHome();
      return;
    }

    if (target === 'categories') {
      closeMobilePanels();
      setMobileNavSection('categories');
      scrollToStoreRef(pageTopRef);
      return;
    }

    if (target === 'activity') {
      openCustomerOrders();
      return;
    }

    if (target === 'profile') {
      if (!currentUser) {
        openAuthSheet('login', 'guest');
        return;
      }

      closeMobilePanels();
      setMobileNavSection('profile');
      scrollToStoreRef(pageTopRef);
    }
  };

  const openMobileFilteredCatalog = () => {
    setMobileNavSection('catalog');

    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        scrollToStoreRef(filtersPanelRef);
      }, 80);
    }
  };

  const handleMobileCategorySelect = (category = {}) => {
    const nextCategory = String(category.id || 'todos').trim() || 'todos';
    setActiveCategory(nextCategory);
    setActiveSubcategory('todas');
    setQuery('');
    openMobileFilteredCatalog();
  };

  const handleStoreSearch = (value) => {
    setQuery(value);
    if (!isDashboard) {
      setActiveCategory('todos');
      setActiveSubcategory('todas');
      setMobileNavSection('search');
    }
  };

  const handleMobileSubcategorySelect = (subcategory) => {
    setActiveSubcategory(subcategory);
    openMobileFilteredCatalog();
  };

  const handleSelectReward = (reward, selection = {}) => {
    if (!currentUser) {
      openAuthSheet('login', 'rewards');
      return;
    }

    const selectedSnapshot = buildStoreRewardRedemptionSnapshot(reward, selection, activeProducts);
    const shouldReturnToCheckout = rewardsReturnTarget === 'checkout';
    setSelectedRewardRedemption(selectedSnapshot);
    setRewardsOpen(false);
    setRewardsReturnTarget('');
    if (shouldReturnToCheckout) {
      setCheckoutOpen(true);
    }
  };

  const clearSelectedReward = () => {
    setSelectedRewardRedemption(null);
  };

  const openFirstOrderGiftSelector = (notice = '') => {
    if (notice) setFirstOrderGiftNotice(notice);
    setFirstOrderGiftCelebrate(false);
    setFirstOrderGiftOpen(true);
  };

  const selectFirstOrderGift = (item) => {
    setSelectedFirstOrderGift(item);
    setFirstOrderGiftNotice('Tu regalo quedo seleccionado y se agregara al pedido por C$0.00.');
    window.navigator?.vibrate?.(14);
  };

  const submitOrder = async (event) => {
    event?.preventDefault?.();

    if (routeSanMartinFlow && !isRouteSanMartinEnabled(selectedBranch)) {
      alert(ROUTE_SAN_MARTIN_PAUSED_MESSAGE);
      return;
    }

    if (selectedBranch?.acceptingOrders === false) {
      alert(`${selectedBranch.name} tiene los pedidos pausados temporalmente. Elige otra tienda para continuar.`);
      openBranchSelector();
      return;
    }

    if (!storeOperationStatus.open && !routeSanMartinFlow) {
      setStoreClosedNoticeOpen(true);
      return;
    }

    if (!currentUser) {
      openAuthSheet('login', 'checkout');
      return;
    }

    if (cartItems.length === 0) {
      alert('Agrega al menos un producto.');
      return;
    }

    if (!pickupFlow && (!activeDeliveryAddress.direccion.trim() || !hasLocation(activeDeliveryAddress.ubicacion))) {
      if (deliveryMode === 'perfil') {
        alert('Completa tu direccion y guarda el punto exacto del mapa antes de enviar el pedido.');
        setProfileOpen(true);
      } else {
        alert('Completa la direccion alterna y guarda el punto exacto del mapa antes de enviar el pedido.');
      }
      return;
    }

    if (!pickupFlow && !deliveryQuote?.available) {
      alert(deliverySummary.message || 'No pudimos calcular el servicio a domicilio para este pedido.');
      return;
    }

    const routeSchedule = routeSanMartinFlow ? getRouteSanMartinSchedule(new Date(), routeSlotId, {
      branch: selectedBranch, destination: activeDeliveryAddress?.ubicacion,
    }) : null;
    if (routeSanMartinFlow && !routeSchedule?.slotId) {
      alert('Selecciona una franja disponible de Ruta San Martin. La tarde de manana se habilita si pedis antes de las 10 p. m.');
      return;
    }
    if (routeSanMartinFlow && getRouteSanMartinShortfall(discountedProductTotal) > 0) {
      alert(`Ruta San Martin requiere ${formatCurrency(ROUTE_SAN_MARTIN_MINIMUM_CORDOBAS)} en productos despues de descuentos.`);
      return;
    }
    if (isBacOnlinePayment(normalizeCheckoutPayment(customer.metodoPago))) {
      if (!bacCheckout) {
        alert('El pago con tarjeta en linea no esta disponible ahora. Elegi otro metodo de pago.');
        return;
      }
      if (!bacScheduleAllowed(routeSchedule?.deliveryDate, bacManaguaDate(), bacCheckout.maxScheduleDays)) {
        alert(`La tarjeta en linea es para entregas de hoy a ${bacCheckout.maxScheduleDays} dias. Elegi otra fecha u otro metodo de pago.`);
        return;
      }
    }

    let checkoutFirstOrderEligibility = firstOrderEligibility;
    if (firstOrderCampaign) {
      try {
        checkoutFirstOrderEligibility = await checkFirstOrderRewardEligibility({
          campaignId: firstOrderCampaign.id,
          branchId: selectedBranch.id,
        });
        setFirstOrderEligibility(checkoutFirstOrderEligibility);
      } catch (error) {
        console.warn('No se pudo verificar el regalo antes del checkout:', error);
      }
    }

    if (
      checkoutFirstOrderEligibility?.eligible === true &&
      firstOrderProgress.currentTier &&
      availableFirstOrderGifts.length > 0 &&
      !selectedFirstOrderGift
    ) {
      openFirstOrderGiftSelector(
        'No olvides tu regalo. Ya lo desbloqueaste: elige uno antes de terminar tu pedido.'
      );
      return;
    }

    let resolvedAppliedCoupon = appliedCoupon ? normalizeStoreCoupon(appliedCoupon) : null;
    let resolvedWelcomeCouponRecord = welcomeCoupon;

    if (
      !resolvedAppliedCoupon &&
      currentUser?.key &&
      ['available', 'claimed'].includes(welcomeCouponStatus)
    ) {
      const checkoutWelcomeCoupon = normalizeStoreCoupon(welcomeCoupon?.coupon || {});
      const welcomeMinimum = Number(
        checkoutWelcomeCoupon.minimum ||
          welcomeCoupon?.minimumPurchase ||
          STORE_WELCOME_COUPON_MINIMUM
      );

      if (checkoutWelcomeCoupon.code && originalProductTotal >= welcomeMinimum) {
        if (welcomeCouponStatus === 'available') {
          try {
            const claimedCoupon = await claimStoreWelcomeCoupon({
              userKey: currentUser.key,
              welcomeCoupon,
            });

            if (claimedCoupon?.coupon?.code) {
              resolvedWelcomeCouponRecord = claimedCoupon;
              resolvedAppliedCoupon = normalizeStoreCoupon(claimedCoupon.coupon);
              const nextUser = {
                ...currentUser,
                welcomeCoupon: claimedCoupon,
              };
              setCurrentUser(nextUser);
              persistStoreSession(nextUser);
            }
          } catch (claimError) {
            console.warn('No se pudo reclamar automaticamente el cupon de bienvenida.', claimError);
          }
        } else {
          resolvedAppliedCoupon = checkoutWelcomeCoupon;
        }

        if (resolvedAppliedCoupon?.code) {
          applyResolvedCoupon(resolvedAppliedCoupon, { silent: true });
        }
      }
    }

    if (resolvedAppliedCoupon) {
      const usageMessage = getCouponUsageMessage(resolvedAppliedCoupon);
      if (usageMessage) {
        setAppliedCoupon(null);
        setCouponMessage(usageMessage);
        alert(usageMessage);
        return;
      }
    }

    const checkoutDiscountBenefit = resolveStoreDiscountBenefit({
      items: cartItems,
      coupon: resolvedAppliedCoupon,
      couponDiscount: calculateCouponDiscount(resolvedAppliedCoupon, originalProductTotal),
      customerDiscount: currentUser?.customerDiscount,
    });
    const checkoutItems = buildStoreCheckoutItems(cartItems, checkoutDiscountBenefit);
    const checkoutSubtotal = checkoutDiscountBenefit.checkoutSubtotal;
    const checkoutOrderDiscount = checkoutDiscountBenefit.orderLevelDiscount;
    const checkoutProductTotal = checkoutDiscountBenefit.finalSubtotal;
    if (routeSanMartinFlow && getRouteSanMartinShortfall(checkoutProductTotal) > 0) {
      alert(`Ruta San Martin requiere ${formatCurrency(ROUTE_SAN_MARTIN_MINIMUM_CORDOBAS)} en productos despues de descuentos.`);
      return;
    }
    const checkoutTotal = Number((checkoutProductTotal + deliveryFeeAmount).toFixed(2));
    const winningCoupon =
      checkoutDiscountBenefit.source === STORE_DISCOUNT_SOURCE.COUPON
        ? resolvedAppliedCoupon
        : null;

    setSubmitting(true);

    let reservedReward = null;
    let reservedFirstOrderReward = null;
    let createdOrderKey = '';

    try {
      const paymentMethod = normalizeCheckoutPayment(customer.metodoPago);
      const cashChangeText = String(customer.cambioPara || '').trim();
      const checkoutNotes = [
        notes.trim(),
        paymentMethod === STORE_CASH_PAYMENT && cashChangeText
          ? `Necesito cambio para: ${cashChangeText}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
      const fullAddress = activeDeliveryAddress.referencia
        ? `${activeDeliveryAddress.direccion} | Ref: ${activeDeliveryAddress.referencia}`
        : activeDeliveryAddress.direccion;

      if (selectedRewardRedemption && !selectedRewardDefinition) {
        throw new Error('El premio seleccionado ya no esta disponible.');
      }

      if (selectedRewardDefinition) {
        setRewardActionBusy(true);
        reservedReward = await reserveStoreRewardPoints({
          userKey: currentUser.key,
          reward: selectedRewardDefinition,
          selection: {
            choices: selectedRewardRedemption?.choiceSelections || {},
          },
          catalog: activeProducts,
          cartAmount: checkoutProductTotal,
          settings: rewardSettings,
        });
      }

      if (
        checkoutFirstOrderEligibility?.eligible === true &&
        selectedFirstOrderGift &&
        firstOrderCampaign &&
        firstOrderProgress.currentTier
      ) {
        reservedFirstOrderReward = await reserveFirstOrderReward({
          campaignId: firstOrderCampaign.id,
          tierId: firstOrderProgress.currentTier.id,
          itemId: selectedFirstOrderGift.id,
          eligibleSubtotal: originalProductTotal,
          branchId: selectedBranch.id,
        });
      }

      const order = await onCreateOrder(
        {
          cliente: currentUser.nombre,
          clienteCodigo: currentUser.codigo,
          clienteFirebaseKey: currentUser.clientKey,
          storeUserKey: currentUser.key,
          direccion: pickupFlow ? `Pickup en ${selectedBranch.name}` : fullAddress,
          telefono: currentUser.telefono,
          referencia: pickupFlow ? '' : activeDeliveryAddress.referencia,
          ubicacion: pickupFlow ? null : activeDeliveryAddress.ubicacion,
          items: checkoutItems,
          subtotalEstimado: checkoutSubtotal,
          descuentoCupon: checkoutOrderDiscount,
          discountBenefit: buildStoreDiscountSnapshot(checkoutDiscountBenefit),
          deliveryFee: deliveryFeeAmount,
          deliveryFeeOriginal: pickupFlow ? 0 : deliveryOriginalFeeAmount,
          deliveryFeeBase: pickupFlow ? 0 : Number(deliveryQuote?.baseFee || 0),
          deliveryFeeTax: pickupFlow ? 0 : Number(deliveryQuote?.taxAmount || 0),
          deliveryFeeBaseOriginal: pickupFlow ? 0 : Number(deliveryQuote?.originalBaseFee ?? deliveryQuote?.baseFee ?? 0),
          deliveryFeeTaxOriginal: pickupFlow ? 0 : Number(deliveryQuote?.originalTaxAmount ?? deliveryQuote?.taxAmount ?? 0),
          deliveryFree: pickupFlow ? false : deliveryFreeActive,
          deliveryPromotionLabel: pickupFlow ? '' : String(deliveryQuote?.promotionLabel || ''),
          deliveryPromotionType: pickupFlow ? '' : String(deliveryQuote?.promotionType || ''),
          deliveryPromotionDate: pickupFlow ? '' : String(deliveryQuote?.promotionDate || ''),
          deliveryDistanceKm: pickupFlow ? 0 : Number(deliveryQuote?.distanceKm || 0),
          coverageRadiusKm: pickupFlow ? 0 : Number(deliveryQuote?.coverageRadiusKm || 0),
          deliveryFeeBracket: pickupFlow ? '' : String(deliveryQuote?.feeKey || ''),
          cupon: winningCoupon
            ? {
                code: winningCoupon.code,
                title: winningCoupon.title,
                type: winningCoupon.type,
                value: winningCoupon.value,
                minimum: winningCoupon.minimum || 0,
                maxUsesPerUser: winningCoupon.maxUsesPerUser || 0,
                assignedUserKey: winningCoupon.assignedUserKey || '',
                campaignId: winningCoupon.campaignId || '',
                autoApply: winningCoupon.autoApply === true,
                personal: winningCoupon.personal === true,
                welcomeCoupon: winningCoupon.welcomeCoupon === true,
                expiresAt: winningCoupon.expiresAt || 0,
              }
            : null,
          welcomeCouponRecord:
            winningCoupon?.welcomeCoupon === true ? resolvedWelcomeCouponRecord : null,
          total: checkoutTotal,
          estimatedRewardPoints: calculateEarnedRewardPoints(checkoutProductTotal, rewardSettings),
          observaciones: checkoutNotes,
          metodoPago: paymentMethod,
          cambioPara: paymentMethod === STORE_CASH_PAYMENT ? cashChangeText : '',
          deliveryMode,
          fulfillmentType,
          ...(routeSchedule ? {
            routeSlotId: routeSchedule.slotId,
            scheduledDeliveryDate: routeSchedule.deliveryDate,
            scheduledEarliestAt: routeSchedule.earliestAt,
          } : {}),
          storeTenantId: selectedBranch.tenantId,
          storeBranchId: selectedBranch.id,
          storeBranchCode: selectedBranch.branchCode,
          storeBranchName: selectedBranch.name,
          storeBranchShortName: selectedBranch.shortName,
          storeBranchCity: selectedBranch.city,
          storeBranchAddress: selectedBranch.address,
          storeBranchPhone: selectedBranch.phone,
          storeBranchWhatsapp: selectedBranch.whatsapp,
          storeBranchLocation: selectedBranch.storeLocation,
          rewardRedemption: reservedReward?.rewardSnapshot || null,
          firstOrderReward: reservedFirstOrderReward?.rewardSnapshot || null,
        },
        { channel: STORE_CHANNEL }
      );
      createdOrderKey = String(order?.firebaseKey || '').trim();

      if (reservedFirstOrderReward?.reservationId && createdOrderKey) {
        try {
          await confirmFirstOrderReward({
            reservationId: reservedFirstOrderReward.reservationId,
            orderKey: createdOrderKey,
          });
        } catch (confirmationError) {
          console.warn(
            'El pedido se creo, pero la confirmacion de la regalia quedo pendiente de conciliacion:',
            confirmationError
          );
        }
      }

      if (
        winningCoupon?.welcomeCoupon === true &&
        resolvedWelcomeCouponRecord &&
        currentUser?.key
      ) {
        const nextWelcomeCoupon = buildStoreWelcomeCouponReservationState({
          welcomeCoupon: resolvedWelcomeCouponRecord,
          orderKey: order.firebaseKey,
          reservedAt: Date.now(),
        });

        if (nextWelcomeCoupon) {
          const nextUser = {
            ...currentUser,
            welcomeCoupon: nextWelcomeCoupon,
          };
          setCurrentUser(nextUser);
          persistStoreSession(nextUser);
        }
      }

      setCreatedOrder(order);
      setCart({});
      setAppliedCoupon(null);
      setCouponInput('');
      setCouponMessage('');
      setNotes('');
      setCustomer((current) => ({ ...current, cambioPara: '' }));
      setCheckoutOpen(false);
      setFulfillmentType(ORDER_FULFILLMENT_DELIVERY);
      setRouteSlotId('');
      setDeliveryMode('perfil');
      setAlternateDelivery(createEmptyDeliveryDraft());
      setSelectedRewardRedemption(null);
      setSelectedFirstOrderGift(null);
      setFirstOrderEligibility({ eligible: false, reason: 'order_created' });
      if (isBacPaymentWaiting(order)) {
        // The order waits for the card: the bank's page opens instead of the confirmation.
        setBacSheet({ order, mode: 'pay' });
      } else {
        setOrderSuccessOpen(true);
      }
    } catch (error) {
      console.error('Error creando pedido virtual:', error);
      if (reservedFirstOrderReward?.reservationId && !createdOrderKey) {
        releaseFirstOrderReward({ reservationId: reservedFirstOrderReward.reservationId }).catch(
          (releaseError) => console.warn('No se pudo liberar inmediatamente la regalia reservada:', releaseError)
        );
      }
      // The rules do not let the store return points: the server does it,
      // and only when no order uses the redemption.
      const rewardOutcome = reservedReward?.reservationId && !createdOrderKey
        ? await releaseRewardAfterFailedOrder({ reservationId: reservedReward.reservationId })
        : '';
      const rewardNote = getFailedOrderRewardMessage(rewardOutcome);
      const withRewardNote = (message) => [message, rewardNote].filter(Boolean).join('\n\n');
      if (error.code === 'ORDER_LIMIT_REACHED') {
        alert(withRewardNote('Hoy ya no quedan numeros disponibles.'));
      } else if (error.code === 'INSUFFICIENT_POINTS' || error.code === 'MIN_PURCHASE_REQUIRED') {
        alert(withRewardNote(error.message || 'No se pudo reservar el premio seleccionado.'));
      } else {
        alert(withRewardNote(error?.message || 'No se pudo enviar el pedido.'));
      }
    } finally {
      setSubmitting(false);
      setRewardActionBusy(false);
    }
  };

  const renderStoreProductTile = (product) => {
    const quantity = Number(cart[product.code] || 0);
    const discountedPrice = hasDiscountedStorePrice(product);

    if (!isDashboard) return (
      <RetailProductCard key={product.code} product={product} quantity={quantity} discounted={discountedPrice}
        image={getStoreImageUrl(product.image || PRODUCT_PLACEHOLDER_PATH)}
        fallback={(event) => applyStoreImageFallback(event, product.image, PRODUCT_PLACEHOLDER_PATH)}
        money={formatCurrency} formatQuantity={formatStoreQuantity}
        step={getQuantityStep(product)} minimum={getMinQuantity(product)}
        shareControl={(discountedPrice || product.promo || product.category === 'promociones') ? (
          <PromotionShareButton compact title={product.name} products={[product]}
            branchName={selectedBranch?.name} endsAt={product.specialPromotion?.endsAt} />
        ) : null}
        onOpen={() => openProduct(product)}
        onQuantityChange={(value) => { updateQuantity(product.code, value); }} />
    );

    return (
      <article key={product.code} className="store-product">
        <button
          type="button"
          className="store-product-card"
          aria-label={`Ver ${product.name}`}
          onClick={() => openProduct(product)}
        >
          <span className="store-product-media">
            <span className="store-product-image-shell">
              <span className="store-product-image">
                <img
                  src={getStoreImageUrl(product.image || PRODUCT_PLACEHOLDER_PATH)}
                  alt={product.name}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    applyStoreImageFallback(event, product.image, PRODUCT_PLACEHOLDER_PATH);
                    if (event.currentTarget.dataset.fallbackApplied === 'true') {
                      event.currentTarget.classList.add('store-product-image-fallback');
                    }
                  }}
                />
              </span>
            </span>
          </span>
          <span className="store-product-code">{product.code}</span>
          <span className="store-product-name">{product.name}</span>
          {product.specialPromotion?.title && (
            <span className="store-product-promo-badge">{product.specialPromotion.title}</span>
          )}
          <span className={`store-price-stack ${discountedPrice ? 'promo' : ''}`}>
            {discountedPrice && <span className="store-price-old">{formatCurrency(product.originalPrice)}</span>}
            <span className="store-price">{formatCurrency(product.price)}</span>
          </span>
          <span className="store-unit">
            {quantity > 0
              ? `${formatStoreQuantity(quantity, product.unit)} ${product.unit} en carrito`
              : discountedPrice
                ? `${formatPromotionPercent(product.specialPromotion?.discountPct)} menos · ${formatCurrency(
                    product.price
                  )}/${product.unit}`
                : `C$ ${Number(product.price || 0).toFixed(2)}/${product.unit}`}
          </span>
        </button>
        <button
          type="button"
          className={`store-add ${quantity > 0 ? 'has-quantity' : ''}`}
          title="Agregar"
          aria-label={`Agregar ${product.name}`}
          onClick={() => openProduct(product, { prefillMinimum: true })}
        >
          {quantity > 0 ? formatStoreQuantity(quantity, product.unit) : '+'}
        </button>
      </article>
    );
  };

  const mobileOverlayOpen =
    selectedProduct ||
    checkoutOpen ||
    ordersOpen ||
    profileOpen ||
    rewardsOpen ||
    authSheetOpen ||
    orderSuccessOpen ||
    welcomeCouponOpen ||
    firstOrderGiftOpen ||
    popupAdOpen ||
    storeClosedNoticeOpen ||
    branchSelectorOpen;

  useEffect(() => {
    if (!mobileOverlayOpen || typeof document === 'undefined') {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    const previousOverscrollBehavior = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscrollBehavior;
    };
  }, [Boolean(mobileOverlayOpen)]);

  return (
    <RetailHomeContext.Provider value={isDashboard ? null : { onHome: goToRetailHome, busy: retailHomeBusy }}>
    <div
      className={`store-shell ${showMobileBottomNav ? 'store-shell-mobile-nav' : ''} ${
        usePublicStorefrontDesign ? 'storefront-public-v2 storefront-brand-v3 storefront-retail' : ''
      }`}
      data-retail-tab={mobileNavSection}
    >
      <style>{`
        .store-shell {
          ${SAN_MARTIN_STORE_CSS_VARS}
          min-height: ${isDashboard ? 'calc(100vh - 64px)' : '100vh'};
          position: relative;
          isolation: isolate;
          overflow-x: hidden;
          background:
            radial-gradient(circle at 12% 12%, rgba(29, 116, 199, 0.1), transparent 28%),
            radial-gradient(circle at 88% 28%, rgba(220, 38, 38, 0.08), transparent 30%),
            linear-gradient(180deg, #f8fbff 0%, #eef6ff 48%, #f5f8fc 100%);
          color: var(--sm-text);
          font-family: "Trebuchet MS", "Segoe UI", sans-serif;
        }
        .store-shell::before {
          content: '';
          position: fixed;
          inset: 0;
          z-index: -1;
          pointer-events: none;
          opacity: 0.24;
          background-image: url("data:image/svg+xml,%3Csvg width='420' height='420' viewBox='0 0 420 420' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%230c4b85' stroke-width='5' stroke-linecap='round' stroke-linejoin='round' opacity='.24'%3E%3Cpath d='M40 85 C82 42 128 42 170 85 S258 128 300 85'/%3E%3Cpath d='M54 138 C96 96 142 96 184 138 S272 180 314 138'/%3E%3Ccircle cx='330' cy='72' r='34' stroke-width='18'/%3E%3Cpath d='M80 302 C96 252 160 246 188 288 C204 314 184 348 142 354 C96 360 66 334 80 302Z'/%3E%3Cpath d='M250 300 C264 260 326 256 340 300Z'/%3E%3Cpath d='M252 308 H342 M270 334 C286 350 316 350 334 334'/%3E%3C/g%3E%3C/svg%3E");
          background-size: 420px 420px;
          background-position: 3% 8%;
        }
        .store-shell * {
          box-sizing: border-box;
        }
        .store-page {
          position: relative;
          z-index: 1;
          max-width: 1180px;
          margin: 0 auto;
          padding: ${isDashboard ? '18px' : '12px'} 18px 108px;
        }
        .store-page.with-mobile-nav {
          padding-bottom: 212px;
        }
        .store-page.with-floating-cart {
          max-width: 1500px;
        }
        .store-auth-page {
          position: relative;
          z-index: 1;
          min-height: ${isDashboard ? 'calc(100vh - 64px)' : '100vh'};
          display: flex;
          align-items: center;
          justify-content: center;
          max-width: 100%;
          margin: 0 auto;
          padding: 44px 18px;
          background:
            radial-gradient(circle at 16% 20%, rgba(255, 255, 255, 0.12), transparent 18%),
            radial-gradient(circle at 82% 16%, rgba(92, 170, 244, 0.18), transparent 24%),
            linear-gradient(135deg, rgba(8, 26, 49, 0.96), rgba(12, 77, 136, 0.94) 48%, rgba(220, 38, 38, 0.8));
          overflow: hidden;
        }
        .store-auth-page::before {
          content: '';
          position: absolute;
          inset: 0;
          pointer-events: none;
          opacity: 0.18;
          background-image: url("data:image/svg+xml,%3Csvg width='520' height='520' viewBox='0 0 520 520' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%23fff7ef' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='92' cy='82' r='35' stroke-width='17'/%3E%3Cpath d='M322 78 l64 28 l-44 48 z M334 102 l34 12 M326 130 l30 9'/%3E%3Cpath d='M76 356 C98 300 162 296 190 342 C206 370 182 408 136 414 C92 420 58 390 76 356Z M112 344 C132 326 160 330 168 352'/%3E%3Cpath d='M328 346 C342 302 408 300 426 346Z M330 356 H428 M352 382 C370 400 404 400 422 382'/%3E%3Cpath d='M34 198 C78 154 128 154 172 198 S266 242 310 198'/%3E%3Cpath d='M204 472 C248 428 298 428 342 472 S436 516 480 472'/%3E%3C/g%3E%3C/svg%3E");
          background-size: 520px 520px;
          background-position: 6% 10%;
        }
        .store-auth-card {
          position: relative;
          z-index: 1;
          width: min(450px, 100%);
          background: #ffffff;
          border: 1px solid rgba(255, 255, 255, 0.6);
          border-radius: 20px;
          padding: 30px 32px 32px;
          box-shadow: 0 28px 80px rgba(10, 42, 78, 0.22);
        }
        .store-auth-card.inline {
          width: 100%;
          padding: 6px 2px 2px;
          background: transparent;
          border: 0;
          border-radius: 0;
          box-shadow: none;
        }
        .store-auth-card.inline .store-auth-brand {
          text-align: left;
          margin-bottom: 18px;
        }
        .store-auth-card.inline .store-auth-brand .store-logo {
          margin: 0 0 12px;
        }
        .store-auth-guest-card {
          margin-top: 14px;
        }
        .store-auth-guest-button {
          width: 100%;
        }
        .store-auth-guest-card p {
          margin: 10px 0 0;
          color: var(--sm-text-soft);
          font-size: 13px;
          line-height: 1.5;
          text-align: center;
          font-weight: 700;
        }
        .store-auth-brand {
          text-align: center;
          margin-bottom: 22px;
        }
        .store-auth-brand .store-logo {
          width: 72px;
          height: 72px;
          margin: 0 auto 12px;
          border-radius: 18px;
          box-shadow: 0 18px 40px rgba(12, 77, 136, 0.14);
        }
        .store-auth-brand h1 {
          margin: 0;
          color: var(--sm-text);
          font-size: 24px;
          line-height: 1.05;
          letter-spacing: -0.03em;
        }
        .store-auth-brand p {
          margin: 10px 0 0;
          color: var(--sm-text-soft);
          font-size: 14px;
          font-weight: 800;
        }
        .store-auth-toggle {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          margin-bottom: 18px;
          padding: 4px;
          border-radius: 999px;
          background: #f3f4f6;
        }
        .store-auth-toggle button {
          border: 0;
          border-radius: 999px;
          padding: 11px;
          background: transparent;
          cursor: pointer;
          font-weight: 900;
          color: #6b7280;
        }
        .store-auth-toggle button.active {
          background: var(--sm-primary-gradient);
          color: #ffffff;
          box-shadow: 0 10px 22px rgba(12, 77, 136, 0.22);
        }
        .store-auth-error {
          border-radius: 12px;
          padding: 10px 12px;
          background: #fee2e2;
          color: #991b1b;
          font-size: 13px;
          font-weight: 900;
          margin-bottom: 10px;
        }
        .store-auth-notice {
          border-radius: 12px;
          padding: 10px 12px;
          background: #ecfdf5;
          color: #047857;
          font-size: 13px;
          font-weight: 900;
          margin-bottom: 10px;
        }
        .store-auth-link-button {
          justify-self: end;
          border: 0;
          padding: 0 2px 4px;
          background: transparent;
          color: var(--sm-blue-deep);
          font-size: 13px;
          font-weight: 950;
          cursor: pointer;
          text-decoration: underline;
          text-underline-offset: 3px;
        }
        .store-auth-link-button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
        .store-google-button {
          width: 100%;
          justify-content: center;
          gap: 10px;
          margin-bottom: 12px;
          background: #ffffff;
        }
        .store-auth-card .store-button {
          background: linear-gradient(135deg, #0c4d88 0%, #3b82f6 100%);
          color: #ffffff;
          box-shadow: 0 16px 30px rgba(12, 77, 136, 0.24);
        }
        .store-auth-card .store-button.secondary {
          background: linear-gradient(135deg, rgba(12, 77, 136, 0.08), rgba(59, 130, 246, 0.12));
          color: var(--sm-blue-deep);
          border: 1px solid rgba(12, 77, 136, 0.16);
          box-shadow: none;
        }
        .store-auth-card .store-google-button {
          background: linear-gradient(135deg, rgba(12, 77, 136, 0.08), rgba(59, 130, 246, 0.12));
          border-color: rgba(12, 77, 136, 0.16);
          color: var(--sm-blue-deep);
        }
        .store-google-mark {
          width: 24px;
          height: 24px;
          display: inline-grid;
          place-items: center;
          border-radius: 999px;
          background: conic-gradient(from -40deg, #4285f4, #34a853, #fbbc05, #ea4335, #4285f4);
          color: #ffffff;
          font-size: 13px;
          font-weight: 950;
          box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.72);
        }
        .store-auth-card .store-button.store-apple-button {
          width: 100%;
          min-height: 44px;
          justify-content: center;
          gap: 10px;
          margin-bottom: 10px;
          background: #000;
          border: 1px solid #000;
          border-radius: 8px;
          color: #fff;
          box-shadow: none;
          font-family: -apple-system, BlinkMacSystemFont, sans-serif;
          font-weight: 600;
          font-size: 17px;
        }
        .store-apple-mark { width: 20px; height: 24px; flex-shrink: 0; }
        .store-apple-consent {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 8px 0;
          font-size: 13px;
          line-height: 1.5;
          color: #334155;
        }
        .store-apple-consent input { width: 20px; height: 20px; flex: 0 0 20px; }
        .store-account-card {
          margin: 0 0 14px;
          padding: 12px;
          border: 1px solid #e5e7eb;
          border-radius: 14px;
          background: #ffffff;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .store-account-card strong {
          display: block;
        }
        .store-account-card span {
          display: block;
          margin-top: 2px;
          color: #6b7280;
          font-size: 13px;
          font-weight: 700;
        }
        .store-account-card.guest {
          border-color: rgba(12, 77, 136, 0.14);
          background: linear-gradient(135deg, rgba(12, 77, 136, 0.08), rgba(220, 38, 38, 0.05));
        }
        .store-account-card.guest strong {
          font-size: 15px;
          color: var(--sm-text);
        }
        .store-account-card.guest span {
          color: var(--sm-text-soft);
        }
        .store-inline-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          justify-content: flex-end;
        }
        .store-admin-bar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin-bottom: 14px;
          padding: 12px;
          background: #ffffff;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
        }
        .store-top {
          position: sticky;
          top: ${isDashboard ? '64px' : '0'};
          z-index: 80;
          background: rgba(247, 251, 255, 0.92);
          backdrop-filter: blur(12px);
          padding: 8px 0 12px;
          display: grid;
          gap: 12px;
          overflow: clip;
        }
        .store-brand-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          min-width: 0;
        }
        .store-brand-main {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 12px;
          flex: 1;
        }
        .store-brand-copy {
          min-width: 0;
          display: grid;
          gap: 2px;
        }
        .store-brand-kicker {
          display: inline-flex;
          align-items: center;
          color: var(--sm-blue-deep);
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }
        .store-logo {
          width: 48px;
          height: 48px;
          border-radius: 14px;
          object-fit: contain;
          background: transparent;
          box-shadow: 0 12px 24px rgba(12, 77, 136, 0.08);
        }
        .store-title {
          font-size: 24px;
          font-weight: 950;
          line-height: 1.02;
          letter-spacing: -0.03em;
        }
        .store-brand-actions {
          display: flex;
          gap: 8px;
          align-items: center;
          flex-shrink: 0;
        }
        .store-branch-pill {
          width: fit-content;
          max-width: 100%;
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 7px 12px 7px 8px;
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 16px;
          background: linear-gradient(135deg, #ffffff, #edf7ff);
          color: var(--sm-text);
          box-shadow: 0 10px 24px rgba(12, 77, 136, 0.08);
          font: inherit;
          text-align: left;
          cursor: pointer;
          transition: transform 160ms ease, box-shadow 160ms ease;
        }
        .store-branch-pill:hover {
          transform: translateY(-1px);
          box-shadow: 0 14px 28px rgba(12, 77, 136, 0.13);
        }
        .store-branch-pill-icon {
          width: 32px;
          height: 32px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 11px;
          background: linear-gradient(145deg, #0c4d88, #3b91de);
          color: #ffffff;
        }
        .store-branch-pill-icon svg {
          width: 17px;
          height: 17px;
        }
        .store-branch-pill > span:nth-child(2) {
          display: grid;
          gap: 1px;
        }
        .store-branch-pill small {
          color: var(--sm-text-soft);
          font-size: 9px;
          font-weight: 900;
          letter-spacing: 0.07em;
          text-transform: uppercase;
        }
        .store-branch-pill strong {
          font-size: 14px;
          line-height: 1.05;
        }
        .store-branch-pill-chevron {
          color: var(--sm-blue-deep);
          font-size: 22px;
          font-weight: 900;
        }
        .store-branch-coverage-row {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .store-coverage-alert {
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          gap: 12px;
          padding: 7px 8px 7px 12px;
          border: 1px solid rgba(197, 61, 61, 0.24);
          border-radius: 16px;
          background: linear-gradient(135deg, #fff8f6, #fff0ed);
          color: #7f1d1d;
          box-shadow: 0 10px 24px rgba(127, 29, 29, 0.08);
        }
        .store-coverage-alert-copy {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          font-weight: 900;
          line-height: 1.2;
        }
        .store-coverage-alert-dot {
          width: 9px;
          height: 9px;
          flex: 0 0 auto;
          border-radius: 50%;
          background: #ef4444;
          box-shadow: 0 0 0 5px rgba(239, 68, 68, 0.11);
        }
        .store-coverage-alert-actions {
          display: flex;
          gap: 6px;
        }
        .store-coverage-alert-button {
          min-height: 30px;
          padding: 0 11px;
          border: 1px solid rgba(12, 77, 136, 0.2);
          border-radius: 10px;
          background: #ffffff;
          color: var(--sm-blue-deep);
          font: inherit;
          font-size: 11px;
          font-weight: 950;
          cursor: pointer;
          white-space: nowrap;
          transition: transform 150ms ease, background 150ms ease;
        }
        .store-coverage-alert-button:hover {
          transform: translateY(-1px);
          background: #edf7ff;
        }
        .store-coverage-alert-button.primary {
          border-color: transparent;
          background: linear-gradient(135deg, #0c4d88, #2f8cdb);
          color: #ffffff;
        }
        .store-guest-invite {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: 14px;
          margin: 10px 0 4px;
          padding: 13px 14px;
          border: 1px solid rgba(47, 145, 222, 0.24);
          border-radius: 20px;
          background:
            radial-gradient(circle at 12% 0%, rgba(83, 168, 236, 0.28), transparent 42%),
            linear-gradient(135deg, #082a4c, #0c4d88 68%, #236fae);
          color: #ffffff;
          box-shadow: 0 16px 34px rgba(7, 42, 76, 0.18);
        }
        .store-guest-invite-copy {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 11px;
        }
        .store-guest-invite-icon {
          width: 38px;
          height: 38px;
          display: grid;
          place-items: center;
          flex: 0 0 38px;
          border-radius: 13px;
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
        }
        .store-guest-invite-icon svg {
          width: 20px;
          height: 20px;
        }
        .store-guest-invite-message {
          min-width: 0;
          display: grid;
          gap: 2px;
        }
        .store-guest-invite-message strong {
          font-size: 14px;
          line-height: 1.15;
        }
        .store-guest-invite-message span {
          color: rgba(255, 255, 255, 0.76);
          font-size: 11px;
          font-weight: 750;
          line-height: 1.25;
        }
        .store-guest-invite-button {
          min-height: 40px;
          padding: 0 15px;
          border: 0;
          border-radius: 13px;
          background: #ffffff;
          color: #082a4c;
          font: inherit;
          font-size: 12px;
          font-weight: 950;
          white-space: nowrap;
          cursor: pointer;
          box-shadow: 0 8px 20px rgba(4, 24, 43, 0.18);
          transition: transform 150ms ease, box-shadow 150ms ease;
        }
        .store-guest-invite-button:hover {
          transform: translateY(-1px);
          box-shadow: 0 12px 24px rgba(4, 24, 43, 0.24);
        }
        .store-icon-button,
        .store-order-status-button,
        .store-button,
        .store-chip,
        .store-back,
        .store-add {
          border: 0;
          cursor: pointer;
          font-family: inherit;
          transition: transform 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
        }
        .store-icon-button:hover,
        .store-order-status-button:hover,
        .store-button:hover,
        .store-chip:hover,
        .store-back:hover,
        .store-add:hover {
          transform: translateY(-1px);
        }
        .store-icon-button {
          width: 42px;
          height: 42px;
          border-radius: 999px;
          background: linear-gradient(180deg, #ffffff 0%, #f4f9ff 100%);
          border: 1px solid rgba(12, 77, 136, 0.12);
          color: var(--sm-text);
          font-size: 18px;
          font-weight: 900;
          box-shadow: 0 12px 22px rgba(15, 23, 42, 0.06);
        }
        .store-profile-button {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .store-profile-icon {
          width: 18px;
          height: 18px;
          display: block;
        }
        .store-profile-indicator {
          position: absolute;
          top: 5px;
          right: 5px;
          width: 9px;
          height: 9px;
          border-radius: 999px;
          background: #ef4444;
          border: 2px solid #ffffff;
        }
        .store-order-status-button {
          min-height: 42px;
          border-radius: 999px;
          padding: 0 15px;
          background: linear-gradient(135deg, #0b1220, #0c4b85 62%, #dc2626);
          color: #fffaf5;
          box-shadow: 0 14px 28px rgba(10, 42, 78, 0.24);
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0.04em;
          white-space: nowrap;
        }
        .store-search-wrap {
          display: flex;
          align-items: center;
          gap: 12px;
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 26px;
          padding: 0 18px;
          min-height: 58px;
          box-shadow: 0 18px 34px rgba(15, 23, 42, 0.06);
        }
        .store-search {
          width: 100%;
          border: 0;
          outline: 0;
          font-size: 16px;
          font-weight: 800;
          background: transparent;
        }
        .store-search-tag {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 34px;
          padding: 0 12px;
          border-radius: 999px;
          background: rgba(12, 77, 136, 0.08);
          color: var(--sm-blue-deep);
          font-size: 12px;
          font-weight: 950;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          white-space: nowrap;
        }
        .store-filters-panel {
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 28px;
          padding: 16px 16px 14px;
          background:
            radial-gradient(circle at top right, rgba(92, 170, 244, 0.3), transparent 32%),
            linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(244, 250, 255, 0.98) 100%);
          box-shadow: 0 20px 44px rgba(12, 77, 136, 0.08);
        }
        .store-filter-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 0 4px 10px;
        }
        .store-filter-strip strong {
          display: block;
          color: #111827;
          font-size: 19px;
          font-weight: 950;
          letter-spacing: -0.02em;
        }
        .store-filter-strip span {
          display: block;
          margin-top: 4px;
          color: var(--sm-text-soft);
          font-size: 13px;
          font-weight: 800;
        }
        .store-filter-kicker {
          display: inline-flex;
          align-items: center;
          min-height: 32px;
          padding: 0 12px;
          border-radius: 999px;
          background: rgba(12, 77, 136, 0.08);
          color: var(--sm-blue-deep);
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          white-space: nowrap;
        }
        .store-tabs {
          display: flex;
          gap: 14px;
          overflow-x: auto;
          padding: 6px 2px 10px;
          scrollbar-width: none;
        }
        .store-subtabs {
          display: flex;
          gap: 10px;
          overflow-x: auto;
          padding: 6px 2px 2px;
          scrollbar-width: none;
        }
        .store-tabs::-webkit-scrollbar,
        .store-subtabs::-webkit-scrollbar {
          display: none;
        }
        .store-chip {
          flex: 0 0 auto;
          min-height: 54px;
          padding: 14px 20px;
          border-radius: 999px;
          background: linear-gradient(180deg, #ffffff 0%, #f4f9ff 100%);
          color: #4b5563;
          border: 1px solid #d9e8f7;
          box-shadow: 0 12px 24px rgba(12, 77, 136, 0.08);
          font-size: 14px;
          font-weight: 900;
          position: relative;
          overflow: hidden;
        }
        .store-chip::before {
          content: '';
          position: absolute;
          inset: 0;
          background: linear-gradient(135deg, rgba(255, 255, 255, 0.45), transparent 58%);
          opacity: 0;
          transition: opacity 0.2s ease;
          pointer-events: none;
        }
        .store-chip:hover::before,
        .store-chip.active::before {
          opacity: 1;
        }
        .store-chip:hover {
          box-shadow: 0 16px 30px rgba(12, 77, 136, 0.14);
        }
        .store-chip.active {
          background: linear-gradient(135deg, #0b1220, #0c4b85 58%, #dc2626);
          color: #ffffff;
          border-color: transparent;
          box-shadow: 0 16px 28px rgba(10, 42, 78, 0.22);
        }
        .store-chip.store-chip-more {
          border-style: dashed;
          color: var(--sm-blue-deep);
          background: linear-gradient(180deg, #ffffff 0%, #eef6ff 100%);
        }
        .store-filter-chip {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          justify-content: center;
          min-width: 150px;
          gap: 5px;
          text-align: left;
        }
        .store-filter-chip.compact {
          min-width: auto;
          flex-direction: row;
          align-items: center;
          gap: 10px;
          padding-right: 14px;
        }
        .store-filter-label,
        .store-filter-pill-label {
          display: block;
          font-size: 15px;
          font-weight: 950;
          line-height: 1.08;
        }
        .store-filter-meta {
          display: block;
          color: var(--sm-text-soft);
          font-size: 12px;
          font-weight: 800;
        }
        .store-filter-badge {
          min-width: 30px;
          height: 30px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          padding: 0 10px;
          background: rgba(12, 77, 136, 0.08);
          color: var(--sm-blue-deep);
          font-size: 12px;
          font-weight: 950;
          line-height: 1;
        }
        .store-chip.active .store-filter-meta {
          color: rgba(255, 250, 245, 0.8);
        }
        .store-chip.active .store-filter-badge {
          background: rgba(255, 255, 255, 0.16);
          color: #ffffff;
        }
        .store-subtabs .store-chip {
          min-height: 46px;
          padding: 10px 16px;
          font-size: 14px;
          background: rgba(255, 255, 255, 0.96);
          color: var(--sm-blue-deep);
          border-color: #d7e6f7;
          box-shadow: 0 10px 20px rgba(12, 77, 136, 0.06);
        }
        .store-subtabs .store-chip.active {
          background: var(--sm-black);
          border-color: var(--sm-black);
          color: #ffffff;
          box-shadow: 0 14px 28px rgba(17, 24, 39, 0.2);
        }
        .store-subtabs .store-filter-chip.compact {
          padding-right: 16px;
        }
        .store-subtabs .store-chip.active .store-filter-badge {
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
        }
        .store-promo {
          margin: 0;
          padding: 14px 16px 12px;
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 28px;
          background:
            radial-gradient(circle at top right, rgba(92, 170, 244, 0.26), transparent 34%),
            linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(244, 250, 255, 0.98) 100%);
          box-shadow: 0 20px 44px rgba(12, 77, 136, 0.08);
        }
        .store-section-title {
          font-size: 20px;
          font-weight: 900;
          margin: 0 0 12px;
          letter-spacing: -0.02em;
        }
        .store-stories {
          display: flex;
          gap: 12px;
          overflow-x: auto;
          padding: 4px 2px 8px;
          align-items: flex-start;
          scroll-snap-type: x proximity;
        }
        .store-story {
          flex: 0 0 86px;
          min-height: 122px;
          border: 0;
          background: transparent;
          color: #111827;
          font: inherit;
          font-size: 12px;
          font-weight: 900;
          line-height: 1.15;
          cursor: pointer;
          padding: 0;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
          gap: 8px;
          scroll-snap-align: start;
        }
        .store-story-ring {
          width: 74px;
          height: 74px;
          margin: 0;
          border-radius: 999px;
          padding: 3px;
          background: conic-gradient(from 160deg, #fbbf24, #ef4444, #991b1b, #fbbf24);
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 10px 24px rgba(153, 27, 27, 0.16);
          flex: 0 0 auto;
          transition: transform 0.24s ease, box-shadow 0.24s ease;
        }
        .store-story-ring img {
          width: 100%;
          height: 100%;
          border: 3px solid #ffffff;
          border-radius: 999px;
          object-fit: cover;
          background: #ffffff;
        }
        .store-story:hover .store-story-ring {
          transform: translateY(-1px);
        }
        .store-story-title {
          display: block;
          white-space: normal;
          width: 100%;
          min-height: 30px;
          text-wrap: balance;
          overflow: hidden;
        }
        .store-story-viewer-overlay {
          position: fixed;
          inset: 0;
          z-index: 240;
          background: rgba(15, 23, 42, 0.72);
          backdrop-filter: blur(10px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
        }
        .store-story-viewer {
          position: relative;
          width: min(430px, calc(100vw - 24px), calc((100vh - 24px) * 0.5625));
          aspect-ratio: 9 / 16;
          border-radius: 28px;
          overflow: hidden;
          background:
            radial-gradient(circle at top, rgba(255, 255, 255, 0.08), transparent 42%),
            linear-gradient(180deg, #1f2937 0%, #0f172a 100%);
          box-shadow: 0 30px 80px rgba(15, 23, 42, 0.45);
        }
        .store-story-viewer img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .store-story-progress {
          position: absolute;
          top: 14px;
          left: 14px;
          right: 14px;
          z-index: 5;
          display: flex;
          gap: 6px;
        }
        .store-story-progress-track {
          flex: 1;
          height: 4px;
          border-radius: 999px;
          overflow: hidden;
          background: rgba(255, 255, 255, 0.28);
        }
        .store-story-progress-fill {
          display: block;
          width: 0;
          height: 100%;
          border-radius: inherit;
          background: #ffffff;
        }
        .store-story-progress-fill.active {
          animation: storeStoryProgress linear forwards;
        }
        .store-story-progress-fill.done {
          width: 100%;
        }
        @keyframes storeStoryProgress {
          from {
            width: 0;
          }
          to {
            width: 100%;
          }
        }
        .store-story-viewer-head {
          position: absolute;
          top: 28px;
          left: 18px;
          right: 18px;
          z-index: 5;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          color: #ffffff;
        }
        .store-story-viewer-meta {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .store-story-viewer-count {
          font-size: 11px;
          font-weight: 900;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: rgba(255, 255, 255, 0.72);
        }
        .store-story-viewer-meta strong {
          font-size: 16px;
          line-height: 1.1;
          text-shadow: 0 2px 16px rgba(15, 23, 42, 0.6);
        }
        .store-story-close {
          width: 42px;
          height: 42px;
          flex: 0 0 auto;
          display: grid;
          place-items: center;
          border-radius: 999px;
          background: rgba(15, 23, 42, 0.48);
          color: #ffffff;
          font-size: 0;
          line-height: 1;
          backdrop-filter: blur(12px);
        }
        .store-story-close::before {
          content: 'x';
          font-size: 28px;
          line-height: 1;
        }
        .store-story-frame {
          position: relative;
          width: 100%;
          height: 100%;
        }
        .store-story-scrim {
          position: absolute;
          left: 0;
          right: 0;
          z-index: 2;
          pointer-events: none;
        }
        .store-story-scrim.top {
          top: 0;
          height: 28%;
          background: linear-gradient(180deg, rgba(15, 23, 42, 0.82) 0%, rgba(15, 23, 42, 0) 100%);
        }
        .store-story-scrim.bottom {
          bottom: 0;
          height: 14%;
          background: linear-gradient(180deg, rgba(15, 23, 42, 0) 0%, rgba(15, 23, 42, 0.28) 100%);
        }
        .store-story-nav {
          position: absolute;
          inset: 0;
          z-index: 3;
          display: grid;
          grid-template-columns: 1fr 1fr;
        }
        .store-story-nav button {
          border: 0;
          background: transparent;
          cursor: pointer;
          touch-action: manipulation;
        }
        .store-story-nav button:disabled {
          cursor: default;
        }
        .store-product-head {
          display: flex;
          align-items: end;
          justify-content: space-between;
          gap: 12px;
          margin: 18px 0 14px;
        }
        .store-grouped-sections {
          display: grid;
          gap: 20px;
        }
        .store-app-downloads {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin: 14px 0;
          padding: 10px 14px;
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 18px;
          background: #ffffff;
        }
        .store-app-downloads-title {
          color: var(--sm-blue-deep);
          font-size: 14px;
          font-weight: 900;
        }
        .store-app-downloads-actions {
          display: grid;
          grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
          align-items: center;
          width: min(100%, 310px);
          flex: 0 0 auto;
        }
        .store-app-download-link {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 52px;
          min-width: 0;
          width: 100%;
          margin: 0;
          padding: 0;
          border: 0;
          background: transparent;
          text-decoration: none;
          transition: transform 180ms ease;
        }
        .store-app-download-link img {
          display: block;
          width: 100%;
          height: auto;
        }
        .store-app-download-link:not(:disabled):hover {
          transform: translateY(-2px);
        }
        .store-app-download-link:active {
          transform: translateY(1px);
        }
        .store-app-download-link:focus-visible {
          outline: 3px solid var(--sm-red);
          outline-offset: 3px;
        }
        .store-app-download-link--apple {
          padding: 0 4px;
        }
        .store-product-group {
          padding: 16px 16px 18px;
          border-radius: 28px;
          background: linear-gradient(180deg, rgba(255, 255, 255, 0.9), rgba(255, 247, 243, 0.92));
          border: 1px solid rgba(123, 16, 34, 0.08);
          box-shadow: 0 16px 34px rgba(15, 23, 42, 0.06);
        }
        .store-product-group-head {
          display: flex;
          align-items: end;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }
        .store-product-group-kicker {
          display: inline-flex;
          align-items: center;
          min-height: 26px;
          padding: 0 10px;
          border-radius: 999px;
          background: rgba(123, 16, 34, 0.08);
          color: #7b1022;
          font-size: 10px;
          font-weight: 900;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }
        .store-product-group-title {
          margin: 6px 0 0;
          color: #111827;
          font-size: 24px;
          line-height: 1.05;
          font-weight: 950;
        }
        .store-product-group-meta {
          color: #7b1022;
          font-size: 12px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          white-space: nowrap;
        }
        .store-product-group-actions {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 10px;
        }
        .store-product-group-link {
          min-height: 40px;
          padding: 0 18px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 900;
          white-space: nowrap;
        }
        .store-product-group-footer {
          display: flex;
          justify-content: center;
          margin-top: 14px;
        }
        .store-product-group-more {
          min-width: 190px;
        }
        .store-count {
          margin: 0;
          font-size: 26px;
          line-height: 1;
          font-weight: 900;
        }
        .store-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
        }
        .store-grid-skeleton {
          pointer-events: none;
        }
        .store-product {
          position: relative;
          min-width: 0;
          display: flex;
        }
        .store-product-skeleton {
          display: grid;
          gap: 10px;
        }
        .store-product-card {
          position: relative;
          width: 100%;
          min-width: 0;
          border: 0;
          background: transparent;
          padding: 6px 4px 10px;
          color: inherit;
          text-align: left;
          display: flex;
          flex-direction: column;
          gap: 5px;
          cursor: pointer;
          transform: translateZ(0);
          transition: transform 0.24s ease, filter 0.24s ease;
        }
        .store-product-card::before,
        .store-product-card::after {
          content: none;
        }
        .store-product-card > * {
          position: relative;
          z-index: 1;
        }
        .store-product:hover .store-product-card {
          transform: translateY(-4px);
          filter: saturate(1.03);
        }
        .store-product:active .store-product-card,
        .store-product-card:focus-visible {
          transform: translateY(-1px) scale(0.985);
        }
        .store-product-card:focus-visible {
          outline: 3px solid rgba(123, 16, 34, 0.3);
          outline-offset: 4px;
        }
        .store-product-media {
          width: 100%;
          display: block;
          padding: 7px;
          border-radius: 28px;
          background: linear-gradient(145deg, rgba(123, 16, 34, 0.12), rgba(255, 227, 214, 0.88));
          box-shadow: 0 14px 26px rgba(123, 16, 34, 0.1);
        }
        .store-product-image-shell {
          display: block;
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 24px;
          background: linear-gradient(180deg, #ffffff 0%, #fff5ef 100%);
          border: 1px solid rgba(255, 255, 255, 0.72);
          overflow: hidden;
        }
        .store-product-image {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }
        .store-product-image img {
          width: 88%;
          height: 88%;
          object-fit: contain;
          transition: transform 0.28s ease;
        }
        .store-product:hover .store-product-image img {
          transform: scale(1.04);
        }
        .store-skeleton-media,
        .store-skeleton-line {
          position: relative;
          overflow: hidden;
          background: linear-gradient(90deg, #f3f4f6 0%, #eceff3 50%, #f3f4f6 100%);
          background-size: 200% 100%;
          animation: storeSkeletonPulse 1.2s ease-in-out infinite;
        }
        .store-skeleton-media {
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 8px;
        }
        .store-skeleton-line {
          border-radius: 999px;
          height: 14px;
        }
        .store-skeleton-line.title {
          width: 88%;
          height: 16px;
        }
        .store-skeleton-line.price {
          width: 42%;
        }
        .store-skeleton-line.meta {
          width: 58%;
        }
        .store-add {
          position: absolute;
          top: 10px;
          right: 6px;
          min-width: 56px;
          height: 56px;
          padding: 0 16px;
          border-radius: 999px;
          background: linear-gradient(135deg, #b91c1c, #ef4444);
          color: #ffffff;
          font-size: 24px;
          font-weight: 950;
          line-height: 1;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 16px 32px rgba(185, 28, 28, 0.24);
          border: 0;
          z-index: 3;
          cursor: pointer;
          transition: transform 0.2s ease, box-shadow 0.2s ease, filter 0.2s ease;
        }
        .store-add.has-quantity {
          min-width: 64px;
          font-size: 14px;
          letter-spacing: -0.01em;
        }
        .store-add:hover {
          transform: translateY(-3px) scale(1.04);
          box-shadow: 0 20px 38px rgba(185, 28, 28, 0.3);
          filter: saturate(1.06);
        }
        .store-product-code {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 20px;
          align-self: flex-start;
          padding: 0 8px;
          border-radius: 999px;
          background: rgba(123, 16, 34, 0.08);
          color: #7b1022;
          font-size: 9px;
          font-weight: 950;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }
        .store-product-name {
          display: block;
          margin: 0;
          min-height: 34px;
          color: #111827;
          font-size: 13px;
          line-height: 1.2;
          font-weight: 850;
          overflow: hidden;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
        }
        .store-price {
          display: block;
          margin: 0;
          font-size: 17px;
          font-weight: 950;
          color: #7b1022;
        }
        .store-price-stack {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .store-price-stack.promo .store-price {
          color: #b91c1c;
        }
        .store-price-sheet {
          margin-bottom: 4px;
        }
        .store-price-old {
          color: #94a3b8;
          font-size: 12px;
          font-weight: 900;
          text-decoration: line-through;
          letter-spacing: 0.01em;
        }
        .store-product-promo-badge,
        .store-product-sheet-promo {
          display: inline-flex;
          align-items: center;
          align-self: flex-start;
          padding: 4px 10px;
          border-radius: 999px;
          background: linear-gradient(135deg, rgba(185, 28, 28, 0.12), rgba(220, 38, 38, 0.18));
          color: #991b1b;
          font-size: 10px;
          font-weight: 950;
          letter-spacing: 0.03em;
        }
        .store-product-sheet-promo {
          margin-bottom: 8px;
          font-size: 12px;
        }
        .store-unit {
          display: block;
          margin: 0;
          color: #6b7280;
          font-size: 11px;
          font-weight: 800;
          line-height: 1.32;
        }
        .store-empty {
          padding: 34px;
          border: 1px dashed #d1d5db;
          border-radius: 8px;
          color: #6b7280;
          text-align: center;
        }
        .store-auth-choice-card {
          margin-top: 0;
          border: 1px solid rgba(123, 16, 34, 0.12);
          background: linear-gradient(180deg, #fffdfc 0%, #fff6f3 100%);
        }
        .store-auth-choice-card p {
          margin: 10px 0 0;
          color: #6b7280;
          font-size: 13px;
          line-height: 1.5;
        }
        .store-auth-inline-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin-top: 14px;
        }
        .store-auth-inline-actions .store-button {
          flex: 1 1 180px;
        }
        .store-auth-inline-note {
          margin-top: 12px;
          color: #7b1022;
          font-size: 12px;
          font-weight: 900;
        }
        .store-auth-choice-divider {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 14px 0 10px;
          color: #9f6b70;
          font-size: 12px;
          font-weight: 900;
          text-transform: uppercase;
        }
        .store-auth-choice-divider::before,
        .store-auth-choice-divider::after {
          content: '';
          flex: 1;
          height: 1px;
          background: rgba(123, 16, 34, 0.14);
        }
        @keyframes storeSkeletonPulse {
          0% {
            background-position: 200% 0;
          }
          100% {
            background-position: -200% 0;
          }
        }
        .store-floating-cart {
          position: fixed;
          top: ${isDashboard ? '148px' : '132px'};
          right: max(18px, calc((100vw - 1500px) / 2 + 18px));
          z-index: 110;
          width: 300px;
          max-height: calc(100vh - 170px);
          border: 1px solid rgba(123, 16, 34, 0.12);
          border-radius: 26px;
          background: rgba(255, 255, 255, 0.92);
          color: #111827;
          overflow: hidden;
          box-shadow: 0 26px 70px rgba(123, 16, 34, 0.18);
          backdrop-filter: blur(18px);
        }
        .store-floating-cart-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 16px 16px 12px;
          background: linear-gradient(135deg, rgba(123, 16, 34, 0.08), rgba(217, 74, 63, 0.04));
        }
        .store-floating-cart-head strong {
          display: block;
          font-size: 16px;
        }
        .store-floating-cart-head span {
          color: #7b1022;
          font-size: 12px;
          font-weight: 900;
        }
        .store-floating-cart-items {
          max-height: 290px;
          overflow: auto;
          padding: 6px 14px 2px;
        }
        .store-floating-cart-item {
          display: grid;
          grid-template-columns: 42px minmax(0, 1fr);
          gap: 10px;
          padding: 10px 0;
          border-bottom: 1px solid #f0e6e7;
        }
        .store-floating-cart-item:last-child {
          border-bottom: 0;
        }
        .store-floating-cart-thumb {
          width: 42px;
          height: 42px;
          border-radius: 12px;
          object-fit: contain;
          background: #fff7f4;
          border: 1px solid #f1dfe0;
        }
        .store-floating-cart-name {
          margin: 0 0 6px;
          color: #374151;
          font-size: 12px;
          font-weight: 900;
          line-height: 1.25;
        }
        .store-floating-cart-controls {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .store-floating-cart-controls button {
          width: 26px;
          height: 26px;
          border: 1px solid #ead8da;
          border-radius: 999px;
          background: #ffffff;
          color: #7b1022;
          cursor: pointer;
          font-weight: 950;
        }
        .store-floating-cart-controls strong {
          margin-left: auto;
          color: #111827;
          font-size: 12px;
          white-space: nowrap;
        }
        .store-floating-qty-input,
        .store-qty-input {
          min-width: 0;
          border: 1px solid #ead8da;
          border-radius: 999px;
          background: #ffffff;
          color: #111827;
          font: inherit;
          font-weight: 900;
          text-align: center;
          outline: 0;
        }
        .store-floating-qty-input {
          width: 64px;
          height: 28px;
          font-size: 12px;
        }
        .store-floating-cart-total {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 14px 16px 16px;
          border-top: 1px solid #f0e6e7;
        }
        .store-floating-cart-total small {
          display: block;
          color: #9f6b70;
          font-size: 11px;
          font-weight: 900;
          text-transform: uppercase;
        }
        .store-floating-cart-total strong {
          display: block;
          margin-top: 2px;
          color: #111827;
          font-size: 18px;
        }
        .store-floating-cart-total span {
          display: block;
          margin-top: 2px;
          color: #047857;
          font-size: 12px;
          font-weight: 900;
        }
        .store-floating-cart-total em {
          display: block;
          margin-top: 2px;
          color: #9f6b70;
          font-size: 11px;
          font-style: normal;
          font-weight: 800;
        }
        .store-quantity-notice {
          position: fixed;
          left: 50%;
          bottom: 28px;
          z-index: 260;
          transform: translateX(-50%);
          width: min(460px, calc(100vw - 28px));
          border-radius: 999px;
          padding: 13px 18px;
          background: #7b1022;
          color: #fffaf5;
          text-align: center;
          font-size: 14px;
          font-weight: 950;
          box-shadow: 0 18px 42px rgba(123, 16, 34, 0.24);
        }
        .store-button {
          border-radius: 999px;
          padding: 12px 18px;
          background: #ef4444;
          color: #ffffff;
          font-weight: 900;
          font-size: 14px;
        }
        .store-button.secondary {
          background: #ffffff;
          color: #111827;
          border: 1px solid #e5e7eb;
        }
        .store-checkout-sheet .store-button {
          background: var(--sm-primary-gradient);
          color: #ffffff;
          box-shadow: 0 16px 30px rgba(12, 77, 136, 0.24);
        }
        .store-checkout-sheet .store-button.secondary {
          background: #ffffff;
          color: var(--sm-blue-deep);
          border: 1px solid rgba(12, 77, 136, 0.16);
          box-shadow: none;
        }
        .store-button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
          transform: none;
        }
        .store-sheet-overlay {
          position: fixed;
          inset: 0;
          z-index: 200;
          background: rgba(17, 24, 39, 0.38);
          display: flex;
          align-items: end;
          justify-content: center;
        }
        .store-sheet-overlay.auth-overlay {
          align-items: center;
          padding: 20px;
          background: rgba(8, 26, 49, 0.52);
          backdrop-filter: blur(12px);
        }
        .store-sheet-overlay.product-overlay {
          padding: 20px;
          align-items: center;
          background: rgba(17, 24, 39, 0.58);
          backdrop-filter: blur(14px);
        }
        .store-auth-sheet {
          position: relative;
          width: min(980px, calc(100vw - 24px));
          max-height: calc(100vh - 24px);
          overflow: auto;
          border-radius: 32px;
          padding: 26px 20px;
          background:
            radial-gradient(circle at 16% 20%, rgba(255, 255, 255, 0.12), transparent 18%),
            radial-gradient(circle at 82% 16%, rgba(92, 170, 244, 0.18), transparent 24%),
            linear-gradient(135deg, rgba(8, 26, 49, 0.96), rgba(12, 77, 136, 0.94) 48%, rgba(220, 38, 38, 0.8));
          box-shadow: 0 34px 90px rgba(10, 42, 78, 0.3);
        }
        .store-auth-sheet::before {
          content: '';
          position: absolute;
          inset: 0;
          pointer-events: none;
          opacity: 0.18;
          background-image: url("data:image/svg+xml,%3Csvg width='520' height='520' viewBox='0 0 520 520' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%23fff7ef' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='92' cy='82' r='35' stroke-width='17'/%3E%3Cpath d='M322 78 l64 28 l-44 48 z M334 102 l34 12 M326 130 l30 9'/%3E%3Cpath d='M76 356 C98 300 162 296 190 342 C206 370 182 408 136 414 C92 420 58 390 76 356Z M112 344 C132 326 160 330 168 352'/%3E%3Cpath d='M328 346 C342 302 408 300 426 346Z M330 356 H428 M352 382 C370 400 404 400 422 382'/%3E%3Cpath d='M34 198 C78 154 128 154 172 198 S266 242 310 198'/%3E%3Cpath d='M204 472 C248 428 298 428 342 472 S436 516 480 472'/%3E%3C/g%3E%3C/svg%3E");
          background-size: 520px 520px;
          background-position: 6% 10%;
        }
        .store-auth-sheet > * {
          position: relative;
          z-index: 1;
        }
        .store-auth-sheet .store-sheet-head {
          width: min(450px, 100%);
          margin: 0 auto 18px;
          color: #ffffff;
          justify-content: space-between;
        }
        .store-auth-sheet .store-sheet-head strong {
          font-size: 18px;
          font-weight: 900;
          letter-spacing: -0.02em;
        }
        .store-auth-sheet .store-auth-card.inline {
          width: min(450px, 100%);
          margin: 0 auto;
          padding: 30px 32px 32px;
          background: #ffffff;
          border: 1px solid rgba(255, 255, 255, 0.6);
          border-radius: 20px;
          box-shadow: 0 28px 80px rgba(10, 42, 78, 0.22);
        }
        .store-auth-sheet .store-auth-card.inline .store-auth-brand {
          text-align: center;
          margin-bottom: 22px;
        }
        .store-auth-sheet .store-auth-card.inline .store-auth-brand .store-logo {
          margin: 0 auto 12px;
        }
        .store-sheet {
          width: min(720px, 100%);
          max-height: calc(100vh - 28px);
          overflow: auto;
          background: #ffffff;
          border-radius: 18px 18px 0 0;
          padding: 16px;
          box-shadow: 0 -18px 42px rgba(15, 23, 42, 0.18);
        }
        .store-sheet.full {
          width: min(980px, 100%);
        }
        .store-checkout-sheet {
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
          border: 1px solid rgba(12, 77, 136, 0.12);
          box-shadow: 0 -18px 42px rgba(12, 77, 136, 0.16);
        }
        .store-product-sheet {
          width: min(980px, calc(100vw - 40px));
          max-height: calc(100vh - 40px);
          border-radius: 32px;
          padding: 22px;
          box-shadow: 0 28px 80px rgba(15, 23, 42, 0.28);
        }
        .store-back {
          min-width: 56px;
          height: 46px;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 0 16px 0 12px;
          border-radius: 999px;
          background: linear-gradient(180deg, #ffffff 0%, #fff1f2 100%);
          color: #111827;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.1);
          border: 1px solid rgba(123, 16, 34, 0.12);
        }
        .store-back-icon {
          width: 24px;
          height: 24px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 0;
          line-height: 1;
          position: relative;
        }
        .store-back-icon::before {
          content: '';
          width: 10px;
          height: 10px;
          display: block;
          border-left: 2.8px solid currentColor;
          border-bottom: 2.8px solid currentColor;
          transform: rotate(45deg);
          margin-left: 3px;
        }
        .store-back-label {
          font-size: 13px;
          font-weight: 900;
          letter-spacing: 0.02em;
        }
        .store-checkout-sheet .store-back {
          background: linear-gradient(180deg, #ffffff 0%, #f4faff 100%);
          color: var(--sm-blue-deep);
          border: 1px solid rgba(12, 77, 136, 0.16);
        }
        .store-sheet-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }
        .store-sheet-head.product {
          position: sticky;
          top: -22px;
          z-index: 6;
          margin: -22px -22px 18px;
          padding: 18px 22px 12px;
          background: linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(255, 255, 255, 0.86) 78%, rgba(255, 255, 255, 0) 100%);
          backdrop-filter: blur(10px);
        }
        .store-product-sheet-heading {
          min-width: 0;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 2px;
          text-align: right;
        }
        .store-product-sheet-heading span {
          color: #7b1022;
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }
        .store-product-sheet-heading strong {
          max-width: min(460px, 52vw);
          color: #111827;
          font-size: 18px;
          line-height: 1.08;
          text-wrap: balance;
        }
        .store-product-sheet-copy {
          min-width: 0;
          display: flex;
          flex-direction: column;
          align-items: stretch;
        }
        .store-product-sheet-info {
          display: grid;
          gap: 0;
        }
        .store-product-sheet-title {
          margin: 0 0 8px;
          color: #0f172a;
          font-size: 30px;
          line-height: 1.04;
          font-weight: 950;
          letter-spacing: -0.03em;
        }
        .store-detail-grid {
          display: grid;
          grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
          gap: 18px;
          align-items: start;
        }
        .store-detail-image {
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 28px;
          background: linear-gradient(180deg, #fff8f5 0%, #ffffff 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #ead8da;
          padding: 16px;
        }
        .store-detail-image img {
          width: 100%;
          height: 100%;
          object-fit: contain;
        }
        .store-qty-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin: 16px 0;
        }
        .store-stepper {
          display: grid;
          grid-template-columns: 48px 1fr 48px;
          gap: 8px;
          align-items: center;
          margin-bottom: 14px;
        }
        .store-stepper button {
          height: 46px;
          border-radius: 999px;
          border: 1px solid #e5e7eb;
          background: #ffffff;
          font-size: 24px;
          font-weight: 900;
          cursor: pointer;
        }
        .store-stepper strong {
          height: 46px;
          border-radius: 999px;
          background: #f3f4f6;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 18px;
        }
        .store-stepper .store-qty-input {
          width: 100%;
          height: 46px;
          font-size: 18px;
        }
        .store-product-sheet-footer {
          margin-top: auto;
        }
        .store-product-sheet-selection {
          margin-bottom: 14px;
        }
        .store-form {
          display: grid;
          gap: 10px;
        }
        .store-field-stack {
          display: grid;
          gap: 6px;
        }
        .store-field-caption {
          color: #6b7280;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.01em;
          padding-left: 2px;
        }
        .store-field-note {
          color: #8b1e2d;
          font-size: 12px;
          font-weight: 700;
          line-height: 1.4;
          padding-left: 2px;
        }
        .store-field,
        .store-input,
        .store-textarea,
        .store-select {
          width: 100%;
          min-height: 46px;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 12px;
          outline: 0;
          font: inherit;
          background: #ffffff;
        }
        .store-textarea {
          min-height: 88px;
          resize: vertical;
        }
        .store-coupon-card {
          display: grid;
          gap: 10px;
          border: 1px solid #f1dfe0;
          border-radius: 16px;
          padding: 12px;
          background: linear-gradient(135deg, rgba(123, 16, 34, 0.06), rgba(255, 247, 244, 0.82));
        }
        .store-coupon-card strong {
          display: block;
          color: #111827;
        }
        .store-checkout-sheet .store-coupon-card {
          border: 1px solid rgba(12, 77, 136, 0.14);
          background: linear-gradient(180deg, #ffffff 0%, #f4faff 100%);
        }
        .store-coupon-card span,
        .store-coupon-card p {
          margin: 3px 0 0;
          color: #7b1022;
          font-size: 12px;
          font-weight: 800;
        }
        .store-checkout-sheet .store-coupon-card span,
        .store-checkout-sheet .store-coupon-card p {
          color: var(--sm-blue-deep);
        }
        .store-coupon-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 8px;
        }
        .store-coupon-discount,
        .store-total-note div {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .store-coupon-discount {
          border-top: 1px solid #ead8da;
          padding-top: 8px;
        }
        .store-checkout-sheet .store-coupon-discount {
          border-top: 1px solid rgba(12, 77, 136, 0.14);
        }
        .store-coupon-discount strong {
          color: #047857;
        }
        .store-total-note {
          border: 1px solid #fde2e2;
          border-radius: 16px;
          padding: 13px;
          background: #fff7f4;
        }
        .store-checkout-sheet .store-total-note {
          border: 1px solid rgba(12, 77, 136, 0.14);
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
        }
        .store-total-note span {
          color: #7b1022;
          font-size: 13px;
          font-weight: 950;
          text-transform: uppercase;
        }
        .store-checkout-sheet .store-total-note span {
          color: var(--sm-blue-deep);
        }
        .store-total-note strong {
          color: #111827;
          font-size: 22px;
        }
        .store-total-note p {
          margin: 8px 0 0;
          color: #7c5b5f;
          font-size: 13px;
          font-weight: 800;
          line-height: 1.4;
        }
        .store-checkout-sheet .store-total-note p {
          color: var(--sm-text-soft);
        }
        .store-checkout-progress {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          padding: 4px;
          margin: -2px 0 14px;
          border-radius: 999px;
          background: #f7f7f8;
        }
        .store-checkout-sheet .store-checkout-progress {
          background: #edf4fb;
        }
        .store-checkout-progress span {
          border-radius: 999px;
          padding: 9px 10px;
          color: #9b6b72;
          font-size: 12px;
          font-weight: 950;
          text-align: center;
        }
        .store-checkout-sheet .store-checkout-progress span {
          color: #6a86a5;
        }
        .store-checkout-progress span.active {
          background: #7b1022;
          color: #ffffff;
          box-shadow: 0 10px 22px rgba(123, 16, 34, 0.16);
        }
        .store-checkout-sheet .store-checkout-progress span.active {
          background: var(--sm-primary-gradient);
          box-shadow: 0 10px 22px rgba(12, 77, 136, 0.22);
        }
        .store-checkout-step {
          display: grid;
          gap: 12px;
        }
        .store-checkout-mini-total {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          border: 1px solid #fde2e2;
          border-radius: 18px;
          padding: 12px 14px;
          background: #fff7f4;
        }
        .store-checkout-sheet .store-checkout-mini-total {
          border: 1px solid rgba(12, 77, 136, 0.14);
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
        }
        .store-checkout-mini-total span {
          color: #7b1022;
          font-size: 12px;
          font-weight: 950;
          text-transform: uppercase;
        }
        .store-checkout-sheet .store-checkout-mini-total span {
          color: var(--sm-blue-deep);
        }
        .store-checkout-mini-total strong {
          color: #111827;
          font-size: 20px;
        }
        .store-location-card {
          display: grid;
          gap: 12px;
          border: 1px solid rgba(12, 77, 136, 0.15);
          border-radius: 20px;
          padding: 14px;
          background: linear-gradient(145deg, #f5faff 0%, #ffffff 72%);
          box-shadow: 0 16px 34px rgba(12, 77, 136, 0.08);
        }
        .store-location-card strong {
          display: block;
          color: #111827;
        }
        .store-location-card span {
          display: block;
          margin-top: 3px;
          color: #58718d;
          font-size: 12px;
          font-weight: 800;
          line-height: 1.35;
        }
        .store-location-card a {
          color: #7b1022;
          font-size: 13px;
          font-weight: 900;
          text-decoration: none;
        }
        .store-location-map {
          height: 190px;
          border-radius: 18px;
          overflow: hidden;
          border: 1px solid rgba(12, 77, 136, 0.16);
          background: #f3f4f6;
        }
        .store-location-map iframe {
          width: 100%;
          height: 100%;
          border: 0;
        }
        .store-location-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .store-location-feedback {
          display: block;
          border-radius: 12px;
          padding: 10px 12px;
          background: #ffffff;
          color: #7b1022;
          font-size: 12px;
          font-weight: 900;
          text-decoration: none;
        }
        .store-location-feedback.error {
          background: #fff1f2;
          color: #be123c;
        }
        .store-location-results {
          display: grid;
          gap: 8px;
          max-height: 250px;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        .store-location-result {
          width: 100%;
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 14px;
          padding: 10px 12px;
          background: #ffffff;
          color: #111827;
          text-align: left;
          cursor: pointer;
          display: grid;
          grid-template-columns: 28px minmax(0, 1fr);
          gap: 9px;
          align-items: center;
          box-shadow: 0 8px 20px rgba(12, 77, 136, 0.06);
        }
        .store-location-result strong {
          display: block;
          margin: 0;
          color: #111827;
          font-size: 13px;
        }
        .store-location-result small {
          display: block;
          margin-top: 3px;
          color: #6b7f96;
          font-size: 11px;
          font-weight: 750;
          line-height: 1.35;
        }
        .store-location-result-pin {
          width: 28px;
          height: 28px;
          display: grid !important;
          place-items: center;
          margin: 0 !important;
          border-radius: 999px;
          background: #e9f3ff;
          color: #0c4d88 !important;
        }
        .store-location-result-pin svg {
          width: 15px;
          height: 15px;
        }
        .store-map-search-field {
          min-height: 50px;
          display: grid;
          grid-template-columns: 32px minmax(0, 1fr);
          align-items: center;
          border: 1px solid rgba(12, 77, 136, 0.16);
          border-radius: 16px;
          padding: 0 13px;
          background: #ffffff;
          box-shadow: 0 12px 28px rgba(12, 77, 136, 0.1);
        }
        .store-map-search-field input {
          width: 100%;
          min-width: 0;
          border: 0;
          outline: 0;
          background: transparent;
          color: #102a48;
          font: inherit;
          font-size: 14px;
          font-weight: 750;
        }
        .store-map-search-icon {
          display: grid !important;
          place-items: center;
          margin: 0 !important;
          color: #0c4d88 !important;
        }
        .store-map-search-icon svg {
          width: 21px;
          height: 21px;
        }
        .store-google-places-field,
        .store-google-places-field > div,
        .store-google-places-field gmp-place-autocomplete {
          width: 100%;
        }
        .store-google-places-field gmp-place-autocomplete {
          min-height: 50px;
          color-scheme: light;
          --gmpx-color-primary: #0c4d88;
          --gmpx-color-on-surface: #102a48;
          --gmpx-font-family-base: inherit;
        }
        .store-location-selected {
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 14px;
          padding: 10px 12px;
          background: rgba(255, 255, 255, 0.92);
        }
        .store-location-selected strong {
          display: block;
          color: #111827;
          font-size: 13px;
        }
        .store-location-selected span {
          display: block;
          margin-top: 4px;
          color: #58718d;
          font-size: 12px;
          font-weight: 800;
        }
        .store-location-confirmed-badge {
          width: fit-content;
          margin: 0 0 5px !important;
          border-radius: 999px;
          padding: 4px 8px;
          background: #dcfce7;
          color: #047857 !important;
          font-size: 9px !important;
          font-weight: 950 !important;
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }
        .store-map-picker {
          box-sizing: border-box;
          width: min(720px, calc(100vw - 32px));
          max-height: min(900px, calc(100dvh - 28px));
          border-radius: 28px;
          padding: 18px;
          overflow-y: auto;
          background: #f5f8fc;
          box-shadow: 0 32px 90px rgba(7, 29, 52, 0.3);
        }
        .store-map-picker-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 12px;
        }
        .store-map-picker-head strong {
          display: block;
          color: #111827;
          font-size: 18px;
        }
        .store-map-picker-head span {
          display: block;
          margin-top: 3px;
          color: #58718d;
          font-size: 12px;
          font-weight: 800;
        }
        .store-map-picker-search {
          position: relative;
          z-index: 8;
          margin-bottom: 12px;
        }
        .store-map-stage {
          position: relative;
          min-height: ${MAP_PICKER_HEIGHT}px;
          border-radius: 22px;
          overflow: hidden;
          background: #dce7f1;
          box-shadow: inset 0 0 0 1px rgba(12, 77, 136, 0.12);
        }
        .store-map-canvas {
          position: relative;
          width: 100%;
          height: ${MAP_PICKER_HEIGHT}px;
          margin: 0 auto;
          overflow: hidden;
          border: 0;
          border-radius: 22px;
          background: #f3f4f6;
          cursor: grab;
          touch-action: none;
          user-select: none;
        }
        .store-map-canvas.dragging {
          cursor: grabbing;
        }
        .store-map-canvas img {
          position: absolute;
          width: ${MAP_PICKER_TILE_SIZE}px;
          height: ${MAP_PICKER_TILE_SIZE}px;
          user-select: none;
          pointer-events: none;
        }
        .store-map-pin {
          position: absolute;
          width: 30px;
          height: 30px;
          border: 4px solid #ffffff;
          border-radius: 999px 999px 999px 0;
          background: #f22439;
          box-shadow: 0 10px 25px rgba(242, 36, 57, 0.35);
          transform: translate(-50%, -100%) rotate(-45deg);
          pointer-events: none;
        }
        .store-map-pin::after {
          content: '';
          position: absolute;
          inset: 7px;
          border-radius: 999px;
          background: #ffffff;
        }
        .store-map-hint {
          position: absolute;
          left: 12px;
          right: 12px;
          bottom: 10px;
          border-radius: 999px;
          padding: 8px 10px;
          background: rgba(255, 255, 255, 0.92);
          color: #7b1022;
          font-size: 11px;
          font-weight: 950;
          text-align: center;
          pointer-events: none;
        }
        .store-map-attribution {
          position: absolute;
          z-index: 6;
          left: 10px;
          top: 8px;
          padding: 2px 5px;
          border-radius: 3px;
          background: rgba(255, 255, 255, 0.9);
          color: #26394b;
          font-size: 10px;
          line-height: 1.3;
        }
        .store-map-attribution a {
          color: inherit;
          text-decoration: underline;
        }
        .store-google-map-shell,
        .store-google-map-canvas {
          position: absolute;
          inset: 0;
        }
        .store-google-map-shell {
          overflow: hidden;
          border-radius: 22px;
        }
        .store-map-center-pin {
          position: absolute;
          z-index: 4;
          left: 50%;
          top: 50%;
          width: 34px;
          height: 34px;
          border: 4px solid #ffffff;
          border-radius: 999px 999px 999px 0;
          background: #f22439;
          box-shadow: 0 12px 28px rgba(242, 36, 57, 0.38);
          transform: translate(-50%, -100%) rotate(-45deg);
          pointer-events: none;
        }
        .store-map-center-pin::after {
          content: '';
          position: absolute;
          inset: 8px;
          border-radius: 999px;
          background: #ffffff;
        }
        .store-map-center-shadow {
          position: absolute;
          z-index: 3;
          left: 50%;
          top: 50%;
          width: 22px;
          height: 8px;
          border-radius: 999px;
          background: rgba(7, 29, 52, 0.22);
          filter: blur(2px);
          transform: translate(-50%, 4px);
          pointer-events: none;
        }
        .store-map-loading {
          position: absolute;
          z-index: 6;
          inset: 0;
          display: grid;
          place-items: center;
          background: rgba(245, 248, 252, 0.9);
          color: #0c4d88;
          font-size: 13px;
          font-weight: 900;
        }
        .store-map-current-location {
          position: absolute;
          z-index: 7;
          right: 14px;
          bottom: 14px;
          min-height: 42px;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          border: 0;
          border-radius: 999px;
          padding: 0 14px;
          background: #ffffff;
          color: #0c4d88;
          box-shadow: 0 12px 28px rgba(7, 29, 52, 0.2);
          font: inherit;
          font-size: 12px;
          font-weight: 950;
          cursor: pointer;
        }
        .store-map-current-location:disabled {
          opacity: 0.7;
          cursor: wait;
        }
        .store-map-current-location span {
          display: grid !important;
          place-items: center;
          margin: 0 !important;
          color: inherit !important;
        }
        .store-map-current-location svg {
          width: 20px;
          height: 20px;
        }
        .store-map-location-feedback {
          position: relative;
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 10px;
          align-items: center;
          margin-top: 10px;
          border: 1px solid rgba(12, 77, 136, 0.18);
          border-radius: 14px;
          padding: 10px 12px;
          background: #edf6ff;
          color: #0c4d88;
          font-size: 12px;
          font-weight: 850;
          line-height: 1.4;
        }
        .store-map-location-feedback.error {
          border-color: rgba(180, 83, 9, 0.2);
          background: #fff8e8;
          color: #8a4b08;
        }
        .store-map-location-feedback button {
          width: 34px;
          height: 34px;
          border: 0;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.86);
          color: inherit;
          font: inherit;
          font-size: 18px;
          font-weight: 900;
          cursor: pointer;
        }
        .store-map-pin-help {
          position: absolute;
          z-index: 8;
          left: 50%;
          top: 54%;
          width: min(330px, calc(100% - 32px));
          border-radius: 18px;
          padding: 18px 38px 18px 18px;
          background: #0044c5;
          color: #ffffff;
          text-align: center;
          box-shadow: 0 18px 46px rgba(0, 68, 197, 0.3);
          transform: translate(-50%, -50%);
          pointer-events: auto;
        }
        .store-map-pin-help::before {
          content: 'i';
          width: 24px;
          height: 24px;
          display: grid;
          place-items: center;
          margin: 0 auto 8px;
          border: 2px solid rgba(255, 255, 255, 0.86);
          border-radius: 999px;
          font-weight: 950;
        }
        .store-map-pin-help > button {
          position: absolute;
          top: 9px;
          right: 10px;
          width: 32px;
          height: 32px;
          border: 0;
          background: transparent;
          color: #ffffff;
          font: inherit;
          font-size: 18px;
          font-weight: 900;
          cursor: pointer;
        }
        .store-map-pin-help strong,
        .store-map-pin-help span {
          display: block;
        }
        .store-map-pin-help strong {
          color: #ffffff !important;
          font-size: 16px;
        }
        .store-map-pin-help span {
          margin-top: 5px;
          color: rgba(255, 255, 255, 0.86) !important;
          font-size: 12px;
          font-weight: 750;
          line-height: 1.45;
        }
        .store-map-confirm-panel {
          display: grid;
          gap: 10px;
          margin-top: 12px;
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 20px;
          padding: 14px;
          background: #ffffff;
          box-shadow: 0 16px 34px rgba(12, 77, 136, 0.08);
        }
        .store-map-confirm-address {
          display: grid;
          grid-template-columns: 34px minmax(0, 1fr);
          gap: 10px;
          align-items: start;
        }
        .store-map-confirm-icon {
          width: 34px;
          height: 34px;
          display: grid !important;
          place-items: center;
          margin: 0 !important;
          border-radius: 999px;
          background: #ffe9ec;
          color: #f22439 !important;
        }
        .store-map-confirm-icon svg {
          width: 17px;
          height: 17px;
        }
        .store-map-confirm-address small {
          display: block;
          color: #68809a;
          font-size: 10px;
          font-weight: 950;
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }
        .store-map-confirm-address strong {
          display: block;
          margin-top: 2px;
          color: #102a48;
          font-size: 14px;
          line-height: 1.35;
        }
        .store-map-confirm-address span {
          margin-top: 3px;
          color: #68809a;
          font-size: 11px;
          font-weight: 750;
        }
        .store-map-google-link {
          color: #0c4d88;
          font-size: 12px;
          font-weight: 900;
          text-decoration: none;
        }
        .store-map-picker-actions {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 9px;
          margin-top: 2px;
        }
        .store-map-picker-search .store-location-results {
          position: absolute;
          top: calc(100% + 8px);
          left: 0;
          right: 0;
          z-index: 12;
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 16px;
          padding: 8px;
          background: rgba(255, 255, 255, 0.98);
          box-shadow: 0 18px 44px rgba(7, 29, 52, 0.22);
        }
        @media (max-width: 640px) {
          .store-map-picker {
            width: 100vw;
            height: 100dvh;
            max-height: none;
            border-radius: 0;
            padding: max(12px, env(safe-area-inset-top, 0px)) 12px max(10px, env(safe-area-inset-bottom, 0px));
            display: flex;
            flex-direction: column;
            overflow: hidden;
          }
          .store-map-picker-head {
            flex: 0 0 auto;
            padding: 0 2px;
          }
          .store-map-picker-head strong {
            font-size: 20px;
          }
          .store-map-picker-search {
            flex: 0 0 auto;
          }
          .store-map-stage {
            flex: 0 0 ${MAP_PICKER_HEIGHT}px;
            min-height: ${MAP_PICKER_HEIGHT}px;
            border-radius: 20px;
          }
          .store-map-canvas {
            width: 100%;
            height: 100%;
          }
          .store-map-confirm-panel {
            flex: 0 0 auto;
            margin-top: 10px;
            padding: 12px;
          }
          .store-map-picker-actions {
            grid-template-columns: minmax(0, 1fr);
          }
          .store-map-picker-actions .store-button {
            min-height: 54px;
            padding: 0 10px;
            font-size: 13px;
          }
          .store-map-google-link {
            display: none;
          }
        }
        .store-map-fields {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          margin-top: 12px;
        }
        .store-map-tools {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin-top: 12px;
        }
        .store-mini-button {
          min-height: 38px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #ead8da;
          border-radius: 999px;
          padding: 0 13px;
          background: #fff7f4;
          color: #7b1022;
          font: inherit;
          font-size: 12px;
          font-weight: 950;
          cursor: pointer;
          text-decoration: none;
        }
        .store-order-line {
          display: grid;
          grid-template-columns: 52px minmax(0, 1fr) auto;
          gap: 10px;
          align-items: center;
          padding: 10px 0;
          border-bottom: 1px solid #f1f2f4;
        }
        .store-order-line-controls {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-top: 8px;
          flex-wrap: wrap;
        }
        .store-order-line-controls button {
          min-height: 28px;
          border: 1px solid #ead8da;
          border-radius: 999px;
          padding: 0 10px;
          background: #ffffff;
          color: #7b1022;
          cursor: pointer;
          font: inherit;
          font-size: 12px;
          font-weight: 950;
        }
        .store-checkout-sheet .store-order-line-controls button {
          border-color: rgba(12, 77, 136, 0.16);
          color: var(--sm-blue-deep);
        }
        .store-order-line-remove {
          margin-left: auto;
        }
        .store-order-line img {
          width: 52px;
          height: 52px;
          border-radius: 8px;
          object-fit: contain;
          background: #f7f7f8;
        }
        .store-choice-section {
          display: grid;
          gap: 10px;
        }
        .store-choice-section.compact {
          gap: 8px;
        }
        .store-choice-title {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #111827;
          font-size: 13px;
          font-weight: 950;
          letter-spacing: -0.01em;
        }
        .store-choice-title .store-checkout-icon {
          width: 24px;
          height: 24px;
          color: #9f1239;
          background: #fff1f2;
        }
        .store-checkout-sheet .store-choice-title .store-checkout-icon {
          color: var(--sm-blue-deep);
          background: rgba(12, 77, 136, 0.08);
        }
        .store-choice-grid {
          display: grid;
          gap: 10px;
        }
        .store-choice-grid.two {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .store-choice-grid.payment {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .store-fulfillment-section {
          margin-top: 0;
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 22px;
          padding: 14px;
          background: linear-gradient(145deg, #f7fbff 0%, #ffffff 100%);
          box-shadow: 0 14px 28px rgba(12, 77, 136, 0.08);
        }
        .store-choice-card.store-fulfillment-choice {
          min-height: 76px;
        }
        .store-fulfillment-help {
          margin: 10px 2px 0;
          color: var(--sm-text-soft);
          font-size: 12px;
          font-weight: 800;
          line-height: 1.4;
        }
        .store-choice-card {
          min-height: 84px;
          border: 1px solid #ead8da;
          border-radius: 20px;
          padding: 12px;
          background: linear-gradient(180deg, #ffffff, #fffafa);
          color: #7b1022;
          cursor: pointer;
          font: inherit;
          text-align: left;
          display: grid;
          grid-template-columns: 36px minmax(0, 1fr);
          grid-template-areas:
            "icon title"
            "icon detail";
          column-gap: 10px;
          align-items: center;
          box-shadow: 0 12px 24px rgba(123, 16, 34, 0.06);
          transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease, background 0.18s ease;
        }
        .store-checkout-sheet .store-choice-card {
          border-color: rgba(12, 77, 136, 0.14);
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
          color: var(--sm-blue-deep);
          box-shadow: 0 12px 24px rgba(12, 77, 136, 0.08);
        }
        .store-choice-card:hover {
          transform: translateY(-2px);
          border-color: rgba(159, 18, 57, 0.32);
          box-shadow: 0 18px 34px rgba(123, 16, 34, 0.12);
        }
        .store-checkout-sheet .store-choice-card:hover {
          border-color: rgba(12, 77, 136, 0.24);
          box-shadow: 0 18px 34px rgba(12, 77, 136, 0.14);
        }
        .store-choice-card.active {
          border-color: transparent;
          background: linear-gradient(135deg, #7b1022, #d43f3a);
          color: #ffffff;
          box-shadow: 0 18px 36px rgba(123, 16, 34, 0.24);
        }
        .store-checkout-sheet .store-choice-card.active {
          background: var(--sm-primary-gradient);
          box-shadow: 0 18px 36px rgba(12, 77, 136, 0.24);
        }
        .store-choice-card strong {
          grid-area: title;
          color: inherit;
          font-size: 15px;
          font-weight: 950;
          letter-spacing: -0.02em;
        }
        .store-choice-card span:not(.store-checkout-icon) {
          grid-area: detail;
          color: rgba(123, 16, 34, 0.66);
          font-size: 11px;
          font-weight: 850;
          line-height: 1.25;
        }
        .store-checkout-sheet .store-choice-card span:not(.store-checkout-icon) {
          color: var(--sm-text-soft);
        }
        .store-choice-card.active span:not(.store-checkout-icon) {
          color: rgba(255, 255, 255, 0.82);
        }
        .store-choice-card.mini {
          min-height: 72px;
          border-radius: 18px;
        }
        .store-choice-card.payment {
          min-height: 92px;
          grid-template-columns: 1fr;
          grid-template-areas:
            "icon"
            "title"
            "detail";
          justify-items: center;
          text-align: center;
          padding: 12px 8px;
        }
        .store-checkout-icon {
          grid-area: icon;
          width: 36px;
          height: 36px;
          border-radius: 14px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          color: var(--sm-blue-deep);
          background: rgba(123, 16, 34, 0.08);
          flex: 0 0 auto;
        }
        .store-checkout-sheet .store-checkout-icon {
          color: var(--sm-blue-deep);
          background: rgba(12, 77, 136, 0.08);
        }
        .store-checkout-icon svg {
          width: 22px;
          height: 22px;
        }
        .store-choice-card.active .store-checkout-icon {
          color: var(--sm-blue-deep);
          background: #ffffff;
        }
        .store-checkout-sheet .store-choice-card.active .store-checkout-icon {
          color: var(--sm-blue-deep);
          background: #ffffff;
        }
        .store-cash-change {
          display: grid;
          gap: 8px;
          border: 1px solid #fde2e2;
          border-radius: 18px;
          padding: 12px;
          background: #fff7f4;
        }
        .store-checkout-sheet .store-cash-change,
        .store-checkout-sheet .store-payment-note,
        .store-checkout-sheet .store-location-card,
        .store-checkout-sheet .store-location-selected {
          border: 1px solid rgba(12, 77, 136, 0.14);
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
        }
        .store-cash-change span {
          color: var(--sm-blue-deep);
          font-size: 13px;
          font-weight: 950;
        }
        .store-checkout-sheet .store-cash-change span,
        .store-checkout-sheet .store-payment-note,
        .store-checkout-sheet .store-location-card a,
        .store-checkout-sheet .store-location-feedback {
          color: var(--sm-blue-deep);
        }
        .store-payment-note {
          display: flex;
          align-items: center;
          gap: 10px;
          border: 1px solid #fde2e2;
          border-radius: 18px;
          padding: 12px;
          background: #fff7f4;
          color: #7b1022;
          font-size: 13px;
          font-weight: 950;
          line-height: 1.35;
        }
        .store-payment-note .store-checkout-icon {
          width: 34px;
          height: 34px;
          background: #ffffff;
        }
        .store-checkout-sheet .store-location-card span,
        .store-checkout-sheet .store-location-selected span,
        .store-checkout-sheet .store-map-picker-head span {
          color: var(--sm-text-soft);
        }
        .store-checkout-sheet .store-mini-button,
        .store-checkout-sheet .store-location-result {
          border-color: rgba(12, 77, 136, 0.14);
          color: var(--sm-blue-deep);
          background: #ffffff;
        }
        .store-mobile-app-page {
          display: grid;
          gap: 18px;
          animation: storeMobilePageIn 0.22s ease both;
        }
        @keyframes storeMobilePageIn {
          from {
            opacity: 0;
            transform: translateX(14px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        .store-mobile-page-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          padding: 6px 2px 0;
        }
        .store-mobile-page-title {
          flex: 1;
          min-width: 0;
          text-align: right;
        }
        .store-mobile-page-title span {
          display: block;
          color: var(--sm-blue-deep);
          font-size: 10px;
          font-weight: 950;
          letter-spacing: 0.11em;
          text-transform: uppercase;
        }
        .store-mobile-page-title h2 {
          margin: 3px 0 0;
          color: #0b2440;
          font-size: clamp(25px, 7vw, 36px);
          font-weight: 950;
          letter-spacing: -0.04em;
        }
        .store-mobile-page-card {
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 28px;
          background: rgba(255, 255, 255, 0.94);
          box-shadow: 0 20px 44px rgba(12, 77, 136, 0.08);
        }
        .store-mobile-category-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .store-mobile-category-tile {
          position: relative;
          min-height: 142px;
          overflow: hidden;
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 26px;
          padding: 0;
          background: #0b2440;
          color: #ffffff;
          box-shadow: 0 18px 36px rgba(10, 42, 78, 0.15);
          text-align: left;
        }
        .store-mobile-category-tile img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          transform: scale(1.01);
          transition: transform 0.28s ease;
        }
        .store-mobile-category-tile::after {
          content: '';
          position: absolute;
          inset: 0;
          background: linear-gradient(180deg, rgba(5, 22, 41, 0.08) 0%, rgba(5, 22, 41, 0.82) 100%);
        }
        .store-mobile-category-tile:active img {
          transform: scale(1.07);
        }
        .store-mobile-category-tile.active {
          box-shadow:
            0 22px 44px rgba(10, 42, 78, 0.2),
            0 0 0 2px #ffffff,
            0 0 0 5px #dc2626;
        }
        .store-mobile-category-tile-copy {
          position: absolute;
          left: 14px;
          right: 14px;
          bottom: 14px;
          z-index: 1;
          display: grid;
          gap: 4px;
        }
        .store-mobile-category-tile-copy strong {
          font-size: 18px;
          font-weight: 950;
          line-height: 1.05;
          text-shadow: 0 8px 22px rgba(0, 0, 0, 0.4);
        }
        .store-mobile-category-tile-copy span {
          color: rgba(255, 255, 255, 0.82);
          font-size: 12px;
          font-weight: 850;
        }
        .store-mobile-category-drilldown-hero {
          position: relative;
          min-height: 188px;
          overflow: hidden;
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 30px;
          background: #0b2440;
          color: #ffffff;
          box-shadow: 0 22px 46px rgba(10, 42, 78, 0.16);
        }
        .store-mobile-category-drilldown-hero img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .store-mobile-category-drilldown-hero::after {
          content: '';
          position: absolute;
          inset: 0;
          background: linear-gradient(180deg, rgba(5, 22, 41, 0.06) 0%, rgba(5, 22, 41, 0.82) 100%);
        }
        .store-mobile-category-drilldown-hero .store-mobile-category-tile-copy {
          z-index: 1;
        }
        .store-mobile-subcategory-panel {
          display: grid;
          gap: 13px;
          padding: 16px;
        }
        .store-mobile-subcategory-head {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 12px;
        }
        .store-mobile-subcategory-head span {
          display: block;
          color: var(--sm-blue-deep);
          font-size: 10px;
          font-weight: 950;
          letter-spacing: 0.09em;
          text-transform: uppercase;
        }
        .store-mobile-subcategory-head h3 {
          margin: 3px 0 0;
          color: #0b2440;
          font-size: 22px;
          font-weight: 950;
          letter-spacing: -0.03em;
        }
        .store-mobile-subcategory-list {
          display: grid;
          gap: 10px;
        }
        .store-mobile-subcategory-button {
          width: 100%;
          min-height: 58px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 20px;
          padding: 12px 14px;
          background: linear-gradient(180deg, #ffffff 0%, #f5faff 100%);
          color: #0b2440;
          font: inherit;
          font-weight: 950;
          text-align: left;
        }
        .store-mobile-subcategory-button.active {
          background: linear-gradient(135deg, #0b2440, #0f5f9f);
          color: #ffffff;
          border-color: transparent;
        }
        .store-mobile-subcategory-button em {
          min-width: 32px;
          height: 28px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: rgba(12, 77, 136, 0.08);
          color: var(--sm-blue-deep);
          font-size: 12px;
          font-style: normal;
        }
        .store-mobile-subcategory-button.active em {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.14);
        }
        .store-mobile-activity-hero,
        .store-mobile-profile-hero {
          display: grid;
          gap: 8px;
          padding: 18px;
          border-radius: 28px;
          background:
            radial-gradient(circle at top right, rgba(92, 170, 244, 0.32), transparent 40%),
            linear-gradient(135deg, #0b2440, #0f5f9f);
          color: #ffffff;
          box-shadow: 0 22px 46px rgba(10, 42, 78, 0.22);
        }
        .store-mobile-activity-hero span,
        .store-mobile-profile-hero span {
          color: rgba(255, 255, 255, 0.72);
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }
        .store-mobile-activity-hero h3,
        .store-mobile-profile-hero h3 {
          margin: 0;
          font-size: 26px;
          font-weight: 950;
          letter-spacing: -0.035em;
        }
        .store-mobile-activity-section {
          display: grid;
          gap: 12px;
        }
        .store-mobile-section-title {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin: 0;
          color: #0b2440;
          font-size: 18px;
          font-weight: 950;
          letter-spacing: -0.02em;
        }
        .store-mobile-section-title span {
          color: var(--sm-text-soft);
          font-size: 12px;
          font-weight: 900;
        }
        .store-mobile-order-list {
          display: grid;
          gap: 10px;
        }
        .store-mobile-order-expander {
          border: 1px solid rgba(12, 77, 136, 0.12);
          border-radius: 22px;
          background: rgba(255, 255, 255, 0.96);
          overflow: hidden;
          box-shadow: 0 16px 32px rgba(12, 77, 136, 0.07);
        }
        .store-mobile-order-expander summary {
          list-style: none;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 14px;
          cursor: pointer;
        }
        .store-mobile-order-expander summary::-webkit-details-marker {
          display: none;
        }
        .store-mobile-order-summary-copy {
          display: grid;
          gap: 3px;
          min-width: 0;
        }
        .store-mobile-order-summary-copy strong {
          color: #0b2440;
          font-size: 15px;
          font-weight: 950;
        }
        .store-mobile-order-summary-copy span {
          color: var(--sm-text-soft);
          font-size: 12px;
          font-weight: 850;
        }
        .store-mobile-order-summary-total {
          display: grid;
          justify-items: end;
          gap: 4px;
          color: #0b2440;
          font-weight: 950;
          white-space: nowrap;
        }
        .store-mobile-order-status-pill {
          border-radius: 999px;
          padding: 4px 8px;
          background: rgba(12, 77, 136, 0.08);
          color: var(--sm-blue-deep);
          font-size: 10px;
          font-weight: 950;
          text-transform: uppercase;
        }
        .store-mobile-order-expanded-body {
          padding: 0 12px 12px;
        }
        .store-mobile-profile-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .store-mobile-profile-stat {
          display: grid;
          gap: 5px;
          min-height: 84px;
          padding: 14px;
          border-radius: 22px;
          border: 1px solid rgba(12, 77, 136, 0.12);
          background: rgba(255, 255, 255, 0.96);
          color: #0b2440;
        }
        .store-mobile-profile-stat span {
          color: var(--sm-text-soft);
          font-size: 10px;
          font-weight: 950;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }
        .store-mobile-profile-stat strong {
          font-size: 15px;
          font-weight: 950;
          line-height: 1.15;
        }
        .store-mobile-profile-actions {
          display: grid;
          gap: 10px;
        }
        .store-mobile-cart {
          position: fixed;
          left: 14px;
          right: 14px;
          bottom: 14px;
          z-index: 120;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          border: 0;
          border-radius: 24px;
          padding: 14px 16px;
          background: linear-gradient(135deg, #111827, #7b1022);
          color: #fffaf5;
          box-shadow: 0 28px 60px rgba(17, 24, 39, 0.34);
          cursor: pointer;
          text-align: left;
          transition: transform 0.2s ease, opacity 0.2s ease;
        }
        .store-mobile-cart.hidden {
          opacity: 0;
          pointer-events: none;
          transform: translateY(120%);
        }
        .store-mobile-cart strong,
        .store-mobile-cart span,
        .store-mobile-cart em {
          display: block;
        }
        .store-mobile-cart strong {
          font-size: 15px;
          font-weight: 950;
        }
        .store-mobile-cart span {
          margin-top: 2px;
          color: rgba(255, 250, 245, 0.78);
          font-size: 12px;
          font-style: normal;
          font-weight: 800;
        }
        .store-mobile-cart em {
          font-size: 13px;
          font-style: normal;
          font-weight: 950;
          white-space: nowrap;
        }
        .store-mobile-bottom-nav {
          position: fixed;
          left: 14px;
          right: 14px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 10px);
          z-index: 140;
          max-width: 520px;
          margin: 0 auto;
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 8px;
          padding: 10px 12px calc(env(safe-area-inset-bottom, 0px) + 10px);
          border-radius: 32px;
          border: 1px solid rgba(255, 255, 255, 0.09);
          background:
            radial-gradient(circle at 18% 12%, rgba(255, 255, 255, 0.1), transparent 30%),
            linear-gradient(135deg, rgba(8, 18, 32, 0.98), rgba(12, 21, 32, 0.96));
          box-shadow:
            0 24px 54px rgba(5, 13, 24, 0.42),
            inset 0 1px 0 rgba(255, 255, 255, 0.08);
          backdrop-filter: blur(16px);
        }
        .store-mobile-nav-button {
          position: relative;
          min-width: 0;
          border: 0;
          background: transparent;
          color: rgba(255, 255, 255, 0.62);
          display: grid;
          justify-items: center;
          gap: 4px;
          padding: 10px 6px 8px;
          border-radius: 24px;
          font: inherit;
          transition: transform 0.18s ease, color 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
        }
        .store-mobile-nav-button.active {
          color: #ffffff;
          background: linear-gradient(135deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.08));
          box-shadow:
            inset 0 0 0 1px rgba(255, 255, 255, 0.08),
            0 10px 24px rgba(0, 0, 0, 0.2);
        }
        .store-mobile-nav-button:active {
          transform: translateY(1px) scale(0.98);
        }
        .store-mobile-nav-icon {
          width: 28px;
          height: 28px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 14px;
          background: transparent;
        }
        .store-mobile-nav-button.active .store-mobile-nav-icon {
          background: rgba(255, 255, 255, 0.1);
        }
        .store-mobile-nav-label {
          display: block;
          font-size: 11px;
          line-height: 1.1;
          font-weight: 900;
          letter-spacing: 0.01em;
          text-align: center;
          text-wrap: balance;
        }
        .store-mobile-nav-badge {
          position: absolute;
          top: 5px;
          right: calc(50% - 18px);
          min-width: 16px;
          height: 16px;
          padding: 0 5px;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: linear-gradient(135deg, #dc2626, #ef4444);
          color: #ffffff;
          font-size: 9px;
          font-weight: 950;
          box-shadow: 0 8px 18px rgba(220, 38, 38, 0.26);
        }
        .store-mobile-nav-badge.dot {
          min-width: 10px;
          width: 10px;
          height: 10px;
          padding: 0;
          right: calc(50% - 12px);
        }
        .store-shell-mobile-nav .store-mobile-cart {
          bottom: calc(env(safe-area-inset-bottom, 0px) + 104px);
        }
        .store-shell-mobile-nav .store-order-bubble {
          bottom: calc(env(safe-area-inset-bottom, 0px) + 104px);
        }
        .store-shell-mobile-nav .store-order-bubble.elevated {
          bottom: calc(env(safe-area-inset-bottom, 0px) + 180px);
        }
        .store-shell-mobile-nav .store-quantity-notice {
          bottom: 190px;
        }
        .store-order-bubble {
          position: fixed;
          right: 14px;
          bottom: 22px;
          z-index: 135;
          min-height: 56px;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px 10px 10px;
          border: 0;
          border-radius: 999px;
          background: linear-gradient(135deg, #7b1022, #d94a3f);
          color: #fffaf5;
          box-shadow: 0 24px 48px rgba(123, 16, 34, 0.32);
          text-align: left;
        }
        .store-order-bubble.elevated {
          bottom: 92px;
        }
        .store-order-bubble-icon {
          width: 36px;
          height: 36px;
          flex: 0 0 36px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.16);
        }
        .store-order-bubble-copy {
          display: grid;
          gap: 1px;
        }
        .store-order-bubble-copy strong {
          font-size: 12px;
          font-weight: 950;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .store-order-bubble-copy span {
          font-size: 12px;
          color: rgba(255, 250, 245, 0.84);
          font-weight: 800;
        }
        .store-success-overlay {
          position: fixed;
          inset: 0;
          z-index: 250;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
          background: rgba(15, 23, 42, 0.34);
          backdrop-filter: blur(10px);
        }
        .store-success-card {
          width: min(360px, 100%);
          border-radius: 28px;
          padding: 28px 24px 22px;
          background: linear-gradient(180deg, #ffffff 0%, #f7fff9 100%);
          border: 1px solid rgba(16, 185, 129, 0.14);
          box-shadow: 0 28px 70px rgba(15, 23, 42, 0.18);
          text-align: center;
        }
        .store-choice-card.payment.store-poket-choice {
          display: flex;
          flex-direction: row;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 12px 14px;
        }
        .store-poket-choice-copy {
          display: grid;
          gap: 1px;
          text-align: left;
        }
        .store-poket-choice-copy small {
          color: var(--sm-text-soft);
          font-size: 11px;
          font-weight: 850;
          line-height: 1;
        }
        .store-poket-choice-copy strong {
          grid-area: auto;
          color: var(--sm-blue-deep);
          font-size: 18px;
          font-weight: 950;
          line-height: 1.05;
        }
        .store-poket-choice.active .store-poket-choice-copy small,
        .store-poket-choice.active .store-poket-choice-copy strong {
          color: #ffffff;
        }
        .store-success-check {
          width: 76px;
          height: 76px;
          margin: 0 auto 16px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: radial-gradient(circle at top, #34d399, #10b981);
          box-shadow: 0 18px 36px rgba(16, 185, 129, 0.28);
        }
        .store-success-card h3 {
          margin: 0;
          color: #111827;
          font-size: 24px;
          line-height: 1.05;
          letter-spacing: -0.03em;
        }
        .store-success-card p {
          margin: 10px 0 0;
          color: #475569;
          font-size: 14px;
          font-weight: 700;
          line-height: 1.5;
        }
        .store-success-card .store-button {
          width: 100%;
          margin-top: 18px;
        }
        .store-status-card {
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 12px;
          margin-top: 10px;
        }
        .store-checkout-sheet .store-status-card {
          border: 1px solid rgba(12, 77, 136, 0.14);
          border-radius: 18px;
          background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
        }
        .store-status-card.guest-form-card {
          margin-top: 12px;
        }
        .store-friendly-status {
          position: relative;
          overflow: hidden;
          border: 1px solid #e2e8f0;
          border-radius: 28px;
          padding: 22px;
          background: #ffffff;
          box-shadow: 0 24px 60px rgba(15, 49, 89, 0.1);
        }
        .store-friendly-status::after {
          display: none;
        }
        .store-live-status-pill {
          display: inline-flex;
          align-items: center;
          min-height: 30px;
          padding: 0 12px;
          border-radius: 999px;
          color: var(--status-color, #145ca8);
          background: var(--status-soft, #eff6ff);
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0;
          text-transform: none;
        }
        .store-preparation-card {
          display: grid;
          grid-template-columns: 116px minmax(0, 1fr);
          align-items: center;
          gap: 20px;
          padding: 18px;
          border-radius: 22px;
          background: #f8fafc;
          border: 1px solid #e5eaf0;
        }
        .store-preparation-brand {
          min-height: 96px;
          display: grid;
          place-items: center;
          padding: 14px;
          border-radius: 18px;
          background: #ffffff;
          border: 1px solid #edf0f4;
          box-shadow: 0 10px 24px rgba(15, 23, 42, .06);
        }
        .store-preparation-brand img {
          display: block;
          width: 100%;
          height: auto;
        }
        .store-preparation-copy h3,
        .store-route-copy h3 {
          margin: 5px 0 0;
          color: #111827;
          font-size: clamp(22px, 3vw, 30px);
          line-height: 1.05;
          letter-spacing: -.035em;
        }
        .store-preparation-copy .store-status-message {
          margin-top: 8px;
        }
        .store-live-progress {
          display: grid;
          gap: 10px;
          margin: 18px 0;
          padding: 16px 18px;
          border-radius: 18px;
          background: #ffffff;
          border: 1px solid #e7ebf0;
        }
        .store-live-progress > div {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 6px;
        }
        .store-live-progress > div span {
          height: 6px;
          border-radius: 999px;
          background: #e5e7eb;
          transition: background .18s ease, transform .18s ease;
        }
        .store-live-progress > div span.done {
          background: var(--progress-color, #145ca8);
        }
        .store-live-progress > strong {
          color: #1f2937;
          font-size: 14px;
          line-height: 1.35;
        }
        .store-delivery-route-card {
          overflow: hidden;
          border-radius: 24px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
        }
        .store-route-map {
          position: relative;
          min-height: 178px;
          overflow: hidden;
          background-color: #edf3f7;
          background-image:
            linear-gradient(28deg, transparent 46%, rgba(255,255,255,.92) 47%, rgba(255,255,255,.92) 52%, transparent 53%),
            linear-gradient(104deg, transparent 43%, rgba(255,255,255,.72) 44%, rgba(255,255,255,.72) 49%, transparent 50%),
            linear-gradient(rgba(31, 89, 129, .06) 1px, transparent 1px),
            linear-gradient(90deg, rgba(31, 89, 129, .06) 1px, transparent 1px);
          background-size: 180px 120px, 210px 150px, 28px 28px, 28px 28px;
        }
        .store-route-line {
          position: absolute;
          top: 88px;
          left: 20%;
          width: 60%;
          height: 5px;
          border-radius: 999px;
          background: repeating-linear-gradient(90deg, #ef233c 0 12px, transparent 12px 19px);
          transform: rotate(-8deg);
        }
        .store-route-pin {
          position: absolute;
          z-index: 2;
          width: 48px;
          height: 48px;
          display: grid;
          place-items: center;
          border-radius: 50% 50% 50% 12px;
          background: #ffffff;
          border: 3px solid #ffffff;
          box-shadow: 0 12px 24px rgba(15, 23, 42, .18);
          transform: rotate(-45deg);
        }
        .store-route-pin > * {
          transform: rotate(45deg);
        }
        .store-route-pin-origin {
          left: 14%;
          top: 80px;
        }
        .store-route-pin-origin img {
          width: 30px;
          height: 30px;
        }
        .store-route-pin-driver {
          left: calc(50% - 24px);
          top: 44px;
          background: #ef233c;
        }
        .store-route-pin-home {
          right: 14%;
          top: 65px;
          color: #ffffff;
          background: #154f86;
          font-size: 25px;
          font-weight: 950;
        }
        .store-route-copy {
          padding: 20px 20px 12px;
        }
        .store-route-copy p {
          margin: 8px 0 0;
          color: #64748b;
          font-size: 14px;
          font-weight: 700;
        }
        .store-route-stops {
          display: grid;
          gap: 12px;
          padding: 8px 20px 18px;
        }
        .store-route-stops > div,
        .store-rider-card {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .store-route-stops p,
        .store-rider-card p {
          min-width: 0;
          display: grid;
          gap: 2px;
          margin: 0;
        }
        .store-route-stops small,
        .store-rider-card small {
          color: #64748b;
          font-size: 11px;
          font-weight: 800;
        }
        .store-route-stops strong,
        .store-rider-card strong {
          overflow-wrap: anywhere;
          color: #111827;
          font-size: 13px;
        }
        .store-route-dot {
          width: 13px;
          height: 13px;
          flex: 0 0 auto;
          border-radius: 50%;
          background: #154f86;
          box-shadow: 0 0 0 5px #e8f1f8;
        }
        .store-route-dot.destination {
          background: #ef233c;
          box-shadow: 0 0 0 5px #fee2e2;
        }
        .store-rider-card {
          margin: 0 16px 16px;
          padding: 14px;
          border-radius: 18px;
          background: #ffffff;
          border: 1px solid #e5e7eb;
        }
        .store-rider-avatar {
          width: 42px;
          height: 42px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 50%;
          color: #ffffff;
          background: linear-gradient(145deg, #154f86, #2a8ac8);
          font-size: 17px;
          font-weight: 950;
        }
        .store-rider-state {
          margin-left: auto;
          padding: 6px 10px;
          border-radius: 999px;
          color: #0f766e;
          background: #ccfbf1;
          font-size: 10px;
          font-weight: 950;
        }
        .store-order-details {
          margin-top: 14px;
          overflow: hidden;
          border: 1px solid #e5e7eb;
          border-radius: 18px;
          background: #ffffff;
        }
        .store-order-details summary {
          min-height: 54px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 0 16px;
          color: #111827;
          cursor: pointer;
          font-size: 14px;
          font-weight: 950;
          list-style: none;
        }
        .store-order-details summary::-webkit-details-marker {
          display: none;
        }
        .store-order-details summary small {
          color: #64748b;
          font-size: 11px;
        }
        .store-order-details[open] summary {
          border-bottom: 1px solid #e5e7eb;
        }
        .store-order-details .store-status-items {
          margin: 0;
          border: 0;
          border-radius: 0;
        }
        .store-order-card-topline {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding-bottom: 16px;
          margin-bottom: 20px;
          border-bottom: 1px solid #e8eef5;
          font-size: 12px;
          font-weight: 900;
          letter-spacing: 0.05em;
          text-transform: uppercase;
        }
        .store-order-card-topline span {
          color: #123354;
        }
        .store-friendly-head {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: center;
          gap: 16px;
        }
        .store-status-visual {
          width: 68px;
          height: 68px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 22px;
          background: var(--order-soft, #f1f5f9);
          box-shadow: none;
          flex: 0 0 auto;
        }
        .store-status-visual svg {
          width: 62px;
          height: 62px;
        }
        .store-status-visual.compact {
          width: 28px;
          height: 28px;
          border-radius: 10px;
          box-shadow: none;
          background: rgba(255, 255, 255, 0.88);
        }
        .store-status-visual.compact svg {
          width: 24px;
          height: 24px;
        }
        .store-status-message {
          position: relative;
          z-index: 1;
          margin: 7px 0 0;
          color: #475569;
          font-size: 14px;
          line-height: 1.5;
        }
        .store-order-eyebrow {
          color: #64748b;
          font-size: 10px;
          font-weight: 900;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }
        .store-friendly-head h3 {
          margin: 4px 0 0;
          color: #102a46;
          font-size: 25px;
          line-height: 1.05;
          letter-spacing: -0.035em;
        }
        .store-progress {
          position: relative;
          z-index: 1;
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 0;
          margin: 24px 2px 22px;
        }
        .store-progress-step {
          position: relative;
          min-height: 66px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-direction: column;
          gap: 7px;
          background: transparent;
          color: #94a3b8;
          font-size: 10.5px;
          font-weight: 900;
          text-align: center;
          line-height: 1.1;
          padding: 0 6px;
        }
        .store-progress-step::before {
          content: '';
          position: absolute;
          z-index: 0;
          top: 14px;
          left: 0;
          width: 100%;
          height: 4px;
          background: #e2e8f0;
        }
        .store-progress-step:first-child::before {
          left: 50%;
          width: 50%;
        }
        .store-progress-step:last-child::before {
          width: 50%;
        }
        .store-progress-step.done {
          color: #123354;
        }
        .store-progress-step.done::before {
          background: var(--order-accent, #145ca8);
        }
        .store-progress-step.current small {
          color: var(--order-accent, #145ca8);
          font-weight: 950;
        }
        .store-progress-step.done .store-status-visual.compact {
          position: relative;
          z-index: 1;
          color: #fff;
          background: var(--order-accent, #145ca8);
          box-shadow: 0 0 0 5px #fff;
        }
        .store-progress-step.done .store-status-visual.compact svg {
          filter: brightness(0) invert(1);
        }
        .store-progress-step small {
          color: #94a3b8;
          font-size: 10px;
          font-weight: 850;
        }
        .store-order-meta {
          position: relative;
          z-index: 1;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          margin-top: 18px;
        }
        .store-order-meta > div {
          min-height: 58px;
          padding: 12px 14px;
          border-radius: 16px;
          background: #f5f8fc;
          border: 1px solid #e5edf5;
        }
        .store-order-meta span {
          display: block;
          color: #64748b;
          font-size: 11px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .store-order-meta strong {
          display: block;
          margin-top: 2px;
          color: #111827;
          font-size: 13px;
        }
        .store-whatsapp-button {
          position: relative;
          z-index: 1;
          width: 100%;
          min-height: 46px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          margin-top: 14px;
          border-radius: 999px;
          background: #16a34a;
          color: #ffffff;
          font-weight: 950;
          text-decoration: none;
          box-shadow: 0 16px 30px rgba(22, 163, 74, 0.24);
        }
        .store-cancel-order-button {
          position: relative;
          z-index: 1;
          width: 100%;
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          margin-top: 10px;
          border: 1px solid #fecaca;
          border-radius: 999px;
          background: #fff7f7;
          color: #dc2626;
          cursor: pointer;
          font: inherit;
          font-weight: 950;
        }
        .store-status-pill {
          display: inline-flex;
          align-items: center;
          border-radius: 999px;
          padding: 6px 10px;
          background: #f3f4f6;
          font-size: 12px;
          font-weight: 900;
        }
        .store-section-label {
          margin: 14px 0 8px;
          color: #7b1022;
          font-size: 12px;
          font-weight: 950;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }
        .store-history-toggle {
          width: 100%;
          min-height: 48px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 14px;
          border: 1px solid #ead8da;
          border-radius: 16px;
          padding: 0 14px;
          background: #fff8f6;
          color: #7b1022;
          cursor: pointer;
          font: inherit;
          font-weight: 950;
        }
        .store-history-toggle span {
          display: inline-flex;
          min-width: 28px;
          height: 28px;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: #7b1022;
          color: #fffaf5;
          font-size: 12px;
        }
        .store-history-list {
          margin-top: 8px;
        }
        .store-orders-hero {
          margin-top: 2px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 18px 20px;
          border-radius: 22px;
          background: #f4f8fc;
          border: 1px solid #dce7f1;
          box-shadow: none;
        }
        .store-orders-hero h2 {
          margin: 2px 0 0;
          color: #102a46;
          font-size: 24px;
          line-height: 1.04;
          letter-spacing: -0.03em;
        }
        .store-orders-hero span {
          color: #145ca8;
          font-size: 10px;
          font-weight: 900;
          letter-spacing: .08em;
          text-transform: uppercase;
        }
        .store-orders-hero > strong {
          max-width: 46%;
          color: #475569;
          font-size: 12px;
          text-align: right;
        }
        .store-poket-action {
          display: grid;
          gap: 14px;
          margin-top: 18px;
          padding: 18px;
          border-radius: 24px;
          background: linear-gradient(145deg, #102e80 0%, #184fc4 55%, #159cae 100%);
          color: #fff;
          box-shadow: 0 20px 42px rgba(19, 67, 170, .28);
        }
        .store-poket-action-copy {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .store-poket-action-copy span,
        .store-poket-action-copy small {
          display: block;
          color: rgba(255,255,255,.78);
          font-size: 11px;
          font-weight: 750;
        }
        .store-poket-action-copy strong {
          display: block;
          margin: 2px 0;
          font-size: 22px;
          line-height: 1.05;
          letter-spacing: -.025em;
        }
        .store-poket-pay-button {
          min-height: 58px;
          border: 0;
          background: #fff;
          color: #173bc5;
          font-size: 17px;
          font-weight: 950;
          box-shadow: 0 12px 26px rgba(3, 21, 75, .24);
        }
        .store-poket-ready-overlay {
          position: fixed;
          inset: 0;
          z-index: 560;
          display: grid;
          place-items: center;
          padding: 18px;
          background: rgba(8, 21, 37, .66);
          backdrop-filter: blur(10px);
        }
        .store-poket-ready-card {
          width: min(460px, 100%);
          max-height: calc(100dvh - 36px);
          overflow-y: auto;
          display: grid;
          justify-items: center;
          gap: 12px;
          padding: 28px 24px 22px;
          border-radius: 30px;
          background: #ffffff;
          border: 1px solid rgba(255,255,255,.72);
          box-shadow: 0 36px 100px rgba(2, 12, 27, .42);
          text-align: center;
          animation: storePoketReadyIn .22s ease-out both;
        }
        @keyframes storePoketReadyIn {
          from { opacity: 0; transform: translateY(16px) scale(.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .store-poket-ready-check {
          width: 92px;
          height: 92px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          color: #ffffff;
          background: linear-gradient(145deg, #22c55e, #079447);
          box-shadow: 0 0 0 12px #dcfce7, 0 20px 38px rgba(16,185,129,.3);
          margin: 8px 0 10px;
        }
        .store-poket-ready-order {
          color: #64748b;
          font-size: 11px;
          font-weight: 950;
          letter-spacing: .08em;
          text-transform: uppercase;
        }
        .store-poket-ready-card h2 {
          margin: 0;
          color: #0f172a;
          font-size: clamp(28px, 7vw, 36px);
          line-height: 1;
          letter-spacing: -.045em;
        }
        .store-poket-ready-card > p {
          max-width: 340px;
          margin: 0;
          color: #64748b;
          font-size: 14px;
          font-weight: 700;
          line-height: 1.5;
        }
        .store-poket-ready-total {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 5px;
          padding: 16px 18px;
          border-radius: 18px;
          color: #0f172a;
          background: #f4f8fc;
          border: 1px solid #e0e9f2;
        }
        .store-poket-ready-total span {
          color: #475569;
          font-size: 13px;
          font-weight: 850;
        }
        .store-poket-ready-total strong {
          color: #0c4d88;
          font-size: 24px;
          font-weight: 950;
        }
        .store-poket-action-modal {
          width: 100%;
          margin-top: 2px;
          padding: 0;
          border-radius: 0;
          background: transparent;
          box-shadow: none;
        }
        .store-poket-action-modal .store-poket-pay-button {
          min-height: 66px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 12px;
          border: 0;
          border-radius: 18px;
          color: #ffffff;
          background: linear-gradient(135deg, #123fc4 0%, #147acb 64%, #10a9b1 100%);
          box-shadow: 0 18px 34px rgba(18,63,196,.28);
          font-size: 16px;
          font-weight: 950;
          letter-spacing: .01em;
        }
        .store-poket-action-modal .store-poket-pay-button .poket-logo {
          border-radius: 11px !important;
          background: #ffffff !important;
        }
        .store-poket-card-note {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          padding: 0 6px;
          color: #475569;
          text-align: left;
        }
        .store-poket-card-note > span {
          width: 20px;
          height: 20px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 50%;
          color: #ffffff;
          background: #16a34a;
          font-size: 12px;
          font-weight: 950;
        }
        .store-poket-card-note p {
          margin: 0;
          font-size: 12px;
          font-weight: 750;
          line-height: 1.45;
        }
        .store-poket-later-button {
          min-height: 42px;
          padding: 0 18px;
          border: 0;
          background: transparent;
          color: #64748b;
          cursor: pointer;
          font: inherit;
          font-size: 13px;
          font-weight: 900;
        }
        .store-status-items {
          position: relative;
          z-index: 1;
          margin-top: 10px;
          padding-top: 10px;
          border-top: 1px solid #f1f2f4;
          color: #6b7280;
          font-size: 13px;
          line-height: 1.5;
        }
        .store-status-items-title {
          display: block;
          margin-bottom: 8px;
          color: #111827;
          font-size: 12px;
          font-weight: 950;
          letter-spacing: 0.05em;
          text-transform: uppercase;
        }
        @media (min-width: 1181px) {
          .store-page.with-floating-cart {
            padding-right: 336px;
          }
        }
        @media (max-width: 1180px) {
          .store-floating-cart {
            top: auto;
            right: 14px;
            bottom: 14px;
            left: 14px;
            width: auto;
            max-height: none;
            border-radius: 24px;
          }
          .store-floating-cart-items {
            display: none;
          }
          .store-floating-cart-head,
          .store-floating-cart-total {
            padding: 12px 14px;
          }
          .store-page.with-floating-cart {
            padding-right: 18px;
          }
          .store-quantity-notice {
            bottom: 116px;
          }
        }
        @media (min-width: 1400px) {
          .store-grid {
            grid-template-columns: repeat(5, minmax(0, 1fr));
          }
        }
        @media (max-width: 980px) {
          .store-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }
        @media (max-width: 720px) {
          .store-page {
            padding-left: 14px;
            padding-right: 14px;
            padding-bottom: 180px;
          }
          .store-page.with-mobile-nav {
            padding-bottom: 228px;
          }
          .store-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 14px 12px;
          }
          .store-story {
            flex-basis: 82px;
            min-height: 116px;
          }
          .store-story-ring {
            width: 68px;
            height: 68px;
          }
          .store-story-viewer {
            width: min(calc(100vw - 20px), calc((100vh - 20px) * 0.5625));
            border-radius: 24px;
          }
          .store-story-viewer-head {
            top: 24px;
            left: 14px;
            right: 14px;
          }
          .store-story-progress {
            top: 10px;
            left: 10px;
            right: 10px;
          }
          .store-detail-grid {
            grid-template-columns: 1fr;
          }
          .store-sheet,
          .store-sheet.full {
            width: 100%;
            max-height: 100vh;
            border-radius: 24px 24px 0 0;
            padding: 16px 14px 22px;
          }
          .store-sheet-overlay.product-overlay {
            padding: 0;
            align-items: stretch;
          }
          .store-product-sheet {
            width: 100%;
            min-height: 100vh;
            max-height: 100vh;
            border-radius: 0;
            padding: calc(env(safe-area-inset-top, 0px) + 10px) 12px 16px;
          }
          .store-sheet-head.product {
            top: 0;
            margin: 0 0 10px;
            padding: 0 0 8px;
            background: linear-gradient(180deg, #ffffff 0%, rgba(255, 255, 255, 0.9) 72%, rgba(255, 255, 255, 0) 100%);
          }
          .store-product-sheet-heading {
            align-items: flex-start;
            text-align: left;
          }
          .store-product-sheet-heading strong {
            max-width: none;
            font-size: 17px;
          }
          .store-back {
            min-width: 50px;
            padding: 0 14px 0 10px;
          }
          .store-back-icon {
            font-size: 30px;
          }
          .store-back-label {
            display: none;
          }
          .store-product-sheet-copy {
            min-height: 0;
          }
          .store-product-sheet-title {
            margin-bottom: 6px;
            font-size: clamp(18px, 5.8vw, 24px);
            line-height: 1.02;
          }
          .store-price-sheet .store-price {
            font-size: 20px !important;
          }
          .store-product-sheet-promo {
            margin-bottom: 6px;
            font-size: 11px;
          }
          .store-detail-image {
            height: clamp(180px, 27vh, 230px);
            aspect-ratio: auto;
            padding: 10px;
            border-radius: 24px;
          }
          .store-detail-image img {
            object-fit: contain;
          }
          .store-qty-row {
            gap: 7px;
            margin: 10px 0 10px;
          }
          .store-qty-row .store-chip {
            min-height: 38px;
            padding: 7px 12px;
            font-size: 13px;
          }
          .store-stepper {
            grid-template-columns: 44px 1fr 44px;
            gap: 8px;
            margin-bottom: 8px;
          }
          .store-stepper button,
          .store-stepper .store-qty-input {
            height: 42px;
          }
          .store-stepper button {
            font-size: 22px;
          }
          .store-stepper .store-qty-input {
            font-size: 17px;
          }
          .store-product-sheet-footer {
            position: sticky;
            bottom: calc(env(safe-area-inset-bottom, 0px) * -1);
            margin-top: 10px;
            padding-top: 10px;
            padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 4px);
            background: linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.96) 20%, #ffffff 48%);
          }
          .store-product-sheet-selection {
            margin: 0 0 8px;
            font-size: 11px;
          }
          .store-product-sheet-footer .store-button {
            min-height: 52px;
          }
          .store-product-card {
            padding: 4px 2px 8px;
          }
          .store-product-group {
            padding: 14px 12px 16px;
            border-radius: 24px;
          }
          .store-product-group-head {
            align-items: flex-start;
            flex-direction: column;
            gap: 8px;
          }
          .store-product-group-title {
            font-size: 20px;
          }
          .store-product-group-actions {
            align-items: flex-start;
            width: 100%;
          }
          .store-product-group-meta {
            font-size: 11px;
            white-space: normal;
          }
          .store-product-group-link {
            width: 100%;
            min-height: 42px;
            padding: 0 16px;
          }
          .store-product-group-more {
            width: 100%;
            min-width: 0;
          }
          .store-app-downloads {
            padding: 8px;
            gap: 8px;
          }
          .store-app-downloads-title {
            display: none;
          }
          .store-app-downloads-actions {
            width: 100%;
            max-width: 310px;
            margin: 0 auto;
          }
          .store-add {
            top: 10px;
            right: 4px;
            min-width: 52px;
            height: 52px;
            padding: 0 14px;
            font-size: 22px;
          }
          .store-add.has-quantity {
            min-width: 58px;
            font-size: 13px;
          }
          .store-product-name {
            font-size: 12px;
            min-height: 30px;
          }
          .store-price {
            font-size: 15px;
          }
          .store-unit {
            font-size: 10px;
          }
          .store-product-media {
            padding: 6px;
            border-radius: 24px;
          }
          .store-product-image-shell {
            border-radius: 20px;
          }
          .store-brand-row {
            align-items: center;
            gap: 10px;
          }
          .store-brand-main {
            gap: 10px;
            align-items: flex-start;
          }
          .store-brand-copy {
            gap: 4px;
          }
          .store-brand-kicker {
            font-size: 9px;
          }
          .store-title {
            font-size: 16px;
            line-height: 1.06;
          }
          .store-brand-actions {
            gap: 6px;
          }
          .store-branch-coverage-row {
            align-items: stretch;
            flex-direction: column;
          }
          .store-coverage-alert {
            width: 100%;
            align-items: stretch;
            flex-direction: column;
            padding: 11px 12px;
          }
          .store-coverage-alert-actions {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .store-coverage-alert-button {
            min-height: 36px;
          }
          .store-guest-invite {
            gap: 9px;
            margin-top: 8px;
            padding: 10px;
            border-radius: 18px;
          }
          .store-guest-invite-icon {
            width: 34px;
            height: 34px;
            flex-basis: 34px;
            border-radius: 11px;
          }
          .store-guest-invite-message strong {
            font-size: 12px;
          }
          .store-guest-invite-message span {
            font-size: 9px;
          }
          .store-guest-invite-button {
            min-height: 38px;
            padding: 0 11px;
            font-size: 10px;
          }
          .store-icon-button {
            width: 40px;
            height: 40px;
          }
          .store-filter-strip {
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 0 0 8px;
          }
          .store-filters-panel {
            padding: 10px 12px 8px;
            border-radius: 22px;
          }
          .store-search-wrap {
            min-height: 54px;
            padding: 0 14px;
            border-radius: 22px;
          }
          .store-search-tag {
            min-height: 30px;
            padding: 0 10px;
            font-size: 11px;
          }
          .store-chip {
            min-height: 40px;
            padding: 9px 13px;
          }
          .store-filter-chip {
            min-width: 116px;
            gap: 3px;
          }
          .store-filter-chip.compact {
            min-width: auto;
          }
          .store-filter-strip strong {
            font-size: 15px;
          }
          .store-filter-strip span {
            margin-top: 2px;
            font-size: 11px;
          }
          .store-filter-strip > div span {
            display: none;
          }
          .store-filter-kicker {
            min-height: 26px;
            padding: 0 10px;
            font-size: 10px;
          }
          .store-tabs {
            gap: 10px;
            padding: 4px 0 8px;
          }
          .store-subtabs {
            gap: 8px;
            padding: 4px 0 0;
          }
          .store-filter-label,
          .store-filter-pill-label {
            font-size: 13px;
          }
          .store-filter-meta {
            font-size: 10px;
          }
          .store-filter-badge {
            min-width: 22px;
            height: 22px;
            padding: 0 7px;
            font-size: 10px;
          }
          .store-subtabs .store-chip {
            min-height: 36px;
            padding: 7px 11px;
          }
          .store-subtabs .store-filter-chip.compact {
            padding-right: 11px;
          }
          .store-product-head {
            margin: 10px 0 10px;
          }
          .store-grouped-sections {
            gap: 14px;
          }
          .store-order-status-button {
            min-height: 38px;
            padding: 0 12px;
            font-size: 11px;
          }
          .store-order-bubble {
            left: 14px;
            right: 14px;
            bottom: calc(env(safe-area-inset-bottom, 0px) + 16px);
          }
          .store-order-bubble.elevated {
            bottom: calc(env(safe-area-inset-bottom, 0px) + 92px);
          }
          .store-mobile-cart {
            bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
          }
          .store-mobile-bottom-nav {
            left: 12px;
            right: 12px;
            gap: 6px;
            padding: 8px 8px calc(env(safe-area-inset-bottom, 0px) + 8px);
            border-radius: 24px;
          }
          .store-mobile-nav-button {
            padding: 7px 2px 5px;
          }
          .store-mobile-nav-icon {
            width: 26px;
            height: 26px;
          }
          .store-mobile-nav-label {
            font-size: 10px;
          }
          .store-auth-page {
            padding: 24px 14px;
          }
          .store-auth-card {
            padding: 24px 18px;
          }
          .store-auth-card.inline {
            padding: 4px 0 2px;
          }
          .store-auth-brand h1 {
            font-size: 22px;
          }
          .store-orders-hero {
            padding: 14px 16px;
            border-radius: 18px;
          }
          .store-orders-hero h2 {
            font-size: 21px;
          }
          .store-friendly-status {
            padding: 14px;
            border-radius: 24px;
          }
          .store-order-card-topline {
            padding-bottom: 12px;
            margin-bottom: 15px;
          }
          .store-preparation-card {
            grid-template-columns: 88px minmax(0, 1fr);
            gap: 14px;
            padding: 14px;
            border-radius: 19px;
          }
          .store-preparation-brand {
            min-height: 76px;
            padding: 10px;
            border-radius: 15px;
          }
          .store-preparation-copy h3,
          .store-route-copy h3 {
            font-size: 21px;
          }
          .store-live-progress {
            margin: 14px 0;
            padding: 14px;
          }
          .store-live-progress > strong {
            font-size: 12px;
          }
          .store-route-map {
            min-height: 150px;
          }
          .store-route-pin-origin {
            top: 66px;
          }
          .store-route-pin-driver {
            top: 34px;
          }
          .store-route-pin-home {
            top: 54px;
          }
          .store-route-line {
            top: 75px;
          }
          .store-route-copy {
            padding: 17px 16px 10px;
          }
          .store-route-stops {
            padding: 8px 16px 15px;
          }
          .store-rider-card {
            margin: 0 12px 12px;
          }
          .store-status-visual {
            width: 56px;
            height: 56px;
            border-radius: 18px;
          }
          .store-status-visual svg {
            width: 50px;
            height: 50px;
          }
          .store-friendly-head h3 {
            font-size: 22px;
          }
          .store-status-message {
            font-size: 13px;
          }
          .store-order-meta {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .store-progress {
            grid-template-columns: repeat(3, minmax(0, 1fr));
            margin-top: 20px;
          }
          .store-location-actions,
          .store-map-fields,
          .store-choice-grid.two {
            grid-template-columns: 1fr;
          }
          .store-choice-grid.store-fulfillment-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .store-fulfillment-section {
            padding: 12px;
          }
          .store-choice-card.store-fulfillment-choice {
            min-height: 70px;
            padding: 10px;
          }
          .store-choice-grid.payment {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .store-choice-card {
            min-height: 76px;
          }
          .store-choice-card.payment {
            min-height: 82px;
          }
          .store-progress-step {
            min-height: 62px;
            font-size: 9.5px;
          }
          .store-poket-action {
            padding: 16px;
            border-radius: 20px;
          }
          .store-poket-action-copy strong {
            font-size: 19px;
          }
          .store-poket-pay-button {
            min-height: 56px;
          }
        }
      `}</style>

      <div
        ref={pageTopRef}
        className={`store-page ${christmasCollection && !isDashboard ? 'retail-christmas' : ''} ${cartItems.length > 0 ? 'with-floating-cart' : ''} ${
          showMobileBottomNav ? 'with-mobile-nav' : ''
        }`}
      >
        {isDashboard && (
          <div className="store-admin-bar">
            <strong>{storeBrandTitle}</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="store-button secondary" onClick={copyPublicLink}>
                Copiar enlace
              </button>
              <button
                type="button"
                className="store-button"
                onClick={() => window.open(publicStoreUrl, '_blank', 'noopener,noreferrer')}
              >
                Abrir tienda
              </button>
            </div>
          </div>
        )}

        <header className="store-top">
          <div className="store-brand-row">
          <div className="store-brand-main">
            <img className="store-logo" src={LOGO_PATH} alt="Carnes San Martin" />
            <div className="store-brand-copy">
              <span className="store-brand-kicker">Carnes San Martín</span>
              <div className="store-title">{isDashboard ? storeBrandTitle : 'Carnes San Martín'}</div>
            </div>
          </div>
          <div className="store-brand-actions">
            {currentUser ? (
              <>
                <button
                  type="button"
                  className="store-order-status-button"
                  title="Pedidos anteriores"
                  onClick={openCustomerOrders}
                >
                  {isMobileLayout ? 'Pedidos' : 'Pedidos anteriores'}
                </button>
                <button
                  type="button"
                  className="store-icon-button store-profile-button"
                  title="Mi perfil"
                  onClick={() => {
                    if (showMobileBottomNav) {
                      handleMobileBottomNav('profile');
                      return;
                    }

                    openProfilePanel();
                  }}
                >
                  <StoreProfileGlyph active={hasTrackedOrder} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="store-order-status-button"
                title="Inicia sesion"
                onClick={() => openAuthSheet('login', 'guest')}
              >
                {isMobileLayout ? 'Ingresar' : 'Iniciar sesion'}
              </button>
            )}
              <button
                type="button"
                className="store-icon-button store-cart-button"
                title="Carrito"
                aria-label={`Carrito, ${cartItems.length} productos`}
                onClick={() => { setRetailCheckoutStep('cart'); setCheckoutOpen(true); }}
              >
                <StoreCheckoutIcon name="cart" />
                {cartItems.length > 0 && <span className="store-cart-button-count">{cartItems.length}</span>}
              </button>
            </div>
          </div>

          <div className={`store-branch-coverage-row ${showAppDownloadLinks ? 'has-app-download' : ''}`}>
            <div className="retail-header-location">
            <StoreBranchButton
              branch={selectedBranch}
              locating={branchLocating}
              onClick={openBranchSelector}
            />
            <RetailHomeButton />
            </div>
            {!isDashboard && <span className="retail-header-delivery">{fulfillmentType === ORDER_FULFILLMENT_PICKUP ? 'Retiro en tienda' : fulfillmentType === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN ? 'Ruta San Martín' : 'Entrega a domicilio'}</span>}
            {showAppDownloadLinks && (
              <a className="retail-header-play" href={headerAppDownload.url} target="_blank" rel="noopener noreferrer"
                aria-label={`Descargar Carnes San Martín en ${headerAppDownload.store}`}>
                <img src={`/tienda/branding/${headerAppDownload.badge}`} alt={`Disponible en ${headerAppDownload.store}`}
                  width={headerAppDownload.width} height={headerAppDownload.height} />
              </a>
            )}
          </div>

          <RetailSearchBox value={query} onChange={handleStoreSearch} onFocusChange={setSearchFocused} enhanced={!isDashboard} />
        </header>

        {!online && <div className="retail-offline" role="status">Sin conexión. Podés revisar el catálogo guardado; conectate para confirmar tu pedido.</div>}

        {deliverySettingsReady && storeOperationStatus?.open === false && (
          <section className="store-closed-inline" role="status" aria-label="Estado de la tienda">
            <span className="store-closed-inline-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="2" />
                <path d="M12 7.5V12l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </span>
            <span className="store-closed-inline-copy">
              <strong>Cerrado ahora</strong>
              <span>{isRouteSanMartinEnabled(selectedBranch)
                ? 'Ruta San Martin sigue disponible para pedidos programados.'
                : 'Podés preparar tu carrito y pedir cuando abramos.'}</span>
            </span>
            <button type="button" onClick={() => setStoreClosedNoticeOpen(true)}>
              Ver horario
            </button>
          </section>
        )}

        {showMobileBottomNav && mobileNavSection === 'categories' ? (
          <StoreMobileCategoriesPage
            categories={categoryOptions}
            counts={categoryProductCounts}
            activeCategory={activeCategory}
            activeSubcategory={activeSubcategory}
            subcategories={orderedSubcategoryOptions}
            subcategoryCounts={subcategoryProductCounts}
            categoryMediaReady={categoryMediaReady}
            onBack={() => {
              setMobileNavSection('home');
              scrollToStoreRef(pageTopRef);
            }}
            onSelectCategory={handleMobileCategorySelect}
            onSelectSubcategory={handleMobileSubcategorySelect}
            onOpenProducts={openMobileFilteredCatalog}
          />
        ) : showMobileBottomNav && mobileNavSection === 'activity' ? (
          <StoreMobileActivityPage
            currentUser={currentUser}
            orders={customerOrdersLastThreeMonths}
            createdOrder={createdOrder}
            onCancelOrder={cancelCustomerOrder}
            onBacPayment={openBacPayment}
            selectedOrderId={retailOrderId}
            filter={retailActivityFilter}
            onFilterChange={setRetailActivityFilter}
            onSelectOrder={setRetailOrderId}
            onOrderBack={retailBack}
            onBack={() => {
              setMobileNavSection('home');
              scrollToStoreRef(pageTopRef);
            }}
          />
        ) : showMobileBottomNav && mobileNavSection === 'profile' ? (
          <StoreMobileProfilePage
            key={currentUser?.key}
            currentUser={currentUser}
            rewardsEnabled={rewardSettings.enabled !== false}
            rewardPoints={Number(rewardAccount?.pointsBalance || 0)}
            selectedBranch={selectedBranch}
            onBack={() => {
              setMobileNavSection('home');
              scrollToStoreRef(pageTopRef);
            }}
            onEditProfile={openProfilePanel}
            onOpenRewards={openRewardsPanel}
            onOpenActivity={() => {
              setMobileNavSection('activity');
              scrollToStoreRef(pageTopRef);
            }}
            onSignOut={clearStoreSession}
          />
        ) : (
          <>
        {isDashboard && rewardSettings.enabled !== false && (
          <section className="store-rewards-entry">
            <StoreRewardsSummaryCard
              currentUser={currentUser}
              settings={rewardSettings}
              account={rewardAccount}
              rewards={storeRewards}
              cartAmount={approximateTotalAmount}
              selectedReward={selectedRewardRedemption}
              displayName={rewardProgramName}
              onOpen={openRewardsPanel}
              compact={isMobileLayout}
            />
          </section>
        )}

        <main>
          {!isDashboard && ['catalog', 'search'].includes(mobileNavSection) && <div className="retail-catalog-heading"><StoreBackButton onClick={retailBack} label="Atrás" withHome={false} /><div><h1>{retailCatalogTitle}</h1><span>{filteredProducts.length} productos</span></div></div>}
          <section ref={filtersPanelRef} className="store-filters-panel">
            <div className="store-filter-strip">
              <div>
                <strong>{activeFilterSummary.title}</strong>
                <span>{activeFilterSummary.subtitle}</span>
              </div>
              <span className="store-filter-kicker">Categorias</span>
            </div>

            <nav className="store-tabs store-category-gallery" aria-label="Categorias del catalogo">
              {categoryOptions.map((category) => {
                const categoryIsActive = activeCategory === category.id;
                const categoryProductCount = Number(categoryProductCounts[category.id] || 0);

                return (
                  <button
                    key={category.id}
                    type="button"
                    className={`store-chip store-filter-chip store-category-card ${categoryIsActive ? 'active' : ''}`}
                    data-category={category.id}
                    aria-label={`${category.label}, ${categoryProductCount} productos`}
                    aria-pressed={categoryIsActive}
                    onClick={() => {
                      if (isDashboard) { setActiveCategory(category.id); setActiveSubcategory('todas'); }
                      else handleMobileCategorySelect(category);
                    }}
                  >
                    <span className="store-category-icon" aria-hidden="true">
                      <StoreCategoryIcon category={category} />
                    </span>
                    <span className="store-category-copy">
                      <span className="store-filter-label">{category.label}</span>
                    </span>
                    <span className="store-category-selected" aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <path d="m5 10 3 3 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </button>
                );
              })}
            </nav>

            {orderedSubcategoryOptions.length > 0 && (
              <nav className="store-subtabs" aria-label="Subcategorias">
                {!isDashboard && <button type="button" className={`store-chip ${activeSubcategory === 'todas' ? 'active' : ''}`} aria-pressed={activeSubcategory === 'todas'} onClick={() => setActiveSubcategory('todas')}>Todos</button>}
                {orderedSubcategoryOptions.map((subcategory) => (
                  <button
                    key={subcategory}
                    type="button"
                    className={`store-chip store-filter-chip compact ${
                      activeSubcategory === subcategory ? 'active' : ''
                    }`}
                    aria-pressed={activeSubcategory === subcategory}
                    onClick={() => setActiveSubcategory(subcategory)}
                  >
                    <span className="store-filter-pill-label">{subcategory}</span>
                    <span className="store-filter-badge">
                      {Number(subcategoryProductCounts[subcategory] || 0)}
                    </span>
                  </button>
                ))}
              </nav>
            )}
          </section>

          {!isDashboard && mobileNavSection === 'home' && <RetailQuickActions
            hasOffers={visibleHomeSections.some(isRetailHomePromotion)} goldEnabled={rewardSettings.enabled !== false}
            onOffers={() => { if (!retailHomeBusy) { goToRetailHome(); setQuickTarget('promotions'); } }}
            onOrders={openCustomerOrders} onGold={() => openRewardsPanel()} />}

          {!isDashboard && christmasCollection && mobileNavSection === 'home' && activeCategory === 'todos' && !deferredQuery &&
            <ChristmasHero onBrowse={() => openStoreGroupCatalog({ targetCategory: christmasCollection.categoryId, targetSubcategory: 'todas' })} />}

          {showAppDownloadLinks && mobileNavSection === 'home' && activeCategory === 'todos' && !deferredQuery && (
            <section className="store-app-downloads" aria-label="Descargar la aplicación Carnes San Martín">
              <span className="store-app-downloads-title">Llevá San Martín en tu teléfono</span>
              <div className="store-app-downloads-actions">
                <a
                  className="store-app-download-link"
                  href={GOOGLE_PLAY_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Descargar Carnes San Martín en Play Store"
                >
                  <img src="/tienda/branding/google-play-badge.png" alt="" width="646" height="250" loading="lazy" />
                </a>
                <a
                  className="store-app-download-link store-app-download-link--apple"
                  href={APP_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Descargar Carnes San Martín en App Store"
                  title="Ya disponible en App Store"
                >
                  <img src="/tienda/branding/app-store-badge.svg" alt="" width="120" height="40" loading="lazy" />
                </a>
              </div>
            </section>
          )}

          {(showCatalogSkeleton || deferredQuery || activeCategory !== 'todos') && (
            <div className="store-product-head" aria-live="polite">
              <h2 className="store-count">
                {showCatalogSkeleton ? 'Cargando productos...' : `${filteredProducts.length} productos`}
              </h2>
              {(deferredQuery || activeCategory !== 'todos') && (
                <button
                  type="button"
                  className="store-button secondary"
                  onClick={() => {
                    setQuery('');
                    setActiveCategory('todos');
                    setActiveSubcategory('todas');
                  }}
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          )}

          {showCatalogSkeleton ? (
            <div className="store-grid store-grid-skeleton" aria-label="Cargando catalogo">
              {Array.from({ length: 8 }, (_, index) => (
                <article key={`skeleton-${index}`} className="store-product store-product-skeleton">
                  <div className="store-skeleton-media" />
                  <div className="store-skeleton-line title" />
                  <div className="store-skeleton-line price" />
                  <div className="store-skeleton-line meta" />
                </article>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="store-empty" role="status">
              <strong>{selectedCategory?.collection && !deferredQuery ? 'Estamos preparando este menú' : 'No encontramos productos'}</strong>
              <span>{selectedCategory?.collection && !deferredQuery ? 'Muy pronto vas a encontrar aquí nuestra selección. Mientras tanto, explorá nuestros cortes.' : 'Prueba con otro nombre, codigo o categoria.'}</span>
              <button
                type="button"
                className="store-button secondary"
                onClick={() => {
                  setQuery('');
                  setActiveCategory('todos');
                  setActiveSubcategory('todas');
                }}
              >
                Ver todo el catalogo
              </button>
            </div>
          ) : activeCategory === 'todos' && !showSearchResultsAsFlatList && (isDashboard || mobileNavSection === 'home') ? (
            <div className="store-grouped-sections">
              {visibleHomeSections.map((section, sectionIndex) => {
                const visibleCount = Number(groupVisibleCounts[section.id] || STORE_GROUP_PAGE_SIZE);
                const visibleProducts = getRetailHomeSectionProducts(section, isDashboard, visibleCount);
                const showAllPromotionProducts = !isDashboard && isRetailHomePromotion(section);
                const isHorizontalSection = !isDashboard && isRetailHomeCarousel(section);
                const remainingCount = Math.max(section.products.length - visibleProducts.length, 0);
                const nextBatchSize = Math.min(STORE_GROUP_PAGE_SIZE, remainingCount);
                const actionLabel = getStoreGroupActionLabel(section);
                const canOpenSection = Boolean(section.targetCategory || section.category);
                const isPromotionSection = !isDashboard && section.id.startsWith('promo-') && section.products.some(hasDiscountedStorePrice);
                const isBoxSection = section.id === BOX_HOME_SECTION_ID;

                return (
                  <React.Fragment key={section.id}>
                  {!isDashboard && isRetailGoldSection(section) && (
                    <RetailFoodStory variant="grill" onBrowse={() => openStoreGroupCatalog(RETAIL_EDITORIAL_TARGETS.grill)} />
                  )}
                  <section data-retail-promotions={showAllPromotionProducts ? 'true' : undefined} data-retail-box-sales={isBoxSection ? 'true' : undefined} className={`store-product-group${isPromotionSection ? ' retail-promotion-group' : ''}${isBoxSection ? ' retail-box-home-group' : ''}`}>
                    <div className="store-product-group-head">
                      <div>
                        <span className="store-product-group-kicker">{isPromotionSection ? 'Promociones' : section.kicker}</span>
                        <h3 className={`store-product-group-title${isBoxSection ? ' retail-box-home-title' : ''}`} tabIndex={-1}>
                          {isBoxSection && <img src="/tienda/categorias/icons/cajas.svg" alt="" width="27" height="27" />}
                          {!isDashboard && christmasCollection ? <ChristmasTitle>{getRetailHomeSectionTitle(section)}</ChristmasTitle> : isDashboard ? section.title : getRetailHomeSectionTitle(section)}
                        </h3>
                      </div>
                      <div className="store-product-group-actions">
                        {showAllPromotionProducts && (
                          <PromotionShareButton title={section.title} products={section.products}
                            branchName={selectedBranch?.name} endsAt={section.endsAt} />
                        )}
                        <span className="store-product-group-meta">
                          {visibleProducts.length} de {section.products.length} productos
                        </span>
                        {canOpenSection && (
                          <button
                            type="button"
                            className="store-button secondary store-product-group-link"
                            onClick={() => openStoreGroupCatalog(section)}
                          >
                            {actionLabel}
                          </button>
                        )}
                      </div>
                    </div>
                    {section.collection && section.products.length === 0 ? <p className="retail-collection-empty">Estamos preparando una selección para compartir. Pronto encontrarás aquí los cortes del menú.</p> : isHorizontalSection ? <RetailProductRail title={section.title}>
                      {visibleProducts.map((product) => renderStoreProductTile(product))}
                    </RetailProductRail> : <div className={`store-grid${showAllPromotionProducts ? ' retail-promotion-grid' : ''}`}>
                      {visibleProducts.map((product) => renderStoreProductTile(product))}
                    </div>}
                    {isDashboard && remainingCount > 0 && (
                      <div className="store-product-group-footer">
                        <button
                          type="button"
                          className="store-button secondary store-product-group-more"
                          onClick={() =>
                            setGroupVisibleCounts((current) => ({
                              ...current,
                              [section.id]: Math.min(
                                Number(current[section.id] || STORE_GROUP_PAGE_SIZE) + STORE_GROUP_PAGE_SIZE,
                                section.products.length
                              ),
                            }))
                          }
                        >
                          Mostrar {nextBatchSize} mas
                        </button>
                      </div>
                    )}
                  </section>
                  {!isDashboard && sectionIndex === christmasBannerIndex && (
                    <RetailChristmasBanner onBrowse={() => setQuickTarget('promotions')} />
                  )}
                  {!isDashboard && !homeHasGoldSection && sectionIndex === visibleHomeSections.length - 1 && (
                    <RetailFoodStory variant="grill" onBrowse={() => openStoreGroupCatalog(RETAIL_EDITORIAL_TARGETS.grill)} />
                  )}
                  </React.Fragment>
                );
              })}
            </div>
          ) : (
            <><div className="store-grid">
              {(isDashboard ? filteredProducts : filteredProducts.slice(0, catalogVisibleCount)).map((product) => renderStoreProductTile(product))}
            </div>{!isDashboard && filteredProducts.length > catalogVisibleCount && <button type="button" className="store-button secondary retail-load-more" onClick={() => setCatalogLimits((limits) => ({ ...limits, [catalogFilterKey]: catalogVisibleCount + 24 }))}>Ver más productos ({filteredProducts.length - catalogVisibleCount})</button>}</>
          )}
          {!isDashboard && mobileNavSection === 'home' && <>
            {!deferredQuery && categoryOptions.some(category => category.id === 'res') && <RetailFoodStory onBrowse={() => openStoreGroupCatalog(RETAIL_EDITORIAL_TARGETS.cuts)} />}
            {!deferredQuery && activeProducts.some(isRetailBurgerProduct) && <RetailFoodStory variant="burgers" onBrowse={() => handleStoreSearch('Hamburguesas')} />}
            <button className="retail-catalog-all" type="button" onClick={() => handleMobileCategorySelect({ id: 'todos' })}>Ver todo el catálogo <span aria-hidden="true">→</span></button>
            {currentUser && rewardSettings.enabled !== false && <section className="retail-home-gold"><StoreCheckoutIcon name="reward" /><div><strong>Miembro Gold</strong><span>{Number(rewardAccount?.pointsBalance || 0)} puntos disponibles</span></div><button type="button" className="retail-text-button" onClick={openRewardsPanel}>Ver premios</button></section>}
          </>}
        </main>
          </>
        )}
      </div>

      {showMobileBottomNav && !mobileOverlayOpen && (
        <StoreMobileBottomNav
          activeKey={['catalog', 'search'].includes(mobileNavSection) ? 'categories' : mobileNavSection}
          currentUser={currentUser}
          rewardPoints={Number(rewardAccount?.pointsBalance || 0)}
          hasTrackedOrder={hasTrackedOrder}
          onSelect={handleMobileBottomNav}
        />
      )}

      {cartItems.length > 0 &&
        !mobileOverlayOpen &&
        !selectedProduct &&
        !checkoutOpen &&
        !ordersOpen &&
        !profileOpen && (
        isMobileLayout ? (
          <MobileCartBar
            cartCount={cartCount}
            approximateTotalAmount={approximateTotalAmount}
            hidden={searchFocused}
            onOpen={() => { setRetailCheckoutStep('cart'); setCheckoutOpen(true); }}
          />
        ) : (
          <FloatingCart
            cartItems={checkoutCartItems}
            cartCount={cartCount}
            discountBenefit={discountBenefit}
            approximateTotalAmount={approximateTotalAmount}
            onCheckout={() => { setRetailCheckoutStep('cart'); setCheckoutOpen(true); }}
            onQuantityChange={updateQuantity}
          />
        )
      )}

      {quantityNotice && <div className="store-quantity-notice" role="status">{quantityNotice}</div>}

      {isMobileLayout &&
        hasTrackedOrder &&
        !mobileOverlayOpen &&
        mobileNavSection === 'home' &&
        !ordersOpen &&
        !profileOpen &&
        !authSheetOpen &&
        !orderSuccessOpen && (
          <FloatingOrderBubble
            order={activeCustomerOrder}
            elevated={cartItems.length > 0 && !selectedProduct && !checkoutOpen}
            onOpen={openCustomerOrders}
          />
        )}

      {selectedProduct && (
        <ProductSheet
          product={selectedProduct}
          cartQuantity={Number(cart[selectedProduct.code] || 0)}
          quantity={selectedProductQuantity}
          onClose={isDashboard ? () => setSelectedProduct(null) : retailBack}
          onConfirm={() => {
            updateQuantity(selectedProduct.code, selectedProductQuantity);
            if (isDashboard) setSelectedProduct(null); else retailBack();
          }}
          onQuantityChange={(nextQuantity) => {
            if (!isValidQuantityStep(nextQuantity, selectedProduct)) {
              showQuantityNotice(getQuantityRuleMessage(selectedProduct));
            }

            setSelectedProductQuantity(clampQuantity(nextQuantity, selectedProduct));
          }}
        />
      )}

      {checkoutOpen && (
        <CheckoutSheet
          retail={!isDashboard}
          checkoutStep={retailCheckoutStep}
          onCheckoutStepChange={setRetailCheckoutStep}
          onNavigateBack={retailBack}
          cartItems={checkoutCartItems}
          currentUser={currentUser}
          customer={customer}
          fulfillmentType={fulfillmentType}
          routeSlots={routeSlots}
          routeSlotId={routeSlotId}
          deliveryMode={deliveryMode}
          savedAddresses={savedAddresses}
          selectedSavedAddress={selectedSavedAddress}
          alternateDelivery={alternateDelivery}
          alternateLocating={alternateLocating}
          notes={notes}
          submitting={submitting}
          appliedCoupon={appliedCoupon}
          couponDiscount={couponDiscount}
          discountBenefit={discountBenefit}
          couponInput={couponInput}
          couponMessage={couponMessage}
          approximateTotalAmount={approximateTotalAmount}
          discountedProductTotal={discountedProductTotal}
          bacCheckout={bacCheckout}
          deliveryQuote={deliveryQuote}
          deliverySummary={deliverySummary}
          deliveryFeeAmount={deliveryFeeAmount}
          estimatedRewardPoints={estimatedRewardPoints}
          storeOperationStatus={storeOperationStatus}
          storeClosedMessage={storeClosedMessage}
          totalAmount={originalProductTotal}
          rewardSettings={rewardSettings}
          selectedReward={selectedRewardRedemption}
          firstOrderRewardEnabled={firstOrderRewardEnabled && Boolean(firstOrderProgress.currentTier)}
          firstOrderProgress={firstOrderProgress}
          selectedFirstOrderGift={selectedFirstOrderGift}
          welcomeCoupon={welcomeCoupon}
          welcomeCouponStatus={welcomeCouponStatus}
          welcomeCouponExpiryLabel={welcomeCouponExpiryLabel}
          welcomeCouponActionBusy={welcomeCouponActionBusy}
          defaultLocation={selectedBranch.storeLocation}
          selectedBranch={selectedBranch}
          onClose={() => { setCheckoutOpen(false); setRetailCheckoutStep('cart'); }}
          onCustomerChange={updateCustomer}
          onFulfillmentTypeChange={(value) => {
            if (value === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN && !isRouteSanMartinEnabled(granadaRouteBranch)) {
              alert(ROUTE_SAN_MARTIN_PAUSED_MESSAGE);
              return;
            }
            if (value === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN && selectedBranch?.id !== 'granada') {
              setCheckoutOpen(false);
              openBranchSelector();
              return;
            }
            setFulfillmentType(value);
          }}
          onRouteSlotChange={setRouteSlotId}
          onDeliveryModeChange={setDeliveryMode}
          onSavedAddressSelect={(addressId) => {
            setSelectedSavedAddressId(addressId);
            setDeliveryMode('perfil');
          }}
          onQuantityChange={updateQuantity}
          onAlternateDeliveryChange={updateAlternateDelivery}
          onCaptureAlternateLocation={captureAlternateLocation}
          onApplyCoupon={applyCoupon}
          onApplySpecificCoupon={applyResolvedCoupon}
          onCouponInputChange={setCouponInput}
          onEditProfile={() => openProfilePanel('addresses')}
          onNotesChange={setNotes}
          onOpenLogin={() => openAuthSheet('login', 'checkout')}
          onOpenRegister={() => openAuthSheet('register', 'checkout')}
          onOpenRewards={() => openRewardsPanel({ closeCheckout: true })}
          onOpenFirstOrderGift={() => openFirstOrderGiftSelector()}
          onClaimWelcomeCoupon={handleClaimWelcomeCoupon}
          onClearSelectedReward={clearSelectedReward}
          onRemoveCoupon={removeCoupon}
          onStoreClosed={() => setStoreClosedNoticeOpen(true)}
          onSubmit={submitOrder}
        />
      )}

      {ordersOpen && currentUser && (
        <OrdersSheet
          currentUser={currentUser}
          orders={customerOrders}
          createdOrder={createdOrder}
          onCancelOrder={cancelCustomerOrder}
          onBacPayment={isDashboard ? undefined : (order, mode) => { setOrdersOpen(false); openBacPayment(order, mode); }}
          onClose={() => setOrdersOpen(false)}
        />
      )}

      {pendingOrderUpdateReview && (
        isPoketPaymentOrder(pendingOrderUpdateReview) ? (
          <PoketReadyPaymentModal
            order={pendingOrderUpdateReview}
            onPay={acceptPendingOrderUpdate}
            onLater={handleRejectPendingOrderUpdate}
          />
        ) : (
          <OrderUpdateReviewModal
            order={pendingOrderUpdateReview}
            currentUser={currentUser}
            onAccept={acceptPendingOrderUpdate}
            onReject={handleRejectPendingOrderUpdate}
          />
        )
      )}

      {storeClosedNoticeOpen && (
        <StoreClosedNoticeModal
          scheduleRows={storeOperationScheduleRows}
          onClose={() => {
            setStoreClosedNoticeOpen(false);
          }}
        />
      )}

      {profileOpen && currentUser && (
        <ProfileSheet
          user={currentUser}
          view={profileView}
          defaultLocation={selectedBranch.storeLocation}
          saving={submitting}
          onClose={isDashboard ? () => setProfileOpen(false) : retailBack}
          onSignOut={clearStoreSession}
          onSave={handleProfileSave}
          onRequestDeletion={handleAccountDeletionRequest}
        />
      )}

      <StoreRewardsSheet
        open={rewardsOpen}
        view={goldView}
        onViewChange={setGoldView}
        currentUser={currentUser}
        settings={rewardSettings}
        rewards={storeRewards}
        account={rewardAccount}
        transactions={rewardTransactions}
        cartAmount={approximateTotalAmount}
        selectedReward={selectedRewardRedemption}
        displayName={rewardProgramName}
        rewardActionBusy={rewardActionBusy}
        onSelectReward={handleSelectReward}
        onClearSelectedReward={clearSelectedReward}
        onClose={closeRewardsPanel}
        onOpenAuth={() => openAuthSheet('login', 'rewards')}
        goldProgram={goldProgram}
        pendingInvoices={goldPendingInvoices}
        onScanInvoice={() => setGoldScannerOpen(true)}
      />

      <FirstOrderRewardSelector
        open={firstOrderGiftOpen}
        items={availableFirstOrderGifts}
        selectedItem={selectedFirstOrderGift}
        premium={Boolean(firstOrderProgress.premium)}
        notice={firstOrderGiftNotice}
        celebrate={isDashboard && firstOrderGiftCelebrate}
        onSelect={selectFirstOrderGift}
        onClose={() => {
          setFirstOrderGiftOpen(false);
          setFirstOrderGiftCelebrate(false);
        }}
      />

      {authSheetOpen && (
        <StoreAuthSheet
          authMode={authMode}
          authForm={authForm}
          authError={authError}
          authNotice={authNotice}
          authLoading={authLoading}
          authLocating={authLocating}
          authProviderDraft={authProviderDraft}
          brandTitle={storeBrandTitle}
          defaultLocation={selectedBranch.storeLocation}
          locked={!isDashboard && !currentUser}
          onClose={closeAuthSheet}
          onBrowseCatalog={browseCatalogAsGuest}
          onAuthModeChange={(mode) => {
            setAuthMode(mode);
            if (mode !== 'register') {
              setAuthProviderDraft(null);
            }
            setAuthError('');
            setAuthNotice('');
          }}
          onFormChange={updateAuthForm}
          onCaptureLocation={captureAuthLocation}
          onManualLocation={(location) => {
            updateAuthForm('ubicacion', location);
            updateAuthForm(
              'direccion',
              fillAddressFromLocation(authForm.direccion, location, 'Ubicacion seleccionada en el mapa')
            );
          }}
          onLogin={handleStoreLogin}
          onGoogleLogin={() => handleStoreSocialLogin('google')}
          onAppleLogin={canUseAppleSignIn(Capacitor) ? () => handleStoreSocialLogin('apple') : undefined}
          onPasswordReset={handleStorePasswordReset}
          onRegister={handleStoreRegister}
        />
      )}

      {welcomeCouponOpen && welcomeCoupon && (
        <WelcomeCouponModal
          welcomeCoupon={welcomeCoupon}
          status={welcomeCouponStatus}
          canApply={
            welcomeCouponStatus === 'claimed' &&
            Number(originalProductTotal || 0) >= Number(welcomeCoupon.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM)
          }
          expiresLabel={welcomeCouponExpiryLabel}
          heroImage={welcomeCouponHeroImage}
          busy={welcomeCouponActionBusy}
          onClose={() => setWelcomeCouponOpen(false)}
          onClaim={handleClaimWelcomeCoupon}
          onApply={() => {
            if (welcomeCoupon?.coupon) {
              applyResolvedCoupon(welcomeCoupon.coupon);
              setWelcomeCouponOpen(false);
            }
          }}
        />
      )}

      {popupAdOpen && openedPopupAdId === BOX_ANNOUNCEMENT_ID && openedPopupAd && (
        <RetailBoxSalesAnnouncement products={boxSalesProducts} onAction={openPopupAdTarget}
          onClose={() => { setPopupAdOpen(false); setOpenedPopupAdId(''); }} />
      )}
      {popupAdOpen && openedPopupAd && openedPopupAdId !== BOX_ANNOUNCEMENT_ID && (
        <StorePopupAdModal
          popupAd={openedPopupAd}
          onAction={openPopupAdTarget}
          onClose={() => {
            setPopupAdOpen(false);
            setOpenedPopupAdId('');
          }}
        />
      )}

      {goldScannerOpen && !goldClaimToken && (
        <GoldInvoiceScanner onToken={openGoldClaimFromScanner} onClose={() => setGoldScannerOpen(false)} />
      )}

      {goldClaimToken && !authSheetOpen && (
        <GoldInvoiceClaimSheet
          key={goldClaimToken}
          token={goldClaimToken}
          currentUser={currentUser}
          onRequestAuth={(authModeRequested) => openAuthSheet(authModeRequested, 'gold-invoice')}
          onClose={closeGoldClaim}
          onOpenMembership={openMembershipFromGoldClaim}
        />
      )}

      <StoreBranchSelector
        open={branchSelectorOpen}
        mode={branchSelectorMode}
        branches={storeBranches}
        selectedBranch={selectedBranch}
        nearestCandidate={nearestBranchCandidate}
        userLocation={branchLocation}
        onSelect={selectStoreBranch}
        onKeepCurrent={keepCurrentBranchForAlternateAddress}
        onClose={() => {
          setNearestBranchCandidate(null);
          setBranchSelectorOpen(false);
        }}
      />

      {cartCoverageNotice && <StoreBranchSelector
        open mode="coverage" branches={storeBranches} selectedBranch={selectedBranch}
        nearestCandidate={cartCoverageNotice.nearest} userLocation={cartCoverageNotice.location}
        onSelect={branch => { selectStoreBranch(branch); setCartCoverageNotice(null); }}
        onShowBranches={() => { setCartCoverageNotice(null); openBranchSelector(); }}
        onClose={() => setCartCoverageNotice(null)}
      />}
      {orderSuccessOpen && <OrderSuccessSheet retail={!isDashboard} onClose={dismissOrderSuccess} />}
      {bacSheet && <BacCardSheet
        key={`${bacSheet.order.firebaseKey}-${bacSheet.mode}`}
        order={bacSheet.order}
        mode={bacSheet.mode}
        switchChoices={STORE_PAYMENT_OPTIONS.map((value) => {
          const meta = getPaymentMeta(value);
          return { ...meta, iconNode: meta.value === 'LINK DE PAGO' ? <PoketLogo size={28} inverted={false} /> : <StoreCheckoutIcon name={meta.icon} /> };
        })}
        Back={StoreBackButton}
        money={formatCurrency}
        onClose={closeBacSheet}
        onFinished={() => closeBacSheet('finished')}
      />}
    </div>
    </RetailHomeContext.Provider>
  );
}

function WelcomeCouponModal({
  welcomeCoupon,
  status = 'available',
  canApply = false,
  expiresLabel = '',
  heroImage = '',
  busy = false,
  onClose,
  onClaim,
  onApply,
}) {
  const amount = `C$${Math.round(Number(welcomeCoupon?.amount || STORE_WELCOME_COUPON_AMOUNT))}`;
  const minimum = `C$${Math.round(
    Number(welcomeCoupon?.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM)
  )}`;
  const isClaimedReminder = status === 'claimed';
  const overlayStyle = {
    position: 'fixed',
    inset: 0,
    zIndex: 80,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '18px',
    background:
      'linear-gradient(180deg, rgba(7, 18, 37, 0.80) 0%, rgba(4, 12, 26, 0.92) 100%)',
    backdropFilter: 'blur(8px)',
  };
  const cardStyle = {
    position: 'relative',
    width: 'min(460px, 100%)',
    minHeight: 'min(86vh, 760px)',
    overflow: 'hidden',
    borderRadius: '34px',
    border: '1px solid rgba(255,255,255,0.1)',
    boxShadow: '0 34px 90px rgba(0, 0, 0, 0.48)',
    backgroundImage: heroImage
      ? `linear-gradient(180deg, rgba(7, 9, 14, 0.12) 0%, rgba(7, 9, 14, 0.54) 38%, rgba(7, 9, 14, 0.92) 100%), url(${heroImage})`
      : 'linear-gradient(180deg, #161616 0%, #090909 100%)',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    color: '#fff',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
  };
  const buttonStyle = {
    width: '100%',
    border: 'none',
    borderRadius: 999,
    padding: '18px 24px',
    fontSize: '1rem',
    fontWeight: 900,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    background: 'linear-gradient(135deg, #0f3b82 0%, #2166d9 100%)',
    color: '#fff',
    boxShadow: '0 16px 34px rgba(13, 71, 161, 0.34)',
    cursor: busy ? 'wait' : 'pointer',
  };

  return (
    <div style={overlayStyle}>
      <div style={cardStyle}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar promocion"
          style={{
            position: 'absolute',
            top: 18,
            right: 18,
            width: 42,
            height: 42,
            borderRadius: '50%',
            border: '1px solid rgba(255,255,255,0.16)',
            background: 'rgba(10, 10, 10, 0.4)',
            color: '#fff',
            fontSize: 22,
            cursor: 'pointer',
          }}
        >
          ×
        </button>

        <div style={{ padding: '34px 28px 0' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 14,
              padding: '12px 16px',
              borderRadius: 24,
              background: 'rgba(0, 0, 0, 0.36)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <img
              src={LOGO_PATH}
              alt="Carnes San Martin"
              style={{ width: 54, height: 54, objectFit: 'contain' }}
            />
            <div style={{ display: 'grid', gap: 2 }}>
              <strong style={{ fontSize: 20, lineHeight: 1 }}>Carnes San Martin</strong>
              <span style={{ fontSize: 16, fontWeight: 700, opacity: 0.9 }}>Granada</span>
            </div>
          </div>

          <div style={{ marginTop: 34 }}>
            <div style={{ fontSize: 26, fontWeight: 900, lineHeight: 1.05, letterSpacing: '-0.04em' }}>
              {isClaimedReminder ? 'APLICA TU CUPON DE' : 'GANASTE UN CUPON DE'}
            </div>
            <div
              style={{
                marginTop: 12,
                fontSize: 'clamp(4rem, 18vw, 7rem)',
                lineHeight: 0.96,
                fontWeight: 1000,
                letterSpacing: '-0.08em',
                color: '#f5cf59',
                textShadow: '0 10px 30px rgba(0,0,0,0.26)',
              }}
            >
              {amount}
            </div>
            <div style={{ marginTop: 10, fontSize: 22, fontWeight: 800 }}>
              Canjeable en tu siguiente compra
            </div>
            <div
              style={{
                marginTop: 18,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '11px 18px',
                borderRadius: 999,
                background: 'linear-gradient(135deg, #0b49ba 0%, #1f76ff 100%)',
                color: '#fff',
                fontSize: 18,
                fontWeight: 800,
                boxShadow: '0 18px 32px rgba(15, 80, 190, 0.32)',
              }}
            >
              Tu compra debe ser como minimo de {minimum}
            </div>
            {expiresLabel ? (
              <div
                style={{
                  marginTop: 14,
                  fontSize: 16,
                  fontWeight: 800,
                  letterSpacing: '0.01em',
                  color: 'rgba(255,255,255,0.92)',
                }}
              >
                Vencimiento: {expiresLabel}
              </div>
            ) : null}
          </div>
        </div>

        <div style={{ padding: '0 28px 28px' }}>
          <button
            type="button"
            style={buttonStyle}
            onClick={isClaimedReminder ? (canApply ? onApply : onClose) : onClaim}
            disabled={busy}
          >
            {busy ? 'Activando...' : isClaimedReminder ? (canApply ? 'Aplicar cupon' : 'Seguir comprando') : 'Canjear'}
          </button>
        </div>
      </div>
    </div>
  );
}

function StoreAuthView({
  authMode,
  authForm,
  authError,
  authNotice,
  authLoading,
  authLocating,
  authProviderDraft,
  brandTitle = 'Delivery Carnes San Martin Granada',
  defaultLocation = MAP_PICKER_DEFAULT_LOCATION,
  embedded = false,
  onAuthModeChange,
  onCaptureLocation,
  onManualLocation,
  onFormChange,
  onLogin,
  onGoogleLogin,
  onAppleLogin,
  onPasswordReset,
  onRegister,
  onBrowseCatalog,
}) {
  const isRegister = authMode === 'register';
  const isAuthProfileCompletion = isRegister && Boolean(authProviderDraft?.uid);

  const content = (
    <section className={`store-auth-card ${embedded ? 'inline' : ''}`}>
      <div className="store-auth-brand">
        <img className="store-logo" src={LOGO_PATH} alt="Carnes San Martin" />
        <h1>{brandTitle}</h1>
        <p>Inicia sesion para pedir en linea, acumular puntos y seguir tus pedidos.</p>
      </div>

      <div className="store-auth-toggle">
        <button
          type="button"
          className={!isRegister ? 'active' : ''}
          onClick={() => onAuthModeChange('login')}
        >
          Ingresar
        </button>
        <button
          type="button"
          className={isRegister ? 'active' : ''}
          onClick={() => onAuthModeChange('register')}
        >
          Crear cuenta
        </button>
      </div>

      <h2 style={{ margin: '0 0 4px', fontSize: 26 }}>{isRegister ? 'Crea tu usuario' : 'Bienvenido'}</h2>
      <p style={{ margin: '0 0 16px', color: '#6b7280', fontWeight: 700 }}>
        {isRegister
          ? isAuthProfileCompletion
            ? 'Completa los datos que faltan para terminar tu cuenta.'
            : 'Usaremos estos datos para tus pedidos delivery.'
          : 'Ingresa con tu correo o telefono y contrasena.'}
      </p>

      {authError && <div className="store-auth-error">{authError}</div>}
      {authNotice && <div className="store-auth-notice">{authNotice}</div>}

      {onAppleLogin && !isAuthProfileCompletion && (
        <button type="button" className="store-button store-apple-button" onClick={onAppleLogin} disabled={authLoading}>
          <svg className="store-apple-mark" viewBox="9 8 19 23" fill="currentColor" aria-hidden="true" focusable="false">
            <path d="M24.76888,20.30068a4.94881,4.94881,0,0,1,2.35656-4.15206,5.06566,5.06566,0,0,0-3.99116-2.15768c-1.67924-.17626-3.30719,1.00483-4.1629,1.00483-.87227,0-2.18977-.98733-3.6085-.95814a5.31529,5.31529,0,0,0-4.47292,2.72787c-1.934,3.34842-.49141,8.26947,1.3612,10.97608.9269,1.32535,2.01018,2.8058,3.42763,2.7533,1.38706-.05753,1.9051-.88448,3.5794-.88448,1.65876,0,2.14479.88448,3.591.8511,1.48838-.02416,2.42613-1.33124,3.32051-2.66914a10.962,10.962,0,0,0,1.51842-3.09251A4.78205,4.78205,0,0,1,24.76888,20.30068Z" />
            <path d="M22.03725,12.21089a4.87248,4.87248,0,0,0,1.11452-3.49062,4.95746,4.95746,0,0,0-3.20758,1.65961,4.63634,4.63634,0,0,0-1.14371,3.36139A4.09905,4.09905,0,0,0,22.03725,12.21089Z" />
          </svg>
          Continuar con Apple
        </button>
      )}

      <button
        type="button"
        className="store-button secondary store-google-button"
        onClick={onGoogleLogin}
        disabled={authLoading}
      >
        <span className="store-google-mark">G</span>
        Continuar con Google
      </button>

      <div className="store-auth-choice-divider">o</div>

      <form className="store-form" onSubmit={isRegister ? onRegister : onLogin}>
        {isRegister && (
          <input
            className="store-field"
            value={authForm.nombre}
            onChange={(event) => onFormChange('nombre', event.target.value)}
            placeholder="Nombre completo"
            aria-label="Nombre completo"
            autoComplete="name"
            required
          />
        )}
        <input
          className="store-field"
          type={isRegister ? 'email' : 'text'}
          value={authForm.email}
          onChange={(event) => onFormChange('email', event.target.value)}
          placeholder={isRegister ? 'Correo electronico' : 'Correo o telefono'}
          disabled={isAuthProfileCompletion}
          autoComplete={isRegister ? 'email' : 'username'}
          aria-label={isRegister ? 'Correo electronico' : 'Correo o telefono'}
          required
        />
        {isRegister && (
          <input
            className="store-field"
            value={authForm.telefono}
            onChange={(event) => onFormChange('telefono', event.target.value)}
            placeholder="Telefono o WhatsApp"
            aria-label="Telefono o WhatsApp"
            autoComplete="tel"
            required
          />
        )}
        {!isAuthProfileCompletion && (
          <>
            <input
              className="store-field"
              type="password"
              value={authForm.password}
              onChange={(event) => onFormChange('password', event.target.value)}
              placeholder="Contrasena"
              aria-label="Contrasena"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              required
            />
            {!isRegister && (
              <button
                type="button"
                className="store-auth-link-button"
                onClick={onPasswordReset}
                disabled={authLoading}
              >
                Olvide mi contrasena
              </button>
            )}
          </>
        )}
        {isRegister && !isAuthProfileCompletion && (
          <input
            className="store-field"
            type="password"
            value={authForm.confirmPassword}
            onChange={(event) => onFormChange('confirmPassword', event.target.value)}
            placeholder="Confirmar contrasena"
            aria-label="Confirmar contrasena"
            autoComplete="new-password"
            required
          />
        )}
        {isRegister && (
          <>
            <LocationCaptureBlock
              location={authForm.ubicacion}
              defaultLocation={defaultLocation}
              locating={authLocating}
              onCapture={onCaptureLocation}
              onManualLocation={onManualLocation}
              onAddressResolved={(value) => {
                if (shouldAutofillAddress(authForm.direccion)) {
                  onFormChange('direccion', value);
                }
              }}
            />
            <AddressNameField
              value={authForm.nombreDireccion}
              onChange={(value) => onFormChange('nombreDireccion', value)}
            />
            <label className="store-field-stack">
              <span className="store-field-caption">Direccion seleccionada</span>
              <input
                className="store-field"
                value={authForm.direccion}
                onChange={(event) => onFormChange('direccion', event.target.value)}
                placeholder="Confirma o completa tu direccion"
                autoComplete="street-address"
                required
              />
            </label>
            <label className="store-field-stack">
              <span className="store-field-caption">
                Referencia <strong>(opcional)</strong> - Direccion escrita
              </span>
              <input
                className="store-field"
                value={authForm.referencia}
                onChange={(event) => onFormChange('referencia', event.target.value)}
                placeholder="Ejemplo: Claro 3 1/2 cuadra al lago. Porton negro"
                autoComplete="off"
              />
            </label>
          </>
        )}
        {isAuthProfileCompletion && authProviderDraft?.provider === 'apple' && (
          <label className="store-apple-consent">
            <input type="checkbox" required />
            <span>Autorizo asociar mi nombre, telefono y direccion con mi cuenta de Apple para gestionar mis pedidos.</span>
          </label>
        )}
        <button type="submit" className="store-button" disabled={authLoading}>
          {authLoading
            ? 'Procesando...'
            : isAuthProfileCompletion
              ? 'Completar cuenta'
              : isRegister
                ? 'Crear cuenta y entrar'
                : 'Entrar a la tienda'}
        </button>
        {onBrowseCatalog && (
          <>
            <button type="button" className="store-button secondary" onClick={onBrowseCatalog} disabled={authLoading}>
              Navegar catalogo
            </button>
            <div className="store-auth-inline-note">Puedes explorar y agregar productos al carrito como invitado.</div>
          </>
        )}
      </form>
      <p style={{ margin: '14px 0 0', textAlign: 'center', color: '#64748b', fontSize: 13, lineHeight: 1.5 }}>
        Al crear una cuenta aceptas nuestra{' '}
        <a
          href={STORE_PRIVACY_URL}
          target="_blank"
          rel="noreferrer"
          style={{ color: '#0b5ea8', fontWeight: 900 }}
        >
          politica de privacidad
        </a>.
      </p>
    </section>
  );

  if (embedded) {
    return content;
  }

  return <div className="store-auth-page">{content}</div>;
}

function StoreProfileGlyph({ active = false }) {
  return (
    <>
      <svg
        className="store-profile-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 21a8 8 0 0 0-16 0" />
        <circle cx="12" cy="8" r="4" />
      </svg>
      {active && <span className="store-profile-indicator" aria-hidden="true" />}
    </>
  );
}

function StoreBackButton({ onClick, label = 'Volver', local = false, withHome = true }) {
  const button = (
    <button type="button" className="store-back" onClick={onClick} aria-label={label} data-retail-back data-retail-local-back={local || undefined}>
        <span className="store-back-icon" aria-hidden="true">←</span>
      <span className="store-back-label">{label}</span>
    </button>
  );
  return withHome ? <RetailBackActions>{button}</RetailBackActions> : button;
}

function StoreAuthSheet({ onClose, locked = false, ...props }) {
  return (
    <div className="store-sheet-overlay auth-overlay">
      <div className="store-auth-sheet">
        <div className="store-sheet-head">
          {locked ? <RetailHomeButton /> : <StoreBackButton onClick={onClose} />}
          <strong>{locked ? 'Ingresa a la tienda' : 'Inicia sesion'}</strong>
        </div>
        <StoreAuthView {...props} embedded />
      </div>
    </div>
  );
}

const getGoogleLatLngValue = (location, key) => {
  if (!location) {
    return Number.NaN;
  }

  const value = location[key];
  return Number(typeof value === 'function' ? value.call(location) : value);
};

function StoreMapSearchGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="2" />
      <path d="m15.5 15.5 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function StoreMapPinGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21s6-5.1 6-11a6 6 0 1 0-12 0c0 5.9 6 11 6 11Z"
        fill="currentColor"
      />
      <circle cx="12" cy="10" r="2.4" fill="#fff" />
    </svg>
  );
}

function StoreLocateGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
      <circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function GooglePlacesSearchInput({ defaultLocation, onSelect, onUnavailable }) {
  const hostRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  const onUnavailableRef = useRef(onUnavailable);
  const [loading, setLoading] = useState(true);
  const normalizedDefaultLocation = normalizeLocation(defaultLocation);
  const defaultLat = Number(normalizedDefaultLocation?.lat || 0);
  const defaultLng = Number(normalizedDefaultLocation?.lng || 0);

  onSelectRef.current = onSelect;
  onUnavailableRef.current = onUnavailable;

  useEffect(() => {
    let disposed = false;
    let autocompleteElement = null;
    let selectHandler = null;

    const initializeAutocomplete = async () => {
      try {
        const { PlaceAutocompleteElement } = await importGoogleMapsLibrary('places');
        if (disposed || !hostRef.current) {
          return;
        }

        autocompleteElement = new PlaceAutocompleteElement();
        autocompleteElement.placeholder = 'Busca tu direccion, negocio o restaurante';
        autocompleteElement.style.width = '100%';

        try {
          autocompleteElement.includedRegionCodes = ['ni'];
          if (defaultLat && defaultLng) {
            autocompleteElement.locationBias = {
              center: { lat: defaultLat, lng: defaultLng },
              radius: 45000,
            };
          }
        } catch (error) {
          console.warn('No se pudo aplicar el sesgo local de Google Places:', error);
        }

        selectHandler = async ({ placePrediction }) => {
          try {
            const place = placePrediction?.toPlace?.();
            if (!place) {
              return;
            }

            await place.fetchFields({
              fields: ['displayName', 'formattedAddress', 'location', 'id', 'googleMapsURI'],
            });
            const lat = getGoogleLatLngValue(place.location, 'lat');
            const lng = getGoogleLatLngValue(place.location, 'lng');
            const nextLocation = normalizeLocation({
              lat,
              lng,
              label: place.formattedAddress || place.displayName || '',
              placeId: place.id || '',
              mapsUrl: place.googleMapsURI || '',
              updatedAt: Date.now(),
            });

            if (nextLocation) {
              onSelectRef.current?.({
                ...nextLocation,
                shortLabel: String(place.displayName || place.formattedAddress || '').trim(),
                provider: 'google',
              });
              autocompleteElement.value = '';
            }
          } catch (error) {
            console.error('No se pudo abrir la ubicacion elegida en Google Maps:', error);
          }
        };

        autocompleteElement.addEventListener('gmp-select', selectHandler);
        hostRef.current.replaceChildren(autocompleteElement);
        setLoading(false);
      } catch (error) {
        console.warn('Google Places no esta disponible; se usara la busqueda alternativa.', error);
        if (!disposed) {
          setLoading(false);
          onUnavailableRef.current?.();
        }
      }
    };

    initializeAutocomplete();

    return () => {
      disposed = true;
      if (autocompleteElement && selectHandler) {
        autocompleteElement.removeEventListener('gmp-select', selectHandler);
      }
      hostRef.current?.replaceChildren();
    };
  }, [defaultLat, defaultLng]);

  return (
    <div className="store-google-places-field">
      <div ref={hostRef} />
      {loading && <div className="store-location-feedback">Conectando con Google Maps...</div>}
    </div>
  );
}

function FallbackLocationSearch({ onSelect }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    const trimmedQuery = searchQuery.trim();

    if (trimmedQuery.length < 3) {
      setSearchResults([]);
      setSearchError('');
      return undefined;
    }

    const timeoutId = window.setTimeout(async () => {
      setSearching(true);
      setSearchError('');

      try {
        const results = await searchLocationCandidates(trimmedQuery, {
          countryCode: 'ni',
          limit: 12,
          broad: true,
        });
        setSearchResults(results);
        if (results.length === 0) {
          setSearchError('No encontramos coincidencias. Prueba con barrio, negocio, calle o referencia.');
        }
      } catch (error) {
        console.error('No se pudieron buscar direcciones:', error);
        setSearchResults([]);
        setSearchError('No pudimos buscar direcciones en este momento. Tambien puedes usar tu ubicacion actual.');
      } finally {
        setSearching(false);
      }
    }, 320);

    return () => window.clearTimeout(timeoutId);
  }, [searchQuery]);

  return (
    <>
      <label className="store-map-search-field">
        <span className="store-map-search-icon"><StoreMapSearchGlyph /></span>
        <input
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Busca tu direccion, negocio o restaurante"
        />
      </label>
      {searching && <div className="store-location-feedback">Buscando ubicaciones...</div>}
      {searchError && <div className="store-location-feedback error">{searchError}</div>}
      {searchQuery.trim().length >= 3 && (
        <a
          className="store-location-feedback"
          href={buildGoogleMapsAddressUrl(searchQuery)}
          target="_blank"
          rel="noreferrer"
        >
          Ver esta busqueda en Google Maps
        </a>
      )}
      {searchResults.length > 0 && (
        <div className="store-location-results">
          {searchResults.map((result) => (
            <button
              key={`${result.placeId || result.label}-${result.lat}-${result.lng}`}
              type="button"
              className="store-location-result"
              onClick={() => {
                onSelect(result);
                setSearchQuery('');
                setSearchResults([]);
                setSearchError('');
              }}
            >
              <span className="store-location-result-pin"><StoreMapPinGlyph /></span>
              <span>
                <strong>{result.shortLabel || 'Direccion encontrada'}</strong>
                <small>{result.label}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function LocationSearchControl({ defaultLocation, onSelect }) {
  const [useGooglePlaces, setUseGooglePlaces] = useState(() => hasGoogleMapsApiKey());

  return useGooglePlaces ? (
    <GooglePlacesSearchInput
      defaultLocation={defaultLocation}
      onSelect={onSelect}
      onUnavailable={() => setUseGooglePlaces(false)}
    />
  ) : (
    <FallbackLocationSearch onSelect={onSelect} />
  );
}

function GoogleMapPickerCanvas({ selected, onCenterChange, onUnavailable }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const onCenterChangeRef = useRef(onCenterChange);
  const onUnavailableRef = useRef(onUnavailable);
  const [loading, setLoading] = useState(true);

  onCenterChangeRef.current = onCenterChange;
  onUnavailableRef.current = onUnavailable;

  useEffect(() => {
    let disposed = false;
    let idleListener = null;
    let clickListener = null;

    const initializeMap = async () => {
      try {
        const { Map } = await importGoogleMapsLibrary('maps');
        if (disposed || !hostRef.current) {
          return;
        }

        mapRef.current = new Map(hostRef.current, {
          center: { lat: selected.lat, lng: selected.lng },
          zoom: 17,
          disableDefaultUI: true,
          clickableIcons: true,
          gestureHandling: 'greedy',
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          keyboardShortcuts: false,
        });

        idleListener = mapRef.current.addListener('idle', () => {
          const center = mapRef.current?.getCenter?.();
          const lat = getGoogleLatLngValue(center, 'lat');
          const lng = getGoogleLatLngValue(center, 'lng');
          const nextLocation = normalizeLocation({ lat, lng, updatedAt: Date.now() });
          if (nextLocation) {
            onCenterChangeRef.current?.(nextLocation);
          }
        });
        clickListener = mapRef.current.addListener('click', (event) => {
          if (event?.latLng) {
            mapRef.current?.panTo(event.latLng);
          }
        });
        setLoading(false);
      } catch (error) {
        console.warn('Google Maps no esta disponible; se usara el mapa alternativo.', error);
        if (!disposed) {
          setLoading(false);
          onUnavailableRef.current?.();
        }
      }
    };

    initializeMap();

    return () => {
      disposed = true;
      idleListener?.remove?.();
      clickListener?.remove?.();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const mapCenter = map?.getCenter?.();
    if (!map || !mapCenter) {
      return;
    }

    const currentLat = getGoogleLatLngValue(mapCenter, 'lat');
    const currentLng = getGoogleLatLngValue(mapCenter, 'lng');
    if (Math.abs(currentLat - selected.lat) + Math.abs(currentLng - selected.lng) > 0.00002) {
      map.panTo({ lat: selected.lat, lng: selected.lng });
    }
  }, [selected.lat, selected.lng]);

  return (
    <div className="store-google-map-shell">
      <div ref={hostRef} className="store-google-map-canvas" />
      <span className="store-map-center-pin" aria-hidden="true" />
      <span className="store-map-center-shadow" aria-hidden="true" />
      {loading && <div className="store-map-loading">Cargando Google Maps...</div>}
    </div>
  );
}

function LocationCaptureBlock({
  location,
  defaultLocation = MAP_PICKER_DEFAULT_LOCATION,
  locating,
  onCapture,
  onManualLocation,
  onAddressResolved,
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const mapUrl = buildGoogleMapsPlaceUrl(location);
  const embedUrl = buildGoogleMapsEmbedUrl(location);

  const selectSearchResult = (result) => {
    onManualLocation(result);
    onAddressResolved?.(result.label || result.shortLabel || '');
  };

  return (
    <div className="store-location-card">
      <div>
        <strong>Ubica tu direccion en el mapa</strong>
        <span>
          Busca un negocio, barrio o direccion. Luego mueve el pin hasta el punto exacto de entrega.
        </span>
      </div>
      <LocationSearchControl
        defaultLocation={location || defaultLocation}
        onSelect={selectSearchResult}
      />
      <div className="store-location-actions">
        <button type="button" className="store-button secondary" onClick={onCapture} disabled={locating}>
          {locating ? 'Buscando tu ubicacion...' : 'Usar mi ubicacion actual'}
        </button>
        <button type="button" className="store-button" onClick={() => setPickerOpen(true)}>
          {hasLocation(location) ? 'Ajustar pin en el mapa' : 'Elegir punto en el mapa'}
        </button>
      </div>
      {hasLocation(location) && (
        <>
          <div className="store-location-selected">
            <span className="store-location-confirmed-badge">Ubicacion confirmada</span>
            <strong>{location?.label || 'Punto exacto guardado'}</strong>
          </div>
          <div className="store-location-map">
            <iframe title="Ubicacion de entrega" src={embedUrl} loading="lazy" />
          </div>
          <a href={mapUrl} target="_blank" rel="noreferrer">
            Abrir punto en Google Maps
          </a>
        </>
      )}
      {pickerOpen && (
        <MapPointPicker
          location={location}
          defaultLocation={defaultLocation}
          onClose={() => setPickerOpen(false)}
          onSave={(nextLocation) => {
            onManualLocation(nextLocation);
            onAddressResolved?.(nextLocation?.label || '');
            setPickerOpen(false);
          }}
        />
      )}
    </div>
  );
}

function AddressNameField({ value, onChange }) {
  const presetNames = ['Casa', 'Trabajo'];
  const currentValue = String(value || '').trim();
  const customSelected = !presetNames.includes(currentValue);

  return (
    <fieldset className="store-address-name-field">
      <legend>Nombre de la direccion</legend>
      <div className="store-address-name-options">
        {presetNames.map((name) => (
          <button
            key={name}
            type="button"
            className={currentValue === name ? 'active' : ''}
            aria-pressed={currentValue === name}
            onClick={() => onChange(name)}
          >
            {name}
          </button>
        ))}
        <button
          type="button"
          className={customSelected ? 'active' : ''}
          aria-pressed={customSelected}
          onClick={() => {
            if (!customSelected) {
              onChange('');
            }
          }}
        >
          Otro
        </button>
      </div>
      {customSelected && (
        <input
          className="store-field"
          value={currentValue}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Ej. Casa de mama"
          maxLength={40}
          autoFocus
        />
      )}
    </fieldset>
  );
}

function MapPointPicker({
  location,
  defaultLocation = MAP_PICKER_DEFAULT_LOCATION,
  onClose,
  onSave,
}) {
  const initialLocationRef = useRef(null);
  if (!initialLocationRef.current) {
    initialLocationRef.current =
      normalizeLocation(location) ||
      normalizeLocation(defaultLocation) ||
      MAP_PICKER_DEFAULT_LOCATION;
  }
  const initialLocation = initialLocationRef.current;
  const [center, setCenter] = useState(initialLocation);
  const [selected, setSelected] = useState(initialLocation);
  const [zoom, setZoom] = useState(16);
  const [savingPoint, setSavingPoint] = useState(false);
  const [draggingMap, setDraggingMap] = useState(false);
  const [locatingPoint, setLocatingPoint] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState(null);
  const [showPinHelp, setShowPinHelp] = useState(true);
  const [useGoogleMap, setUseGoogleMap] = useState(() => hasGoogleMapsApiKey());
  const dragStateRef = useRef(null);
  const fallbackMapRef = useRef(null);
  const [mapViewport, setMapViewport] = useState({
    width: MAP_PICKER_WIDTH,
    height: MAP_PICKER_HEIGHT,
  });

  useEffect(() => {
    const mapNode = fallbackMapRef.current;
    if (useGoogleMap || !mapNode) {
      return undefined;
    }

    const updateViewport = () => {
      const rect = mapNode.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }

      setMapViewport((current) => {
        const nextWidth = Math.round(rect.width);
        const nextHeight = Math.round(rect.height);
        return current.width === nextWidth && current.height === nextHeight
          ? current
          : { width: nextWidth, height: nextHeight };
      });
    };

    updateViewport();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateViewport) : null;
    observer?.observe(mapNode);
    window.addEventListener('resize', updateViewport);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateViewport);
    };
  }, [useGoogleMap]);

  const mapGeometry = useMemo(() => {
    const centerPoint = locationToWorldPoint(center, zoom);
    const topLeft = {
      x: centerPoint.x - mapViewport.width / 2,
      y: centerPoint.y - mapViewport.height / 2,
    };
    const tileStartX = Math.floor(topLeft.x / MAP_PICKER_TILE_SIZE);
    const tileEndX = Math.floor((topLeft.x + mapViewport.width) / MAP_PICKER_TILE_SIZE);
    const tileStartY = Math.floor(topLeft.y / MAP_PICKER_TILE_SIZE);
    const tileEndY = Math.floor((topLeft.y + mapViewport.height) / MAP_PICKER_TILE_SIZE);
    const tileCount = 2 ** zoom;
    const tiles = [];

    for (let x = tileStartX; x <= tileEndX; x += 1) {
      for (let y = tileStartY; y <= tileEndY; y += 1) {
        if (y < 0 || y >= tileCount) {
          continue;
        }

        const wrappedX = ((x % tileCount) + tileCount) % tileCount;
        tiles.push({
          key: `${zoom}-${x}-${y}`,
          src: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`,
          left: x * MAP_PICKER_TILE_SIZE - topLeft.x,
          top: y * MAP_PICKER_TILE_SIZE - topLeft.y,
        });
      }
    }

    return { tiles, topLeft };
  }, [center, mapViewport.height, mapViewport.width, zoom]);

  const selectedPoint = useMemo(() => {
    const point = locationToWorldPoint(selected, zoom);
    return {
      left: point.x - mapGeometry.topLeft.x,
      top: point.y - mapGeometry.topLeft.y,
    };
  }, [mapGeometry.topLeft.x, mapGeometry.topLeft.y, selected, zoom]);

  const getMapEventPoint = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (mapViewport.width / rect.width),
      y: (event.clientY - rect.top) * (mapViewport.height / rect.height),
    };
  };

  const movePinToLocation = (nextLocation) => {
    const normalized = normalizeLocation(nextLocation);
    if (!normalized) {
      return;
    }

    setSelected(normalized);
    setCenter(normalized);
    setLocationFeedback(null);
  };

  const captureCurrentPoint = async () => {
    setLocatingPoint(true);
    setLocationFeedback(null);
    try {
      const currentLocation = await getBrowserLocation();
      let resolvedLocation = currentLocation;

      try {
        resolvedLocation = (await reverseGeocodeLocation(currentLocation)) || currentLocation;
      } catch (addressError) {
        console.warn('Se obtuvo el GPS, pero no se pudo resolver la direccion:', addressError);
      }

      movePinToLocation(resolvedLocation);
      setShowPinHelp(false);
      setLocationFeedback({
        type: 'success',
        message: 'Ubicacion encontrada. Ajusta el pin sobre la entrada y presiona Continuar.',
      });
    } catch (error) {
      if (Number(error?.code) === 1) {
        console.info('El usuario no concedio permiso de ubicacion en el mapa.');
      } else {
        console.warn('No se pudo obtener la ubicacion actual en el mapa:', error);
      }
      setShowPinHelp(false);
      setLocationFeedback({
        type: 'error',
        message: getBrowserLocationErrorMessage(error),
      });
    } finally {
      setLocatingPoint(false);
    }
  };

  const handleMapPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCenterPoint: locationToWorldPoint(center, zoom),
      rectWidth: rect.width,
      rectHeight: rect.height,
      dragged: false,
    };

    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDraggingMap(true);
  };

  const handleMapPointerMove = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = (event.clientX - dragState.startClientX) * (mapViewport.width / dragState.rectWidth);
    const deltaY = (event.clientY - dragState.startClientY) * (mapViewport.height / dragState.rectHeight);

    if (Math.abs(deltaX) + Math.abs(deltaY) > 4) {
      dragState.dragged = true;
    }

    if (!dragState.dragged) {
      return;
    }

    event.preventDefault();
    movePinToLocation(
      worldPointToLocation(
        dragState.startCenterPoint.x - deltaX,
        dragState.startCenterPoint.y - deltaY,
        zoom
      )
    );
  };

  const finishMapPointer = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) {
      return;
    }

    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDraggingMap(false);

    if (dragState.dragged) {
      return;
    }

    const point = getMapEventPoint(event);
    const nextLocation = worldPointToLocation(
      mapGeometry.topLeft.x + point.x,
      mapGeometry.topLeft.y + point.y,
      zoom
    );

    movePinToLocation(nextLocation);
  };

  const cancelMapPointer = (event) => {
    if (dragStateRef.current?.pointerId === event.pointerId) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      dragStateRef.current = null;
      setDraggingMap(false);
    }
  };

  const updatePinFromMapCenter = (nextLocation) => {
    const normalized = normalizeLocation(nextLocation);
    if (!normalized) {
      return;
    }

    setSelected((current) => {
      const samePoint =
        Math.abs(Number(current?.lat || 0) - normalized.lat) +
          Math.abs(Number(current?.lng || 0) - normalized.lng) <
        0.00002;
      return samePoint ? current : { ...normalized, label: '' };
    });
    setCenter(normalized);
    setLocationFeedback(null);
  };

  const pickerContent = (
    <div className="store-sheet-overlay retail-map-overlay">
      <div className="store-map-picker" role="dialog" aria-modal="true" aria-label="Ubica el punto exacto">
        <div className="store-map-picker-head">
          <div>
            <strong>Ubica el punto exacto</strong>
            <span>Mueve el mapa y deja el pin sobre la entrada.</span>
          </div>
          <StoreBackButton onClick={onClose} local />
        </div>

        <div className="store-map-picker-search">
          <LocationSearchControl
            defaultLocation={initialLocation}
            onSelect={movePinToLocation}
          />
        </div>

        <div className="store-map-stage">
          {useGoogleMap ? (
            <GoogleMapPickerCanvas
              selected={selected}
              onCenterChange={updatePinFromMapCenter}
              onUnavailable={() => setUseGoogleMap(false)}
            />
          ) : (
            <div
              ref={fallbackMapRef}
              className={`store-map-canvas ${draggingMap ? 'dragging' : ''}`}
              onPointerDown={handleMapPointerDown}
              onPointerMove={handleMapPointerMove}
              onPointerUp={finishMapPointer}
              onPointerCancel={cancelMapPointer}
            >
              {mapGeometry.tiles.map((tile) => (
                <img
                  key={tile.key}
                  src={tile.src}
                  alt=""
                  loading="lazy"
                  referrerPolicy="strict-origin-when-cross-origin"
                  style={{ left: tile.left, top: tile.top }}
                />
              ))}
              <span className="store-map-pin" style={{ left: selectedPoint.left, top: selectedPoint.top }} />
              <span className="store-map-attribution">
                &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>
              </span>
              <div className="store-map-hint">Arrastra el mapa o toca para mover el pin</div>
            </div>
          )}
          {showPinHelp && (
            <div className="store-map-pin-help" role="status">
              <button type="button" aria-label="Cerrar ayuda" onClick={() => setShowPinHelp(false)}>
                x
              </button>
              <strong>El pin no esta bien ubicado?</strong>
              <span>Mueve el mapa hasta que el pin quede sobre la entrada donde recibiras el pedido.</span>
            </div>
          )}
          <button
            type="button"
            className="store-map-current-location"
            onClick={captureCurrentPoint}
            disabled={locatingPoint}
          >
            <span><StoreLocateGlyph /></span>
            {locatingPoint ? 'Buscando...' : 'Mi ubicacion'}
          </button>
        </div>

        {locationFeedback && (
          <div
            className={`store-map-location-feedback ${locationFeedback.type === 'error' ? 'error' : ''}`}
            role={locationFeedback.type === 'error' ? 'alert' : 'status'}
          >
            <span>{locationFeedback.message}</span>
            <button
              type="button"
              aria-label="Cerrar aviso de ubicacion"
              onClick={() => setLocationFeedback(null)}
            >
              x
            </button>
          </div>
        )}

        <div className="store-map-confirm-panel">
          <div className="store-map-confirm-address">
            <span className="store-map-confirm-icon"><StoreMapPinGlyph /></span>
            <div>
              <small>Punto de entrega</small>
              <strong>{selected?.label || 'Punto seleccionado en el mapa'}</strong>
              <span>El repartidor llegara exactamente a este pin.</span>
            </div>
          </div>
          <a className="store-map-google-link" href={buildGoogleMapsPlaceUrl(selected)} target="_blank" rel="noreferrer">
            Ver punto en Google Maps
          </a>
          <div className="store-map-picker-actions">
            <button
              type="button"
              className="store-button"
              disabled={savingPoint}
              onClick={async () => {
                setSavingPoint(true);
                try {
                  const resolvedLocation = (await reverseGeocodeLocation(selected)) || selected;
                  onSave(resolvedLocation);
                } catch (error) {
                  console.error('No se pudo resolver el punto seleccionado:', error);
                  onSave(selected);
                } finally {
                  setSavingPoint(false);
                }
              }}
            >
              {savingPoint ? 'Confirmando direccion...' : 'Continuar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(pickerContent, document.body)
    : pickerContent;
}

function ProfileSheet({
  user,
  view = 'all',
  defaultLocation = MAP_PICKER_DEFAULT_LOCATION,
  saving,
  onClose,
  onSave,
  onSignOut,
  onRequestDeletion,
}) {
  const [profileName, setProfileName] = useState(user?.nombre || '');
  const [addresses, setAddresses] = useState(() => normalizeStoreAddresses(user || {}));
  const [addressDraft, setAddressDraft] = useState(null);
  const [addressLocating, setAddressLocating] = useState(false);
  const [deletionOpen, setDeletionOpen] = useState(false);
  const [deletionReason, setDeletionReason] = useState('');
  const [deletionBusy, setDeletionBusy] = useState(false);

  const updateAddressDraft = (field, value) => {
    setAddressDraft((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const openAddressEditor = (address = null) => {
    setAddressDraft(
      createStoreAddressDraft(
        address || {
          nombre: addresses.length === 0 ? 'Casa' : '',
          predeterminada: addresses.length === 0,
        }
      )
    );
  };

  const saveAddressDraft = () => {
    if (
      !String(addressDraft?.nombre || '').trim() ||
      !String(addressDraft?.direccion || '').trim() ||
      !hasLocation(addressDraft?.ubicacion)
    ) {
      alert('Escribe el nombre, la direccion y confirma el punto exacto en el mapa.');
      return;
    }

    const nextAddress = createStoreAddressDraft(addressDraft);
    const alreadyExists = addresses.some((address) => address.id === nextAddress.id);
    const shouldBeDefault = nextAddress.predeterminada || addresses.length === 0;
    const nextAddresses = alreadyExists
      ? addresses.map((address) => (address.id === nextAddress.id ? nextAddress : address))
      : [...addresses, nextAddress];

    setAddresses(
      nextAddresses.map((address, index) => ({
        ...address,
        predeterminada: shouldBeDefault
          ? address.id === nextAddress.id
          : address.predeterminada || (index === 0 && !nextAddresses.some((item) => item.predeterminada)),
      }))
    );
    setAddressDraft(null);
  };

  const removeAddress = (addressId) => {
    if (addresses.length <= 1) {
      alert('Debes conservar al menos una direccion para tus pedidos.');
      return;
    }

    const removedAddress = addresses.find((address) => address.id === addressId);
    if (!window.confirm(`Eliminar ${removedAddress?.nombre || 'esta direccion'}?`)) {
      return;
    }

    const nextAddresses = addresses.filter((address) => address.id !== addressId);
    setAddresses(
      nextAddresses.map((address, index) => ({
        ...address,
        predeterminada: removedAddress?.predeterminada ? index === 0 : address.predeterminada,
      }))
    );
  };

  const setDefaultAddress = (addressId) => {
    setAddresses((current) =>
      current.map((address) => ({
        ...address,
        predeterminada: address.id === addressId,
      }))
    );
  };

  const handleSubmit = () => {
    const primaryAddress = addresses.find((address) => address.predeterminada) || addresses[0];
    if (!profileName.trim() || !primaryAddress || !hasLocation(primaryAddress.ubicacion)) {
      alert('Nombre y al menos una direccion con punto exacto son obligatorios.');
      return;
    }

    onSave({
      nombre: profileName,
      nombreDireccion: primaryAddress.nombre,
      direccion: primaryAddress.direccion,
      referencia: primaryAddress.referencia,
      ubicacion: primaryAddress.ubicacion,
      direccionesGuardadas: addresses,
    });
  };

  const captureProfileLocation = async () => {
    setAddressLocating(true);
    try {
      const currentLocation = await getBrowserLocation();
      let location = currentLocation;

      try {
        location = (await reverseGeocodeLocation(currentLocation)) || currentLocation;
      } catch (addressError) {
        console.warn('Se obtuvo el GPS, pero no se pudo resolver la direccion:', addressError);
      }

      setAddressDraft((current) => ({
        ...current,
        ubicacion: location,
        direccion: shouldAutofillAddress(current?.direccion)
          ? location?.label || 'Ubicacion guardada desde el mapa'
          : current?.direccion,
      }));
    } catch (error) {
      console.error('No se pudo obtener ubicacion:', error);
      alert(getBrowserLocationErrorMessage(error));
    } finally {
      setAddressLocating(false);
    }
  };

  const submitDeletionRequest = async () => {
    if (!onRequestDeletion || deletionBusy) {
      return;
    }

    const confirmed = window.confirm(
      'Quieres solicitar la eliminacion de tu cuenta? Tus puntos, cupones y beneficios dejaran de estar disponibles.'
    );
    if (!confirmed) {
      return;
    }

    setDeletionBusy(true);
    try {
      await onRequestDeletion(deletionReason);
    } catch {
      setDeletionBusy(false);
    }
  };

  return (
    <div className="store-sheet-overlay">
      <div className={`store-sheet store-profile-address-sheet view-${view}`}>
        <div className="store-sheet-head">
          <StoreBackButton onClick={addressDraft ? () => setAddressDraft(null) : onClose} local={Boolean(addressDraft)} />
          <strong>{addressDraft ? (addresses.some((address) => address.id === addressDraft.id) ? 'Editar dirección' : 'Nueva dirección') : view === 'addresses' ? 'Direcciones' : view === 'help' ? 'Ayuda y privacidad' : 'Mi información'}</strong>
        </div>

        {addressDraft ? (
          <div className="store-address-editor store-form">
            <AddressNameField
              value={addressDraft.nombre}
              onChange={(value) => updateAddressDraft('nombre', value)}
            />
            <LocationCaptureBlock
              location={addressDraft.ubicacion}
              defaultLocation={defaultLocation}
              locating={addressLocating}
              onCapture={captureProfileLocation}
              onManualLocation={(location) => {
                setAddressDraft((current) => ({
                  ...current,
                  ubicacion: location,
                  direccion: shouldAutofillAddress(current?.direccion)
                    ? location?.label || 'Ubicacion seleccionada en el mapa'
                    : current?.direccion,
                }));
              }}
              onAddressResolved={(value) => {
                setAddressDraft((current) => ({
                  ...current,
                  direccion: shouldAutofillAddress(current?.direccion) ? value : current?.direccion,
                }));
              }}
            />
            <label className="store-field-stack">
              <span className="store-field-caption">Direccion escrita</span>
              <textarea
                className="store-field store-address-textarea"
                value={addressDraft.direccion}
                onChange={(event) => updateAddressDraft('direccion', event.target.value)}
                placeholder="Ej. Residencial, kilometro, calle y numero de casa"
                maxLength={250}
              />
            </label>
            <label className="store-field-stack">
              <span className="store-field-caption">Indicaciones de entrega</span>
              <textarea
                className="store-field store-address-textarea"
                value={addressDraft.referencia}
                onChange={(event) => updateAddressDraft('referencia', event.target.value)}
                placeholder="Ej. Porton blanco, tocar timbre"
                maxLength={180}
              />
            </label>
            <button
              type="button"
              className={`store-address-default-toggle ${addressDraft.predeterminada ? 'active' : ''}`}
              aria-pressed={addressDraft.predeterminada}
              onClick={() => updateAddressDraft('predeterminada', !addressDraft.predeterminada)}
            >
              <span>{addressDraft.predeterminada ? '✓' : ''}</span>
              Usar como direccion principal
            </button>
            <button type="button" className="store-button" onClick={saveAddressDraft}>
              Guardar direccion
            </button>
          </div>
        ) : (
          <div className="store-profile-address-content">
            <div className="store-profile-contact-card">
              <label className="store-field-stack">
                <span className="store-field-caption">Nombre y apellido</span>
                <input
                  className="store-field"
                  value={profileName}
                  onChange={(event) => setProfileName(event.target.value)}
                  placeholder="Nombre completo"
                />
              </label>
              <label className="store-field-stack">
                <span className="store-field-caption">Numero de contacto</span>
                <input className="store-field" value={user?.telefono || ''} disabled />
              </label>
            </div>

            <section className="store-saved-addresses">
              <div className="store-saved-addresses-head">
                <div>
                  <span>Tus ubicaciones</span>
                  <h2>Direcciones guardadas</h2>
                </div>
                <button type="button" onClick={() => openAddressEditor()}>
                  + Agregar
                </button>
              </div>

              <div className="store-saved-address-list">
                {addresses.map((address) => (
                  <article key={address.id} className={`store-saved-address-card ${address.predeterminada ? 'active' : ''}`}>
                    <span className="store-saved-address-pin"><StoreMapPinGlyph /></span>
                    <div className="store-saved-address-copy">
                      <div>
                        <strong>{address.nombre}</strong>
                        {address.predeterminada && <small>Principal</small>}
                      </div>
                      <p>{address.direccion}</p>
                      {address.referencia && <span>{address.referencia}</span>}
                    </div>
                    <div className="store-saved-address-actions">
                      {!address.predeterminada && (
                        <button type="button" onClick={() => setDefaultAddress(address.id)}>
                          Hacer principal
                        </button>
                      )}
                      <button type="button" onClick={() => openAddressEditor(address)}>Editar</button>
                      {addresses.length > 1 && (
                        <button type="button" className="danger" onClick={() => removeAddress(address.id)}>
                          Eliminar
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <button type="button" className="store-button retail-profile-save" disabled={saving} onClick={handleSubmit}>
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
            {view === 'all' && <button type="button" className="store-button secondary" onClick={onSignOut}>Cerrar sesión</button>}
            <div className="retail-help-content" style={{ borderTop: '1px solid #dbe5ef', marginTop: 8, paddingTop: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <a
                className="store-button secondary"
                href={STORE_PRIVACY_URL}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                Privacidad
              </a>
              <button
                type="button"
                className="store-button secondary"
                onClick={() => setDeletionOpen((current) => !current)}
              >
                Eliminar cuenta
              </button>
            </div>
            {deletionOpen && (
              <div style={{ marginTop: 12, padding: 14, borderRadius: 16, background: '#fff4f4', border: '1px solid #fecaca' }}>
                <strong style={{ display: 'block', color: '#991b1b' }}>Solicitar eliminacion</strong>
                <p style={{ margin: '6px 0 10px', color: '#7f1d1d', fontSize: 13, lineHeight: 1.45 }}>
                  Procesaremos tu solicitud en un plazo de hasta 30 dias. Algunos registros pueden conservarse por obligaciones legales.
                </p>
                <textarea
                  className="store-field"
                  value={deletionReason}
                  onChange={(event) => setDeletionReason(event.target.value)}
                  placeholder="Motivo (opcional)"
                  maxLength={500}
                  style={{ minHeight: 78, resize: 'vertical' }}
                />
                <button
                  type="button"
                  className="store-button"
                  disabled={deletionBusy}
                  onClick={submitDeletionRequest}
                  style={{ marginTop: 10, background: '#b91c1c' }}
                >
                  {deletionBusy ? 'Enviando solicitud...' : 'Confirmar solicitud'}
                </button>
                <a
                  href={STORE_ACCOUNT_DELETION_URL}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'block', marginTop: 10, textAlign: 'center', color: '#7f1d1d', fontWeight: 800, fontSize: 12 }}
                >
                  Solicitar desde la pagina web
                </a>
              </div>
            )}
          </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PromotionViewer({ promotions, activeIndex, onChange, onClose }) {
  const promotion = promotions[activeIndex] || null;
  const isFirstPromotion = activeIndex <= 0;
  const isLastPromotion = activeIndex >= promotions.length - 1;

  const goToPrevious = () => {
    if (isFirstPromotion) {
      return;
    }

    onChange(activeIndex - 1);
  };

  const goToNext = () => {
    if (isLastPromotion) {
      onClose();
      return;
    }

    onChange(activeIndex + 1);
  };

  useEffect(() => {
    if (!promotion || typeof window === 'undefined') {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      if (isLastPromotion) {
        onClose();
        return;
      }

      onChange(activeIndex + 1);
    }, STORE_STORY_DURATION_MS);

    return () => window.clearTimeout(timeoutId);
  }, [promotion, activeIndex, isLastPromotion, onChange, onClose]);

  useEffect(() => {
    if (!promotion || typeof window === 'undefined') {
      return undefined;
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goToPrevious();
        return;
      }

      if (event.key === 'ArrowRight' || event.key === ' ') {
        event.preventDefault();
        goToNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [promotion, activeIndex]);

  useEffect(() => {
    if (!promotion || typeof document === 'undefined') {
      return undefined;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [promotion]);

  if (!promotion) {
    return null;
  }

  return (
    <div className="store-story-viewer-overlay" onClick={onClose}>
      <div
        className="store-story-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={`Combo ${activeIndex + 1} de ${promotions.length}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="store-story-progress" aria-hidden="true">
          {promotions.map((item, index) => (
            <span key={item.id} className="store-story-progress-track">
              <span
                className={[
                  'store-story-progress-fill',
                  index === activeIndex ? 'active' : '',
                  index < activeIndex ? 'done' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={index === activeIndex ? { animationDuration: `${STORE_STORY_DURATION_MS}ms` } : undefined}
              />
            </span>
          ))}
        </div>

        <div className="store-story-viewer-head">
          <div className="store-story-viewer-meta">
            <span className="store-story-viewer-count">
              Combo {activeIndex + 1} / {promotions.length}
            </span>
            <strong>{promotion.title}</strong>
          </div>
          <button type="button" className="store-story-close" onClick={onClose} aria-label="Cerrar historias">
            ×
          </button>
        </div>

        <div className="store-story-frame">
          <img src={promotion.image} alt={promotion.title} />
          <div className="store-story-scrim top" />
          <div className="store-story-scrim bottom" />

          <div className="store-story-nav" aria-hidden="true">
            <button
              type="button"
              onClick={goToPrevious}
              disabled={isFirstPromotion}
              aria-label="Combo anterior"
            />
            <button
              type="button"
              onClick={goToNext}
              aria-label={isLastPromotion ? 'Cerrar historias' : 'Siguiente combo'}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function QuantityInput({ value, step, className, onChange, ariaLabel }) {
  const [draftValue, setDraftValue] = useState(value ? String(value) : '');

  useEffect(() => {
    setDraftValue(value ? String(value) : '');
  }, [value]);

  const handleChange = (event) => {
    const nextValue = event.target.value.replace(',', '.');

    if (!/^\d*\.?\d*$/.test(nextValue)) {
      return;
    }

    setDraftValue(nextValue);
    onChange(nextValue);
  };

  return (
    <input
      className={className}
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draftValue}
      placeholder="0"
      onChange={handleChange}
      onBlur={() => setDraftValue(value ? String(value) : '')}
    />
  );
}

function FloatingCart({
  cartItems,
  cartCount,
  discountBenefit,
  approximateTotalAmount,
  onCheckout,
  onQuantityChange,
}) {
  return (
    <aside className="store-floating-cart" aria-label="Carrito flotante">
      <div className="store-floating-cart-head">
        <div>
          <strong>Tu carrito</strong>
          <span>{cartCount === 1 ? '1 producto agregado' : `${cartCount} productos agregados`}</span>
        </div>
        <button type="button" className="store-button" onClick={onCheckout}>
          Ver pedido
        </button>
      </div>

      <div className="store-floating-cart-items">
        {cartItems.map((item) => {
          const step = getQuantityStep({ unit: item.unidad, quantityStep: item.quantityStep });
          const minQuantity = getMinQuantity({ unit: item.unidad, minQuantity: item.minQuantity });
          const currentQuantity = Number(item.cantidad || 0);

          return (
            <div key={item.codigo} className="store-floating-cart-item">
              <img
                className="store-floating-cart-thumb"
                src={item.image || LOGO_PATH}
                alt={item.nombre}
                onError={(event) => {
                  if (event.currentTarget.dataset.fallbackApplied === 'true') return;
                  event.currentTarget.dataset.fallbackApplied = 'true';
                  event.currentTarget.src = LOGO_PATH;
                }}
              />
              <div>
                <p className="store-floating-cart-name">{item.nombre}</p>
                <div className="store-floating-cart-controls">
                  <button
                    type="button"
                    aria-label={`Quitar ${item.nombre}`}
                    onClick={() =>
                      onQuantityChange(
                        item.codigo,
                        currentQuantity <= minQuantity + QUANTITY_EPSILON ? 0 : currentQuantity - step
                      )
                    }
                  >
                    -
                  </button>
                  <QuantityInput
                    className="store-floating-qty-input"
                    step={step}
                    value={currentQuantity}
                    ariaLabel={`Cantidad de ${item.nombre}`}
                    onChange={(nextValue) => onQuantityChange(item.codigo, nextValue)}
                  />
                  <button
                    type="button"
                    aria-label={`Agregar ${item.nombre}`}
                    onClick={() => onQuantityChange(item.codigo, currentQuantity + step)}
                  >
                    +
                  </button>
                  <strong>{formatCurrency(item.subtotal)}</strong>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="store-floating-cart-total">
        <div>
          <small>Total</small>
          {Number(discountBenefit?.amount || 0) > 0 && (
            <span>
              {getStoreDiscountBenefitLabel(discountBenefit)}: -{formatCurrency(discountBenefit.amount)}
            </span>
          )}
          <strong>{formatCurrency(approximateTotalAmount)}</strong>
          <em>Nota: Total puede variar por diferencia en pesos de sus productos.</em>
        </div>
        <button type="button" className="store-button" onClick={onCheckout}>
          Confirmar
        </button>
      </div>
    </aside>
  );
}

function MobileCartBar({ cartCount, approximateTotalAmount, hidden, onOpen }) {
  return (
    <button
      type="button"
      className={`store-mobile-cart ${hidden ? 'hidden' : ''}`}
      onClick={onOpen}
      aria-label="Abrir carrito"
    >
      <div>
        <strong>{cartCount === 1 ? '1 producto' : `${cartCount} productos`}</strong>
        <span>{formatCurrency(approximateTotalAmount)}</span>
      </div>
      <em>Ver carrito</em>
    </button>
  );
}

function StoreMobileBottomNav({
  activeKey = 'home',
  currentUser = null,
  rewardPoints = 0,
  hasTrackedOrder = false,
  onSelect,
}) {
  const items = [
    { key: 'home', label: 'Inicio', icon: 'home' },
    { key: 'categories', label: 'Categorías', icon: 'categories' },
    { key: 'activity', label: 'Actividad', icon: 'activity', badge: hasTrackedOrder ? 'dot' : '' },
    { key: 'profile', label: 'Perfil', icon: 'profile', badge: currentUser && Number(rewardPoints || 0) > 0 ? 'dot' : '' },
  ];

  return (
    <nav className="store-mobile-bottom-nav" aria-label="Navegacion movil de tienda">
      {items.map((item) => {
        const active = activeKey === item.key;
        const badgeClass =
          item.badge === 'dot' ? 'store-mobile-nav-badge dot' : 'store-mobile-nav-badge';

        return (
          <button
            key={item.key}
            type="button"
            className={`store-mobile-nav-button ${active ? 'active' : ''}`}
            aria-pressed={active}
            onClick={() => onSelect?.(item.key)}
          >
            <span className="store-mobile-nav-icon">
              <StoreCheckoutIcon name={item.icon} />
            </span>
            {item.badge ? <span className={badgeClass}>{item.badge === 'dot' ? '' : item.badge}</span> : null}
            <span className="store-mobile-nav-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

function StoreMobileCategoriesPage({ categories, counts, activeCategory, onSelectCategory }) {
  return (
    <section className="store-mobile-app-page retail-categories">
      <h1>Categorías</h1>
      <div className="retail-category-grid">
        {categories.map((category) => (
          <button key={category.id} type="button" onClick={() => onSelectCategory(category)}>
            <span className="retail-category-icon" aria-hidden="true"><StoreCategoryIcon category={category} /></span>
            <span><strong>{category.label}</strong><small>{Number(counts?.[category.id] || 0)} productos</small></span>
            <span className="retail-chevron" aria-hidden="true">›</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function StoreMobileActivityPage({ currentUser, orders, createdOrder, onCancelOrder, onBacPayment, selectedOrderId, onSelectOrder, onOrderBack, filter: controlledFilter, onFilterChange }) {
  const [localFilter, setLocalFilter] = useState('active');
  const filter = controlledFilter || localFilter;
  const setFilter = onFilterChange || setLocalFilter;
  const listedOrders = Array.isArray(orders) ? [...orders] : [];
  if (createdOrder && !listedOrders.some((order) => isSameStoreCustomerOrder(order, createdOrder))) listedOrders.unshift(createdOrder);
  const selectedOrder = listedOrders.find((order) => String(order.firebaseKey || order.id) === selectedOrderId);
  const completed = (order) => ['entregado', 'cancelado'].includes(normalizeCustomerOrderStatus(order.estado));
  const active = listedOrders.filter((order) => !completed(order));
  const previous = listedOrders.filter(completed).sort((a, b) => getStoreOrderTimestampMs(b) - getStoreOrderTimestampMs(a));
  if (selectedOrder) return (
    <section className="store-mobile-app-page retail-order-screen">
      <div className="retail-catalog-heading"><StoreBackButton onClick={onOrderBack} label="Actividad" withHome={false} /><h1>Tu pedido</h1></div>
      <OrderStatusCard order={selectedOrder} currentUser={currentUser} onCancelOrder={onCancelOrder} onBacPayment={onBacPayment} highlight />
    </section>
  );
  const visible = filter === 'active' ? active : previous;
  return (
    <section className="store-mobile-app-page retail-activity">
      <h1>Actividad</h1>
      <div className="retail-segmented" aria-label="Historial de pedidos">
        <button type="button" aria-pressed={filter === 'active'} onClick={() => setFilter('active')}>En curso {active.length > 0 ? `· ${active.length}` : ''}</button>
        <button type="button" aria-pressed={filter === 'previous'} onClick={() => setFilter('previous')}>Anteriores</button>
      </div>
      {filter === 'previous' && <p className="retail-muted">Últimos 3 meses</p>}
      {visible.length ? <div className="retail-order-list">{visible.map((order) => {
        const meta = getCustomerStatusMetaV2(order);
        return <button key={order.firebaseKey || order.id} type="button" className="retail-order-row" onClick={() => onSelectOrder(String(order.firebaseKey || order.id))}>
          <StoreCheckoutIcon name={completed(order) ? 'activity' : 'delivery'} />
          <span><strong>Pedido #{formatOrderNumber(order)}</strong><small>{formatStoreOrderActivityDate(order)}</small><span className="retail-order-state">{meta.label}</span></span>
          <span><strong>{formatCurrency(order.total || order.totalFinal || order.totalActualizado || order.totalAproximado || 0)}</strong><small>Ver pedido →</small></span>
        </button>;
      })}</div> : <div className="retail-empty"><StoreCheckoutIcon name="activity" /><h2>{filter === 'active' ? 'Sin pedidos en curso' : 'Sin pedidos anteriores'}</h2><p>Los pedidos de tu cuenta aparecerán aquí.</p></div>}
    </section>
  );
}

function StoreMobileProfilePage(props) {
  return <RetailProfile {...props} />;
}

function ProductSheet({ product, cartQuantity, quantity, onClose, onConfirm, onQuantityChange }) {
  const subtotal = Number(quantity || 0) * Number(product.price || 0);
  const step = getQuantityStep(product);
  const minQuantity = getMinQuantity(product);
  const quickQuantities = getQuickQuantities(product, quantity);
  const nextQuickQuantity = Number(((quickQuantities[quickQuantities.length - 1] || minQuantity) + step).toFixed(3));
  const discountedPrice = hasDiscountedStorePrice(product);

  return (
    <div className="store-sheet-overlay product-overlay">
      <div className="store-sheet full store-product-sheet">
        <div className="store-sheet-head product">
          <StoreBackButton onClick={onClose} />
          <div className="store-product-sheet-heading">
            <span>{product.boxSale?.sourceCode || product.code}</span>
            <strong>Detalle del producto</strong>
          </div>
        </div>

        <div className="store-detail-grid">
          <div className="store-detail-image">
            <img
              src={product.image || PRODUCT_PLACEHOLDER_PATH}
              alt={product.name}
              onError={(event) => {
                if (event.currentTarget.dataset.fallbackApplied === 'true') return;
                event.currentTarget.dataset.fallbackApplied = 'true';
                event.currentTarget.src = PRODUCT_PLACEHOLDER_PATH;
                event.currentTarget.classList.add('store-product-image-fallback');
              }}
            />
            {discountedPrice && <RetailPromoSeal promotion={product.specialPromotion} />}
          </div>
          <div className="store-product-sheet-copy">
            <div className="store-product-sheet-info">
            <h2 className="store-product-sheet-title">{product.name}</h2>
            {product.specialPromotion?.title && (
              <div className="store-product-sheet-promo">
                {product.specialPromotion.title} · {formatPromotionPercent(product.specialPromotion.discountPct)} OFF
              </div>
            )}
            <div className={`store-price-stack store-price-sheet ${discountedPrice ? 'promo' : ''}`}>
              {discountedPrice && <span className="store-price-old">{formatCurrency(product.originalPrice)}</span>}
              <p className="store-price" style={{ margin: 0 }}>
                {formatCurrency(product.price)}
              </p>
            </div>
            <p className="store-unit">{product.description || `Precio por ${product.unit}`}</p>
            <p className="store-unit" style={{ marginTop: 8 }}>
              {getQuantityRuleMessage(product)}
            </p>
            {cartQuantity > 0 && (
              <p className="store-unit" style={{ marginTop: 6 }}>
                Actualmente tienes {formatStoreQuantity(cartQuantity, product.unit)} {product.unit} en carrito.
              </p>
            )}

            <div className="store-qty-row">
              {quickQuantities.map((weight) => (
                <button
                  key={weight}
                  type="button"
                  className={`store-chip ${quantity === weight ? 'active' : ''}`}
                  onClick={() => onQuantityChange(weight)}
                >
                  {formatStoreQuantity(weight, product.unit)} {product.unit}
                </button>
              ))}
              <button
                type="button"
                className="store-chip store-chip-more"
                onClick={() => onQuantityChange(nextQuickQuantity)}
              >
                + {formatStoreQuantity(nextQuickQuantity, product.unit)} {product.unit}
              </button>
            </div>

            <div className="store-stepper">
              <button
                type="button"
                aria-label={`Reducir cantidad de ${product.name}`}
                onClick={() => onQuantityChange(quantity <= minQuantity + QUANTITY_EPSILON ? 0 : quantity - step)}
              >
                -
              </button>
              <QuantityInput
                className="store-qty-input"
                step={step}
                value={quantity}
                ariaLabel={`Cantidad de ${product.name}`}
                onChange={onQuantityChange}
              />
              <button type="button" aria-label={`Aumentar cantidad de ${product.name}`} onClick={() => onQuantityChange(quantity > 0 ? quantity + step : minQuantity)}>
                +
              </button>
            </div>
            </div>
          </div>
        </div>

        <div className="store-product-sheet-footer">
            <p className="store-unit store-product-sheet-selection">
              {quantity > 0
                ? `${formatStoreQuantity(quantity, product.unit)} ${product.unit} seleccionado`
                : `Elige la cantidad en ${product.unit}`}
            </p>

            <button
              type="button"
              className="store-button"
              style={{ width: '100%' }}
              disabled={quantity <= 0 && cartQuantity <= 0}
              onClick={onConfirm}
            >
              {quantity > 0
                ? `${cartQuantity > 0 ? 'Actualizar carrito' : 'Agregar al carrito'} · ${formatCurrency(subtotal)}`
                : cartQuantity > 0
                  ? 'Quitar del carrito'
                  : 'Selecciona cantidad para agregar'}
            </button>
        </div>
      </div>
    </div>
  );
}

function StoreCheckoutIcon({ name }) {
  const commonProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  const icons = {
    route: (
      <svg {...commonProps}>
        <path d="M5 18c2.8-5 11.2-2 14-7" />
        <circle cx="5" cy="18" r="2" />
        <circle cx="19" cy="7" r="2" />
      </svg>
    ),
    delivery: (
      <svg {...commonProps}>
        <path d="M3 7h11v9H3z" />
        <path d="M14 10h3l3 3v3h-6z" />
        <circle cx="7" cy="18" r="2" />
        <circle cx="17" cy="18" r="2" />
      </svg>
    ),
    pickup: (
      <svg {...commonProps}>
        <path d="M6 8h12l-1 12H7z" />
        <path d="M9 8a3 3 0 0 1 6 0" />
        <path d="M8 12h8" />
      </svg>
    ),
    home: (
      <svg {...commonProps}>
        <path d="M4 11 12 4l8 7" />
        <path d="M6 10v10h12V10" />
        <path d="M10 20v-5h4v5" />
      </svg>
    ),
    categories: (
      <svg {...commonProps}>
        <rect x="4" y="4" width="6" height="6" rx="1.5" />
        <rect x="14" y="4" width="6" height="6" rx="1.5" />
        <rect x="4" y="14" width="6" height="6" rx="1.5" />
        <rect x="14" y="14" width="6" height="6" rx="1.5" />
      </svg>
    ),
    cart: (
      <svg {...commonProps}>
        <path d="M3.5 5h2l1.7 9.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 1.9-1.4L21 8H7" />
        <circle cx="9.5" cy="19" r="1.3" />
        <circle cx="17.5" cy="19" r="1.3" />
      </svg>
    ),
    orders: (
      <svg {...commonProps}>
        <path d="M7 4h10" />
        <path d="M7 8h10" />
        <path d="M7 12h6" />
        <path d="M6 20h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2Z" />
      </svg>
    ),
    activity: (
      <svg {...commonProps}>
        <path d="M7 4h10v16l-5-2.8L7 20z" />
        <path d="M9.5 8h5" />
        <path d="M9.5 11.5h5" />
      </svg>
    ),
    reward: (
      <svg {...commonProps}>
        <path d="m12 4 2.2 4.4 4.8.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8-3.5-3.4 4.8-.7Z" />
      </svg>
    ),
    account: (
      <svg {...commonProps}>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </svg>
    ),
    profile: (
      <svg {...commonProps}>
        <circle cx="12" cy="7.5" r="3.2" />
        <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
        <path d="M18.5 5.5h.01" />
        <circle cx="18.5" cy="5.5" r="2" fill="currentColor" stroke="none" />
      </svg>
    ),
    pin: (
      <svg {...commonProps}>
        <path d="M12 21s7-5.2 7-11a7 7 0 0 0-14 0c0 5.8 7 11 7 11z" />
        <circle cx="12" cy="10" r="2.3" />
      </svg>
    ),
    wallet: (
      <svg {...commonProps}>
        <path d="M4 7h15a2 2 0 0 1 2 2v9H4a2 2 0 0 1-2-2V6a2 2 0 0 0 2 1z" />
        <path d="M16 13h5" />
        <circle cx="17.5" cy="13" r=".5" />
      </svg>
    ),
    card: (
      <svg {...commonProps}>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M3 10h18" />
        <path d="M7 15h4" />
      </svg>
    ),
    bank: (
      <svg {...commonProps}>
        <path d="M4 10h16" />
        <path d="M6 10v7M10 10v7M14 10v7M18 10v7" />
        <path d="M3 19h18" />
        <path d="m12 4 8 4H4z" />
      </svg>
    ),
    link: (
      <svg {...commonProps}>
        <path d="M10 13a5 5 0 0 0 7.1 0l1.4-1.4a5 5 0 0 0-7.1-7.1L10.6 5" />
        <path d="M14 11a5 5 0 0 0-7.1 0l-1.4 1.4a5 5 0 0 0 7.1 7.1l.8-.8" />
      </svg>
    ),
    cash: (
      <svg {...commonProps}>
        <rect x="3" y="6" width="18" height="12" rx="2" />
        <circle cx="12" cy="12" r="3" />
        <path d="M6 9v6M18 9v6" />
      </svg>
    ),
  };

  return <span className="store-checkout-icon">{icons[name] || icons.wallet}</span>;
}

function RouteSanMartinSlotPicker({ slots, selectedId, shortfall, onSelect }) {
  return (
    <section className="store-status-card" style={{ marginTop: 0 }} aria-label="Franja de entrega de Ruta San Martin">
      <div className="store-status-pill active">Ruta San Martin</div>
      <h3 style={{ margin: '10px 0 4px' }}>Elegí cuándo recibirlo</h3>
      <p style={{ margin: '0 0 12px' }}>
        Desde Granada, envío gratis para pedidos desde {formatCurrency(ROUTE_SAN_MARTIN_MINIMUM_CORDOBAS)} en productos.
        Mostramos los días de entrega de tu zona. Si mañana hay ruta y pedís antes de las 10 p. m., podés elegir la tarde; las demás franjas requieren 24 horas.
      </p>
      {shortfall > 0 && (
        <div className="store-location-feedback error" role="status" style={{ marginBottom: 12 }}>
          Agregá {formatCurrency(shortfall)} más en productos para usar Ruta San Martín.
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        {slots.map((slot) => (
          <button
            key={slot.id}
            type="button"
            className={`store-choice-card ${selectedId === slot.id ? 'active' : ''}`}
            aria-pressed={selectedId === slot.id}
            onClick={() => onSelect(slot.id)}
            style={{ minHeight: 68, textAlign: 'left', justifyContent: 'center' }}
          >
            <strong style={{ textTransform: 'capitalize' }}>{slot.dateLabel}</strong>
            <span style={{ fontSize: '0.82rem', lineHeight: 1.3 }}>{slot.label}</span>
          </button>
        ))}
      </div>
      {!slots.some((slot) => slot.id === selectedId) &&
        <p style={{ margin: '12px 0 0', fontWeight: 700 }}>{slots.length ? 'Seleccioná una franja para continuar.' : 'No hay franjas disponibles para esta dirección. Revisá la cobertura o elegí otra modalidad de entrega.'}</p>}
    </section>
  );
}

function CheckoutSheet(props) {
  const {
  cartItems,
  currentUser,
  customer,
  fulfillmentType,
  routeSlots = [],
  routeSlotId = '',
  deliveryMode,
  savedAddresses = [],
  selectedSavedAddress,
  alternateDelivery,
  alternateLocating,
  notes,
  submitting,
  appliedCoupon,
  couponDiscount,
  discountBenefit,
  couponInput,
  couponMessage,
  approximateTotalAmount,
  discountedProductTotal,
  bacCheckout = null,
  deliveryQuote,
  deliverySummary,
  deliveryFeeAmount,
  estimatedRewardPoints,
  storeOperationStatus,
  storeClosedMessage,
  totalAmount,
  rewardSettings,
  selectedReward,
  firstOrderRewardEnabled,
  firstOrderProgress,
  selectedFirstOrderGift,
  welcomeCoupon,
  welcomeCouponStatus,
  welcomeCouponExpiryLabel,
  welcomeCouponActionBusy,
  defaultLocation = MAP_PICKER_DEFAULT_LOCATION,
  selectedBranch,
  onClose,
  onApplyCoupon,
  onAlternateDeliveryChange,
  onCaptureAlternateLocation,
  onClaimWelcomeCoupon,
  onApplySpecificCoupon,
  onCustomerChange,
  onCouponInputChange,
  onFulfillmentTypeChange,
  onRouteSlotChange,
  onDeliveryModeChange,
  onSavedAddressSelect,
  onEditProfile,
  onNotesChange,
  onOpenLogin,
  onOpenRegister,
  onOpenRewards,
  onOpenFirstOrderGift,
  onClearSelectedReward,
  onQuantityChange,
  onRemoveCoupon,
  onStoreClosed,
  onSubmit,
  } = props;
  const isGuestCheckout = !currentUser;
  const pickupFlow = fulfillmentType === ORDER_FULFILLMENT_PICKUP;
  const routeSanMartinFlow = fulfillmentType === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN;
  const selectedRouteSlot = routeSlots.find((slot) => slot.id === routeSlotId);
  const routeMinimumShortfall = routeSanMartinFlow ? getRouteSanMartinShortfall(discountedProductTotal) : 0;
  const paymentValue = normalizeCheckoutPayment(customer.metodoPago);
  const [checkoutStep, setCheckoutStep] = useState('cart');
  const isCartStep = checkoutStep === 'cart';
  const canSubmitDelivery = pickupFlow || (deliveryQuote?.available &&
    (!routeSanMartinFlow || (Boolean(selectedRouteSlot) && routeMinimumShortfall === 0)));
  const storeClosed = storeOperationStatus?.open === false && !routeSanMartinFlow;
  const deliveryFreeActive = Boolean(deliveryQuote?.available && deliveryQuote?.deliveryFree) && !pickupFlow;
  const rewardProgramName = `Miembro Gold San Martin ${selectedBranch?.shortName || 'Granada'}`;
  const rewardCartPreview = getRewardCartPreview(selectedReward);
  const deliveryChoices = [
    {
      value: ORDER_FULFILLMENT_DELIVERY,
      icon: 'delivery',
      title: 'Domicilio',
      detail: 'Entrega a domicilio',
    },
    {
      value: ORDER_FULFILLMENT_PICKUP,
      icon: 'pickup',
      title: 'Pickup',
      detail: 'Retirar en tienda',
    },
    {
      value: ORDER_FULFILLMENT_ROUTE_SAN_MARTIN,
      icon: 'route',
      title: 'Ruta San Martin',
      detail: selectedBranch?.id === 'granada' ? 'Envío gratis · desde Granada' : 'Solo desde Granada',
    },
  ].filter((choice) => choice.value !== ORDER_FULFILLMENT_ROUTE_SAN_MARTIN || isRouteSanMartinEnabled(selectedBranch));
  // The BAC card only shows when the server offers it to this customer.
  const paymentChoices = [
    ...(bacCheckout ? [{
      ...getPaymentMeta(BAC_ONLINE_PAYMENT),
      ...(bacCheckout.scheduleOk ? {} : { disabled: true, detail: `Solo para entregas de hoy a ${bacCheckout.maxScheduleDays} días` }),
    }] : []),
    ...STORE_PAYMENT_OPTIONS.map(getPaymentMeta),
  ];
  const showWelcomeCouponCard =
    welcomeCoupon &&
    welcomeCoupon.coupon &&
    !['used', 'expired'].includes(welcomeCouponStatus);
  const welcomeCouponCanApply =
    showWelcomeCouponCard &&
    Number(totalAmount || 0) >= Number(welcomeCoupon.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM);
  const welcomeCouponIsApplied =
    normalizeCouponCode(appliedCoupon?.code) === normalizeCouponCode(welcomeCoupon?.coupon?.code);

  useEffect(() => {
    setCheckoutStep('cart');
  }, [cartItems.length]);

  const handleContinueCheckout = () => {
    if (storeClosed) {
      onStoreClosed?.();
      return;
    }

    if (isGuestCheckout) {
      onOpenLogin();
      return;
    }

    if (pickupFlow) {
      onSubmit();
      return;
    }

    setCheckoutStep('details');
  };

  if (props.retail) return <RetailCheckout {...props}
    model={{ pickupFlow, routeSanMartinFlow, selectedRouteSlot, routeMinimumShortfall, paymentValue,
      canSubmitDelivery, storeClosed, rewardCartPreview, deliveryChoices, paymentChoices,
      showWelcomeCouponCard, welcomeCouponCanApply, welcomeCouponIsApplied,
      bac: paymentValue === BAC_ONLINE_PAYMENT ? bacCheckout : null }}
    ui={{ money: formatCurrency, formatQuantity: formatStoreQuantity, discountLabel: getStoreDiscountBenefitLabel,
      hasLocation, autofillAddress: shouldAutofillAddress, Back: StoreBackButton, Icon: StoreCheckoutIcon,
      QuantityInput, LocationCaptureBlock, SlotPicker: RouteSanMartinSlotPicker,
      GiftProgress: FirstOrderRewardProgress, GiftCard: FirstOrderRewardCheckoutCard,
      GiftLine: FirstOrderRewardLine, PoketLogo }} />;

  return (
    <div className="store-sheet-overlay">
      <div className="store-sheet store-checkout-sheet">
        <div className="store-sheet-head">
          <StoreBackButton onClick={isCartStep ? onClose : () => setCheckoutStep('cart')} />
          <strong>{isCartStep ? 'Tu pedido' : 'Entrega y pago'}</strong>
        </div>

        <div className="store-checkout-progress">
          <span className={isCartStep ? 'active' : ''}>1. Carrito</span>
          <span className={!isCartStep ? 'active' : ''}>2. Confirmar</span>
        </div>

        {isCartStep ? (
          <div className="store-checkout-step">
            {firstOrderRewardEnabled && (
              <FirstOrderRewardProgress
                progress={firstOrderProgress}
                selectedItem={selectedFirstOrderGift}
                onOpen={onOpenFirstOrderGift}
              />
            )}
            {cartItems.map((item) => (
              <div key={item.codigo} className="store-order-line">
                <img src={item.image || LOGO_PATH} alt={item.nombre} />
                <div>
                  <strong>{item.nombre}</strong>
                  <div style={{ color: '#6b7280', fontSize: 13 }}>
                    {formatStoreQuantity(item.cantidad, item.unidad)} {item.unidad} x{' '}
                    {formatCurrency(item.precioUnitario)}
                  </div>
                  <div className="store-order-line-controls">
                    <button
                      type="button"
                      onClick={() =>
                        onQuantityChange(
                          item.codigo,
                          Number(item.cantidad || 0) <= Number(item.minQuantity || 0) + QUANTITY_EPSILON
                            ? 0
                            : Number(item.cantidad || 0) - Number(item.quantityStep || 1)
                        )
                      }
                    >
                      -
                    </button>
                    <QuantityInput
                      className="store-floating-qty-input"
                      step={item.quantityStep}
                      value={Number(item.cantidad || 0)}
                      ariaLabel={`Cantidad de ${item.nombre}`}
                      onChange={(nextValue) => onQuantityChange(item.codigo, nextValue)}
                    />
                    <button
                      type="button"
                      onClick={() => onQuantityChange(item.codigo, Number(item.cantidad || 0) + Number(item.quantityStep || 1))}
                    >
                      +
                    </button>
                    <button type="button" className="store-order-line-remove" onClick={() => onQuantityChange(item.codigo, 0)}>
                      Quitar
                    </button>
                  </div>
                </div>
                <strong>{formatCurrency(item.subtotal)}</strong>
              </div>
            ))}

            {rewardCartPreview && (
              <div className="store-order-line">
                <img src={rewardCartPreview.image || LOGO_PATH} alt={rewardCartPreview.subtitle || rewardCartPreview.title} />
                <div>
                  <strong>{rewardCartPreview.title}</strong>
                  <div style={{ color: '#6b7280', fontSize: 13 }}>{rewardCartPreview.subtitle}</div>
                  {rewardCartPreview.detail && (
                    <div style={{ color: '#94a3b8', fontSize: 12 }}>{rewardCartPreview.detail}</div>
                  )}
                </div>
                <strong>{formatCurrency(0)}</strong>
              </div>
            )}

            <FirstOrderRewardCheckoutCard
              eligible={firstOrderRewardEnabled}
              selectedItem={selectedFirstOrderGift}
              onOpen={onOpenFirstOrderGift}
            />

            {selectedFirstOrderGift && <FirstOrderRewardLine item={selectedFirstOrderGift} />}

            <div style={{ display: 'flex', justifyContent: 'space-between', margin: '14px 0 8px' }}>
              <strong>Total productos</strong>
              <strong>{formatCurrency(discountedProductTotal)}</strong>
            </div>
            {Number(discountBenefit?.amount || 0) > 0 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  margin: '0 0 12px',
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: '#ecfdf5',
                  color: '#166534',
                  fontWeight: 900,
                }}
              >
                <span>Mejor beneficio: {getStoreDiscountBenefitLabel(discountBenefit)}</span>
                <strong>-{formatCurrency(discountBenefit.amount)}</strong>
              </div>
            )}
            <p style={{ margin: '0 0 14px', color: 'var(--store-text-soft)', fontSize: '0.92rem' }}>
              Precios incluyen <strong>IVA</strong>.
            </p>

            <button
              type="button"
              className="store-status-card"
              style={{
                width: '100%',
                marginTop: 0,
                marginBottom: 12,
                borderColor: 'rgba(12, 77, 136, 0.16)',
                background: 'linear-gradient(135deg, #eef7ff, #ffffff)',
                color: 'var(--sm-text)',
                textAlign: 'left',
                cursor: 'default',
              }}
            >
              <div className="store-status-pill">Tienda seleccionada</div>
              <h3 style={{ margin: '9px 0 3px' }}>{selectedBranch?.name || 'Carnes San Martin Granada'}</h3>
              <p style={{ margin: 0 }}>{selectedBranch?.address || ''}</p>
            </button>

            <div className="store-choice-section store-fulfillment-section">
              <div className="store-choice-title">
                <StoreCheckoutIcon name="route" />
                <span>¿Como recibiras tu pedido?</span>
              </div>
              <div className="store-choice-grid two store-fulfillment-grid">
                {deliveryChoices.map((choice) => (
                  <button
                    key={choice.value}
                    type="button"
                    className={`store-choice-card store-fulfillment-choice ${fulfillmentType === choice.value ? 'active' : ''}`}
                    aria-pressed={fulfillmentType === choice.value}
                    onClick={() => onFulfillmentTypeChange(choice.value)}
                  >
                    <StoreCheckoutIcon name={choice.icon} />
                    <strong>{choice.value === ORDER_FULFILLMENT_DELIVERY ? 'Delivery' : choice.title}</strong>
                    <span>{choice.detail}</span>
                  </button>
                ))}
              </div>
              <p className="store-fulfillment-help">
                {pickupFlow
                  ? 'Al pedir en linea enviaremos tu pedido Pickup directamente.'
                  : routeSanMartinFlow
                    ? selectedRouteSlot
                      ? `Entrega ${selectedRouteSlot.dateLabel}, ${selectedRouteSlot.label} · Servicio gratis en tu zona.`
                      : 'Elegí una franja disponible para tu zona. Servicio a domicilio gratis.'
                    : 'Luego confirmaras tu direccion y metodo de pago.'}
              </p>
            </div>

            {routeSanMartinFlow && (
              <RouteSanMartinSlotPicker
                slots={routeSlots}
                selectedId={routeSlotId}
                shortfall={routeMinimumShortfall}
                onSelect={onRouteSlotChange}
              />
            )}

            {storeClosed && (
              <div className="store-status-card" style={{ marginTop: 0, borderColor: 'rgba(185, 28, 28, 0.18)' }}>
                <div className="store-status-pill error">Tienda cerrada</div>
                <h3 style={{ margin: '10px 0 4px' }}>No se pueden enviar pedidos en este momento</h3>
                <p style={{ margin: 0 }}>{storeClosedMessage}</p>
              </div>
            )}

            <div className="store-status-card" style={{ marginTop: 0 }}>
              <div className={`store-status-pill ${deliverySummary?.tone || ''}`}>{deliverySummary?.title || 'Servicio a domicilio'}</div>
              <h3 style={{ margin: '10px 0 4px' }}>
                {pickupFlow
                  ? 'Sin costo de envio'
                  : deliveryFreeActive
                    ? 'DELIVERY GRATIS'
                  : deliveryQuote?.available
                    ? `${formatCurrency(deliveryFeeAmount)} por envio`
                    : 'No disponible por ahora'}
              </h3>
              <p style={{ margin: 0 }}>{deliverySummary?.message}</p>
            </div>

            {showWelcomeCouponCard && (
              <div className="store-status-card" style={{ marginTop: 0 }}>
                <div className="store-status-pill">Cupon de bienvenida</div>
                <h3 style={{ margin: '10px 0 4px' }}>
                  {formatCurrency(welcomeCoupon.amount || STORE_WELCOME_COUPON_AMOUNT)} para tu compra
                </h3>
                <p style={{ margin: 0 }}>
                  {welcomeCouponStatus === 'available'
                    ? `Activalo primero. Compra minima ${formatCurrency(
                        welcomeCoupon.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM
                      )}.`
                    : getWelcomeCouponCartMessage(welcomeCoupon, totalAmount)}
                </p>
                {welcomeCouponExpiryLabel && (
                  <p style={{ margin: '8px 0 0', fontSize: '0.9rem', color: 'var(--store-text-soft)' }}>
                    <strong>Vencimiento:</strong> {welcomeCouponExpiryLabel}
                  </p>
                )}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                  {welcomeCouponStatus === 'available' ? (
                    <button
                      type="button"
                      className="store-button"
                      onClick={onClaimWelcomeCoupon}
                      disabled={welcomeCouponActionBusy}
                    >
                      {welcomeCouponActionBusy ? 'Activando...' : 'Canjear'}
                    </button>
                  ) : welcomeCouponCanApply && !welcomeCouponIsApplied ? (
                    <button
                      type="button"
                      className="store-button"
                      onClick={() => onApplySpecificCoupon(welcomeCoupon.coupon)}
                    >
                      Aplicar automaticamente
                    </button>
                  ) : welcomeCouponIsApplied ? (
                    <button type="button" className="store-button secondary" onClick={onRemoveCoupon}>
                      Quitar cupon
                    </button>
                  ) : null}
                  <span
                    style={{
                      alignSelf: 'center',
                      color: 'var(--store-text-soft)',
                      fontSize: '0.92rem',
                      fontWeight: 700,
                    }}
                  >
                    {welcomeCouponCanApply
                      ? `Codigo ${welcomeCoupon.coupon.code}`
                      : `Se activa al llegar a ${formatCurrency(
                          welcomeCoupon.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM
                        )}`}
                  </span>
                </div>
              </div>
            )}

            <div className="store-coupon-card">
              <div>
                <strong>Cupon</strong>
                <span>Si tienes un codigo promocional, aplicalo aqui.</span>
              </div>
              <div className="store-coupon-row">
                <input
                  className="store-input"
                  value={couponInput}
                  onChange={(event) => onCouponInputChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      onApplyCoupon();
                    }
                  }}
                  placeholder="Codigo de cupon"
                />
                {appliedCoupon ? (
                  <button type="button" className="store-button secondary" onClick={onRemoveCoupon}>
                    Quitar
                  </button>
                ) : (
                  <button type="button" className="store-button secondary" onClick={onApplyCoupon}>
                    Aplicar
                  </button>
                )}
              </div>
              {couponMessage && <p>{couponMessage}</p>}
              {couponDiscount > 0 && (
                <div className="store-coupon-discount">
                  <span>{appliedCoupon?.code}</span>
                  <strong>-{formatCurrency(couponDiscount)}</strong>
                </div>
              )}
            </div>

            <div className="store-total-note">
              <div>
                <span>Total</span>
                <strong>{formatCurrency(approximateTotalAmount)}</strong>
              </div>
              <p>
                <strong>Nota:</strong> Total puede variar por diferencia en pesos de sus productos.
              </p>
            </div>

            <div className="store-status-card" style={{ marginTop: 0 }}>
              <div className="store-status-pill">Miembro Gold</div>
              <h3 style={{ margin: '10px 0 4px' }}>
                {currentUser
                  ? `Estas ganando ${estimatedRewardPoints} puntos en esta compra.`
                  : 'Inicia sesion para acumular puntos en cada compra.'}
              </h3>
              {!currentUser && (
                <p style={{ margin: 0 }}>
                  Como invitado puedes comprar normal, pero {rewardProgramName} necesita cuenta para guardar tus puntos.
                </p>
              )}
              {rewardSettings?.enabled !== false && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                  {selectedReward ? (
                    <>
                      <button type="button" className="store-button" onClick={onOpenRewards}>
                        Premio seleccionado
                      </button>
                      <button type="button" className="store-button secondary" onClick={onClearSelectedReward}>
                        Seguir acumulando
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="store-button secondary"
                      onClick={currentUser ? onOpenRewards : onOpenLogin}
                    >
                      {currentUser ? 'Canjear premio en este pedido' : 'Inicia sesion para canjear'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="store-button store-checkout-primary-action"
              onClick={handleContinueCheckout}
              disabled={submitting || storeClosed || routeMinimumShortfall > 0}
            >
              {submitting ? 'Enviando...' : storeClosed ? 'Tienda cerrada' : routeMinimumShortfall > 0 ? 'Agregá productos para Ruta' : 'Pedir en linea'}
            </button>
          </div>
        ) : (
          <form className="store-form" onSubmit={onSubmit}>
            <div className="store-checkout-mini-total">
              <span>Total</span>
              <strong>{formatCurrency(approximateTotalAmount)}</strong>
            </div>
            {routeSanMartinFlow && (
              <RouteSanMartinSlotPicker
                slots={routeSlots}
                selectedId={routeSlotId}
                shortfall={routeMinimumShortfall}
                onSelect={onRouteSlotChange}
              />
            )}
            <FirstOrderRewardCheckoutCard
              eligible={firstOrderRewardEnabled}
              selectedItem={selectedFirstOrderGift}
              message={selectedFirstOrderGift ? 'Regalia de bienvenida · C$0.00' : 'No olvides elegirlo antes de finalizar.'}
              onOpen={onOpenFirstOrderGift}
            />
            {selectedFirstOrderGift && <FirstOrderRewardLine item={selectedFirstOrderGift} />}
            <p style={{ margin: '0 0 14px', color: 'var(--store-text-soft)', fontSize: '0.92rem' }}>
              Precios incluyen <strong>IVA</strong>.
            </p>

            {storeClosed && (
              <div className="store-status-card" style={{ marginTop: 0, borderColor: 'rgba(185, 28, 28, 0.18)' }}>
                <div className="store-status-pill error">Tienda cerrada</div>
                <h3 style={{ margin: '10px 0 4px' }}>No se pueden enviar pedidos en este momento</h3>
                <p style={{ margin: 0 }}>{storeClosedMessage}</p>
              </div>
            )}

            <div className="store-status-card" style={{ marginTop: 0 }}>
              <div className={`store-status-pill ${deliverySummary?.tone || ''}`}>{deliverySummary?.title || 'Servicio a domicilio'}</div>
              <h3 style={{ margin: '10px 0 4px' }}>
                {pickupFlow
                  ? 'Sin costo de envio'
                  : deliveryFreeActive
                    ? 'DELIVERY GRATIS'
                  : deliveryQuote?.available
                    ? `${formatCurrency(deliveryFeeAmount)} por envio`
                    : 'No disponible por ahora'}
              </h3>
              <p style={{ margin: 0 }}>{deliverySummary?.message}</p>
            </div>

            {showWelcomeCouponCard && (
              <div className="store-status-card" style={{ marginTop: 0 }}>
                <div className="store-status-pill">Cupon de bienvenida</div>
                <h3 style={{ margin: '10px 0 4px' }}>
                  {formatCurrency(welcomeCoupon.amount || STORE_WELCOME_COUPON_AMOUNT)} disponibles
                </h3>
                <p style={{ margin: 0 }}>
                  {welcomeCouponStatus === 'available'
                    ? `Activalo primero. Compra minima ${formatCurrency(
                        welcomeCoupon.minimumPurchase || STORE_WELCOME_COUPON_MINIMUM
                      )}.`
                    : getWelcomeCouponCartMessage(welcomeCoupon, totalAmount)}
                </p>
                {welcomeCouponExpiryLabel && (
                  <p style={{ margin: '8px 0 0', fontSize: '0.9rem', color: 'var(--store-text-soft)' }}>
                    <strong>Vencimiento:</strong> {welcomeCouponExpiryLabel}
                  </p>
                )}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                  {welcomeCouponStatus === 'available' ? (
                    <button
                      type="button"
                      className="store-button"
                      onClick={onClaimWelcomeCoupon}
                      disabled={welcomeCouponActionBusy}
                    >
                      {welcomeCouponActionBusy ? 'Activando...' : 'Canjear'}
                    </button>
                  ) : welcomeCouponCanApply && !welcomeCouponIsApplied ? (
                    <button
                      type="button"
                      className="store-button secondary"
                      onClick={() => onApplySpecificCoupon(welcomeCoupon.coupon)}
                    >
                      Aplicar automaticamente
                    </button>
                  ) : welcomeCouponIsApplied ? (
                    <button type="button" className="store-button secondary" onClick={onRemoveCoupon}>
                      Cupon aplicado
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            {rewardSettings?.enabled !== false && (
              <div className="store-status-card" style={{ marginTop: 0 }}>
                <div className="store-status-pill">Miembro Gold</div>
                <h3 style={{ margin: '10px 0 4px' }}>
                  {selectedReward
                    ? `Premio elegido: ${selectedReward.rewardName}`
                    : `Estas ganando ${estimatedRewardPoints} puntos en esta compra.`}
                </h3>
                <p style={{ margin: 0 }}>
                  {selectedReward
                    ? 'Solo se permite un premio por pedido. Si prefieres, puedes seguir acumulando para uno mejor.'
                    : 'Puedes elegir un premio ahora si ya alcanzaste los puntos necesarios.'}
                </p>
                {rewardCartPreview && (
                  <div className="store-order-line" style={{ marginTop: 12 }}>
                    <img
                      src={rewardCartPreview.image || LOGO_PATH}
                      alt={rewardCartPreview.subtitle || rewardCartPreview.title}
                    />
                    <div>
                      <strong>{rewardCartPreview.title}</strong>
                      <div style={{ color: '#6b7280', fontSize: 13 }}>{rewardCartPreview.subtitle}</div>
                    </div>
                    <strong>{formatCurrency(0)}</strong>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                  <button
                    type="button"
                    className="store-button secondary"
                    onClick={currentUser ? onOpenRewards : onOpenLogin}
                  >
                    {selectedReward ? 'Cambiar premio' : 'Ver recompensas'}
                  </button>
                  {selectedReward && (
                    <button type="button" className="store-button secondary" onClick={onClearSelectedReward}>
                      Seguir acumulando
                    </button>
                  )}
                </div>
              </div>
            )}

            {isGuestCheckout ? (
              <div className="store-status-card store-auth-choice-card">
                <div className="store-status-pill">Realizar pedido en linea</div>
                <h3 style={{ margin: '10px 0 4px' }}>
                  Inicia sesion o crea tu cuenta para enviar el pedido
                </h3>
                <p>Asi guardamos tu direccion, historial y estado del pedido en un solo lugar.</p>
                <div className="store-auth-inline-actions">
                  <button type="button" className="store-button" onClick={onOpenLogin}>
                    Inicia sesion
                  </button>
                  <button type="button" className="store-button secondary" onClick={onOpenRegister}>
                    Crear cuenta
                  </button>
                </div>
              </div>
            ) : (
              <>
                {pickupFlow ? (
                  <div className="store-status-card" style={{ marginTop: 0 }}>
                    <div className="store-status-pill">Pickup</div>
                    <h3 style={{ margin: '10px 0 4px' }}>{currentUser.nombre}</h3>
                    <div style={{ color: '#6b7280', lineHeight: 1.5 }}>
                      {currentUser.telefono}
                      <br />
                      Recogeras este pedido directamente en tienda.
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="store-choice-section compact">
                      <div className="store-choice-title">
                        <StoreCheckoutIcon name="pin" />
                        <span>Donde lo recibes?</span>
                      </div>
                      <div className="store-checkout-address-options">
                        {savedAddresses.map((address) => (
                          <button
                            key={address.id}
                            type="button"
                            className={`store-checkout-address-option ${deliveryMode === 'perfil' && selectedSavedAddress?.id === address.id ? 'active' : ''}`}
                            aria-pressed={deliveryMode === 'perfil' && selectedSavedAddress?.id === address.id}
                            onClick={() => onSavedAddressSelect(address.id)}
                          >
                            <StoreCheckoutIcon name="home" />
                            <span>
                              <strong>{address.nombre}</strong>
                              <small>{address.direccion}</small>
                            </span>
                            {address.predeterminada && <em>Principal</em>}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={`store-checkout-address-option add ${deliveryMode === 'otra' ? 'active' : ''}`}
                          aria-pressed={deliveryMode === 'otra'}
                          onClick={() => onDeliveryModeChange('otra')}
                        >
                          <StoreCheckoutIcon name="pin" />
                          <span>
                            <strong>Otra direccion</strong>
                            <small>Usar solo para este pedido</small>
                          </span>
                        </button>
                      </div>
                    </div>

                    {deliveryMode === 'perfil' ? (
                      <div className="store-status-card" style={{ marginTop: 0 }}>
                        <div className="store-status-pill">{selectedSavedAddress?.nombre || 'Entrega'}</div>
                        <h3 style={{ margin: '10px 0 4px' }}>{currentUser.nombre}</h3>
                        <div style={{ color: '#6b7280', lineHeight: 1.5 }}>
                          {currentUser.telefono}
                          <br />
                          {selectedSavedAddress?.direccion || currentUser.direccion}
                          {(selectedSavedAddress?.referencia || currentUser.referencia)
                            ? ` | Ref: ${selectedSavedAddress?.referencia || currentUser.referencia}`
                            : ''}
                        </div>
                        {!hasLocation(selectedSavedAddress?.ubicacion || currentUser.ubicacion) && (
                          <div className="store-location-feedback error" style={{ marginTop: 10 }}>
                            Debes guardar el punto exacto del mapa en tu perfil antes de pedir.
                          </div>
                        )}
                        <button
                          type="button"
                          className="store-button secondary"
                          style={{ marginTop: 10 }}
                          onClick={onEditProfile}
                        >
                          Administrar mis direcciones
                        </button>
                      </div>
                    ) : (
                      <div className="store-status-card" style={{ marginTop: 0 }}>
                        <div className="store-status-pill">Entrega alterna</div>
                        <div className="store-form" style={{ marginTop: 12 }}>
                          <input
                            className="store-field"
                            value={alternateDelivery.direccion}
                            onChange={(event) => onAlternateDeliveryChange('direccion', event.target.value)}
                            placeholder="Direccion de entrega"
                          />
                          <input
                            className="store-field"
                            value={alternateDelivery.referencia}
                            onChange={(event) => onAlternateDeliveryChange('referencia', event.target.value)}
                            placeholder="Ejemplo: Claro 3 1/2 cuadra al lago. Porton negro"
                          />
                          <LocationCaptureBlock
                            location={alternateDelivery.ubicacion}
                            defaultLocation={defaultLocation}
                            locating={alternateLocating}
                            onCapture={onCaptureAlternateLocation}
                            onManualLocation={(location) => {
                              onAlternateDeliveryChange('ubicacion', location);
                              if (shouldAutofillAddress(alternateDelivery.direccion)) {
                                onAlternateDeliveryChange('direccion', location?.label || 'Ubicacion seleccionada en el mapa');
                              }
                            }}
                            onAddressResolved={(value) => {
                              if (shouldAutofillAddress(alternateDelivery.direccion)) {
                                onAlternateDeliveryChange('direccion', value);
                              }
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            <div className="store-choice-section">
              <div className="store-choice-title">
                <StoreCheckoutIcon name="wallet" />
                <span>Forma de pago</span>
              </div>
              <div className="store-choice-grid payment">
                {paymentChoices.map((payment) => (
                  <button
                    key={payment.value}
                    type="button"
                    className={`store-choice-card payment ${payment.value === 'LINK DE PAGO' ? 'store-poket-choice' : ''} ${paymentValue === payment.value ? 'active' : ''}`}
                    aria-pressed={paymentValue === payment.value}
                    onClick={() => onCustomerChange('metodoPago', payment.value)}
                  >
                    {payment.value === 'LINK DE PAGO' ? (
                      <>
                        <PoketLogo size={46} inverted={false} />
                        <div className="store-poket-choice-copy">
                          <small>Paga con</small>
                          <strong>Poket</strong>
                        </div>
                      </>
                    ) : (
                      <>
                        <StoreCheckoutIcon name={payment.icon} />
                        <strong>{payment.title}</strong>
                        <span>{payment.detail}</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {paymentValue === 'LINK DE PAGO' && (
              <div className="store-payment-note">
                <PoketLogo size={38} inverted={false} />
                <span>
                  Se generará un link de pago automático cuando el pedido esté listo.
                </span>
              </div>
            )}

            {paymentValue === STORE_CASH_PAYMENT && (
              <label className="store-cash-change">
                <span>Necesito cambio para:</span>
                <input
                  className="store-field"
                  value={customer.cambioPara || ''}
                  inputMode="decimal"
                  onChange={(event) => onCustomerChange('cambioPara', event.target.value)}
                  placeholder="Ej. C$ 500"
                />
              </label>
            )}
            <textarea
              className="store-textarea"
              value={notes}
              onChange={(event) => onNotesChange(event.target.value)}
              placeholder="Notas para tu pedido"
            />
            <button
              type="submit"
              className="store-button store-checkout-primary-action"
              disabled={submitting || !canSubmitDelivery || storeClosed}
            >
              {submitting ? 'Enviando...' : storeClosed ? 'Tienda cerrada' : 'Realizar pedido en linea'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function PromotionsStrip({ promotions, onOpen }) {
  if (!Array.isArray(promotions) || promotions.length === 0) {
    return null;
  }

  return (
    <section className="store-promo">
      <h2 className="store-section-title">Promociones</h2>
      <div className="store-stories">
        {promotions.map((promotion, index) => (
          <button
            key={promotion.id}
            type="button"
            className="store-story"
            onClick={() => onOpen(index)}
          >
            <span className="store-story-ring">
              <img src={promotion.image} alt={promotion.title} loading="lazy" decoding="async" />
            </span>
            <span className="store-story-title">{promotion.title}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function FloatingOrderBubble({ order, elevated = false, onOpen }) {
  const meta = getCustomerStatusMeta(order);
  const orderNumber = formatOrderNumber(order);

  return (
    <button
      type="button"
      className={`store-order-bubble ${elevated ? 'elevated' : ''}`}
      onClick={onOpen}
    >
      <span className="store-order-bubble-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M3 7h18" />
          <path d="M7 3v8" />
          <path d="M17 3v8" />
          <rect x="4" y="5" width="16" height="15" rx="3" />
          <path d="M9 13h6" />
          <path d="M9 17h4" />
        </svg>
      </span>
      <span className="store-order-bubble-copy">
        <strong>Pedido #{orderNumber}</strong>
        <span>{meta.label}</span>
      </span>
    </button>
  );
}

function OrderSuccessSheet({ onClose, retail = false }) {
  if (retail) return (
    <div className="store-sheet-overlay retail-screen-overlay">
      <section className="store-sheet retail-success-screen" role="dialog" aria-modal="true" aria-label="Pedido recibido">
        <div className="retail-success-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 12 4 4 10-10" /></svg></div>
        <h1>Recibimos tu pedido</h1>
        <p>Consultá su estado y los detalles de entrega.</p>
        <button type="button" className="store-button" data-retail-back onClick={onClose}>Ver estado del pedido</button>
        <RetailHomeButton />
      </section>
    </div>
  );
  return (
    <div className="store-success-overlay" onClick={onClose}>
      <div className="store-success-card" onClick={(event) => event.stopPropagation()}>
        <div className="store-success-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#ffffff" strokeWidth="2.8">
            <path d="M5 12l4.2 4.2L19 6.5" />
          </svg>
        </div>
        <h3>Pedido realizado con exito</h3>
        <p>Tu pedido ya entro al sistema. Enseguida te mostramos el estado para que le des seguimiento.</p>
        <button type="button" className="store-button" onClick={onClose}>
          Ver estado del pedido
        </button>
      </div>
    </div>
  );
}

function StoreClosedNoticeModal({ scheduleRows = [], onClose }) {
  return (
    <div
      className="store-closed-sheet-overlay"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="store-closed-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="store-closed-title"
      >
        <span className="store-closed-sheet-handle" aria-hidden="true" />
        <RetailHomeButton className="retail-sheet-home" />
        <div className="store-closed-sheet-head">
          <div className="store-closed-sheet-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7.5V12l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <span>Horario de atencion</span>
            <h2 id="store-closed-title">Cerrado por ahora</h2>
            <p>Puedes explorar productos y preparar tu carrito.</p>
          </div>
          <button type="button" className="store-closed-sheet-close" onClick={onClose} aria-label="Cerrar horario">
            x
          </button>
        </div>

        <div className="store-closed-schedule">
          {scheduleRows.map((row) => (
            <div key={row.key} className="store-closed-schedule-row">
              <strong>{row.label}</strong>
              <span>{row.summary}</span>
            </div>
          ))}
        </div>

        <div className="store-closed-sheet-footer">
          <button type="button" className="store-button" onClick={onClose}>
            Seguir comprando
          </button>
        </div>
      </div>
    </div>
  );
}


function PoketPaymentAction({ order, onBeforeRedirect, showPending = true, variant = 'card' }) {
  const [busy, setBusy] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmedLocally, setConfirmedLocally] = useState(false);

  const orderKey = String(order?.firebaseKey || '').trim();
  const paylinkId = String(order?.poketPayment?.paylinkId || '').trim();
  const paymentConfirmedFromOrder = isPoketPaymentConfirmed(order);

  useEffect(() => {
    if (!isPoketPaymentOrder(order) || !orderKey || !paylinkId || paymentConfirmedFromOrder) {
      return undefined;
    }

    let active = true;
    let attempts = 0;
    let timeoutId = null;
    const shouldPoll =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('poket') === 'return';

    const checkPayment = async () => {
      if (!active) return;
      attempts += 1;
      setCheckingPayment(true);
      try {
        const result = await refreshPoketPaymentStatus(order);
        if (!active) return;
        if (result?.paid === true) {
          setConfirmedLocally(true);
          setErrorMessage('');
          return;
        }
      } catch (error) {
        if (active && attempts === 1) {
          console.warn('No se pudo reconciliar el pago Poket:', error);
        }
      } finally {
        if (active) setCheckingPayment(false);
      }

      if (active && shouldPoll && attempts < 8) {
        timeoutId = window.setTimeout(checkPayment, 5000);
      }
    };

    checkPayment();
    const handleFocus = () => checkPayment();
    window.addEventListener('focus', handleFocus);
    return () => {
      active = false;
      if (timeoutId) window.clearTimeout(timeoutId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [orderKey, paylinkId, paymentConfirmedFromOrder]);

  if (!isPoketPaymentOrder(order)) {
    return null;
  }

  const paymentConfirmed = confirmedLocally || paymentConfirmedFromOrder;
  if (paymentConfirmed) {
    return <PoketPaymentBadge order={order} />;
  }

  if (order?.totalAproximado !== false) {
    return showPending ? (
      <div
        style={{
          borderRadius: 16,
          padding: '13px 16px',
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
          color: '#164e85',
          fontWeight: 800,
          lineHeight: 1.45,
        }}
      >
        Cuando se actualice tu pedido con los pesos reales, podras tocar el link de pago.
      </div>
    ) : null;
  }

  if (!isPoketPaymentReady(order)) {
    return showPending ? (
      <div
        style={{
          borderRadius: 16,
          padding: '13px 16px',
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
          color: '#164e85',
          fontWeight: 800,
          lineHeight: 1.45,
        }}
      >
        El pago con Poket se habilitara cuando tu pedido este listo.
      </div>
    ) : null;
  }

  if (!canCreatePoketPaylink(order)) {
    return null;
  }

  const handlePayment = async () => {
    setBusy(true);
    setErrorMessage('');
    try {
      const result = await preparePoketPaylink(order);
      if (result.paid === true) {
        setConfirmedLocally(true);
        onBeforeRedirect?.();
        return;
      }
      onBeforeRedirect?.();
      openPoketPaylink(result.permanentLink);
    } catch (error) {
      setErrorMessage(error?.message || 'No pudimos abrir Poket. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  const readyModal = variant === 'ready-modal';

  return (
    <div className={`store-poket-action ${readyModal ? 'store-poket-action-modal' : ''}`}>
      {!readyModal && (
        <div className="store-poket-action-copy">
          <PoketLogo size={58} />
          <div>
            <span>Pago seguro con tarjeta</span>
            <strong>Paga ahora con Poket</strong>
            <small>Confirmacion inmediata en tu pedido</small>
          </div>
        </div>
      )}
      <button
        type="button"
        className="store-button store-poket-pay-button"
        onClick={handlePayment}
        disabled={busy || checkingPayment}
      >
        {busy ? (
          'Preparando pago...'
        ) : checkingPayment ? (
          'Confirmando pago...'
        ) : readyModal ? (
          <>
            <PoketLogo size={36} inverted={false} />
            <span>PAGAR CON POKET</span>
          </>
        ) : (
          `Pagar ${formatCurrency(order.total)}`
        )}
      </button>
      {errorMessage && (
        <div role="alert" style={{ color: '#b42318', fontSize: 13, fontWeight: 800 }}>
          {errorMessage}
        </div>
      )}
    </div>
  );
}

function PoketReadyPaymentModal({ order, onPay, onLater }) {
  const modalContent = (
    <div className="store-poket-ready-overlay" role="dialog" aria-modal="true" aria-labelledby="poket-ready-title">
      <div className="store-poket-ready-card">
        <div className="store-poket-ready-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="52" height="52" fill="none" stroke="currentColor" strokeWidth="2.7">
            <path d="M5 12.5 9.2 17 19 7" />
          </svg>
        </div>
        <span className="store-poket-ready-order">Pedido #{formatOrderNumber(order)}</span>
        <h2 id="poket-ready-title">Tu pedido está listo</h2>
        <p>Ya confirmamos los productos y el total final de tu pedido.</p>
        <div className="store-poket-ready-total">
          <span>Total a pagar</span>
          <strong>{formatCurrency(order.total)}</strong>
        </div>
        <PoketPaymentAction order={order} onBeforeRedirect={onPay} showPending={false} variant="ready-modal" />
        <div className="store-poket-card-note">
          <span aria-hidden="true">✓</span>
          <p>Aceptamos cualquier tarjeta de débito o crédito Visa o Mastercard.</p>
        </div>
        <button type="button" className="store-poket-later-button" onClick={onLater}>
          Pagar después
        </button>
      </div>
    </div>
  );

  if (typeof document === 'undefined' || !document.body) return modalContent;
  return createPortal(modalContent, document.body);
}

function OrderUpdateReviewModal({ order, currentUser, onAccept, onReject }) {
  const totalLabel = order?.totalAproximado === false ? 'Total actualizado' : 'Total aproximado';
  const whatsappLink = buildOrderUpdateReviewWhatsAppLink(order, currentUser);
  const visibleItems = (Array.isArray(order.items) ? order.items : []).filter(
    (item) => !isDeliveryServiceItem(item)
  );
  const modalContent = (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 420,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
        background: 'rgba(15, 23, 42, 0.54)',
        backdropFilter: 'blur(7px)',
      }}
    >
      <div
        style={{
          width: 'min(620px, 100%)',
          maxHeight: 'min(84vh, 780px)',
          overflowY: 'auto',
          borderRadius: 28,
          border: '1px solid rgba(15, 23, 42, 0.08)',
          background: '#ffffff',
          boxShadow: '0 32px 90px rgba(15, 23, 42, 0.28)',
          padding: isPickupOrder(order) ? '22px 22px 20px' : '22px 22px 20px',
          display: 'grid',
          gap: 16,
        }}
      >
        <div style={{ display: 'grid', gap: 6 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 52,
              height: 52,
              borderRadius: 18,
              background: 'linear-gradient(135deg, rgba(15, 59, 130, 0.12) 0%, rgba(33, 102, 217, 0.2) 100%)',
              color: '#0f3b82',
              fontSize: 28,
              fontWeight: 900,
            }}
          >
            !
          </div>
          <div style={{ color: '#64748b', fontSize: 13, fontWeight: 900 }}>
            Pedido #{formatOrderNumber(order)}
          </div>
          <h2 style={{ margin: 0, fontSize: '1.7rem', lineHeight: 1.05, color: '#0f172a' }}>
            Tu pedido ha sido actualizado
          </h2>
          <p style={{ margin: 0, color: '#475569', fontWeight: 700, lineHeight: 1.55 }}>
            Revisa tu detalle actualizado antes de continuar con tu pedido.
          </p>
        </div>

        <div
          style={{
            borderRadius: 20,
            border: '1px solid rgba(15, 59, 130, 0.08)',
            background: 'linear-gradient(180deg, #f8fbff 0%, #ffffff 100%)',
            padding: 16,
            display: 'grid',
            gap: 12,
          }}
        >
          <div style={{ display: 'grid', gap: 10 }}>
            {visibleItems.map((item) => (
              <div
                key={`${order.firebaseKey || order.id}-updated-${item.codigo || item.nombre}`}
                style={{
                  borderRadius: 16,
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  padding: 12,
                  display: 'grid',
                  gap: 4,
                }}
              >
                <strong style={{ color: '#0f172a' }}>
                  {formatStoreQuantity(item.cantidad, item.unidad)} {item.unidad} {item.nombre}
                </strong>
                {item.codigo && (
                  <div style={{ color: '#64748b', fontSize: 13, fontWeight: 800 }}>
                    {item.codigo}
                  </div>
                )}
                {item.descripcion && (
                  <div style={{ color: '#64748b', fontSize: 13, lineHeight: 1.45 }}>
                    {item.descripcion}
                  </div>
                )}
                <div style={{ color: '#0f3b82', fontSize: 13, fontWeight: 900 }}>
                  {formatCurrency(item.subtotal)}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              borderRadius: 18,
              background: 'linear-gradient(135deg, #0f3b82 0%, #2166d9 100%)',
              color: '#ffffff',
              padding: 16,
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontWeight: 800 }}>
              <span>Subtotal actualizado</span>
              <span>{formatCurrency(order.subtotalEstimado)}</span>
            </div>
            {Number(order.descuentoCupon || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontWeight: 800 }}>
                <span>Descuento</span>
                <span>-{formatCurrency(order.descuentoCupon)}</span>
              </div>
            )}
            {Boolean(order.deliveryFree) && Number(order.deliveryFeeOriginal || 0) > 0 ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontWeight: 800 }}>
                <span>Servicio a domicilio</span>
                <span>DELIVERY GRATIS</span>
              </div>
            ) : Number(order.deliveryFee || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontWeight: 800 }}>
                <span>Servicio a domicilio</span>
                <span>{formatCurrency(order.deliveryFee)}</span>
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 10,
                paddingTop: 8,
                borderTop: '1px solid rgba(255,255,255,0.2)',
                fontSize: '1.03rem',
                fontWeight: 900,
              }}
            >
              <span>{totalLabel}</span>
              <span>{formatCurrency(order.total)}</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 10 }}>
          <PoketPaymentAction order={order} onBeforeRedirect={onAccept} />
          <button type="button" className="store-button" onClick={onAccept}>
            ACEPTAR CAMBIO
          </button>
          <a
            href={whatsappLink}
            target="_blank"
            rel="noreferrer"
            className="store-button secondary"
            onClick={onReject}
            style={{
              textDecoration: 'none',
              textAlign: 'center',
            }}
          >
            Si quieres rechazar cambio contactanos por WhatsApp
          </a>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined' || !document.body) {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
}

function OrdersSheet({ currentUser, orders, createdOrder, onCancelOrder, onBacPayment, onClose }) {
  const [showPreviousOrders, setShowPreviousOrders] = useState(false);
  const listedOrders = Array.isArray(orders) ? orders : [];
  const activeOrder = resolveActiveStoreCustomerOrder(listedOrders, createdOrder);
  const previousOrders = activeOrder
    ? listedOrders.filter((order) => !isSameStoreCustomerOrder(order, activeOrder))
    : listedOrders;

  return (
    <div className="store-sheet-overlay">
      <div className="store-sheet">
        <div className="store-sheet-head">
          <StoreBackButton onClick={onClose} />
          <strong>ESTADO DE MI PEDIDO</strong>
        </div>

        <div className="store-orders-hero">
          <div>
            <span>Seguimiento en vivo</span>
            <h2>Tu pedido</h2>
          </div>
          <strong>{currentUser.nombre}</strong>
        </div>

        {activeOrder ? (
          <>
            <OrderStatusCard
              order={activeOrder}
              currentUser={currentUser}
              highlight
              onCancelOrder={onCancelOrder}
              onBacPayment={onBacPayment}
            />
          </>
        ) : (
          <div className="store-empty" style={{ marginTop: 12 }}>
            Todavia no tienes pedidos en esta cuenta.
          </div>
        )}

        {previousOrders.length > 0 && (
          <>
            <button
              type="button"
              className="store-history-toggle"
              onClick={() => setShowPreviousOrders((value) => !value)}
            >
              {showPreviousOrders ? 'Ocultar pedidos anteriores' : 'Ver pedidos anteriores'}
              <span>{previousOrders.length}</span>
            </button>

            {showPreviousOrders && (
              <div className="store-history-list">
                {previousOrders.map((order) => (
                  <OrderStatusCard
                    key={order.firebaseKey || order.id}
                    order={order}
                    currentUser={currentUser}
                    onBacPayment={onBacPayment}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StoreOrderStatusVisual({ type = 'prep', compact = false }) {
  const commonProps = {
    viewBox: '0 0 96 96',
    fill: 'none',
    'aria-hidden': true,
  };
  const visuals = {
    prep: (
      <svg {...commonProps}>
        <path d="M22 57c0-14 14-25 31-25 12 0 22 5 25 14 4 10-6 22-25 25-18 3-31-2-31-14Z" fill="#fecaca" />
        <path d="M28 57c0-9 11-17 25-17 8 0 15 3 18 8 3 6-4 14-18 16-14 3-25 0-25-7Z" fill="#dc2626" />
        <path d="M39 46c4 8 14 10 24 5" stroke="#fff7ed" strokeWidth="4" strokeLinecap="round" />
        <path d="M33 56c8 5 20 6 31 0" stroke="#991b1b" strokeWidth="4" strokeLinecap="round" opacity=".45" />
        <path d="M29 36c5-7 15-12 27-12" stroke="#fecaca" strokeWidth="6" strokeLinecap="round" opacity=".7" />
      </svg>
    ),
    driver: (
      <svg {...commonProps}>
        <path d="M18 54h38l10-18h11c7 0 12 6 12 13v12H76" fill="#dbeafe" />
        <path d="M18 54h38l10-18h11c7 0 12 6 12 13v12H76M18 54v7h10" stroke="#1d4ed8" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M37 61h24" stroke="#1d4ed8" strokeWidth="5" strokeLinecap="round" />
        <circle cx="33" cy="64" r="9" fill="#111827" />
        <circle cx="71" cy="64" r="9" fill="#111827" />
        <circle cx="33" cy="64" r="3" fill="#ffffff" />
        <circle cx="71" cy="64" r="3" fill="#ffffff" />
        <path d="M23 43h25" stroke="#ef4444" strokeWidth="5" strokeLinecap="round" />
        <path d="M12 38h18M8 49h14" stroke="#93c5fd" strokeWidth="5" strokeLinecap="round" />
      </svg>
    ),
    pickup: (
      <svg {...commonProps}>
        <path d="M26 32h44l-4 42H30z" fill="#dbeafe" />
        <path d="M26 32h44l-4 42H30z" stroke="#1d4ed8" strokeWidth="5" strokeLinejoin="round" />
        <path d="M37 32a11 11 0 0 1 22 0" stroke="#1d4ed8" strokeWidth="5" strokeLinecap="round" />
        <path d="M36 49h24" stroke="#ef4444" strokeWidth="5" strokeLinecap="round" />
      </svg>
    ),
    done: (
      <svg {...commonProps}>
        <circle cx="48" cy="48" r="33" fill="#dcfce7" />
        <path d="m31 49 12 12 24-28" stroke="#16a34a" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M24 75h48" stroke="#86efac" strokeWidth="5" strokeLinecap="round" />
      </svg>
    ),
    cancel: (
      <svg {...commonProps}>
        <circle cx="48" cy="48" r="32" fill="#f1f5f9" />
        <path d="m35 35 26 26M61 35 35 61" stroke="#64748b" strokeWidth="8" strokeLinecap="round" />
      </svg>
    ),
  };

  return (
    <span className={`store-status-visual ${compact ? 'compact' : ''}`}>
      {visuals[type] || visuals.prep}
    </span>
  );
}

function OrderStatusCard({ order, currentUser, highlight = false, onCancelOrder, onBacPayment }) {
  const meta = getCustomerStatusMetaV2(order);
  const orderNumber = formatOrderNumber(order);
  const totalLabel = order?.totalAproximado === false ? 'Total actualizado' : 'Total aproximado';
  const pickupOrder = isPickupOrder(order);
  const riderName = (order.repartidorPublico || order.repartidor)
    ? getCustomerDriverName(order, getCustomerDriverName(order))
    : pickupOrder
      ? 'No aplica'
      : 'Por asignar';
  const whatsappLink = buildOrderWhatsAppLink(order, currentUser);
  const statusKey = normalizeCustomerOrderStatus(order.estado);
  const canCancelOrder =
    typeof onCancelOrder === 'function' && !['cancelado', 'enviado', 'entregado'].includes(statusKey);
  const poketPaymentConfirmed = isPoketPaymentConfirmed(order);
  const enRoute = statusKey === 'enviado' && !pickupOrder;
  const visibleItems = Array.isArray(order.items)
    ? order.items.filter((item) => !isDeliveryServiceItem(item))
    : [];
  const branchName = String(order.storeBranchName || 'Carnes San Martin Granada').trim();
  const deliveryAddress = String(order.direccion || currentUser?.direccion || 'Direccion registrada').trim();

  return (
    <div
      className="store-status-card store-friendly-status"
      style={{
        '--order-accent': meta.accent,
        '--order-soft': meta.soft,
      }}
    >
      <div className="store-order-card-topline">
        <span>Pedido #{orderNumber}</span>
        <strong className="store-live-status-pill" style={{ '--status-color': meta.accent, '--status-soft': meta.soft }}>
          {meta.label}
        </strong>
      </div>
      {order.fulfillmentType === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN && (
        <p style={{ margin: '8px 0', color: '#0044c5', fontWeight: 800 }}>
          Ruta San Martin · Entrega {order.scheduledDeliveryDate} · Envio gratis
        </p>
      )}

      <div className="store-preparation-card">
        <div className="store-preparation-copy">
          <span className="store-order-eyebrow">{branchName}</span>
          <h3 aria-live="polite">{meta.label}</h3>
          <p>{meta.message}</p>
        </div>
      </div>
      <BacOrderPayment order={order} money={formatCurrency} onPay={onBacPayment} />
      {statusKey !== 'cancelado' && (
        <ol className="retail-tracking" aria-label="Progreso del pedido">
          <li className="done"><span aria-hidden="true">✓</span>Pedido recibido</li>
          {getOrderProgressSteps(order).map((step, index) => {
            const done = meta.progress >= index + 1 && statusKey !== 'pendiente';
            return <li key={step.key} className={done ? 'done' : ''} aria-current={meta.progress === index + 1 ? 'step' : undefined}>
              <span aria-hidden="true">{done ? '✓' : '·'}</span>{step.label}
            </li>;
          })}
        </ol>
      )}
      {enRoute && <div className="retail-summary-line"><span>Entrega a cargo de</span><strong>{riderName}<small>{deliveryAddress}</small></strong></div>}

      {poketPaymentConfirmed && <PoketPaymentBadge order={order} />}

      <div className="store-order-meta store-order-summary-grid">
        <div>
          <span>Ingreso</span>
          <strong>
            {order.fecha || 'Hoy'} {order.timestampIngreso || ''}
          </strong>
        </div>
        <div>
          <span>{totalLabel}</span>
          <strong>{formatCurrency(order.total)}</strong>
        </div>
        <div>
          <span>{pickupOrder ? 'Modalidad' : 'Entrega'}</span>
          <strong>
            {getFulfillmentTypeLabel(order.fulfillmentType)}
            {order.timestampPreparacion ? ` - ${order.timestampPreparacion}` : ''}
          </strong>
        </div>
        <div>
          <span>{pickupOrder ? 'Retiro' : 'Repartidor'}</span>
          <strong>
            {riderName}
            {order.timestampEntregado
              ? ` - ${pickupOrder ? 'Recogido' : 'Entregado'} ${order.timestampEntregado}`
              : order.timestampEnviado
                ? ` - ${order.timestampEnviado}`
                : ''}
          </strong>
        </div>
      </div>

      {(visibleItems.length > 0 || order.rewardRedemption?.rewardName || order.firstOrderReward?.itemName) && (
        <details className="store-order-details">
          <summary>
            <span>Ver detalle del pedido</span>
            <small>{visibleItems.length} {visibleItems.length === 1 ? 'producto' : 'productos'}</small>
          </summary>
          {visibleItems.length > 0 && (
            <div className="store-status-items">
              {visibleItems.map((item) => (
                <div key={`${order.firebaseKey || order.id}-${item.codigo || item.nombre}`}>
                  <div>
                    {formatStoreQuantity(item.cantidad, item.unidad)} {item.unidad} {item.nombre}
                    {item.codigo ? ` [${item.codigo}]` : ''}
                  </div>
                  {item.descripcion && <small>{item.descripcion}</small>}
                  {Number(item.subtotal || 0) > 0 && <small>{formatCurrency(item.subtotal)}</small>}
                </div>
              ))}
            </div>
          )}
          {order.rewardRedemption?.rewardName && (
            <div className="store-status-items store-reward-order-item">
              <strong className="store-status-items-title">{STORE_REWARD_REDEMPTION_CART_LABEL}</strong>
              <div>{order.rewardRedemption.rewardName}</div>
            </div>
          )}
          {order.firstOrderReward?.itemName && (
            <div className="store-status-items store-reward-order-item">
              <strong className="store-status-items-title">REGALIA DE BIENVENIDA</strong>
              <div>{order.firstOrderReward.itemName} · C$0.00</div>
            </div>
          )}
        </details>
      )}

      <PoketPaymentAction order={order} />

      <a className="store-whatsapp-button" href={whatsappLink} target="_blank" rel="noreferrer">
        Escribir a WhatsApp de la tienda
      </a>

      {canCancelOrder && (
        <button
          type="button"
          className="store-cancel-order-button"
          onClick={() => onCancelOrder(order)}
        >
          Anular pedido
        </button>
      )}
    </div>
  );
}

// Pure screen exports for isolated browser QA; tests never mount the store services.
export { CheckoutSheet, ProfileSheet, StoreMobileActivityPage, StoreMobileProfilePage, OrderStatusCard, StoreClosedNoticeModal, ProductSheet, OrderSuccessSheet };
