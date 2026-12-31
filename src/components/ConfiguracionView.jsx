import React, { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { get, onValue, orderByChild, query, ref, startAt } from 'firebase/database';
import { database } from '../firebase';
import KitchenStaffAdminSection from './KitchenStaffAdminSection';
import SicarPriceSyncNotice from './SicarPriceSyncNotice';
import {
  applySicarPriceUpdatesWithOptions,
  applySicarCatalogProductsWithOptions,
  getCatalogProductKey,
  getCurrentCatalogMap,
  getDefaultProductMinQuantity,
  getDefaultProductQuantityStep,
  getProductMinQuantity,
  getProductQuantityStep,
  hasCustomProductQuantityRules,
  isSicarManagedProduct,
  isUnitMeasure,
  mergeCatalogProducts,
  migrateCatalogImagesToStorage,
  saveCatalogProduct,
  SICAR_CATALOG_SYNC_BATCH_SIZE,
  seedDefaultCatalogIfEmpty,
  STORE_CATALOG_PATH,
  updateCatalogProduct,
} from '../services/storeCatalog';
import {
  mergeStoreCategories,
  saveStoreCategory,
  seedDefaultStoreCategoriesIfEmpty,
  syncStoreCategoriesFromCatalogProducts,
  STORE_CATEGORIES_PATH,
  updateStoreCategory,
} from '../services/storeCategories';
import {
  mergeStoreCoupons,
  saveStoreCoupon,
  STORE_COUPONS_PATH,
  updateStoreCoupon,
} from '../services/storeCoupons';
import {
  cleanupExpiredStorePromotions,
  deleteStorePromotion,
  getStorePromotionStatus,
  mergeStorePromotions,
  saveStorePromotion,
  seedDefaultStorePromotionsIfEmpty,
  STORE_PROMOTIONS_PATH,
  updateStorePromotion,
} from '../services/storePromotions';
import {
  cleanupExpiredStoreProductPromotions,
  deleteStoreProductPromotion,
  getStoreProductPromotionDiscountRange,
  getStoreProductPromotionStatus,
  mergeStoreProductPromotions,
  normalizeStoreProductDiscountAssignments,
  saveStoreProductPromotion,
  STORE_PRODUCT_PROMOTIONS_PATH,
  updateStoreProductPromotion,
} from '../services/storeProductPromotions';
import { CHRISTMAS_MENU_2026 } from '../services/storeSeasonalCampaigns';
import {
  cleanupExpiredStorePopupAds,
  deleteStorePopupAd,
  getStorePopupAdStatus,
  mergeStorePopupAds,
  saveStorePopupAd,
  seedDefaultStorePopupAdsIfEmpty,
  STORE_POPUP_ADS_PATH,
  updateStorePopupAd,
} from '../services/storePopupAds';
import {
  DEFAULT_STORE_DELIVERY_SETTINGS,
  buildStoreOperationScheduleSummary,
  getStoreDeliveryFeeRows,
  getStoreOperationStatus,
  normalizeStoreDeliverySettings,
  saveStoreDeliverySettings,
  STORE_DELIVERY_FEE_BRACKETS,
  STORE_OPERATION_DAY_LABELS,
  STORE_OPERATION_DAY_ORDER,
  subscribeStoreDeliverySettings,
  validateStoreOperationHours,
} from '../services/storeDeliverySettings';
import {
  STORE_USERS_PATH,
  updateStoreUserPassword,
} from '../services/storeUsers';
import {
  DRIVERS_PATH,
  generateDriverPassword,
  getDriverLoginUsername,
  mergeDrivers,
  saveDriver,
  seedDefaultDriversIfEmpty,
  updateDriver,
} from '../services/drivers';
import { provisionDriverAuthAccount, updateDriverRoleRecord } from '../services/authRoles';
import { DEFAULT_STORE_BRANCHES } from '../services/storeBranches';
import {
  KITCHEN_USER_KEY,
  normalizeKitchenUser,
  saveKitchenUser,
  SYSTEM_USERS_PATH,
} from '../services/systemUsers';
import { cleanupExpiredStoreOrders, formatOrderNumber, STORE_CHANNEL } from '../services/orders';
import {
  getOrderHistoryRetentionStartDate,
  normalizeCouponCode,
  sortOrdersByDateAndNumberDesc,
  STORE_COUPON_ARCHIVE_USAGE_PATH,
} from '../services/orderArchive';
import {
  compressImportedCatalogImage,
  fetchSicarCatalogSelection,
  fetchSicarRecentSoldProducts,
  fetchSicarPricesByCodes,
  fetchSicarProductImage,
  getSicarBridgeHealth,
} from '../services/sicarCatalog';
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
  STORE_PROMOTIONS_CACHE_KEY,
  STORE_PROMOTIONS_CACHE_VERSION,
  unwrapStoreCache,
  writeStoreVersionedCache,
} from '../services/storeCache';
import {
  buildGoogleMapsAddressUrl,
  buildGoogleMapsEmbedUrl,
  buildGoogleMapsPlaceUrl,
  getBrowserLocation,
  normalizeLocation,
  reverseGeocodeLocation,
  searchLocationCandidates,
} from '../services/geo';
import { canUseLocalBridgeHistory, fetchArchivedOrdersFromBridge } from '../services/historyBridge';
import StoreRewardsAdminSection from './StoreRewardsAdminSection';
import StoreBoxSalesAdminSection from './StoreBoxSalesAdminSection';
import StoreCustomersAdminSection from './StoreCustomersAdminSection';
import StoreCustomerDiscountsAdminSection from './StoreCustomerDiscountsAdminSection';
import StoreBranchesAdminSection from './StoreBranchesAdminSection';
const RouteSanMartinAdminSection = React.lazy(() => import('./RouteSanMartinAdminSection'));
import FirstOrderRewardAdminSection from './FirstOrderRewardAdminSection';
import '../styles/storeAdmin2026.css';
import { isWrongPinError, verifyStaffPin } from '../services/staffSecurity.js';
import {
  buildDefaultStoreWelcomeCouponCampaign,
  getStoreWelcomeCouponEffectiveStatus,
  isStoreWelcomeCouponCode,
  isStoreWelcomeCouponCoupon,
  normalizeStoreWelcomeCoupon,
  normalizeStoreWelcomeCouponCampaign,
  saveStoreWelcomeCouponCampaign,
  subscribeStoreWelcomeCouponCampaign,
} from '../services/storeWelcomeCoupon';

const STORE_ADMIN_GROUPS = [
  {
    id: 'storefront',
    label: 'Tienda',
    desktopLabel: 'Tienda virtual',
    icon: 'branches',
    sections: [
      { id: 'resumen', label: 'Resumen' },
      { id: 'sucursales', label: 'Sucursales y entrega' },
      { id: 'ruta_san_martin', label: 'Ruta San Martín' },
    ],
  },
  {
    id: 'catalogo_maestro',
    label: 'Catalogo',
    desktopLabel: 'Catalogo maestro',
    icon: 'catalog',
    sections: [
      { id: 'catalogo', label: 'Articulos' },
      { id: 'venta_por_cajas', label: 'Venta por cajas' },
      { id: 'categorias', label: 'Categorias' },
    ],
  },
  {
    id: 'clientes',
    label: 'Clientes',
    desktopLabel: 'Clientes',
    icon: 'customers',
    sections: [
      { id: 'clientes', label: 'Usuarios' },
      { id: 'pedidos', label: 'Pedidos' },
    ],
  },
  {
    id: 'sucursales',
    label: 'Sucursales',
    desktopLabel: 'Sucursales',
    icon: 'branches',
    sections: [{ id: 'sucursales', label: 'Configuracion' }],
  },
  {
    id: 'beneficios',
    label: 'Beneficios',
    desktopLabel: 'Beneficios',
    icon: 'benefits',
    sections: [
      { id: 'descuentos', label: 'Descuentos' },
      { id: 'recompensas', label: 'Recompensas' },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    desktopLabel: 'Marketing',
    icon: 'marketing',
    sections: [
      { id: 'promos_tienda', label: 'Promociones' },
      { id: 'popup_ads', label: 'Anuncios popup' },
      { id: 'cupones', label: 'Cupones' },
      { id: 'regalias', label: 'Regalias' },
    ],
  },
];

const STORE_ADMIN_SCOPES = {
  catalogo: {
    label: 'Catalogo',
    sections: [
      { id: 'catalogo', label: 'Articulos' },
      { id: 'venta_por_cajas', label: 'Venta por cajas' },
      { id: 'categorias', label: 'Categorias' },
    ],
  },
  storefront: {
    label: 'Tienda virtual',
    sections: [
      { id: 'resumen', label: 'Resumen' },
      { id: 'venta_por_cajas', label: 'Venta por cajas' },
      { id: 'sucursales', label: 'Sucursales y entrega' },
      { id: 'ruta_san_martin', label: 'Ruta San Martín' },
      { id: 'categorias', label: 'Presentacion de categorias' },
    ],
  },
  marketing: {
    label: 'Marketing',
    sections: [
      { id: 'promos_tienda', label: 'Promociones' },
      { id: 'popup_ads', label: 'Anuncios popup' },
      { id: 'cupones', label: 'Cupones' },
      { id: 'regalias', label: 'Regalias' },
    ],
  },
  beneficios: {
    label: 'Beneficios',
    sections: [
      { id: 'recompensas', label: 'Recompensas' },
      { id: 'descuentos', label: 'Descuentos' },
    ],
  },
};

const getScopedStoreAdminGroups = (scope = 'all') => {
  const scopedGroup = STORE_ADMIN_SCOPES[scope];
  if (!scopedGroup) return STORE_ADMIN_GROUPS;
  return [{ id: scope, label: scopedGroup.label, desktopLabel: scopedGroup.label, icon: 'catalog', sections: scopedGroup.sections }];
};

const getStoreAdminGroup = (section = '', groups = STORE_ADMIN_GROUPS) =>
  groups.find((group) => group.sections.some((item) => item.id === section)) || groups[0];

function StoreAdminIcon({ name }) {
  const paths = {
    catalog: (
      <>
        <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" />
        <path d="m4.5 7.5 7.5 4 7.5-4M12 11.5V21" />
      </>
    ),
    customers: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),
    branches: (
      <>
        <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
    benefits: (
      <>
        <path d="m12 3 2.3 4.66 5.14.75-3.72 3.62.88 5.12L12 14.73l-4.6 2.42.88-5.12-3.72-3.62 5.14-.75L12 3Z" />
      </>
    ),
    marketing: (
      <>
        <path d="M4 13V9l13-5v14L4 13Z" />
        <path d="M4 10H2v2h2M8 14l1.5 6h3L11 13" />
        <path d="M20 8v6" />
      </>
    ),
  };

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {paths[name] || paths.catalog}
      </g>
    </svg>
  );
}

function StorefrontAdminOverview({ products = [], categories = [], popupAds = [], onNavigate }) {
  const visibleProducts = products.filter((product) => product.active !== false);
  const activeCategories = categories.filter((category) => category.active !== false);
  const productsWithoutImage = visibleProducts.filter((product) => !String(product.image || '').trim());
  const productsWithoutPrice = visibleProducts.filter((product) => Number(product.price || 0) <= 0);
  const activeAds = popupAds.filter((ad) => ad.active !== false);

  const metrics = [
    { label: 'Productos visibles', value: visibleProducts.length, tone: 'blue' },
    { label: 'Categorias activas', value: activeCategories.length, tone: 'blue' },
    { label: 'Sin fotografia', value: productsWithoutImage.length, tone: productsWithoutImage.length ? 'amber' : 'green' },
    { label: 'Sin precio', value: productsWithoutPrice.length, tone: productsWithoutPrice.length ? 'red' : 'green' },
    { label: 'Anuncios configurados', value: activeAds.length, tone: 'blue' },
  ];

  return (
    <div className="storefront-overview">
      <section className="storefront-overview-status">
        <div>
          <span className="storefront-overview-kicker">Preparacion del storefront</span>
          <h2>Estado del contenido visible</h2>
          <p>Resumen construido con la informacion real disponible en catalogo. La publicacion y los servicios se conservan en sus controles actuales.</p>
        </div>
        <button type="button" className="cfg-button secondary" onClick={() => onNavigate('sucursales')}>
          Revisar sucursales
        </button>
      </section>

      <section className="storefront-overview-metrics" aria-label="Estado del catalogo de la tienda">
        {metrics.map((metric) => (
          <article className={`storefront-overview-metric tone-${metric.tone}`} key={metric.label}>
            <i />
            <span><small>{metric.label}</small><strong>{metric.value}</strong></span>
          </article>
        ))}
      </section>

      <section className="storefront-overview-actions">
        <button type="button" onClick={() => onNavigate('categorias')}>
          <span><strong>Presentacion de categorias</strong><small>Orden, imagenes y navegacion que ve el cliente</small></span>
          <span aria-hidden="true">›</span>
        </button>
        <button type="button" onClick={() => onNavigate('sucursales')}>
          <span><strong>Sucursales y entrega</strong><small>Horarios, cobertura, tarifas y responsables</small></span>
          <span aria-hidden="true">›</span>
        </button>
      </section>

      <p className="storefront-overview-note">
        No se muestra un estado de publicacion o conexion SICAR hasta que esos datos tengan una fuente autoritativa comun en el backend.
      </p>
    </div>
  );
}

const formatDateKeyForBridge = (date = new Date()) => {
  const baseDate = date instanceof Date ? new Date(date.getTime()) : new Date(date);
  if (Number.isNaN(baseDate.getTime())) {
    return '';
  }

  const year = baseDate.getFullYear();
  const month = String(baseDate.getMonth() + 1).padStart(2, '0');
  const day = String(baseDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const mergeStoreOrdersWithArchive = (liveOrders = [], archivedOrders = []) => {
  const mergedByKey = new Map();

  [...(Array.isArray(archivedOrders) ? archivedOrders : []), ...(Array.isArray(liveOrders) ? liveOrders : [])].forEach(
    (order = {}) => {
      const firebaseKey = String(order?.firebaseKey || '').trim();
      const fallbackKey = [
        String(order?.fecha || '').trim(),
        String(order?.id || '').trim(),
        String(order?.storeUserKey || '').trim(),
        String(order?.cliente || '').trim(),
      ]
        .filter(Boolean)
        .join('|');
      const recordKey = firebaseKey || fallbackKey;

      if (!recordKey) {
        return;
      }

      const current = mergedByKey.get(recordKey) || {};
      const prefersLiveRecord = !order?.archivedSource;
      mergedByKey.set(recordKey, prefersLiveRecord ? { ...current, ...order } : { ...order, ...current });
    }
  );

  return Array.from(mergedByKey.values());
};

const buildSicarFailureMessage = (prefix, error) => {
  const detail = String(error?.message || '').trim();
  if (!detail) {
    return `${prefix} Verifica que el puente local este activo con "npm run sicar:bridge".`;
  }

  if (detail.includes('puente local') || detail.includes('administrador local en http://127.0.0.1:5173')) {
    return `${prefix} ${detail}`.trim();
  }

  return `${prefix} Verifica que el puente local este activo con "npm run sicar:bridge". ${detail}`.trim();
};

const buildEmptyProduct = (unit = 'lb') => ({
  code: '',
  name: '',
  price: '',
  inventory: '',
  unit,
  category: 'res',
  subcategory: 'Linea Diaria',
  minQuantity: String(getDefaultProductMinQuantity(unit)),
  quantityStep: String(getDefaultProductQuantityStep(unit)),
  active: true,
  promo: false,
  image: '',
  description: '',
});

const emptyProduct = buildEmptyProduct();

const emptyCategory = {
  id: '',
  label: '',
  subcategoriesText: '',
  active: true,
  sortOrder: '',
};

const emptyCoupon = {
  code: '',
  title: '',
  type: 'percent',
  value: '',
  minimum: '',
  maxUsesPerUser: '',
  active: true,
  notes: '',
};

const emptyPromotion = {
  id: '',
  title: '',
  image: '',
  active: true,
  sortOrder: '',
  startsAt: '',
  endsAt: '',
};

const emptyProductPromotion = {
  id: '',
  title: '',
  type: 'discount',
  theme: '',
  discountPct: '',
  productCodes: [],
  productDiscounts: [],
  active: true,
  sortOrder: '',
  startsAt: '',
  endsAt: '',
};

const emptyPopupAd = {
  id: '',
  title: '',
  image: '',
  ctaLabel: '',
  targetProductCode: '',
  targetCategory: '',
  targetSubcategory: '',
  active: true,
  sortOrder: '',
  maxViewsPerUser: '2',
  oncePerDay: false,
  dailyLimitStartedAt: '',
  startsAt: '',
  endsAt: '',
};

const emptyDriver = {
  code: '',
  name: '',
  publicName: '',
  loginUsername: '',
  phone: '',
  branchId: 'granada',
  active: true,
  sortOrder: '',
};

const emptyKitchenForm = {
  username: 'cocina',
  displayName: 'Cocina',
  password: '',
  confirmPassword: '',
  active: true,
};

const formatSicarNumber = (value, maximumFractionDigits = 2) =>
  new Intl.NumberFormat('es-NI', {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  }).format(Number(value || 0));

const formatSicarDate = (value) => {
  if (!value) {
    return '-';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat('es-NI', {
    dateStyle: 'medium',
  }).format(parsed);
};

const formatAdminDateTime = (value) => {
  if (!value) {
    return 'Sin fecha';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat('es-NI', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
};

const formatCurrencyAmount = (value) => `C$ ${Number(value || 0).toFixed(2)}`;

const normalizeAdminStatusText = (value = '') =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

const isDeliveredAdminOrder = (status = '') => normalizeAdminStatusText(status).includes('entregado');
const isCanceledAdminOrder = (status = '') =>
  normalizeAdminStatusText(status).includes('cancel') ||
  normalizeAdminStatusText(status).includes('anulad');

const toDateTimeInputValue = (value) => {
  if (!value) {
    return '';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  const localTime = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000);
  return localTime.toISOString().slice(0, 16);
};

const normalizeDateTimeInputValue = (value) => {
  const cleanValue = String(value || '').trim();
  if (!cleanValue) {
    return '';
  }

  const parsed = new Date(cleanValue);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  return parsed.toISOString();
};

const getPromotionStatusLabel = (promotion) => {
  switch (getStorePromotionStatus(promotion)) {
    case 'scheduled':
      return 'Programada';
    case 'expired':
      return 'Vencida';
    case 'inactive':
      return 'Inactiva';
    default:
      return 'Activa';
  }
};

const getPopupAdStatusLabel = (popupAd) => {
  switch (getStorePopupAdStatus(popupAd)) {
    case 'scheduled':
      return 'Programado';
    case 'expired':
      return 'Vencido';
    case 'inactive':
      return 'Inactivo';
    default:
      return 'Activo';
  }
};

const formatRestrictionValue = (value, unit) => {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return '-';
  }

  return isUnitMeasure(unit)
    ? `${Number(numeric)} ${unit}`
    : `${Number.isInteger(numeric) ? numeric : numeric.toFixed(1).replace(/\.0$/, '')} ${unit}`;
};

const waitForUiPaint = () =>
  new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }

    window.requestAnimationFrame(() => resolve());
  });

const chunkArray = (items = [], size = 1) => {
  const chunkSize = Math.max(1, Number(size || 1));
  const chunks = [];

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }

  return chunks;
};

const getInitialConfigCollection = (cacheKey, cacheVersion, mergeCollection, fallbackValue) => {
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

const IMAGE_CROP_OUTPUT_SIZE = 960;
const IMAGE_CROP_MIN_ZOOM = 1;
const IMAGE_CROP_MAX_ZOOM = 3;

const buildEmptyImageCrop = () => ({
  open: false,
  source: '',
  fileName: '',
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  width: 0,
  height: 0,
});

const clampCropValue = (value, minimum, maximum) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return minimum;
  }

  return Math.min(maximum, Math.max(minimum, numeric));
};

const loadCatalogImageElement = (source) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo cargar la foto seleccionada.'));
    image.src = source;
  });

const cropCatalogImage = async ({
  source,
  zoom,
  offsetX,
  offsetY,
  outputSize = IMAGE_CROP_OUTPUT_SIZE,
}) => {
  if (!source || typeof document === 'undefined') {
    throw new Error('No hay una imagen lista para recortar.');
  }

  const image = await loadCatalogImageElement(source);
  const width = Math.max(1, Number(image.width || 1));
  const height = Math.max(1, Number(image.height || 1));
  const normalizedZoom = clampCropValue(zoom, IMAGE_CROP_MIN_ZOOM, IMAGE_CROP_MAX_ZOOM);
  const cropSide = Math.max(1, Math.min(width, height) / normalizedZoom);
  const maxOffsetX = Math.max(0, (width - cropSide) / 2);
  const maxOffsetY = Math.max(0, (height - cropSide) / 2);
  const normalizedOffsetX = clampCropValue(offsetX, -1, 1);
  const normalizedOffsetY = clampCropValue(offsetY, -1, 1);
  const sourceX = clampCropValue(
    (width - cropSide) / 2 + maxOffsetX * normalizedOffsetX,
    0,
    width - cropSide
  );
  const sourceY = clampCropValue(
    (height - cropSide) / 2 + maxOffsetY * normalizedOffsetY,
    0,
    height - cropSide
  );
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('No se pudo preparar el recorte de la foto.');
  }

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, outputSize, outputSize);
  context.drawImage(
    image,
    sourceX,
    sourceY,
    cropSide,
    cropSide,
    0,
    0,
    outputSize,
    outputSize
  );

  return canvas.toDataURL('image/jpeg', 0.9);
};

export default function ConfiguracionView({
  mode = 'users',
  initialSection = '',
  navigationScope = 'all',
  username = '',
  hideNavigation = false,
  onSectionChange,
}) {
  const isStoreMode = mode === 'store';
  const scopedStoreGroups = useMemo(
    () => getScopedStoreAdminGroups(navigationScope),
    [navigationScope]
  );
  const defaultSection = initialSection || (isStoreMode ? scopedStoreGroups[0]?.sections[0]?.id || 'catalogo' : 'usuarios');
  const [section, setSection] = useState(defaultSection);
  const [usersTab, setUsersTab] = useState('administrativo');
  const [products, setProducts] = useState(() =>
    getInitialConfigCollection(
      STORE_CATALOG_CACHE_KEY,
      STORE_CATALOG_CACHE_VERSION,
      mergeCatalogProducts,
      []
    )
  );
  const [categories, setCategories] = useState(() =>
    getInitialConfigCollection(
      STORE_CATEGORIES_CACHE_KEY,
      STORE_CATEGORIES_CACHE_VERSION,
      mergeStoreCategories,
      mergeStoreCategories()
    )
  );
  const [coupons, setCoupons] = useState(() =>
    getInitialConfigCollection(
      STORE_COUPONS_CACHE_KEY,
      STORE_COUPONS_CACHE_VERSION,
      mergeStoreCoupons,
      []
    )
  );
  const [promotions, setPromotions] = useState(() =>
    getInitialConfigCollection(
      STORE_PROMOTIONS_CACHE_KEY,
      STORE_PROMOTIONS_CACHE_VERSION,
      mergeStorePromotions,
      mergeStorePromotions()
    )
  );
  const [productPromotions, setProductPromotions] = useState(() =>
    getInitialConfigCollection(
      STORE_PRODUCT_PROMOTIONS_CACHE_KEY,
      STORE_PRODUCT_PROMOTIONS_CACHE_VERSION,
      mergeStoreProductPromotions,
      []
    )
  );
  const [popupAds, setPopupAds] = useState(() =>
    getInitialConfigCollection(
      STORE_POPUP_ADS_CACHE_KEY,
      STORE_POPUP_ADS_CACHE_VERSION,
      (value) => mergeStorePopupAds(value, { includeDefaults: true }),
      mergeStorePopupAds({}, { includeDefaults: true })
    )
  );
  const [drivers, setDrivers] = useState(() => mergeDrivers());
  const [kitchenUser, setKitchenUser] = useState(() => normalizeKitchenUser());
  const [storeUsers, setStoreUsers] = useState([]);
  const [catalogHydrated, setCatalogHydrated] = useState(() => products.length > 0);
  const [form, setForm] = useState(emptyProduct);
  const [categoryForm, setCategoryForm] = useState(emptyCategory);
  const [couponForm, setCouponForm] = useState(emptyCoupon);
  const [promotionForm, setPromotionForm] = useState(emptyPromotion);
  const [productPromotionForm, setProductPromotionForm] = useState(emptyProductPromotion);
  const [popupAdForm, setPopupAdForm] = useState(emptyPopupAd);
  const [driverForm, setDriverForm] = useState(emptyDriver);
  const [kitchenForm, setKitchenForm] = useState(emptyKitchenForm);
  const [deliverySettings, setDeliverySettings] = useState(() =>
    normalizeStoreDeliverySettings(DEFAULT_STORE_DELIVERY_SETTINGS)
  );
  const [welcomeCouponCampaign, setWelcomeCouponCampaign] = useState(() =>
    normalizeStoreWelcomeCouponCampaign(buildDefaultStoreWelcomeCouponCampaign())
  );
  const [storeOrders, setStoreOrders] = useState([]);
  const [storeOrdersLoading, setStoreOrdersLoading] = useState(false);
  const [couponsUnlocked, setCouponsUnlocked] = useState(false);
  const [couponPin, setCouponPin] = useState('');
  const [passwordForms, setPasswordForms] = useState({});
  const [saving, setSaving] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingCoupon, setSavingCoupon] = useState(false);
  const [savingPromotion, setSavingPromotion] = useState(false);
  const [savingProductPromotion, setSavingProductPromotion] = useState(false);
  const [savingPopupAd, setSavingPopupAd] = useState(false);
  const [savingDriver, setSavingDriver] = useState(false);
  const [savingKitchen, setSavingKitchen] = useState(false);
  const [savingDeliverySettings, setSavingDeliverySettings] = useState(false);
  const [savingWelcomeCouponCampaign, setSavingWelcomeCouponCampaign] = useState(false);
  const [savingPasswordKey, setSavingPasswordKey] = useState('');
  const [cleaningPromotions, setCleaningPromotions] = useState(false);
  const [cleaningProductPromotions, setCleaningProductPromotions] = useState(false);
  const [cleaningPopupAds, setCleaningPopupAds] = useState(false);
  const [syncingSicar, setSyncingSicar] = useState(false);
  const [syncingSicarPrices, setSyncingSicarPrices] = useState(false);
  const [syncingSicarRecentSold, setSyncingSicarRecentSold] = useState(false);
  const [migratingCatalogImages, setMigratingCatalogImages] = useState(false);
  const [cleaningExpiredOrders, setCleaningExpiredOrders] = useState(false);
  const [testingSicar, setTestingSicar] = useState(false);
  const [loadingSicarPreview, setLoadingSicarPreview] = useState(false);
  const [sicarHealth, setSicarHealth] = useState(null);
  const [sicarPreview, setSicarPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [imageCrop, setImageCrop] = useState(() => buildEmptyImageCrop());
  const [applyingImageCrop, setApplyingImageCrop] = useState(false);
  const [productEditorOpen, setProductEditorOpen] = useState(false);

  useEffect(() => {
    const nextSection = initialSection || (isStoreMode ? scopedStoreGroups[0]?.sections[0]?.id || 'catalogo' : 'usuarios');
    setSection(nextSection);
  }, [initialSection, isStoreMode, scopedStoreGroups]);

  useEffect(() => {
    if (isStoreMode && section === 'entrega') {
      setSection('sucursales');
    }
  }, [isStoreMode, section]);

  // Delivery Manager keeps the address in sync when a screen links to
  // another section (for example, the storefront summary shortcuts).
  const lastReportedSectionRef = useRef(section);
  useEffect(() => {
    if (lastReportedSectionRef.current === section) return;
    lastReportedSectionRef.current = section;
    if (isStoreMode && hideNavigation && section && section !== initialSection) {
      onSectionChange?.(section);
    }
    // Only a section change made inside this view is reported.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  useEffect(() => {
    if (!isStoreMode || !['resumen', 'catalogo', 'venta_por_cajas', 'categorias', 'recompensas', 'promos_tienda'].includes(section)) {
      return undefined;
    }

    const unsubscribeCatalog = onValue(ref(database, STORE_CATALOG_PATH), (snapshot) => {
      const remoteCatalog = snapshot.val() || {};
      writeStoreVersionedCache(
        STORE_CATALOG_CACHE_KEY,
        STORE_CATALOG_CACHE_VERSION,
        remoteCatalog
      );
      startTransition(() => {
        setProducts(mergeCatalogProducts(remoteCatalog));
        setCatalogHydrated(true);
      });
    });

    const unsubscribeCategories = onValue(ref(database, STORE_CATEGORIES_PATH), (snapshot) => {
      const remoteCategories = snapshot.val() || {};
      writeStoreVersionedCache(
        STORE_CATEGORIES_CACHE_KEY,
        STORE_CATEGORIES_CACHE_VERSION,
        remoteCategories
      );
      startTransition(() => {
        setCategories(mergeStoreCategories(remoteCategories));
      });
    });

    return () => {
      unsubscribeCatalog();
      unsubscribeCategories();
    };
  }, [isStoreMode, section]);

  useEffect(() => {
    if (!isStoreMode || section !== 'cupones') {
      return undefined;
    }

    const unsubscribeCoupons = onValue(ref(database, STORE_COUPONS_PATH), (snapshot) => {
      const remoteCoupons = snapshot.val() || {};
      writeStoreVersionedCache(
        STORE_COUPONS_CACHE_KEY,
        STORE_COUPONS_CACHE_VERSION,
        remoteCoupons
      );
      startTransition(() => {
        setCoupons(mergeStoreCoupons(remoteCoupons));
      });
    });

    const unsubscribeWelcomeCampaign = subscribeStoreWelcomeCouponCampaign(
      (campaign) => {
        startTransition(() => {
          setWelcomeCouponCampaign(campaign);
        });
      },
      (error) => {
        console.error('No se pudo cargar la campana del cupon de bienvenida:', error);
      }
    );

    return () => {
      unsubscribeCoupons();
      unsubscribeWelcomeCampaign();
    };
  }, [isStoreMode, section]);

  useEffect(() => {
    if (!isStoreMode || section !== 'promociones') {
      return undefined;
    }

    const unsubscribe = onValue(ref(database, STORE_PROMOTIONS_PATH), (snapshot) => {
      const remotePromotions = snapshot.val() || {};
      writeStoreVersionedCache(
        STORE_PROMOTIONS_CACHE_KEY,
        STORE_PROMOTIONS_CACHE_VERSION,
        remotePromotions
      );
      startTransition(() => {
        setPromotions(mergeStorePromotions(remotePromotions));
      });
    });

    seedDefaultStorePromotionsIfEmpty().catch((error) => {
      console.error('No se pudieron inicializar las historias base:', error);
    });

    cleanupExpiredStorePromotions().catch((error) => {
      console.error('No se pudieron limpiar las historias vencidas:', error);
    });

    return () => unsubscribe();
  }, [isStoreMode, section]);

  useEffect(() => {
    if (!isStoreMode || section !== 'promos_tienda') {
      return undefined;
    }

    const unsubscribe = onValue(ref(database, STORE_PRODUCT_PROMOTIONS_PATH), (snapshot) => {
      const remotePromotions = snapshot.val() || {};
      writeStoreVersionedCache(
        STORE_PRODUCT_PROMOTIONS_CACHE_KEY,
        STORE_PRODUCT_PROMOTIONS_CACHE_VERSION,
        remotePromotions
      );
      startTransition(() => {
        setProductPromotions(mergeStoreProductPromotions(remotePromotions));
      });
    });

    cleanupExpiredStoreProductPromotions().catch((error) => {
      console.error('No se pudieron limpiar las promociones especiales vencidas:', error);
    });

    return () => unsubscribe();
  }, [isStoreMode, section]);

  useEffect(() => {
    if (!isStoreMode || !['resumen', 'popup_ads'].includes(section)) {
      return undefined;
    }

    const unsubscribe = onValue(ref(database, STORE_POPUP_ADS_PATH), (snapshot) => {
      const remotePopupAds = snapshot.val() || {};
      writeStoreVersionedCache(
        STORE_POPUP_ADS_CACHE_KEY,
        STORE_POPUP_ADS_CACHE_VERSION,
        remotePopupAds
      );
      startTransition(() => {
        setPopupAds(mergeStorePopupAds(remotePopupAds, { includeDefaults: true }));
      });
    });

    seedDefaultStorePopupAdsIfEmpty().catch((error) => {
      console.error('No se pudieron inicializar los anuncios popup base:', error);
    });

    cleanupExpiredStorePopupAds().catch((error) => {
      console.error('No se pudieron limpiar los anuncios popup vencidos:', error);
    });

    return () => unsubscribe();
  }, [isStoreMode, section]);

  useEffect(() => {
    if (!isStoreMode || section !== 'entrega') {
      return undefined;
    }

    const unsubscribe = subscribeStoreDeliverySettings(
      (settings) => {
        startTransition(() => {
          setDeliverySettings(settings);
        });
      },
      (error) => {
        console.error('No se pudo cargar la configuracion de entrega:', error);
      }
    );

    return () => unsubscribe();
  }, [isStoreMode, section]);

  useEffect(() => {
    if (!isStoreMode || !['pedidos', 'cupones', 'recompensas', 'clientes', 'regalias'].includes(section)) {
      return undefined;
    }

    setStoreOrdersLoading(true);
    const retentionStartDate = getOrderHistoryRetentionStartDate(new Date());
    const historyEndDate = formatDateKeyForBridge(new Date());
    const ordersQuery = query(ref(database, 'orders'), orderByChild('fecha'), startAt(retentionStartDate));
    let cancelled = false;
    let liveReady = false;
    let archiveReady = !canUseLocalBridgeHistory();
    let latestLiveOrders = [];
    let archivedStoreOrders = [];

    const publishMergedOrders = () => {
      if (cancelled) {
        return;
      }

      const mergedOrders = sortOrdersByDateAndNumberDesc(
        mergeStoreOrdersWithArchive(latestLiveOrders, archivedStoreOrders)
      );

      startTransition(() => {
        setStoreOrders(mergedOrders);
        if (liveReady && archiveReady) {
          setStoreOrdersLoading(false);
        }
      });
    };

    const loadArchivedOrders = async () => {
      if (!canUseLocalBridgeHistory()) {
        publishMergedOrders();
        return;
      }

      try {
        const nextArchivedOrders = await fetchArchivedOrdersFromBridge(
          retentionStartDate,
          historyEndDate
        );
        archivedStoreOrders = nextArchivedOrders.filter((order) => order.canal === STORE_CHANNEL);
      } catch (error) {
        console.warn('No se pudo cargar el historial archivado de tienda virtual para admin:', error);
        archivedStoreOrders = [];
      } finally {
        archiveReady = true;
        publishMergedOrders();
      }
    };

    loadArchivedOrders();

    const unsubscribe = onValue(
      ordersQuery,
      (snapshot) => {
        latestLiveOrders = Object.entries(snapshot.val() || {})
          .map(([firebaseKey, value]) => ({
            firebaseKey,
            ...value,
          }))
          .filter((order) => order.canal === STORE_CHANNEL);

        liveReady = true;
        publishMergedOrders();
      },
      (error) => {
        console.error('No se pudieron cargar los pedidos de tienda virtual:', error);
        liveReady = true;
        if (archiveReady) {
          setStoreOrdersLoading(false);
        }
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isStoreMode, section]);

  useEffect(() => {
    if (isStoreMode || usersTab !== 'entregadores') {
      return undefined;
    }

    const unsubscribe = onValue(ref(database, DRIVERS_PATH), (snapshot) => {
      startTransition(() => {
        setDrivers(mergeDrivers(snapshot.val()));
      });
    });

    return () => unsubscribe();
  }, [isStoreMode, usersTab]);

  useEffect(() => {
    if (isStoreMode) {
      return undefined;
    }

    const unsubscribe = onValue(ref(database, `${SYSTEM_USERS_PATH}/${KITCHEN_USER_KEY}`), (snapshot) => {
      const nextUser = normalizeKitchenUser(snapshot.val());
      startTransition(() => {
        setKitchenUser(nextUser);
      });
      setKitchenForm((current) => ({
        ...current,
        username: nextUser.username || 'cocina',
        displayName: nextUser.displayName || 'Cocina',
        active: nextUser.active !== false,
      }));
    });

    return () => unsubscribe();
  }, [isStoreMode]);

  useEffect(() => {
    if (
      (isStoreMode && !['cupones', 'recompensas', 'clientes', 'descuentos', 'regalias'].includes(section)) ||
      (!isStoreMode && usersTab !== 'clientes')
    ) {
      return undefined;
    }

    const unsubscribe = onValue(ref(database, STORE_USERS_PATH), (snapshot) => {
      const data = snapshot.val() || {};
      const users = Object.entries(data).map(([key, value]) => ({
        key,
        ...value,
        hasPassword: Boolean(value?.passwordHash),
      }));

      users.sort((left, right) =>
        String(left.nombre || '').localeCompare(String(right.nombre || ''))
      );

      startTransition(() => {
        setStoreUsers(users);
      });
    });

    return () => unsubscribe();
  }, [isStoreMode, section, usersTab]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return products;
    }

    return products.filter((product) =>
      [product.code, product.name, product.category, product.subcategory]
        .join(' ')
        .toLowerCase()
        .includes(query)
    );
  }, [products, search]);

  const activeCategories = useMemo(
    () => categories.filter((category) => category.active !== false),
    [categories]
  );

  const filteredStoreUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    if (!query) {
      return storeUsers;
    }

    return storeUsers.filter((user) =>
      [user.nombre, user.telefono, user.codigo, user.direccion]
        .join(' ')
        .toLowerCase()
      .includes(query)
    );
  }, [storeUsers, userSearch]);

  const sicarPreviewGroups = useMemo(() => {
    if (!sicarPreview) {
      return [];
    }

    const productsByCategory = new Map();
    (sicarPreview.products || []).forEach((product) => {
      const categoryId = String(product.category || '').trim();
      if (!productsByCategory.has(categoryId)) {
        productsByCategory.set(categoryId, []);
      }

      productsByCategory.get(categoryId).push(product);
    });

    return (sicarPreview.summary || []).map((item) => ({
      ...item,
      products: productsByCategory.get(String(item.storeCategory || '').trim()) || [],
    }));
  }, [sicarPreview]);

  const catalogCategories = useMemo(() => {
    if (form.category && !activeCategories.some((category) => category.id === form.category)) {
      const currentCategory = categories.find((category) => category.id === form.category);
      return currentCategory ? [...activeCategories, currentCategory] : activeCategories;
    }

    return activeCategories;
  }, [activeCategories, categories, form.category]);

  const selectedFormCategory = useMemo(
    () => catalogCategories.find((category) => category.id === form.category) || catalogCategories[0],
    [catalogCategories, form.category]
  );

  const formSubcategories = selectedFormCategory?.subcategories || [];

  const imageCropPreview = useMemo(() => {
    const width = Number(imageCrop.width || 0);
    const height = Number(imageCrop.height || 0);
    if (!imageCrop.open || width <= 0 || height <= 0) {
      return null;
    }

    const minSide = Math.max(1, Math.min(width, height));
    const zoom = clampCropValue(imageCrop.zoom, IMAGE_CROP_MIN_ZOOM, IMAGE_CROP_MAX_ZOOM);
    const previewWidth = (width / minSide) * zoom * 100;
    const previewHeight = (height / minSide) * zoom * 100;
    const maxShiftX = Math.max(0, (previewWidth - 100) / 2);
    const maxShiftY = Math.max(0, (previewHeight - 100) / 2);

    return {
      zoom,
      previewWidth,
      previewHeight,
      previewLeft: 50 - maxShiftX * clampCropValue(imageCrop.offsetX, -1, 1),
      previewTop: 50 - maxShiftY * clampCropValue(imageCrop.offsetY, -1, 1),
    };
  }, [imageCrop]);

  const updateForm = (field, value) => {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateCategoryForm = (field, value) => {
    setCategoryForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateCouponForm = (field, value) => {
    setCouponForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updatePromotionForm = (field, value) => {
    setPromotionForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateProductPromotionForm = (field, value) => {
    setProductPromotionForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updatePopupAdForm = (field, value) => {
    setPopupAdForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateDriverForm = (field, value) => {
    setDriverForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateKitchenForm = (field, value) => {
    setKitchenForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const resetProductEditor = () => {
    setImageCrop(buildEmptyImageCrop());
    setForm(buildEmptyProduct());
    setProductEditorOpen(false);
  };

  const openNewProductEditor = () => {
    setImageCrop(buildEmptyImageCrop());
    setForm(buildEmptyProduct());
    setProductEditorOpen(true);
  };

  const updatePasswordForm = (userKey, field, value) => {
    setPasswordForms((current) => ({
      ...current,
      [userKey]: {
        ...(current[userKey] || {}),
        [field]: value,
      },
    }));
  };

  const updateCategory = (categoryId) => {
    const nextCategory = catalogCategories.find((category) => category.id === categoryId);
    setForm((current) => ({
      ...current,
      category: categoryId,
      subcategory: nextCategory?.subcategories?.[0] || '',
    }));
  };

  const updateProductUnit = (nextUnit) => {
    setForm((current) => {
      const previousMinDefault = getDefaultProductMinQuantity(current.unit);
      const previousStepDefault = getDefaultProductQuantityStep(current.unit);
      const nextMinDefault = getDefaultProductMinQuantity(nextUnit);
      const nextStepDefault = getDefaultProductQuantityStep(nextUnit);
      const currentMin = Number(current.minQuantity || 0);
      const currentStep = Number(current.quantityStep || 0);
      const keepCustomMin = Number.isFinite(currentMin) && Math.abs(currentMin - previousMinDefault) > 0.0001;
      const keepCustomStep = Number.isFinite(currentStep) && Math.abs(currentStep - previousStepDefault) > 0.0001;

      return {
        ...current,
        unit: nextUnit,
        minQuantity: keepCustomMin ? current.minQuantity : String(nextMinDefault),
        quantityStep: keepCustomStep ? current.quantityStep : String(nextStepDefault),
      };
    });
  };

  const getCategoryLabel = (categoryId) =>
    categories.find((category) => category.id === categoryId)?.label || categoryId || '-';

  const editCategory = (category) => {
    setCategoryForm({
      id: category.id || '',
      label: category.label || '',
      subcategoriesText: (category.subcategories || []).join('\n'),
      active: category.active !== false,
      sortOrder: category.sortOrder ?? '',
    });
  };

  const editProduct = (product) => {
    if (product.boxSale) { setSection('venta_por_cajas'); return; }
    setImageCrop(buildEmptyImageCrop());
    setForm({
      code: product.code || '',
      name: product.name || '',
      price: product.price || '',
      inventory: product.inventory ?? '',
      unit: product.unit || 'lb',
      category: product.category || 'res',
      subcategory: product.subcategory || 'Linea Diaria',
      minQuantity: String(getProductMinQuantity(product)),
      quantityStep: String(getProductQuantityStep(product)),
      active: product.active !== false,
      promo: Boolean(product.promo),
      image: product.image || '',
      description: product.description || '',
    });
    setProductEditorOpen(true);
  };

  const editCoupon = (coupon) => {
    setCouponForm({
      code: coupon.code || '',
      title: coupon.title || '',
      type: coupon.type || 'percent',
      value: coupon.value ?? '',
      minimum: coupon.minimum ?? '',
      maxUsesPerUser: coupon.maxUsesPerUser ?? '',
      active: coupon.active !== false,
      notes: coupon.notes || '',
    });
  };

  const editPromotion = (promotion) => {
    setPromotionForm({
      id: promotion.id || '',
      title: promotion.title || '',
      image: promotion.image || '',
      active: promotion.active !== false,
      sortOrder: promotion.sortOrder ?? '',
      startsAt: toDateTimeInputValue(promotion.startsAt),
      endsAt: toDateTimeInputValue(promotion.endsAt),
    });
  };

  const editProductPromotion = (promotion) => {
    const productDiscounts = normalizeStoreProductDiscountAssignments(
      promotion.productDiscounts,
      promotion.productCodes,
      promotion.discountPct
    );

    setProductPromotionForm({
      id: promotion.id || '',
      title: promotion.title || '',
      type: promotion.type || 'discount',
      theme: promotion.theme || '',
      branchIds: promotion.branchIds || [],
      discountPct: promotion.discountPct ?? '',
      productCodes: Array.isArray(promotion.productCodes) ? promotion.productCodes : [],
      productDiscounts,
      active: promotion.active !== false,
      sortOrder: promotion.sortOrder ?? '',
      startsAt: toDateTimeInputValue(promotion.startsAt),
      endsAt: toDateTimeInputValue(promotion.endsAt),
    });
  };

  const editPopupAd = (popupAd) => {
    setPopupAdForm({
      id: popupAd.id || '',
      title: popupAd.title || '',
      image: popupAd.image || '',
      ctaLabel: popupAd.ctaLabel || '',
      targetProductCode: popupAd.targetProductCode || '',
      targetCategory: popupAd.targetCategory || '',
      targetSubcategory: popupAd.targetSubcategory || '',
      active: popupAd.active !== false,
      sortOrder: popupAd.sortOrder ?? '',
      maxViewsPerUser: String(popupAd.maxViewsPerUser ?? 2),
      oncePerDay: popupAd.oncePerDay === true,
      dailyLimitStartedAt: popupAd.dailyLimitStartedAt || '',
      startsAt: toDateTimeInputValue(popupAd.startsAt),
      endsAt: toDateTimeInputValue(popupAd.endsAt),
    });
  };

  const editDriver = (driver) => {
    setDriverForm({
      code: driver.code || '',
      name: driver.name || '',
      publicName: driver.publicName || '',
      loginUsername: driver.loginUsername || '',
      phone: driver.phone || '',
      branchId: driver.branchId || 'granada',
      active: driver.active !== false,
      sortOrder: driver.sortOrder ?? '',
      password: '',
    });
  };

  const linkDriverToUser = (driver) => {
    setDriverForm((current) => ({
      ...current,
      code: driver.code || '',
      name: driver.name || '',
      publicName: driver.publicName || current.publicName || '',
      loginUsername: driver.loginUsername || current.loginUsername || '',
      phone: driver.phone || current.phone || '',
      branchId: driver.branchId || current.branchId || 'granada',
      active: driver.active !== false,
      sortOrder: driver.sortOrder ?? current.sortOrder,
      password: current.code === driver.code ? current.password : '',
    }));
    setMessage(
      `Entregador ${driver.name || driver.code} cargado. Si defines una contrasena y guardas, tambien quedara listo para entrar al modulo Driver.`
    );
  };

  const startNewDriverForm = () => {
    const nextSuffix = drivers.reduce((max, driver) => {
      const match = String(driver?.code || '').match(/(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;

    setDriverForm({
      ...emptyDriver,
      code: `E-${String(nextSuffix).padStart(3, '0')}`,
      sortOrder: String((drivers.length + 1) * 10),
      active: true,
    });
  };

  const handleImageFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const source = String(reader.result || '');
      if (!source) {
        setMessage('No se pudo leer la foto seleccionada.');
        return;
      }

      try {
        const image = await loadCatalogImageElement(source);
        setImageCrop({
          open: true,
          source,
          fileName: file.name || 'Foto',
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          width: Number(image.width || 0),
          height: Number(image.height || 0),
        });
      } catch (error) {
        console.error('No se pudo abrir la foto para recortarla:', error);
        updateForm('image', source);
        setMessage('No se pudo abrir el recorte. La foto se cargo completa.');
      }
    };
    reader.onerror = () => {
      setMessage('No se pudo leer la foto seleccionada.');
    };
    reader.readAsDataURL(file);
  };

  const handlePromotionImageFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const source = String(reader.result || '');
      if (!source) {
        setMessage('No se pudo leer la historia seleccionada.');
        return;
      }

      updatePromotionForm('image', source);
      setMessage('Historia cargada. Guarda para publicarla.');
    };
    reader.onerror = () => {
      setMessage('No se pudo leer la historia seleccionada.');
    };
    reader.readAsDataURL(file);
  };

  const handlePopupAdImageFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const source = String(reader.result || '');
      if (!source) {
        setMessage('No se pudo leer la imagen del anuncio popup.');
        return;
      }

      updatePopupAdForm('image', source);
      setMessage('Imagen popup cargada. Guarda para publicarla.');
    };
    reader.onerror = () => {
      setMessage('No se pudo leer la imagen del anuncio popup.');
    };
    reader.readAsDataURL(file);
  };

  const updateImageCrop = (field, value) => {
    setImageCrop((current) => ({
      ...current,
      [field]: field === 'zoom'
        ? clampCropValue(value, IMAGE_CROP_MIN_ZOOM, IMAGE_CROP_MAX_ZOOM)
        : clampCropValue(value, -1, 1),
    }));
  };

  const closeImageCrop = () => {
    if (applyingImageCrop) {
      return;
    }

    setImageCrop(buildEmptyImageCrop());
  };

  const applyImageCrop = async () => {
    if (!imageCrop.source) {
      return;
    }

    setApplyingImageCrop(true);
    setMessage('');

    try {
      const croppedImage = await cropCatalogImage(imageCrop);
      const optimizedImage = await compressImportedCatalogImage(croppedImage);
      updateForm('image', optimizedImage || croppedImage);
      setImageCrop(buildEmptyImageCrop());
      setMessage('Foto recortada y lista para guardar.');
    } catch (error) {
      console.error('No se pudo recortar la foto del producto:', error);
      setMessage('No se pudo aplicar el recorte de la foto.');
    } finally {
      setApplyingImageCrop(false);
    }
  };

  const saveProduct = async (event) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');

    try {
      const existingProduct = products.find((product) => product.code === form.code) || null;
      await saveCatalogProduct({
        ...form,
        price: Number(form.price || 0),
        inventory: form.inventory === '' ? null : Number(form.inventory || 0),
        minQuantity: Number(form.minQuantity || getDefaultProductMinQuantity(form.unit)),
        quantityStep: Number(form.quantityStep || getDefaultProductQuantityStep(form.unit)),
      }, existingProduct);
      setMessage('Producto guardado con sus restricciones.');
      setImageCrop(buildEmptyImageCrop());
      setForm(buildEmptyProduct());
      setProductEditorOpen(false);
    } catch (error) {
      console.error('Error guardando producto:', error);
      setMessage(error?.message || 'No se pudo guardar el producto.');
    } finally {
      setSaving(false);
    }
  };

  const saveCategory = async (event) => {
    event.preventDefault();
    setSavingCategory(true);
    setMessage('');

    try {
      await saveStoreCategory({
        id: categoryForm.id,
        label: categoryForm.label,
        subcategories: categoryForm.subcategoriesText,
        active: categoryForm.active,
        sortOrder: categoryForm.sortOrder === '' ? categories.length * 10 : Number(categoryForm.sortOrder || 0),
      });
      setCategoryForm(emptyCategory);
      setMessage('Categoria guardada.');
    } catch (error) {
      console.error('Error guardando categoria:', error);
      setMessage('No se pudo guardar la categoria.');
    } finally {
      setSavingCategory(false);
    }
  };

  const unlockCoupons = async (event) => {
    event.preventDefault();
    try {
      await verifyStaffPin('coupons', couponPin);
      setCouponsUnlocked(true);
      setCouponPin('');
      setMessage('');
    } catch (error) {
      setMessage(
        isWrongPinError(error)
          ? 'PIN incorrecto para entrar a cupones.'
          : error?.message || 'No se pudo validar el PIN de cupones.'
      );
    }
  };

  const saveCoupon = async (event) => {
    event.preventDefault();
    setSavingCoupon(true);
    setMessage('');

    try {
      await saveStoreCoupon({
        ...couponForm,
        value: Number(couponForm.value || 0),
        minimum: Number(couponForm.minimum || 0),
        maxUsesPerUser: Math.max(0, Math.trunc(Number(couponForm.maxUsesPerUser || 0))),
      });
      setCouponForm(emptyCoupon);
      setMessage('Cupon guardado.');
    } catch (error) {
      console.error('Error guardando cupon:', error);
      setMessage('No se pudo guardar el cupon. Revisa codigo y valor.');
    } finally {
      setSavingCoupon(false);
    }
  };

  const saveWelcomeCouponCampaignConfig = async (campaignDraft) => {
    setSavingWelcomeCouponCampaign(true);
    setMessage('');

    try {
      const savedCampaign = await saveStoreWelcomeCouponCampaign({
        ...welcomeCouponCampaign,
        ...campaignDraft,
        assignments: welcomeCouponCampaign.assignments || {},
        assignedCount: Number(welcomeCouponCampaign.assignedCount || 0),
      });
      setWelcomeCouponCampaign(savedCampaign);
      setMessage('Campana de bienvenida actualizada.');
    } catch (error) {
      console.error('No se pudo guardar la campana de bienvenida:', error);
      setMessage('No se pudo guardar la campana de bienvenida.');
    } finally {
      setSavingWelcomeCouponCampaign(false);
    }
  };

  const savePromotion = async (event) => {
    event.preventDefault();
    const startsAt = normalizeDateTimeInputValue(promotionForm.startsAt);
    const endsAt = normalizeDateTimeInputValue(promotionForm.endsAt);

    if (promotionForm.startsAt && !startsAt) {
      setMessage('La fecha inicial de la historia no es valida.');
      return;
    }

    if (promotionForm.endsAt && !endsAt) {
      setMessage('La fecha final de la historia no es valida.');
      return;
    }

    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setMessage('La vigencia final debe ser posterior a la inicial.');
      return;
    }

    setSavingPromotion(true);
    setMessage('');

    try {
      const existingPromotion = promotions.find((promotion) => promotion.id === promotionForm.id) || null;
      await saveStorePromotion(
        {
          id: promotionForm.id,
          title: promotionForm.title,
          image: promotionForm.image,
          active: promotionForm.active,
          sortOrder: promotionForm.sortOrder === '' ? promotions.length * 10 : Number(promotionForm.sortOrder || 0),
          startsAt,
          endsAt,
        },
        existingPromotion
      );
      setPromotionForm(emptyPromotion);
      setMessage('Historia guardada.');
    } catch (error) {
      console.error('Error guardando historia:', error);
      setMessage(error?.message || 'No se pudo guardar la historia.');
    } finally {
      setSavingPromotion(false);
    }
  };

  const saveProductPromotion = async (event) => {
    event.preventDefault();
    const startsAt = normalizeDateTimeInputValue(productPromotionForm.startsAt);
    const endsAt = normalizeDateTimeInputValue(productPromotionForm.endsAt);
    const promotionTitle = String(productPromotionForm.title || '').trim();
    const selectedProductCodes = Array.isArray(productPromotionForm.productCodes)
      ? productPromotionForm.productCodes
      : [];
    const productDiscounts = normalizeStoreProductDiscountAssignments(
      productPromotionForm.productDiscounts,
      selectedProductCodes,
      productPromotionForm.discountPct
    );

    if (productPromotionForm.startsAt && !startsAt) {
      setMessage('La fecha inicial de la promocion especial no es valida.');
      return;
    }

    if (productPromotionForm.endsAt && !endsAt) {
      setMessage('La fecha final de la promocion especial no es valida.');
      return;
    }

    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setMessage('La vigencia final debe ser posterior a la inicial.');
      return;
    }

    if (selectedProductCodes.length === 0 && productPromotionForm.type !== 'collection') {
      setMessage('Selecciona al menos un articulo para la promocion.');
      return;
    }

    const invalidProductDiscount = productDiscounts.find(
      (assignment) => Number(assignment.discountPct || 0) <= 0
    );
    if (invalidProductDiscount && productPromotionForm.type !== 'collection') {
      setMessage(`Define el porcentaje de descuento para ${invalidProductDiscount.code}.`);
      return;
    }

    setSavingProductPromotion(true);
    setMessage('');

    try {
      const existingPromotion =
        productPromotions.find((promotion) => promotion.id === productPromotionForm.id) || null;
      await saveStoreProductPromotion(
        {
          id: productPromotionForm.id,
          title: promotionTitle,
          type: productPromotionForm.type || 'discount',
          theme: productPromotionForm.theme || '',
          ...(productPromotionForm.branchIds ? { branchIds: productPromotionForm.branchIds } : {}),
          discountPct: Number(productPromotionForm.discountPct || 0),
          productCodes: selectedProductCodes,
          productDiscounts,
          active: productPromotionForm.active,
          sortOrder:
            productPromotionForm.sortOrder === ''
              ? productPromotions.length * 10
              : Number(productPromotionForm.sortOrder || 0),
          startsAt,
          endsAt,
        },
        existingPromotion
      );
      setProductPromotionForm(emptyProductPromotion);
      setMessage('Promocion especial guardada.');
    } catch (error) {
      console.error('Error guardando promocion especial:', error);
      setMessage(error?.message || 'No se pudo guardar la promocion especial.');
    } finally {
      setSavingProductPromotion(false);
    }
  };

  const savePopupAd = async (event) => {
    event.preventDefault();
    const startsAt = normalizeDateTimeInputValue(popupAdForm.startsAt);
    const endsAt = normalizeDateTimeInputValue(popupAdForm.endsAt);
    const ctaLabel = String(popupAdForm.ctaLabel || '').trim();
    const targetProductCode = String(popupAdForm.targetProductCode || '').trim();
    const targetCategory = String(popupAdForm.targetCategory || '').trim();
    const targetSubcategory = String(popupAdForm.targetSubcategory || '').trim();

    if (popupAdForm.startsAt && !startsAt) {
      setMessage('La fecha inicial del popup no es valida.');
      return;
    }

    if (popupAdForm.endsAt && !endsAt) {
      setMessage('La fecha final del popup no es valida.');
      return;
    }

    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setMessage('La vigencia final del popup debe ser posterior a la inicial.');
      return;
    }

    if (ctaLabel && !targetCategory && !targetProductCode) {
      setMessage('Selecciona el producto o la categoria que debe abrir el boton del popup.');
      return;
    }

    setSavingPopupAd(true);
    setMessage('');

    try {
      const existingPopupAd = popupAds.find((popupAd) => popupAd.id === popupAdForm.id) || null;
      await saveStorePopupAd(
        {
          id: popupAdForm.id,
          title: popupAdForm.title,
          image: popupAdForm.image,
          ctaLabel,
          targetProductCode: ctaLabel ? targetProductCode : '',
          targetCategory: ctaLabel ? targetCategory : '',
          targetSubcategory: ctaLabel ? targetSubcategory : '',
          active: popupAdForm.active,
          sortOrder: popupAdForm.sortOrder === '' ? popupAds.length * 10 : Number(popupAdForm.sortOrder || 0),
          maxViewsPerUser: Math.max(1, Math.trunc(Number(popupAdForm.maxViewsPerUser || 2))),
          oncePerDay: popupAdForm.oncePerDay === true,
          dailyLimitStartedAt: popupAdForm.oncePerDay
            ? popupAdForm.dailyLimitStartedAt || new Date().toISOString() : '',
          startsAt,
          endsAt,
        },
        existingPopupAd
      );
      setPopupAdForm(emptyPopupAd);
      setMessage('Anuncio popup guardado.');
    } catch (error) {
      console.error('Error guardando anuncio popup:', error);
      setMessage(error?.message || 'No se pudo guardar el anuncio popup.');
    } finally {
      setSavingPopupAd(false);
    }
  };

  const saveDeliveryDriver = async (event) => {
    event.preventDefault();
    setSavingDriver(true);
    setMessage('');

    try {
      const existingDriver = drivers.find((driver) => driver.code === driverForm.code);
      const driverPayload = {
        ...(existingDriver || {}),
        ...driverForm,
        sortOrder: driverForm.sortOrder === '' ? drivers.length * 10 : Number(driverForm.sortOrder || 0),
      };
      const loginUsername = getDriverLoginUsername(driverPayload);
      const loginPassword = driverPayload.authUid ? '' : generateDriverPassword();
      const duplicatedUsername = drivers.find(
        (driver) =>
          driver.code !== driverPayload.code && getDriverLoginUsername(driver) === loginUsername
      );
      if (duplicatedUsername) {
        throw new Error(
          `El usuario ${loginUsername} ya pertenece a ${duplicatedUsername.name || duplicatedUsername.code}.`
        );
      }
      const authAccount = driverPayload.authUid
        ? await updateDriverRoleRecord({
            uid: driverPayload.authUid,
            username: loginUsername,
            driverCode: driverPayload.code,
            displayName: driverPayload.name,
            branchId: driverPayload.branchId,
          })
        : await provisionDriverAuthAccount({
            username: loginUsername,
            password: loginPassword,
            driverCode: driverPayload.code,
            displayName: driverPayload.name,
            branchId: driverPayload.branchId,
          });
      await saveDriver({
        ...driverPayload,
        loginUsername,
        branchId: driverPayload.branchId,
        storeBranchId: driverPayload.branchId,
        authUid: authAccount.uid,
      });
      setDriverForm(emptyDriver);
      setMessage(
        loginPassword
          ? `Entregador guardado. Usuario: ${loginUsername} · Clave inicial: ${loginPassword}. Anotala ahora: no se vuelve a mostrar.`
          : `Entregador guardado. Acceso verificado: ${loginUsername}.`
      );
    } catch (error) {
      console.error('Error guardando entregador:', error);
      setMessage(error?.message || 'No se pudo guardar el entregador.');
    } finally {
      setSavingDriver(false);
    }
  };

  const saveKitchenAccess = async (event) => {
    event.preventDefault();
    const password = String(kitchenForm.password || '').trim();
    const confirmPassword = String(kitchenForm.confirmPassword || '').trim();

    if (!String(kitchenForm.username || '').trim()) {
      setMessage('El usuario de cocina es obligatorio.');
      return;
    }

    if (!kitchenUser.hasPassword && password.length < 4) {
      setMessage('Define una contrasena inicial para Cocina de al menos 4 caracteres.');
      return;
    }

    if (password || confirmPassword) {
      if (password.length < 4) {
        setMessage('La contrasena debe tener al menos 4 caracteres.');
        return;
      }

      if (password !== confirmPassword) {
        setMessage('Las contrasenas no coinciden.');
        return;
      }
    }

    setSavingKitchen(true);
    setMessage('');

    try {
      const savedUser = await saveKitchenUser(kitchenForm);
      setKitchenForm({
        username: savedUser.username,
        displayName: savedUser.displayName,
        password: '',
        confirmPassword: '',
        active: savedUser.active !== false,
      });
      setMessage('Usuario unico de Cocina guardado.');
    } catch (error) {
      console.error('Error guardando usuario de cocina:', error);
      setMessage(error?.message || 'No se pudo guardar el usuario de Cocina.');
    } finally {
      setSavingKitchen(false);
    }
  };

  const toggleProduct = async (product) => {
    try {
      await updateCatalogProduct(product.code, { active: product.active === false });
    } catch (error) {
      console.error('Error actualizando producto:', error);
      setMessage('No se pudo actualizar el producto.');
    }
  };

  const toggleCategory = async (category) => {
    try {
      await updateStoreCategory(category.id, { active: category.active === false });
    } catch (error) {
      console.error('Error actualizando categoria:', error);
      setMessage('No se pudo actualizar la categoria.');
    }
  };

  const toggleCoupon = async (coupon) => {
    try {
      await updateStoreCoupon(coupon.code, { active: coupon.active === false });
    } catch (error) {
      console.error('Error actualizando cupon:', error);
      setMessage('No se pudo actualizar el cupon.');
    }
  };

  const togglePromotion = async (promotion) => {
    try {
      await updateStorePromotion(promotion.id, { active: promotion.active === false });
    } catch (error) {
      console.error('Error actualizando historia:', error);
      setMessage('No se pudo actualizar la historia.');
    }
  };

  const toggleProductPromotion = async (promotion) => {
    try {
      await updateStoreProductPromotion(promotion.id, { active: promotion.active === false });
      setMessage('Promocion especial actualizada.');
    } catch (error) {
      console.error('No se pudo actualizar la promocion especial:', error);
      setMessage('No se pudo actualizar la promocion especial.');
    }
  };

  const togglePopupAd = async (popupAd) => {
    try {
      await updateStorePopupAd(popupAd.id, { active: popupAd.active === false });
      setMessage('Anuncio popup actualizado.');
    } catch (error) {
      console.error('No se pudo actualizar el anuncio popup:', error);
      setMessage('No se pudo actualizar el anuncio popup.');
    }
  };

  const removePromotion = async (promotion) => {
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Se borrara la historia "${promotion.title || promotion.id}". Continuar?`);

    if (!confirmed) {
      return;
    }

    try {
      await deleteStorePromotion(promotion.id);
      setMessage('Historia eliminada.');
    } catch (error) {
      console.error('Error eliminando historia:', error);
      setMessage('No se pudo eliminar la historia.');
    }
  };

  const removeProductPromotion = async (promotion) => {
    const confirmed = window.confirm(
      `Se borrara la promocion especial "${promotion.title || promotion.id}". Continuar?`
    );
    if (!confirmed) {
      return;
    }

    try {
      await deleteStoreProductPromotion(promotion.id);
      setMessage('Promocion especial eliminada.');
    } catch (error) {
      console.error('No se pudo eliminar la promocion especial:', error);
      setMessage('No se pudo eliminar la promocion especial.');
    }
  };

  const removePopupAd = async (popupAd) => {
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Se borrara el anuncio popup "${popupAd.title || popupAd.id}". Continuar?`);
    if (!confirmed) {
      return;
    }

    try {
      await deleteStorePopupAd(popupAd.id);
      setMessage('Anuncio popup eliminado.');
    } catch (error) {
      console.error('No se pudo eliminar el anuncio popup:', error);
      setMessage('No se pudo eliminar el anuncio popup.');
    }
  };

  const clearExpiredPromotions = async () => {
    setCleaningPromotions(true);
    setMessage('');

    try {
      const removedCount = await cleanupExpiredStorePromotions();
      setMessage(
        removedCount > 0
          ? `Se eliminaron ${removedCount} historias vencidas.`
          : 'No habia historias vencidas para eliminar.'
      );
    } catch (error) {
      console.error('Error limpiando historias vencidas:', error);
      setMessage('No se pudieron limpiar las historias vencidas.');
    } finally {
      setCleaningPromotions(false);
    }
  };

  const clearExpiredProductPromotions = async () => {
    setCleaningProductPromotions(true);
    setMessage('');

    try {
      const removedCount = await cleanupExpiredStoreProductPromotions();
      setMessage(
        removedCount > 0
          ? `Se eliminaron ${removedCount} promociones especiales vencidas.`
          : 'No habia promociones especiales vencidas para eliminar.'
      );
    } catch (error) {
      console.error('Error limpiando promociones especiales vencidas:', error);
      setMessage('No se pudieron limpiar las promociones especiales vencidas.');
    } finally {
      setCleaningProductPromotions(false);
    }
  };

  const clearExpiredPopupAds = async () => {
    setCleaningPopupAds(true);
    setMessage('');

    try {
      const removedCount = await cleanupExpiredStorePopupAds();
      setMessage(
        removedCount > 0
          ? `Se eliminaron ${removedCount} anuncios popup vencidos.`
          : 'No habia anuncios popup vencidos para eliminar.'
      );
    } catch (error) {
      console.error('No se pudieron limpiar los anuncios popup vencidos:', error);
      setMessage('No se pudieron limpiar los anuncios popup vencidos.');
    } finally {
      setCleaningPopupAds(false);
    }
  };

  const toggleDriver = async (driver) => {
    try {
      await updateDriver(driver.code, { active: driver.active === false });
    } catch (error) {
      console.error('Error actualizando entregador:', error);
      setMessage('No se pudo actualizar el entregador.');
    }
  };

  const saveClientPassword = async (event, user) => {
    event.preventDefault();
    const formData = passwordForms[user.key] || {};
    const password = String(formData.password || '').trim();
    const confirmPassword = String(formData.confirmPassword || '').trim();

    if (password.length < 4) {
      setMessage('La contrasena debe tener al menos 4 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      setMessage('Las contrasenas no coinciden.');
      return;
    }

    setSavingPasswordKey(user.key);
    setMessage('');

    try {
      await updateStoreUserPassword(user, password);
      setPasswordForms((current) => ({
        ...current,
        [user.key]: { password: '', confirmPassword: '' },
      }));
      setMessage(`Contrasena actualizada para ${user.nombre || user.telefono}.`);
    } catch (error) {
      console.error('Error actualizando contrasena de cliente:', error);
      setMessage('No se pudo actualizar la contrasena del cliente.');
    } finally {
      setSavingPasswordKey('');
    }
  };

  const seedCatalog = async () => {
    setSaving(true);
    setMessage('');
    try {
      const seeded = await seedDefaultCatalogIfEmpty();
      setMessage(seeded ? 'Catalogo base creado.' : 'El catalogo ya existe.');
    } catch (error) {
      console.error('Error inicializando catalogo:', error);
      setMessage('No se pudo inicializar el catalogo.');
    } finally {
      setSaving(false);
    }
  };

  const seedCategories = async () => {
    setSavingCategory(true);
    setMessage('');
    try {
      const seeded = await seedDefaultStoreCategoriesIfEmpty();
      setMessage(seeded ? 'Categorias base creadas.' : 'Las categorias ya existen.');
    } catch (error) {
      console.error('Error inicializando categorias:', error);
      setMessage('No se pudieron inicializar las categorias.');
    } finally {
      setSavingCategory(false);
    }
  };

  const seedDrivers = async () => {
    setSavingDriver(true);
    setMessage('');
    try {
      const seeded = await seedDefaultDriversIfEmpty();
      setMessage(seeded ? 'Entregadores base creados.' : 'Los entregadores ya existen.');
    } catch (error) {
      console.error('Error inicializando entregadores:', error);
      setMessage('No se pudieron inicializar los entregadores.');
    } finally {
      setSavingDriver(false);
    }
  };

  const testSicarConnection = async () => {
    setTestingSicar(true);
    setMessage('Probando conexion con SICAR...');

    try {
      const health = await getSicarBridgeHealth();
      setSicarHealth(health);
      setMessage(
        `Conexion SICAR OK. Puente activo en puerto ${health.bridgePort} para base ${health.database}.`
      );
    } catch (error) {
      console.error('Error probando conexion SICAR:', error);
      setMessage(buildSicarFailureMessage('No se pudo conectar con SICAR.', error));
    } finally {
      setTestingSicar(false);
    }
  };

  const loadSicarPreview = async () => {
    setLoadingSicarPreview(true);
    setMessage('Generando vista previa SICAR... esto puede tardar entre 10 y 20 segundos.');

    try {
      const health = await getSicarBridgeHealth();
      setSicarHealth(health);
      const payload = await fetchSicarCatalogSelection();
      setSicarPreview(payload);
      setMessage(
        `Vista previa SICAR lista. ${payload.products?.length || 0} SKUs en ${payload.summary?.length || 0} categorias.`
      );
    } catch (error) {
      console.error('Error cargando vista previa SICAR:', error);
      setMessage(buildSicarFailureMessage('No se pudo cargar la vista previa SICAR.', error));
    } finally {
      setLoadingSicarPreview(false);
    }
  };

  const applySicarCatalog = async (previewPayload = null) => {
    setSyncingSicar(true);
    setMessage('Aplicando catalogo SICAR... importando SKUs, categorias y fotos. Esto puede tardar unos momentos.');

    try {
      const health = await getSicarBridgeHealth();
      setSicarHealth(health);
      const payload = previewPayload || (await fetchSicarCatalogSelection());
      const currentCatalogMap = await getCurrentCatalogMap();
      const catalogProducts = Array.isArray(payload.products) ? payload.products : [];
      const totalProducts = catalogProducts.length;
      const imageCandidates = catalogProducts.filter((importedProduct) => {
        const productKey = getCatalogProductKey(importedProduct.code);
        const existingProduct = currentCatalogMap[productKey] || {};
        const hasExistingRecord = Boolean(existingProduct?.code);
        return !hasExistingRecord && importedProduct?.sicar?.hasImage;
      }).length;
      let importedImages = 0;
      const importedProducts = [];
      const productBatches = chunkArray(catalogProducts, 10);

      for (let batchIndex = 0; batchIndex < productBatches.length; batchIndex += 1) {
        const batch = productBatches[batchIndex];
        const batchResults = await Promise.all(
          batch.map(async (importedProduct) => {
            const productKey = getCatalogProductKey(importedProduct.code);
            const existingProduct = currentCatalogMap[productKey] || {};
            const hasExistingRecord = Boolean(existingProduct?.code);
            let nextImage = String(existingProduct?.image || '').trim();
            let importedImageCount = 0;

            if (!hasExistingRecord && importedProduct?.sicar?.hasImage) {
              try {
                const remoteImage = await fetchSicarProductImage(importedProduct.code);
                nextImage = await compressImportedCatalogImage(remoteImage.dataUrl);
                importedImageCount = 1;
              } catch (error) {
                console.error(`No se pudo importar la imagen de ${importedProduct.code}:`, error);
              }
            }

            return {
              product: {
                ...importedProduct,
                image: nextImage,
              },
              importedImageCount,
            };
          })
        );

        batchResults.forEach(({ product, importedImageCount }) => {
          importedProducts.push(product);
          importedImages += importedImageCount;
        });

        setMessage(
          `Preparando catalogo SICAR... ${importedProducts.length}/${totalProducts} SKUs listos y ${importedImages}/${imageCandidates} fotos importadas.`
        );
        await waitForUiPaint();
      }

      setMessage(`Guardando catalogo SICAR en tienda... 0/${importedProducts.length} SKUs aplicados.`);
      const { appliedCount, appliedProducts } = await applySicarCatalogProductsWithOptions(importedProducts, {
        currentMap: currentCatalogMap,
        batchSize: SICAR_CATALOG_SYNC_BATCH_SIZE,
        onProgress: ({ processed, total }) => {
          setMessage(`Guardando catalogo SICAR en tienda... ${processed}/${total} SKUs aplicados.`);
        },
      });
      setMessage('Sincronizando categorias SICAR con la tienda...');
      const categoryCount = await syncStoreCategoriesFromCatalogProducts(appliedProducts);
      setSicarPreview(null);
      setMessage(
        `Catalogo SICAR aplicado. ${appliedCount} SKUs actualizados, ${categoryCount} categorias sincronizadas y ${importedImages} fotos importadas.`
      );
    } catch (error) {
      console.error('Error aplicando catalogo SICAR:', error);
      setMessage(buildSicarFailureMessage('No se pudo aplicar el catalogo SICAR.', error));
    } finally {
      setSyncingSicar(false);
    }
  };

  const updateSicarPrices = async () => {
    setSyncingSicarPrices(true);
    setMessage('Actualizando precios SICAR por clave... buscando coincidencias en tu catalogo actual.');

    try {
      const health = await getSicarBridgeHealth();
      setSicarHealth(health);

      const currentCatalogMap = await getCurrentCatalogMap();
      const catalogCodes = Array.from(
        new Set(
          Object.values(currentCatalogMap || {})
            .map((product) => String(product?.code || '').trim())
            .filter(Boolean)
        )
      );

      if (catalogCodes.length === 0) {
        setMessage('No hay SKUs con codigo en el catalogo actual para actualizar precios desde SICAR.');
        return;
      }

      const pricePayload = await fetchSicarPricesByCodes(catalogCodes);
      const matchedProducts = Array.isArray(pricePayload?.products) ? pricePayload.products : [];

      if (matchedProducts.length === 0) {
        setMessage('SICAR no devolvio coincidencias por clave para actualizar precios.');
        return;
      }

      setMessage(`Guardando precios SICAR... 0/${matchedProducts.length} SKUs actualizados por clave.`);
      const { appliedCount } = await applySicarPriceUpdatesWithOptions(matchedProducts, {
        currentMap: currentCatalogMap,
        batchSize: SICAR_CATALOG_SYNC_BATCH_SIZE,
        onProgress: ({ processed, total }) => {
          setMessage(`Guardando precios SICAR... ${processed}/${total} SKUs actualizados por clave.`);
        },
      });

      const missingCount = Math.max(0, catalogCodes.length - matchedProducts.length);
      setMessage(
        `Precios SICAR actualizados. ${appliedCount} SKUs actualizados por clave y ${missingCount} no tuvieron coincidencia en SICAR.`
      );
    } catch (error) {
      console.error('Error actualizando precios SICAR:', error);
      setMessage(buildSicarFailureMessage('No se pudieron actualizar los precios SICAR.', error));
    } finally {
      setSyncingSicarPrices(false);
    }
  };

  const syncRecentSicarSoldProducts = async () => {
    setSyncingSicarRecentSold(true);
    setMessage(
      'Buscando productos vendidos en SICAR en los ultimos 30 dias que aun no estan en tu catalogo...'
    );

    try {
      const health = await getSicarBridgeHealth();
      setSicarHealth(health);

      const currentCatalogMap = await getCurrentCatalogMap();
      const payload = await fetchSicarRecentSoldProducts(30);
      const recentProducts = Array.isArray(payload?.products) ? payload.products : [];
      const missingProducts = recentProducts.filter((product) => {
        const productKey = getCatalogProductKey(product?.code);
        return productKey && !currentCatalogMap[productKey]?.code;
      });

      if (missingProducts.length === 0) {
        setMessage('No se encontraron productos vendidos en los ultimos 30 dias fuera de tu catalogo actual.');
        return;
      }

      const imageCandidates = missingProducts.filter((product) => product?.sicar?.hasImage).length;
      let importedImages = 0;
      const importedProducts = [];
      const productBatches = chunkArray(missingProducts, 10);

      for (let batchIndex = 0; batchIndex < productBatches.length; batchIndex += 1) {
        const batch = productBatches[batchIndex];
        const batchResults = await Promise.all(
          batch.map(async (importedProduct) => {
            let nextImage = '';
            let importedImageCount = 0;

            if (importedProduct?.sicar?.hasImage) {
              try {
                const remoteImage = await fetchSicarProductImage(importedProduct.code);
                nextImage = await compressImportedCatalogImage(remoteImage.dataUrl);
                importedImageCount = 1;
              } catch (error) {
                console.error(`No se pudo importar la imagen reciente de ${importedProduct.code}:`, error);
              }
            }

            return {
              product: {
                ...importedProduct,
                image: nextImage,
              },
              importedImageCount,
            };
          })
        );

        batchResults.forEach(({ product, importedImageCount }) => {
          importedProducts.push(product);
          importedImages += importedImageCount;
        });

        setMessage(
          `Preparando productos vendidos 30 dias... ${importedProducts.length}/${missingProducts.length} SKUs listos y ${importedImages}/${imageCandidates} fotos importadas.`
        );
        await waitForUiPaint();
      }

      setMessage(`Guardando productos nuevos de SICAR... 0/${importedProducts.length} SKUs agregados.`);
      const { appliedCount, appliedProducts } = await applySicarCatalogProductsWithOptions(importedProducts, {
        currentMap: currentCatalogMap,
        batchSize: SICAR_CATALOG_SYNC_BATCH_SIZE,
        onProgress: ({ processed, total }) => {
          setMessage(`Guardando productos nuevos de SICAR... ${processed}/${total} SKUs agregados.`);
        },
      });

      const categoryCount = await syncStoreCategoriesFromCatalogProducts(appliedProducts);
      const addedLines = appliedProducts
        .map((product) => `- ${product.code} ${product.name}`)
        .join('\n');

      setMessage(
        `Productos agregados desde SICAR: ${appliedCount}. Categorias sincronizadas: ${categoryCount}. Fotos importadas: ${importedImages}.\n\n${addedLines}`
      );
    } catch (error) {
      console.error('Error agregando productos recientes de SICAR:', error);
      setMessage(
        buildSicarFailureMessage(
          'No se pudieron agregar los productos vendidos en los ultimos 30 dias desde SICAR.',
          error
        )
      );
    } finally {
      setSyncingSicarRecentSold(false);
    }
  };

  const migrateLegacyCatalogImages = async () => {
    setMigratingCatalogImages(true);
    setMessage('Migrando fotos legacy a Firebase Storage... esto puede tardar varios minutos.');

    try {
      const currentCatalogMap = await getCurrentCatalogMap();
      const result = await migrateCatalogImagesToStorage({
        currentMap: currentCatalogMap,
        batchSize: Math.max(5, SICAR_CATALOG_SYNC_BATCH_SIZE),
        onProgress: ({ processed, total }) => {
          setMessage(`Migrando fotos a Storage... ${processed}/${total} SKUs actualizados.`);
        },
      });

      setMessage(
        `Migracion de fotos terminada. ${result.migratedCount} imagenes subidas a Storage, ${result.cleanedMetadataCount} registros legacy limpiados y ${result.updatedCount} SKUs actualizados.`
      );
    } catch (error) {
      console.error('Error migrando fotos a Storage:', error);
      setMessage(
        `No se pudieron migrar las fotos a Storage. Revisa permisos de Firebase Storage y vuelve a intentar. ${error?.message || ''}`.trim()
      );
    } finally {
      setMigratingCatalogImages(false);
    }
  };

  const runExpiredOrdersCleanup = async () => {
    setCleaningExpiredOrders(true);
    setMessage('Limpiando pedidos virtuales vencidos...');

    try {
      const removedCount = await cleanupExpiredStoreOrders();
      setMessage(
        removedCount > 0
          ? `Limpieza completa. ${removedCount} pedidos virtuales vencidos fueron eliminados.`
          : 'Limpieza completa. No habia pedidos virtuales vencidos para eliminar.'
      );
    } catch (error) {
      console.error('Error limpiando pedidos vencidos:', error);
      setMessage('No se pudieron limpiar los pedidos virtuales vencidos.');
    } finally {
      setCleaningExpiredOrders(false);
    }
  };

  const saveDeliveryConfig = async (nextSettings) => {
    setSavingDeliverySettings(true);
    setMessage('Guardando cobertura, tarifas y horario de entrega...');

    try {
      const savedSettings = await saveStoreDeliverySettings(nextSettings);
      setDeliverySettings(savedSettings);
      setMessage('Configuracion de entrega guardada. La tienda ya usara este radio, estas tarifas y el nuevo horario.');
    } catch (error) {
      console.error('Error guardando configuracion de entrega:', error);
      setMessage('No se pudo guardar la configuracion de entrega.');
    } finally {
      setSavingDeliverySettings(false);
    }
  };

  const activeStoreGroup = getStoreAdminGroup(section, scopedStoreGroups);

  const sectionMeta = isStoreMode
    ? {
        categorias: {
          path: 'Tienda Virtual / Catalogo maestro',
          title: 'Categorias',
        },
        catalogo: {
          path: 'Tienda Virtual / Catalogo maestro',
          title: 'Articulos',
        },
        venta_por_cajas: {
          path: 'Tienda Virtual / Catalogo maestro',
          title: 'Venta por cajas',
        },
        cupones: {
          path: 'Tienda Virtual / Beneficios',
          title: 'Cupones',
        },
        clientes: {
          path: 'Tienda Virtual / Clientes',
          title: 'Usuarios',
        },
        descuentos: {
          path: 'Tienda Virtual / Beneficios',
          title: 'Descuentos por cliente',
        },
        recompensas: {
          path: 'Tienda Virtual / Beneficios',
          title: 'Programa de recompensas',
        },
        sucursales: {
          path: 'Tienda Virtual / Sucursales',
          title: 'Configuracion de sucursales',
        },
        pedidos: {
          path: 'Tienda Virtual / Clientes',
          title: 'Pedidos',
        },
        promociones: {
          path: 'Admintv / Tienda Virtual / Historias',
          title: 'Historias',
        },
        promos_tienda: {
          path: 'Tienda Virtual / Beneficios',
          title: 'Promos de tienda',
        },
        popup_ads: {
          path: 'Tienda Virtual / Beneficios',
          title: 'Anuncios popup',
        },
        regalias: {
          path: 'Tienda Virtual / Marketing / Regalias',
          title: 'Regalo Primera Compra',
        },
      }[section] || {
        path: 'Admintv / Tienda Virtual',
        title: 'Tienda Virtual',
      }
    : {
        usuarios: {
          path: 'Admintv / Configuración',
          title: 'Configuración',
        },
      }[section] || {
        path: 'Admintv / Configuracion',
        title: 'Configuracion',
      };
  const visibleSectionMeta = isStoreMode && navigationScope !== 'all'
    ? {
        ...sectionMeta,
        path: `${STORE_ADMIN_SCOPES[navigationScope]?.label || 'Administracion'} / ${sectionMeta.title}`,
      }
    : sectionMeta;

  return (
    <div
      className={isStoreMode ? 'cfg-page cfg-page--store' : 'cfg-page'}
      style={{
        minHeight: 'calc(100vh - 64px)',
        background: isStoreMode ? undefined : '#f8fafc',
        padding: isStoreMode ? undefined : '24px',
        color: '#0f172a',
        fontFamily: "'Trebuchet MS', 'Segoe UI', sans-serif",
      }}
    >
      <style>{`
        .cfg-shell * { box-sizing: border-box; }
        .cfg-button {
          border: 0;
          border-radius: 8px;
          padding: 12px 14px;
          background: #dc2626;
          color: #fff;
          font-weight: 900;
          cursor: pointer;
        }
        .cfg-button.secondary {
          background: #fff;
          color: #0f172a;
          border: 1px solid #e2e8f0;
        }
        .cfg-tabs {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
          margin-top: 18px;
        }
        .cfg-tab {
          border: 1px solid #e2e8f0;
          border-radius: 999px;
          padding: 11px 16px;
          background: #fff;
          color: #475569;
          cursor: pointer;
          font: inherit;
          font-weight: 900;
        }
        .cfg-tab.active {
          background: #0f172a;
          border-color: #0f172a;
          color: #fff;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        }
        .cfg-input,
        .cfg-textarea,
        .cfg-select {
          width: 100%;
          min-height: 42px;
          border: 1px solid #dbe3ef;
          border-radius: 8px;
          padding: 10px 12px;
          font: inherit;
          outline: 0;
          background: #fff;
        }
        .cfg-textarea {
          min-height: 84px;
          resize: vertical;
        }
        .cfg-table {
          width: 100%;
          border-collapse: collapse;
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          overflow: hidden;
        }
        .cfg-table th,
        .cfg-table td {
          padding: 12px;
          border-bottom: 1px solid #edf2f7;
          text-align: left;
          vertical-align: middle;
          font-size: 14px;
        }
        .cfg-table th {
          color: #64748b;
          font-size: 12px;
          text-transform: uppercase;
        }
        .cfg-photo {
          width: 58px;
          height: 58px;
          border-radius: 8px;
          object-fit: contain;
          background: #f1f5f9;
          border: 1px solid #e2e8f0;
        }
        .cfg-badge {
          display: inline-flex;
          border-radius: 999px;
          padding: 6px 10px;
          font-size: 12px;
          font-weight: 900;
          background: #ecfdf5;
          color: #047857;
        }
        .cfg-badge.off {
          background: #fee2e2;
          color: #b91c1c;
        }
        .cfg-driver-modal-overlay {
          position: fixed;
          inset: 0;
          z-index: 2000;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
          background: rgba(15, 23, 42, 0.68);
          backdrop-filter: blur(5px);
        }
        .cfg-driver-modal {
          width: min(680px, 100%);
          max-height: calc(100vh - 36px);
          overflow: auto;
          border-radius: 24px;
          padding: 24px;
          background: #ffffff;
          box-shadow: 0 28px 80px rgba(15, 23, 42, 0.32);
        }
        .cfg-product-modal {
          width: min(980px, 100%);
        }
        .cfg-driver-picker-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
          gap: 12px;
          margin-top: 18px;
        }
        .cfg-driver-picker-card {
          min-height: 126px;
          border: 2px solid #e2e8f0;
          border-radius: 18px;
          padding: 14px 10px;
          background: #f8fafc;
          color: #475569;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          font: inherit;
          text-align: center;
          transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
        }
        .cfg-driver-picker-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12);
        }
        .cfg-driver-picker-card.selected {
          border-color: #6366f1;
          background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
          color: #ffffff;
          box-shadow: 0 16px 34px rgba(99, 102, 241, 0.28);
        }
        .cfg-driver-picker-icon {
          width: 44px;
          height: 44px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.72);
          color: #4f46e5;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 12px;
          font-weight: 950;
          text-transform: uppercase;
        }
        .cfg-driver-picker-card strong {
          font-size: 14px;
          line-height: 1.2;
        }
        .cfg-driver-picker-card small,
        .cfg-driver-picker-card em {
          font-size: 12px;
          font-style: normal;
          font-weight: 850;
          opacity: 0.82;
        }
        .cfg-section-card {
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          padding: 16px;
          margin-top: 18px;
        }
        @media (max-width: 980px) {
          .cfg-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      <div className={`cfg-shell ${isStoreMode ? `store-admin-v2 store-admin-v2--${navigationScope}` : ''}`}>
        <div className={isStoreMode ? 'store-admin-header' : ''} style={isStoreMode ? undefined : { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div className={isStoreMode ? 'store-admin-heading' : ''}>
            {isStoreMode && (
              <div className="store-admin-brand-mark" aria-hidden="true">
                <span />
              </div>
            )}
            <div className={isStoreMode ? 'store-admin-heading-copy' : ''}>
            <div className={isStoreMode ? 'store-admin-breadcrumb' : ''} style={isStoreMode ? undefined : { color: '#64748b', fontSize: 13, fontWeight: 900 }}>
              {visibleSectionMeta.path}
            </div>
            <h1 style={isStoreMode ? undefined : { margin: '6px 0 0', fontSize: 30 }}>
              {visibleSectionMeta.title}
            </h1>
            </div>
          </div>
          {isStoreMode && section === 'catalogo' && (
            <div className="store-admin-header-actions">
              <button
                type="button"
                className="cfg-button"
                onClick={syncRecentSicarSoldProducts}
                disabled={
                  testingSicar ||
                  loadingSicarPreview ||
                  syncingSicar ||
                  syncingSicarPrices ||
                  syncingSicarRecentSold ||
                  migratingCatalogImages ||
                  cleaningExpiredOrders
                }
              >
                {syncingSicarRecentSold ? 'Agregando vendidos 30 dias...' : 'Agregar vendidos 30 dias'}
              </button>
              <button
                type="button"
                className="cfg-button"
                onClick={updateSicarPrices}
                disabled={
                  testingSicar ||
                  loadingSicarPreview ||
                  syncingSicar ||
                  syncingSicarPrices ||
                  syncingSicarRecentSold ||
                  migratingCatalogImages ||
                  cleaningExpiredOrders
                }
              >
                {syncingSicarPrices ? 'Actualizando precios...' : 'Actualizar precios SICAR'}
              </button>
            </div>
          )}
        </div>

        {message && (
          <div
            className={isStoreMode ? 'store-admin-feedback' : ''}
            style={{
              marginTop: 16,
              padding: 12,
              borderRadius: 8,
              background: '#fff',
              border: '1px solid #e2e8f0',
              fontWeight: 800,
              whiteSpace: 'pre-wrap',
            }}
          >
            {message}
          </div>
        )}

        {isStoreMode && section === 'catalogo' && <SicarPriceSyncNotice style={{ marginTop: 16 }} />}

        {isStoreMode && section === 'catalogo' && sicarHealth && (
          <div
            style={{
              marginTop: 16,
              padding: 14,
              borderRadius: 12,
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <strong style={{ color: '#1d4ed8' }}>Estado SICAR</strong>
            </div>
            {sicarHealth && (
              <div style={{ color: '#1e3a8a', fontWeight: 700, lineHeight: 1.5 }}>
                Bridge local activo en puerto {sicarHealth.bridgePort}. Base detectada: {sicarHealth.database} en{' '}
                {sicarHealth.host}.
              </div>
            )}
          </div>
        )}

        {isStoreMode && !hideNavigation && navigationScope === 'all' && (
          <>
            <nav className="store-admin-primary-nav" aria-label="Modulos de Tienda Virtual">
              {scopedStoreGroups.map((group) => {
                const isActive = activeStoreGroup.id === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    className={`store-admin-primary-tab ${isActive ? 'active' : ''}`}
                    onClick={() => setSection(group.sections[0].id)}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <span className="store-admin-primary-icon">
                      <StoreAdminIcon name={group.icon} />
                    </span>
                    <span className="store-admin-primary-label">
                      <span className="store-admin-primary-label--desktop">{group.desktopLabel}</span>
                      <span className="store-admin-primary-label--mobile">{group.label}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </>
        )}

        {isStoreMode && !hideNavigation && activeStoreGroup?.sections.length > 1 && (
          <nav className="store-admin-secondary-nav" aria-label={`Opciones de ${activeStoreGroup.desktopLabel}`}>
            {activeStoreGroup.sections.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`store-admin-secondary-tab ${section === item.id ? 'active' : ''}`}
                onClick={() => setSection(item.id)}
                aria-current={section === item.id ? 'page' : undefined}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}

        {isStoreMode && section === 'resumen' ? (
          <StorefrontAdminOverview
            products={products}
            categories={categories}
            popupAds={popupAds}
            onNavigate={setSection}
          />
        ) : isStoreMode && section === 'categorias' ? (
          <section className="cfg-section-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 22 }}>Categorias y subcategorias</h2>
                <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700 }}>
                  Administra como se organizan los productos dentro de la tienda virtual.
                </p>
              </div>
              <button type="button" className="cfg-button secondary" onClick={seedCategories} disabled={savingCategory}>
                Inicializar categorias base
              </button>
            </div>

            <div
              className="cfg-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1.2fr) minmax(320px, 0.8fr)',
                gap: 14,
                marginTop: 14,
                alignItems: 'start',
              }}
            >
              <div style={{ display: 'grid', gap: 10 }}>
                {categories.map((category) => (
                  <div
                    key={category.id}
                    style={{
                      border: '1px solid #edf2f7',
                      borderRadius: 8,
                      padding: 12,
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) auto',
                      gap: 10,
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <strong>{category.label}</strong>
                      <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>
                        {(category.subcategories || []).join(' | ') || 'Sin subcategorias'}
                      </div>
                      <div style={{ marginTop: 8 }}>
                        <span className={`cfg-badge ${category.active === false ? 'off' : ''}`}>
                          {category.active === false ? 'Inactiva' : 'Activa'}
                        </span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button type="button" className="cfg-button secondary" onClick={() => editCategory(category)}>
                        Editar
                      </button>
                      <button type="button" className="cfg-button secondary" onClick={() => toggleCategory(category)}>
                        {category.active === false ? 'Activar' : 'Desactivar'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={saveCategory} style={{ display: 'grid', gap: 10 }}>
                <input
                  className="cfg-input"
                  value={categoryForm.label}
                  onChange={(event) => updateCategoryForm('label', event.target.value)}
                  placeholder="Nombre de categoria"
                />
                <textarea
                  className="cfg-textarea"
                  value={categoryForm.subcategoriesText}
                  onChange={(event) => updateCategoryForm('subcategoriesText', event.target.value)}
                  placeholder="Subcategorias, una por linea o separadas por coma"
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <input
                    className="cfg-input"
                    type="number"
                    value={categoryForm.sortOrder}
                    onChange={(event) => updateCategoryForm('sortOrder', event.target.value)}
                    placeholder="Orden"
                  />
                  <select
                    className="cfg-select"
                    value={categoryForm.active ? 'activo' : 'inactivo'}
                    onChange={(event) => updateCategoryForm('active', event.target.value === 'activo')}
                  >
                    <option value="activo">Activa</option>
                    <option value="inactivo">Inactiva</option>
                  </select>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="submit" className="cfg-button" disabled={savingCategory}>
                    {savingCategory ? 'Guardando...' : 'Guardar categoria'}
                  </button>
                  <button
                    type="button"
                    className="cfg-button secondary"
                    onClick={() => setCategoryForm(emptyCategory)}
                  >
                    Nueva
                  </button>
                </div>
              </form>
            </div>
          </section>
        ) : isStoreMode && section === 'venta_por_cajas' ? (
          <StoreBoxSalesAdminSection products={products} loading={!catalogHydrated} />
        ) : isStoreMode && section === 'catalogo' ? (
          <>
            <section className="cfg-section-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: 12,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                <input
                  className="cfg-input"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar producto"
                  style={{ maxWidth: 360 }}
                />
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong>{catalogHydrated ? `${filteredProducts.length} productos` : 'Cargando catalogo...'}</strong>
                  <button type="button" className="cfg-button secondary" onClick={openNewProductEditor}>
                    Nuevo producto
                  </button>
                </div>
              </div>

              <table className="cfg-table">
                <thead>
                  <tr>
                    <th>Foto</th>
                    <th>Producto</th>
                    <th>Categoria</th>
                    <th>Precio</th>
                    <th>Inventario</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {!catalogHydrated && filteredProducts.length === 0 && (
                    Array.from({ length: 3 }, (_, index) => (
                      <tr key={`catalog-skeleton-${index}`} className="store-admin-skeleton-row" aria-hidden="true">
                        <td><span className="store-admin-skeleton store-admin-skeleton--photo" /></td>
                        <td><span className="store-admin-skeleton store-admin-skeleton--title" /><span className="store-admin-skeleton store-admin-skeleton--short" /></td>
                        <td><span className="store-admin-skeleton store-admin-skeleton--medium" /></td>
                        <td><span className="store-admin-skeleton store-admin-skeleton--short" /></td>
                        <td><span className="store-admin-skeleton store-admin-skeleton--short" /></td>
                        <td><span className="store-admin-skeleton store-admin-skeleton--pill" /></td>
                        <td><span className="store-admin-skeleton store-admin-skeleton--button" /></td>
                      </tr>
                    ))
                  )}
                  {filteredProducts.map((product) => (
                    <tr key={product.code}>
                      <td>
                        <img
                          className="cfg-photo"
                          src={product.image || '/tienda/branding/logo.png'}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      </td>
                      <td>
                        <strong>{product.name}</strong>
                        <div style={{ color: '#64748b', marginTop: 4 }}>{product.code}</div>
                        {product.description && (
                          <div style={{ color: '#94a3b8', marginTop: 4, fontSize: 13 }}>{product.description}</div>
                        )}
                        {isSicarManagedProduct(product) && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                            <span className="cfg-badge">SICAR</span>
                            {product.sync?.overrides?.name && <span className="cfg-badge">Nombre manual</span>}
                            {product.sync?.overrides?.price && <span className="cfg-badge">Precio manual</span>}
                            {product.sync?.overrides?.image && <span className="cfg-badge">Foto manual</span>}
                          </div>
                        )}
                        {hasCustomProductQuantityRules(product) && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                            <span className="cfg-badge">
                              Min {formatRestrictionValue(getProductMinQuantity(product), product.unit)}
                            </span>
                            <span className="cfg-badge">
                              Paso {formatRestrictionValue(getProductQuantityStep(product), product.unit)}
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        <strong>{getCategoryLabel(product.category)}</strong>
                        <div style={{ color: '#64748b', marginTop: 4 }}>{product.subcategory || '-'}</div>
                        {product.promo && (
                          <div style={{ marginTop: 6 }}>
                            <span className="cfg-badge">Promocion</span>
                          </div>
                        )}
                      </td>
                      <td>C$ {Number(product.price || 0).toFixed(2)}</td>
                      <td>{product.inventory === null || product.inventory === undefined || product.inventory === '' ? '-' : Number(product.inventory)}</td>
                      <td>
                        <span className={`cfg-badge ${product.active === false ? 'off' : ''}`}>
                          {product.active === false ? 'Inactivo' : 'Activo'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button type="button" className="cfg-button secondary" onClick={() => editProduct(product)}>
                            Editar
                          </button>
                          <button type="button" className="cfg-button secondary" onClick={() => toggleProduct(product)}>
                            {product.active === false ? 'Activar' : 'Desactivar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {productEditorOpen && (
              <div
                className="cfg-driver-modal-overlay admin-viewport-dialog"
                onClick={(event) => {
                  if (event.target === event.currentTarget && !saving && !applyingImageCrop) {
                    resetProductEditor();
                  }
                }}
              >
                <form
                  onSubmit={saveProduct}
                  className="cfg-driver-modal cfg-product-modal admin-viewport-dialog__panel"
                  style={{ display: 'grid', gap: 16 }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ color: '#64748b', fontSize: 13, fontWeight: 900 }}>
                        Tienda Virtual / Catalogo
                      </div>
                      <h2 style={{ margin: '6px 0 0', fontSize: 28 }}>
                        {products.some((product) => product.code === form.code) ? 'Editar producto' : 'Nuevo producto'}
                      </h2>
                    </div>
                    <button type="button" className="cfg-button secondary" onClick={resetProductEditor} disabled={saving || applyingImageCrop}>
                      Cerrar
                    </button>
                  </div>

                  {isSicarManagedProduct(products.find((product) => product.code === form.code)) && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: '#fff7ed',
                        border: '1px solid #fed7aa',
                        color: '#9a3412',
                        fontWeight: 800,
                        lineHeight: 1.5,
                      }}
                    >
                      Este SKU esta sincronizado con SICAR. Si cambias nombre, precio o foto aqui, esos campos quedaran
                      protegidos y no se sobreescribiran en la proxima actualizacion.
                    </div>
                  )}

                  <div
                    className="cfg-grid"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1.2fr) minmax(320px, 0.8fr)',
                      gap: 16,
                      alignItems: 'start',
                    }}
                  >
                    <div style={{ display: 'grid', gap: 10 }}>
                      <input
                        className="cfg-input"
                        value={form.code}
                        onChange={(event) => updateForm('code', event.target.value)}
                        placeholder="Codigo SICAR"
                      />
                      <input
                        className="cfg-input"
                        value={form.name}
                        onChange={(event) => updateForm('name', event.target.value)}
                        placeholder="Nombre"
                      />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <input
                          className="cfg-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.price}
                          onChange={(event) => updateForm('price', event.target.value)}
                          placeholder="Precio"
                        />
                        <input
                          className="cfg-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.inventory}
                          onChange={(event) => updateForm('inventory', event.target.value)}
                          placeholder="Inventario (opcional)"
                        />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <select
                          className="cfg-select"
                          value={form.unit}
                          onChange={(event) => updateProductUnit(event.target.value)}
                        >
                          <option value="lb">lb</option>
                          <option value="unidad">unidad</option>
                        </select>
                        <select
                          className="cfg-select"
                          value={form.active ? 'activo' : 'inactivo'}
                          onChange={(event) => updateForm('active', event.target.value === 'activo')}
                        >
                          <option value="activo">Activo</option>
                          <option value="inactivo">Inactivo</option>
                        </select>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <input
                          className="cfg-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.minQuantity}
                          onChange={(event) => updateForm('minQuantity', event.target.value)}
                          placeholder={`Minimo en ${form.unit}`}
                        />
                        <input
                          className="cfg-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.quantityStep}
                          onChange={(event) => updateForm('quantityStep', event.target.value)}
                          placeholder={`Incremento en ${form.unit}`}
                        />
                      </div>
                      <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.45 }}>
                        Ejemplo: minimo 1 y paso 1 para New York deja solo 1 lb, 2 lb, 3 lb. Si dejas 0.5 y 0.5,
                        permite media libra, 1 lb, 1.5 lb y asi sucesivamente.
                      </div>
                      <select
                        className="cfg-select"
                        value={form.promo ? 'promo' : 'normal'}
                        onChange={(event) => updateForm('promo', event.target.value === 'promo')}
                      >
                        <option value="normal">Producto normal</option>
                        <option value="promo">Promocion / combo</option>
                      </select>
                      <select
                        className="cfg-select"
                        value={form.category}
                        onChange={(event) => updateCategory(event.target.value)}
                      >
                        {catalogCategories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.label}
                          </option>
                        ))}
                      </select>
                      <select
                        className="cfg-select"
                        value={form.subcategory}
                        onChange={(event) => updateForm('subcategory', event.target.value)}
                      >
                        {formSubcategories.map((subcategory) => (
                          <option key={subcategory} value={subcategory}>
                            {subcategory}
                          </option>
                        ))}
                        {!formSubcategories.includes(form.subcategory) && form.subcategory && (
                          <option value={form.subcategory}>{form.subcategory}</option>
                        )}
                      </select>
                      <textarea
                        className="cfg-textarea"
                        value={form.description}
                        onChange={(event) => updateForm('description', event.target.value)}
                        placeholder="Descripcion corta"
                      />
                    </div>

                    <div style={{ display: 'grid', gap: 10 }}>
                      <input
                        className="cfg-input"
                        value={form.image}
                        onChange={(event) => updateForm('image', event.target.value)}
                        placeholder="URL o imagen guardada"
                      />
                      <input className="cfg-input" type="file" accept="image/*" onChange={handleImageFile} />
                      {form.image && (
                        <img
                          src={form.image}
                          alt="Vista previa"
                          style={{
                            width: '100%',
                            maxHeight: 280,
                            objectFit: 'contain',
                            background: '#f1f5f9',
                            borderRadius: 12,
                            border: '1px solid #e2e8f0',
                          }}
                        />
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <button type="button" className="cfg-button secondary" onClick={resetProductEditor} disabled={saving || applyingImageCrop}>
                      Cancelar
                    </button>
                    <button type="submit" className="cfg-button" disabled={saving}>
                      {saving ? 'Guardando...' : 'Guardar producto'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </>
        ) : isStoreMode && section === 'recompensas' ? (
          <StoreRewardsAdminSection
            catalog={products}
            storeUsers={storeUsers}
            storeOrders={storeOrders}
          />
        ) : isStoreMode && section === 'regalias' ? (
          <FirstOrderRewardAdminSection
            storeUsers={storeUsers}
            storeOrders={storeOrders}
          />
        ) : isStoreMode && section === 'sucursales' ? (
          <StoreBranchesAdminSection />
        ) : isStoreMode && section === 'ruta_san_martin' ? (
          <React.Suspense fallback={<p role="status">Cargando Ruta San Martín…</p>}><RouteSanMartinAdminSection /></React.Suspense>
        ) : isStoreMode && section === 'pedidos' ? (
          <StoreOrdersAdminSection orders={storeOrders} loading={storeOrdersLoading} />
        ) : isStoreMode && section === 'promociones' ? (
          <PromotionsManager
            promotions={promotions}
            promotionForm={promotionForm}
            savingPromotion={savingPromotion}
            cleaningPromotions={cleaningPromotions}
            updatePromotionForm={updatePromotionForm}
            savePromotion={savePromotion}
            editPromotion={editPromotion}
            togglePromotion={togglePromotion}
            removePromotion={removePromotion}
            handlePromotionImageFile={handlePromotionImageFile}
            clearExpiredPromotions={clearExpiredPromotions}
            resetPromotionForm={() => setPromotionForm(emptyPromotion)}
          />
        ) : isStoreMode && section === 'promos_tienda' ? (
          <ProductPromotionsManager
            promotions={productPromotions}
            promotionForm={productPromotionForm}
            products={products}
            savingPromotion={savingProductPromotion}
            cleaningPromotions={cleaningProductPromotions}
            updatePromotionForm={updateProductPromotionForm}
            savePromotion={saveProductPromotion}
            editPromotion={editProductPromotion}
            togglePromotion={toggleProductPromotion}
            removePromotion={removeProductPromotion}
            clearExpiredPromotions={clearExpiredProductPromotions}
            resetPromotionForm={() => setProductPromotionForm(emptyProductPromotion)}
          />
        ) : isStoreMode && section === 'popup_ads' ? (
          <PopupAdsManager
            products={products}
            popupAds={popupAds}
            popupAdForm={popupAdForm}
            savingPopupAd={savingPopupAd}
            cleaningPopupAds={cleaningPopupAds}
            updatePopupAdForm={updatePopupAdForm}
            savePopupAd={savePopupAd}
            editPopupAd={editPopupAd}
            togglePopupAd={togglePopupAd}
            removePopupAd={removePopupAd}
            handlePopupAdImageFile={handlePopupAdImageFile}
            clearExpiredPopupAds={clearExpiredPopupAds}
            resetPopupAdForm={() => setPopupAdForm(emptyPopupAd)}
          />
        ) : isStoreMode && section === 'cupones' ? (
          <CouponsManager
            coupons={coupons}
            couponsUnlocked={couponsUnlocked}
            couponPin={couponPin}
            couponForm={couponForm}
            savingCoupon={savingCoupon}
            welcomeCouponCampaign={welcomeCouponCampaign}
            savingWelcomeCouponCampaign={savingWelcomeCouponCampaign}
            storeUsers={storeUsers}
            storeOrders={storeOrders}
            setCouponPin={setCouponPin}
            unlockCoupons={unlockCoupons}
            updateCouponForm={updateCouponForm}
            saveCoupon={saveCoupon}
            saveWelcomeCouponCampaignConfig={saveWelcomeCouponCampaignConfig}
            editCoupon={editCoupon}
            toggleCoupon={toggleCoupon}
            resetCouponForm={() => setCouponForm(emptyCoupon)}
          />
        ) : isStoreMode && section === 'clientes' ? (
          <StoreCustomersAdminSection
            storeUsers={storeUsers}
            storeOrders={storeOrders}
          />
        ) : isStoreMode && section === 'descuentos' ? (
          <StoreCustomerDiscountsAdminSection storeUsers={storeUsers} />
        ) : (
          <UsersManager
            currentUsername={username}
            usersTab={usersTab}
            setUsersTab={setUsersTab}
            kitchenUser={kitchenUser}
            kitchenForm={kitchenForm}
            updateKitchenForm={updateKitchenForm}
            saveKitchenAccess={saveKitchenAccess}
            savingKitchen={savingKitchen}
            storeUsers={storeUsers}
            filteredStoreUsers={filteredStoreUsers}
            userSearch={userSearch}
            setUserSearch={setUserSearch}
            passwordForms={passwordForms}
            updatePasswordForm={updatePasswordForm}
            saveClientPassword={saveClientPassword}
            savingPasswordKey={savingPasswordKey}
            drivers={drivers}
            driverForm={driverForm}
            savingDriver={savingDriver}
            updateDriverForm={updateDriverForm}
            saveDeliveryDriver={saveDeliveryDriver}
            editDriver={editDriver}
            linkDriverToUser={linkDriverToUser}
            toggleDriver={toggleDriver}
            resetDriverForm={() => setDriverForm(emptyDriver)}
            startNewDriverForm={startNewDriverForm}
          />
        )}

        {sicarPreview && (
          <div
            className="cfg-driver-modal-overlay admin-viewport-dialog"
            onClick={() => {
              if (!syncingSicar) {
                setSicarPreview(null);
              }
            }}
          >
            <div
              className="cfg-driver-modal admin-viewport-dialog__panel"
              style={{ width: 'min(1120px, 100%)' }}
              onClick={(event) => event.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ color: '#64748b', fontSize: 13, fontWeight: 900 }}>
                    Vista previa antes de aplicar
                  </div>
                  <h2 style={{ margin: '6px 0 0', fontSize: 28 }}>Catalogo SICAR 90%</h2>
                  <p style={{ margin: '8px 0 0', color: '#475569', fontWeight: 700, lineHeight: 1.5 }}>
                    Solo se muestran categorias con al menos {sicarPreview.rules?.minOverallSharePct || 0}% del total
                    vendido. Dentro de cada categoria se toman SKUs hasta cubrir {sicarPreview.rules?.thresholdPct || 0}
                    % acumulado de venta. En Res tambien se incluye completa la subcategoria Linea Practica y Tortas
                    Hamburguesa.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'start' }}>
                  <button
                    type="button"
                    className="cfg-button secondary"
                    onClick={() => setSicarPreview(null)}
                    disabled={syncingSicar}
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    className="cfg-button"
                    onClick={() => applySicarCatalog(sicarPreview)}
                    disabled={syncingSicar}
                  >
                    {syncingSicar ? 'Aplicando SICAR...' : 'Aplicar catalogo SICAR'}
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: 12,
                  marginTop: 20,
                }}
              >
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, background: '#f8fafc' }}>
                  <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                    Total SKU
                  </div>
                  <div style={{ marginTop: 8, fontSize: 28, fontWeight: 900 }}>
                    {formatSicarNumber(sicarPreview.products?.length || 0, 0)}
                  </div>
                </div>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, background: '#f8fafc' }}>
                  <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                    Categorias
                  </div>
                  <div style={{ marginTop: 8, fontSize: 28, fontWeight: 900 }}>
                    {formatSicarNumber(sicarPreview.summary?.length || 0, 0)}
                  </div>
                </div>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, background: '#f8fafc' }}>
                  <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                    Ventana
                  </div>
                  <div style={{ marginTop: 8, fontSize: 16, fontWeight: 900 }}>
                    {formatSicarDate(sicarPreview.dateWindow?.startDate)} al{' '}
                    {formatSicarDate(sicarPreview.dateWindow?.endInclusiveDate)}
                  </div>
                </div>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, background: '#f8fafc' }}>
                  <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                    Venta total
                  </div>
                  <div style={{ marginTop: 8, fontSize: 28, fontWeight: 900 }}>
                    {formatSicarNumber(sicarPreview.totalOverallQuantity || 0, 2)}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 12,
                  marginTop: 20,
                }}
              >
                {sicarPreviewGroups.map((group) => (
                  <div
                    key={group.storeCategory}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 16,
                      padding: 14,
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'start' }}>
                      <div>
                        <strong style={{ fontSize: 18 }}>{group.storeCategoryLabel}</strong>
                        <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                          {group.selectedSkuCount} de {group.soldSkuCount} SKUs vendidos
                        </div>
                      </div>
                      <span className="cfg-badge">{group.overallSharePct}% del total</span>
                    </div>
                    <div style={{ marginTop: 10, color: '#475569', fontSize: 13, lineHeight: 1.5 }}>
                      Subcategorias: {group.subcategories?.join(' | ') || 'Sin subcategorias'}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 22, display: 'grid', gap: 16 }}>
                {sicarPreviewGroups.map((group) => (
                  <section
                    key={`${group.storeCategory}-products`}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 16,
                      padding: 14,
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 20 }}>{group.storeCategoryLabel}</h3>
                        <p style={{ margin: '6px 0 0', color: '#64748b', fontWeight: 700 }}>
                          {group.selectedSkuCount} SKUs que entrarian a la tienda virtual.
                        </p>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <span className="cfg-badge">{group.overallSharePct}% del total</span>
                        <span className="cfg-badge">{group.subcategories?.length || 0} subcategorias</span>
                      </div>
                    </div>

                    <div style={{ overflowX: 'auto', marginTop: 14 }}>
                      <table className="cfg-table">
                        <thead>
                          <tr>
                            <th>Codigo</th>
                            <th>Descripcion</th>
                            <th>Subcategoria</th>
                            <th>Precio</th>
                            <th>Venta 90d</th>
                            <th>Foto SICAR</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.products.map((product) => (
                            <tr key={product.code}>
                              <td>{product.code}</td>
                              <td>
                                <strong>{product.name}</strong>
                              </td>
                              <td>{product.subcategory || '-'}</td>
                              <td>C$ {Number(product.price || 0).toFixed(2)}</td>
                              <td>{formatSicarNumber(product.sicar?.quantitySold90d || 0, 2)}</td>
                              <td>
                                <span className={`cfg-badge ${product.sicar?.hasImage ? '' : 'off'}`}>
                                  {product.sicar?.hasImage ? 'Disponible' : 'Sin foto'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </div>
        )}

        {imageCrop.open && imageCropPreview && (
          <div
            className="cfg-driver-modal-overlay admin-viewport-dialog"
            onClick={closeImageCrop}
          >
            <div
              className="cfg-driver-modal admin-viewport-dialog__panel"
              style={{ width: 'min(760px, 100%)' }}
              onClick={(event) => event.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ color: '#64748b', fontSize: 13, fontWeight: 900 }}>
                    Foto del articulo
                  </div>
                  <h2 style={{ margin: '6px 0 0', fontSize: 28 }}>Recorta la imagen</h2>
                  <p style={{ margin: '8px 0 0', color: '#475569', fontWeight: 700, lineHeight: 1.5 }}>
                    Ajusta el encuadre para que el producto se vea limpio en la tienda. El recorte se guarda antes
                    de subir la foto al sistema.
                  </p>
                </div>
                <div style={{ color: '#94a3b8', fontWeight: 800 }}>
                  {imageCrop.fileName || 'Foto nueva'}
                </div>
              </div>

              <div
                style={{
                  marginTop: 20,
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) minmax(280px, 320px)',
                  gap: 18,
                  alignItems: 'start',
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    justifyItems: 'center',
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      width: 'min(100%, 360px)',
                      aspectRatio: '1 / 1',
                      position: 'relative',
                      overflow: 'hidden',
                      borderRadius: 24,
                      background: 'linear-gradient(135deg, #e2e8f0 0%, #f8fafc 100%)',
                      border: '1px solid #cbd5e1',
                      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.5)',
                    }}
                  >
                    <img
                      src={imageCrop.source}
                      alt="Recorte de producto"
                      style={{
                        position: 'absolute',
                        width: `${imageCropPreview.previewWidth}%`,
                        height: `${imageCropPreview.previewHeight}%`,
                        left: `${imageCropPreview.previewLeft}%`,
                        top: `${imageCropPreview.previewTop}%`,
                        transform: 'translate(-50%, -50%)',
                        objectFit: 'cover',
                        userSelect: 'none',
                        pointerEvents: 'none',
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: 24,
                        boxShadow: 'inset 0 0 0 2px rgba(15, 23, 42, 0.08)',
                      }}
                    />
                  </div>
                  <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, textAlign: 'center' }}>
                    Vista previa cuadrada para la tienda virtual.
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gap: 14,
                    padding: 16,
                    borderRadius: 18,
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                  }}
                >
                  <label style={{ display: 'grid', gap: 8 }}>
                    <span style={{ fontWeight: 800, color: '#0f172a' }}>
                      Zoom: {imageCropPreview.zoom.toFixed(2)}x
                    </span>
                    <input
                      type="range"
                      min={IMAGE_CROP_MIN_ZOOM}
                      max={IMAGE_CROP_MAX_ZOOM}
                      step="0.01"
                      value={imageCrop.zoom}
                      onChange={(event) => updateImageCrop('zoom', event.target.value)}
                    />
                  </label>

                  <label style={{ display: 'grid', gap: 8 }}>
                    <span style={{ fontWeight: 800, color: '#0f172a' }}>Mover horizontal</span>
                    <input
                      type="range"
                      min="-1"
                      max="1"
                      step="0.01"
                      value={imageCrop.offsetX}
                      onChange={(event) => updateImageCrop('offsetX', event.target.value)}
                    />
                  </label>

                  <label style={{ display: 'grid', gap: 8 }}>
                    <span style={{ fontWeight: 800, color: '#0f172a' }}>Mover vertical</span>
                    <input
                      type="range"
                      min="-1"
                      max="1"
                      step="0.01"
                      value={imageCrop.offsetY}
                      onChange={(event) => updateImageCrop('offsetY', event.target.value)}
                    />
                  </label>

                  <div style={{ color: '#64748b', fontSize: 13, lineHeight: 1.5, fontWeight: 700 }}>
                    Consejo: acerca la foto si quieres resaltar el corte y mueve el encuadre hasta que quede centrado.
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="cfg-button secondary"
                      onClick={closeImageCrop}
                      disabled={applyingImageCrop}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="cfg-button"
                      onClick={applyImageCrop}
                      disabled={applyingImageCrop}
                    >
                      {applyingImageCrop ? 'Aplicando recorte...' : 'Usar recorte'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DriversManager({
  drivers,
  driverForm,
  savingDriver,
  updateDriverForm,
  saveDeliveryDriver,
  editDriver,
  linkDriverToUser,
  toggleDriver,
  resetDriverForm,
  startNewDriverForm,
  embedded = false,
}) {
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [selectedDriverCode, setSelectedDriverCode] = useState(driverForm.code || '');

  useEffect(() => {
    setSelectedDriverCode(driverForm.code || '');
  }, [driverForm.code]);

  const nextDriverCode = useMemo(() => {
    const nextSuffix = drivers.reduce((max, driver) => {
      const match = String(driver?.code || '').match(/(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;

    return `E-${String(nextSuffix).padStart(3, '0')}`;
  }, [drivers]);

  const activeDriversCount = useMemo(
    () => drivers.filter((driver) => driver.active !== false).length,
    [drivers]
  );
  const inactiveDriversCount = Math.max(drivers.length - activeDriversCount, 0);
  const isEditingExistingDriver = useMemo(
    () => drivers.some((driver) => driver.code === driverForm.code),
    [drivers, driverForm.code]
  );
  const previewDriverCredentials = useMemo(
    () =>
      driverForm.code || driverForm.name
        ? {
            username: getDriverLoginUsername(driverForm),
          }
        : null,
    [driverForm]
  );

  const chooseDriver = (driver) => {
    setSelectedDriverCode(driver.code);
  };

  const confirmDriverLink = () => {
    const selectedDriver = drivers.find((driver) => driver.code === selectedDriverCode);
    if (!selectedDriver) {
      return;
    }

    linkDriverToUser(selectedDriver);
    setSelectorOpen(false);
  };

  return (
    <div
      className="cfg-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.35fr) minmax(340px, 0.85fr)',
        gap: 18,
        marginTop: embedded ? 0 : 18,
        alignItems: 'start',
      }}
    >
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>Entregadores asignados</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700 }}>
              Estos codigos se usan para asignar pedidos y entrar al modulo Driver.
            </p>
          </div>
          <strong>{drivers.length} entregadores</strong>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <span className="cfg-badge">{activeDriversCount} activos</span>
          <span className={`cfg-badge ${inactiveDriversCount ? 'off' : ''}`}>
            {inactiveDriversCount} inactivos
          </span>
        </div>

        <div style={{ display: 'grid', gap: 10 }}>
          {drivers.map((driver) => (
            <div
              key={driver.code}
              style={{
                border: '1px solid #edf2f7',
                borderRadius: 8,
                padding: 12,
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto',
                gap: 12,
                alignItems: 'center',
              }}
            >
              <div>
                <strong style={{ fontSize: 18 }}>{driver.name}</strong>
                <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                  {driver.code} {driver.phone ? `| ${driver.phone}` : ''}
                </div>
                <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                  Publico: {driver.publicName || driver.name}
                </div>
                <div style={{ color: '#0369a1', marginTop: 4, fontWeight: 800 }}>
                  Sucursal: {DEFAULT_STORE_BRANCHES[driver.branchId]?.shortName || driver.branchId || 'Granada'}
                </div>
                <div style={{ color: '#1e3a8a', marginTop: 6, fontWeight: 800 }}>
                  Usuario: {getDriverLoginUsername(driver)}
                </div>
                <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span className={`cfg-badge ${driver.active === false ? 'off' : ''}`}>
                    {driver.active === false ? 'Inactivo' : 'Activo'}
                  </span>
                  <span className="cfg-badge">Acceso estandar</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button type="button" className="cfg-button secondary" onClick={() => editDriver(driver)}>
                  Editar
                </button>
                <button type="button" className="cfg-button secondary" onClick={() => toggleDriver(driver)}>
                  {driver.active === false ? 'Activar' : 'Desactivar'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <form
        onSubmit={saveDeliveryDriver}
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
          display: 'grid',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'start' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>Crear o editar entregador</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.45 }}>
              Aqui no se crean dos cosas por separado: al guardar este formulario se crea o actualiza el
              entregador y tambien su acceso al modulo Driver.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button type="button" className="cfg-button secondary" onClick={startNewDriverForm}>
              Nuevo entregador
            </button>
            <button type="button" className="cfg-button secondary" onClick={() => setSelectorOpen(true)}>
              Elegir existente
            </button>
          </div>
        </div>

        <div
          style={{
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            padding: 12,
            background: '#f8fafc',
            display: 'grid',
            gap: 6,
            color: '#334155',
            fontWeight: 700,
            lineHeight: 1.45,
          }}
        >
          <div>1. Crea un codigo nuevo para el entregador o carga uno existente.</div>
          <div>2. Define alias interno, nombre publico y telefono. El sistema genera el usuario automaticamente.</div>
          <div>3. Usuario: primer nombre del alias + 3 numeros. La clave inicial se genera al guardar y se muestra una sola vez.</div>
          <div>4. Ese mismo codigo aparecera luego para asignarlo en Lista de Pedidos.</div>
        </div>

        {driverForm.code && (
          <div
            style={{
              border: `1px solid ${isEditingExistingDriver ? '#dbeafe' : '#dcfce7'}`,
              borderRadius: 12,
              padding: 12,
              background: isEditingExistingDriver ? '#eff6ff' : '#f0fdf4',
              color: isEditingExistingDriver ? '#1d4ed8' : '#166534',
              fontWeight: 900,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span>
              {isEditingExistingDriver ? 'Editando entregador:' : 'Nuevo entregador:'} {driverForm.name || 'Sin nombre'}
            </span>
            <span>{driverForm.code}</span>
          </div>
        )}

        <input
          className="cfg-input"
          value={driverForm.code}
          disabled={isEditingExistingDriver}
          onChange={(event) =>
            updateDriverForm('code', event.target.value.toUpperCase().replace(/\s+/g, ''))
          }
          placeholder={`Codigo. Ej: ${nextDriverCode}`}
        />
        <input
          className="cfg-input"
          value={driverForm.name}
          onChange={(event) => updateDriverForm('name', event.target.value.toUpperCase())}
          placeholder="Alias interno. Ej: CHIMI"
        />
        <input
          className="cfg-input"
          value={driverForm.publicName}
          onChange={(event) => updateDriverForm('publicName', event.target.value)}
          placeholder="Nombre publico. Ej: Noel Hernandez"
        />
        <input
          className="cfg-input"
          value={driverForm.loginUsername || ''}
          disabled={isEditingExistingDriver}
          onChange={(event) =>
            updateDriverForm(
              'loginUsername',
              event.target.value.toLowerCase().replace(/[^a-z0-9]/g, '')
            )
          }
          placeholder="Usuario Driver (opcional; se genera automaticamente)"
        />
        {isEditingExistingDriver && (
          <small style={{ color: '#64748b', fontWeight: 700 }}>
            El codigo y el usuario quedan fijos despues de crear el acceso.
          </small>
        )}
        <input
          className="cfg-input"
          value={driverForm.phone}
          onChange={(event) => updateDriverForm('phone', event.target.value)}
          placeholder="Telefono"
        />
        <select
          className="cfg-select"
          value={driverForm.branchId || 'granada'}
          onChange={(event) => updateDriverForm('branchId', event.target.value)}
        >
          {Object.values(DEFAULT_STORE_BRANCHES).map((branch) => (
            <option key={branch.id} value={branch.id}>
              Sucursal {branch.shortName}
            </option>
          ))}
        </select>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input
            className="cfg-input"
            type="number"
            value={driverForm.sortOrder}
            onChange={(event) => updateDriverForm('sortOrder', event.target.value)}
            placeholder="Orden"
          />
          <select
            className="cfg-select"
            value={driverForm.active ? 'activo' : 'inactivo'}
            onChange={(event) => updateDriverForm('active', event.target.value === 'activo')}
          >
            <option value="activo">Activo</option>
            <option value="inactivo">Inactivo</option>
          </select>
        </div>
        {previewDriverCredentials && (
          <div
            style={{
              border: '1px solid #dbeafe',
              borderRadius: 12,
              padding: 12,
              background: '#eff6ff',
              color: '#1e3a8a',
              display: 'grid',
              gap: 4,
              fontWeight: 800,
            }}
          >
            <div>Usuario Driver: {previewDriverCredentials.username}</div>
            <div>Clave inicial: se genera al guardar y se muestra una sola vez.</div>
          </div>
        )}
        <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.45 }}>
          El acceso de Driver queda estandarizado para todos los repartidores con este formato.
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="submit" className="cfg-button" disabled={savingDriver}>
            {savingDriver
              ? 'Guardando...'
              : isEditingExistingDriver
                ? 'Actualizar entregador y acceso'
                : 'Crear entregador y acceso'}
          </button>
          <button type="button" className="cfg-button secondary" onClick={resetDriverForm}>
            Limpiar
          </button>
        </div>
      </form>

      {selectorOpen && (
        <div
          className="cfg-driver-modal-overlay admin-viewport-dialog"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSelectorOpen(false);
            }
          }}
        >
          <div className="cfg-driver-modal admin-viewport-dialog__panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 24 }}>Seleccionar entregador</h2>
                <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700 }}>
                  Es la misma lista que aparece al asignar un pedido.
                </p>
              </div>
              <button type="button" className="cfg-button secondary" onClick={() => setSelectorOpen(false)}>
                Cerrar
              </button>
            </div>

            <div className="cfg-driver-picker-grid">
              {drivers.map((driver) => (
                <button
                  key={driver.code}
                  type="button"
                  className={`cfg-driver-picker-card ${selectedDriverCode === driver.code ? 'selected' : ''}`}
                  onClick={() => chooseDriver(driver)}
                >
                  <span className="cfg-driver-picker-icon">Moto</span>
                  <strong>{driver.name}</strong>
                  <small>{driver.code}</small>
                  <small>{DEFAULT_STORE_BRANCHES[driver.branchId]?.shortName || driver.branchId || 'Granada'}</small>
                  <em>{driver.active === false ? 'Inactivo' : 'Activo'}</em>
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button type="button" className="cfg-button secondary" style={{ flex: 1 }} onClick={() => setSelectorOpen(false)}>
                Cancelar
              </button>
              <button type="button" className="cfg-button" style={{ flex: 2 }} onClick={confirmDriverLink} disabled={!selectedDriverCode}>
                Vincular usuario
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DeliverySettingsManager({ settings, saving, onSave }) {
  const [draft, setDraft] = useState(() =>
    normalizeStoreDeliverySettings(settings, DEFAULT_STORE_DELIVERY_SETTINGS)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searchError, setSearchError] = useState('');
  const [locating, setLocating] = useState(false);
  const storeLocation = normalizeLocation(draft.storeLocation);
  const feeRows = useMemo(() => getStoreDeliveryFeeRows(draft), [draft]);
  const operationStatus = useMemo(() => getStoreOperationStatus(draft), [draft]);
  const scheduleSummary = useMemo(() => buildStoreOperationScheduleSummary(draft), [draft]);
  const mapUrl = buildGoogleMapsPlaceUrl(storeLocation);
  const embedUrl = buildGoogleMapsEmbedUrl(storeLocation);

  useEffect(() => {
    setDraft(normalizeStoreDeliverySettings(settings, DEFAULT_STORE_DELIVERY_SETTINGS));
  }, [settings]);

  useEffect(() => {
    const trimmedQuery = searchQuery.trim();

    if (trimmedQuery.length < 3) {
      setSearchResults([]);
      setSearchError('');
      setSearching(false);
      return undefined;
    }

    const timeoutId = window.setTimeout(async () => {
      setSearching(true);
      setSearchError('');

      try {
        const results = await searchLocationCandidates(trimmedQuery, {
          countryCode: 'ni',
          limit: 10,
          broad: true,
        });
        setSearchResults(results);
        if (results.length === 0) {
          setSearchError('No encontramos coincidencias. Prueba con barrio, calle, negocio o referencia.');
        }
      } catch (error) {
        console.error('No se pudieron buscar ubicaciones para la tienda:', error);
        setSearchResults([]);
        setSearchError('No pudimos buscar ubicaciones en este momento.');
      } finally {
        setSearching(false);
      }
    }, 320);

    return () => window.clearTimeout(timeoutId);
  }, [searchQuery]);

  const updateDraft = (field, value) => {
    setDraft((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateStoreLocation = (updates) => {
    setDraft((current) => ({
      ...current,
      storeLocation: {
        ...(current.storeLocation || {}),
        ...updates,
      },
    }));
  };

  const updateFee = (key, value) => {
    setDraft((current) => ({
      ...current,
      fees: {
        ...(current.fees || {}),
        [key]: value,
      },
    }));
  };

  const updateOperationDay = (dayKey, field, value) => {
    setDraft((current) => ({
      ...current,
      operationHours: {
        ...(current.operationHours || {}),
        [dayKey]: {
          ...(current.operationHours?.[dayKey] || {}),
          [field]: field === 'enabled' ? value === true : value,
        },
      },
    }));
  };

  const useCurrentLocation = async () => {
    setLocating(true);

    try {
      const currentLocation = await getBrowserLocation();
      const resolvedLocation = (await reverseGeocodeLocation(currentLocation)) || currentLocation;
      updateStoreLocation({
        ...(resolvedLocation || currentLocation),
        label:
          String(resolvedLocation?.label || '').trim() ||
          String(draft.storeLocation?.label || '').trim() ||
          'Carnes San Martin Granada',
      });
    } catch (error) {
      console.error('No se pudo obtener la ubicacion actual de la tienda:', error);
      alert('No pudimos tomar la ubicacion actual. Activa permisos o ingresa el punto manualmente.');
    } finally {
      setLocating(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const normalized = normalizeStoreDeliverySettings(draft, DEFAULT_STORE_DELIVERY_SETTINGS);
    const scheduleError = validateStoreOperationHours(normalized);

    if (!normalizeLocation(normalized.storeLocation)) {
      alert('Debes guardar una ubicacion valida para la tienda.');
      return;
    }

    if (scheduleError) {
      alert(scheduleError);
      return;
    }

    onSave(normalized);
  };

  return (
    <form className="cfg-section-card" onSubmit={handleSubmit} style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>Entrega y cobertura</h2>
          <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
            Aqui defines el punto base de la tienda, el radio maximo de cobertura y el costo de envio por distancia.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className="cfg-badge">Radio actual: {Number(draft.coverageRadiusKm || 0).toFixed(1)} km</span>
          <span className="cfg-badge">IVA envio: {Number(draft.taxRate || 0).toFixed(0)}%</span>
          <span className={`cfg-badge ${operationStatus.open ? '' : 'off'}`}>
            Horario: {operationStatus.statusLabel}
          </span>
        </div>
      </div>

      <div
        className="cfg-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.15fr) minmax(320px, 0.85fr)',
          gap: 16,
          alignItems: 'start',
        }}
      >
        <div style={{ display: 'grid', gap: 14 }}>
          <div
            style={{
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 14,
              background: '#ffffff',
              display: 'grid',
              gap: 12,
            }}
          >
            <div>
              <strong style={{ fontSize: 18 }}>Punto base de la tienda</strong>
              <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                Este punto se usa para medir la distancia al cliente y bloquear pedidos fuera de cobertura.
              </div>
            </div>

            <input
              className="cfg-input"
              value={draft.storeLocation?.label || ''}
              onChange={(event) => updateStoreLocation({ label: event.target.value })}
              placeholder="Nombre o referencia del punto base"
            />

            <input
              className="cfg-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Buscar ubicacion de la tienda"
            />

            {searching && <div style={{ color: '#475569', fontWeight: 700 }}>Buscando ubicaciones...</div>}
            {searchError && <div style={{ color: '#b91c1c', fontWeight: 700 }}>{searchError}</div>}

            {searchResults.length > 0 && (
              <div style={{ display: 'grid', gap: 8 }}>
                {searchResults.map((result) => (
                  <button
                    key={`${result.placeId || result.label}-${result.lat}-${result.lng}`}
                    type="button"
                    className="cfg-button secondary"
                    style={{ textAlign: 'left', justifyContent: 'flex-start' }}
                    onClick={() => {
                      updateStoreLocation({
                        ...result,
                        label: result.label || result.shortLabel || draft.storeLocation?.label || 'Carnes San Martin Granada',
                      });
                      setSearchQuery('');
                      setSearchResults([]);
                      setSearchError('');
                    }}
                  >
                    {result.shortLabel || result.label}
                  </button>
                ))}
              </div>
            )}

            {searchQuery.trim().length >= 3 && (
              <a
                href={buildGoogleMapsAddressUrl(searchQuery)}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#2563eb', fontWeight: 800, textDecoration: 'none' }}
              >
                Buscar esta direccion en Google Maps
              </a>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <input
                className="cfg-input"
                type="number"
                step="0.000001"
                value={draft.storeLocation?.lat ?? ''}
                onChange={(event) => updateStoreLocation({ lat: event.target.value })}
                placeholder="Latitud"
              />
              <input
                className="cfg-input"
                type="number"
                step="0.000001"
                value={draft.storeLocation?.lng ?? ''}
                onChange={(event) => updateStoreLocation({ lng: event.target.value })}
                placeholder="Longitud"
              />
            </div>

            <button type="button" className="cfg-button secondary" onClick={useCurrentLocation} disabled={locating}>
              {locating ? 'Tomando ubicacion...' : 'Usar mi ubicacion actual'}
            </button>

            {storeLocation && (
              <>
                <div
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 10,
                    padding: 12,
                    background: '#f8fafc',
                    color: '#334155',
                    fontWeight: 700,
                    lineHeight: 1.5,
                  }}
                >
                  {storeLocation.label || 'Punto base guardado'}
                  <br />
                  {Number(storeLocation.lat || 0).toFixed(6)}, {Number(storeLocation.lng || 0).toFixed(6)}
                </div>
                <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid #dbe3ef', background: '#e2e8f0' }}>
                  <iframe
                    title="Ubicacion base de la tienda"
                    src={embedUrl}
                    style={{ display: 'block', width: '100%', height: 260, border: 0 }}
                    loading="lazy"
                  />
                </div>
                <a href={mapUrl} target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontWeight: 800, textDecoration: 'none' }}>
                  Abrir punto en Google Maps
                </a>
              </>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 14 }}>
          <div
            style={{
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 14,
              background: '#ffffff',
              display: 'grid',
              gap: 12,
            }}
          >
            <strong style={{ fontSize: 18 }}>Cobertura</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ color: '#475569', fontWeight: 800 }}>Radio maximo (km)</span>
                <input
                  className="cfg-input"
                  type="number"
                  min="0.5"
                  step="0.1"
                  value={draft.coverageRadiusKm}
                  onChange={(event) => updateDraft('coverageRadiusKm', event.target.value)}
                />
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ color: '#475569', fontWeight: 800 }}>IVA de envio (%)</span>
                <input
                  className="cfg-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={draft.taxRate}
                  onChange={(event) => updateDraft('taxRate', event.target.value)}
                />
              </label>
            </div>
            <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
              Si el cliente esta mas lejos que este radio, la tienda no le permitira pedir a domicilio.
            </div>
          </div>

          <div
            style={{
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 14,
              background: '#ffffff',
              display: 'grid',
              gap: 12,
            }}
          >
            <div>
              <strong style={{ fontSize: 18 }}>Horario base de operaciones</strong>
              <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700, lineHeight: 1.5 }}>
                Funciona como respaldo general. El horario particular de Granada, Masaya o Nindiri se administra en la pestaña Sucursales.
              </div>
            </div>

            <div
              style={{
                border: '1px solid #dbe3ef',
                borderRadius: 12,
                padding: 12,
                background: operationStatus.open ? '#ecfdf5' : '#fff7ed',
                color: operationStatus.open ? '#047857' : '#9a3412',
                fontWeight: 800,
                lineHeight: 1.5,
              }}
            >
              {operationStatus.message}
              <br />
              <span style={{ fontWeight: 700, color: '#475569' }}>{scheduleSummary}</span>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              {STORE_OPERATION_DAY_ORDER.map((dayKey) => {
                const dayConfig = draft.operationHours?.[dayKey] || {};
                return (
                  <div
                    key={dayKey}
                    style={{
                      border: '1px solid #edf2f7',
                      borderRadius: 12,
                      padding: 12,
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) repeat(2, minmax(110px, 140px))',
                      gap: 10,
                      alignItems: 'center',
                    }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        fontWeight: 900,
                        color: '#0f172a',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={dayConfig.enabled !== false}
                        onChange={(event) => updateOperationDay(dayKey, 'enabled', event.target.checked)}
                      />
                      {STORE_OPERATION_DAY_LABELS[dayKey] || dayKey}
                    </label>
                    <input
                      className="cfg-input"
                      type="time"
                      value={dayConfig.open || '06:45'}
                      onChange={(event) => updateOperationDay(dayKey, 'open', event.target.value)}
                      disabled={dayConfig.enabled === false}
                    />
                    <input
                      className="cfg-input"
                      type="time"
                      value={dayConfig.close || '17:15'}
                      onChange={(event) => updateOperationDay(dayKey, 'close', event.target.value)}
                      disabled={dayConfig.enabled === false}
                    />
                  </div>
                );
              })}
            </div>

            <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
              Resumen publico: {scheduleSummary}
            </div>
          </div>

          <div
            style={{
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 14,
              background: '#ffffff',
              display: 'grid',
              gap: 12,
            }}
          >
            <strong style={{ fontSize: 18 }}>Tarifas por distancia</strong>
            <div style={{ display: 'grid', gap: 10 }}>
              {STORE_DELIVERY_FEE_BRACKETS.map((bracket, index) => {
                const row = feeRows[index];
                return (
                  <div
                    key={bracket.key}
                    style={{
                      border: '1px solid #edf2f7',
                      borderRadius: 12,
                      padding: 12,
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                      <strong>{bracket.label}</strong>
                      <span className="cfg-badge">Total cliente: C$ {Number(row?.totalFee || 0).toFixed(2)}</span>
                    </div>
                    <input
                      className="cfg-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.fees?.[bracket.key] ?? ''}
                      onChange={(event) => updateFee(bracket.key, event.target.value)}
                      placeholder={`Costo base ${bracket.label}`}
                    />
                    <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700 }}>
                      Base: C$ {Number(row?.baseFee || 0).toFixed(2)} | IVA: C$ {Number(row?.taxAmount || 0).toFixed(2)} | Total: C$ {Number(row?.totalFee || 0).toFixed(2)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="cfg-button secondary"
          onClick={() => setDraft(normalizeStoreDeliverySettings(settings, DEFAULT_STORE_DELIVERY_SETTINGS))}
          disabled={saving}
        >
          Restaurar desde actual
        </button>
        <button type="submit" className="cfg-button" disabled={saving}>
          {saving ? 'Guardando...' : 'Guardar cobertura y tarifas'}
        </button>
      </div>
    </form>
  );
}

function StoreOrdersAdminSection({ orders, loading }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedOrderKey, setSelectedOrderKey] = useState('');

  const summary = useMemo(() => {
    const allOrders = Array.isArray(orders) ? orders : [];
    return {
      total: allOrders.length,
      abiertos: allOrders.filter((order) => !isDeliveredAdminOrder(order.estado) && !isCanceledAdminOrder(order.estado)).length,
      entregados: allOrders.filter((order) => isDeliveredAdminOrder(order.estado)).length,
      pickup: allOrders.filter((order) => String(order.fulfillmentType || '').trim().toLowerCase() === 'pickup').length,
      conCupon: allOrders.filter((order) => String(order?.cupon?.code || '').trim()).length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const queryText = search.trim().toLowerCase();

    return (Array.isArray(orders) ? orders : []).filter((order) => {
      if (filter === 'abiertos' && (isDeliveredAdminOrder(order.estado) || isCanceledAdminOrder(order.estado))) {
        return false;
      }

      if (filter === 'entregados' && !isDeliveredAdminOrder(order.estado)) {
        return false;
      }

      if (filter === 'pickup' && String(order.fulfillmentType || '').trim().toLowerCase() !== 'pickup') {
        return false;
      }

      if (filter === 'cupon' && !String(order?.cupon?.code || '').trim()) {
        return false;
      }

      if (!queryText) {
        return true;
      }

      return [
        order.id,
        order.cliente,
        order.telefono,
        order.direccion,
        order.estado,
        order.cupon?.code,
        order.rewardRedemption?.rewardName,
      ]
        .join(' ')
        .toLowerCase()
        .includes(queryText);
    });
  }, [filter, orders, search]);

  useEffect(() => {
    if (!selectedOrderKey) {
      return;
    }

    const exists = (Array.isArray(orders) ? orders : []).some((order) => order.firebaseKey === selectedOrderKey);
    if (!exists) {
      setSelectedOrderKey('');
    }
  }, [orders, selectedOrderKey]);

  const selectedOrder = useMemo(
    () => (Array.isArray(orders) ? orders : []).find((order) => order.firebaseKey === selectedOrderKey) || null,
    [orders, selectedOrderKey]
  );

  const buildStatusBadgeStyle = (status) => {
    if (isCanceledAdminOrder(status)) {
      return { background: '#fee2e2', color: '#b91c1c' };
    }

    if (isDeliveredAdminOrder(status)) {
      return { background: '#dcfce7', color: '#166534' };
    }

    if (normalizeAdminStatusText(status).includes('camino') || normalizeAdminStatusText(status).includes('ruta')) {
      return { background: '#dbeafe', color: '#1d4ed8' };
    }

    return { background: '#fef3c7', color: '#92400e' };
  };

  const getQuoteLabel = (order) => {
    if (order?.sicarQuote?.cotId) {
      return `Cotizacion SICAR #${order.sicarQuote.cotId}`;
    }

    if (order?.sicarQuote?.status === 'error') {
      return 'Cotizacion con error';
    }

    if (order?.sicarQuote?.status === 'done') {
      return 'Cotizacion sincronizada';
    }

    return 'Cotizacion en cola';
  };

  return (
    <section className="cfg-section-card" style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>Pedidos de tienda virtual</h2>
          <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
            Monitorea pedidos en linea, cupones aplicados, recompensas canjeadas y el avance hacia SICAR.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className="cfg-badge">Total: {summary.total}</span>
          <span className="cfg-badge">Abiertos: {summary.abiertos}</span>
          <span className="cfg-badge">Entregados: {summary.entregados}</span>
          <span className="cfg-badge">Pickup: {summary.pickup}</span>
          <span className="cfg-badge">Cupon: {summary.conCupon}</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="cfg-input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por numero, cliente, telefono, cupon o premio"
          style={{ maxWidth: 420 }}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Todos' },
            { key: 'abiertos', label: 'Abiertos' },
            { key: 'entregados', label: 'Entregados' },
            { key: 'pickup', label: 'Pickup' },
            { key: 'cupon', label: 'Con cupon' },
          ].map((option) => (
            <button
              key={option.key}
              type="button"
              className={`cfg-tab ${filter === option.key ? 'active' : ''}`}
              onClick={() => setFilter(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="store-admin-skeleton-stack" aria-label="Cargando pedidos de tienda virtual">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={`order-skeleton-${index}`} className="store-admin-skeleton-card" aria-hidden="true">
              <span className="store-admin-skeleton store-admin-skeleton--title" />
              <span className="store-admin-skeleton store-admin-skeleton--medium" />
              <span className="store-admin-skeleton store-admin-skeleton--wide" />
            </div>
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div
          style={{
            padding: 26,
            borderRadius: 14,
            border: '1px dashed #cbd5e1',
            color: '#64748b',
            fontWeight: 800,
            textAlign: 'center',
          }}
        >
          No encontramos pedidos de tienda virtual con esos filtros.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {filteredOrders.map((order) => {
            const statusStyle = buildStatusBadgeStyle(order.estado);
            const hasCoupon = Boolean(String(order?.cupon?.code || '').trim());
            const hasReward = Boolean(String(order?.rewardRedemption?.rewardName || '').trim());

            return (
              <article
                key={order.firebaseKey}
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: 18,
                  padding: 16,
                  background: '#fff',
                  display: 'grid',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 18 }}>Pedido #{formatOrderNumber(order)}</strong>
                    <div style={{ color: '#64748b', fontWeight: 700, marginTop: 4 }}>
                      {order.cliente || 'Cliente sin nombre'} | {order.telefono || 'Sin telefono'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        borderRadius: 999,
                        padding: '6px 10px',
                        fontSize: 12,
                        fontWeight: 900,
                        ...statusStyle,
                      }}
                    >
                      {order.estado || 'Pendiente'}
                    </span>
                    <span className="cfg-badge">{order.fulfillmentLabel || 'Delivery'}</span>
                    <span className={`cfg-badge ${order?.sicarQuote?.status === 'error' ? 'off' : ''}`}>
                      {getQuoteLabel(order)}
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                      Fecha
                    </div>
                    <div style={{ fontWeight: 800 }}>{formatAdminDateTime(order.timestampIngresoMs || order.timestamp)}</div>
                  </div>
                  <div>
                    <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                      Total
                    </div>
                    <div style={{ fontWeight: 800 }}>{formatCurrencyAmount(order.total)}</div>
                  </div>
                  <div>
                    <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                      Pago
                    </div>
                    <div style={{ fontWeight: 800 }}>{order.metodoPago || 'Sin definir'}</div>
                  </div>
                  <div>
                    <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                      Envio
                    </div>
                    <div style={{ fontWeight: 800 }}>{formatCurrencyAmount(order.deliveryFee)}</div>
                  </div>
                </div>

                <div style={{ color: '#475569', fontWeight: 700, lineHeight: 1.5 }}>
                  {order.direccion || 'Sin direccion'}
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {hasCoupon && <span className="cfg-badge">Cupon {order.cupon.code}</span>}
                  {hasReward && <span className="cfg-badge">Premio {order.rewardRedemption.rewardName}</span>}
                  {Number(order.descuentoCupon || 0) > 0 && (
                    <span className="cfg-badge">Descuento {formatCurrencyAmount(order.descuentoCupon)}</span>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="cfg-button secondary" onClick={() => setSelectedOrderKey(order.firebaseKey)}>
                    Ver detalle
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedOrder && (
        <div
          className="cfg-driver-modal-overlay admin-viewport-dialog"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedOrderKey('');
            }
          }}
        >
          <div
            className="cfg-driver-modal admin-viewport-dialog__panel"
            style={{ width: 'min(920px, 100%)', display: 'grid', gap: 18 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ color: '#64748b', fontSize: 13, fontWeight: 900 }}>
                  Pedido tienda virtual
                </div>
                <h2 style={{ margin: '6px 0 0', fontSize: 30 }}>
                  #{formatOrderNumber(selectedOrder)} | {selectedOrder.cliente}
                </h2>
              </div>
              <button type="button" className="cfg-button secondary" onClick={() => setSelectedOrderKey('')}>
                Cerrar
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 12,
              }}
            >
              {[
                ['Estado', selectedOrder.estado || 'Pendiente'],
                ['Tipo entrega', selectedOrder.fulfillmentLabel || 'Delivery'],
                ['Metodo pago', selectedOrder.metodoPago || 'Sin definir'],
                ['Fecha ingreso', formatAdminDateTime(selectedOrder.timestampIngresoMs || selectedOrder.timestamp)],
                ['Subtotal', formatCurrencyAmount(selectedOrder.subtotalEstimado)],
                ['Descuento cupon', formatCurrencyAmount(selectedOrder.descuentoCupon)],
                ['Envio', formatCurrencyAmount(selectedOrder.deliveryFee)],
                ['Total', formatCurrencyAmount(selectedOrder.total)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 12,
                    padding: 12,
                    background: '#f8fafc',
                  }}
                >
                  <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>
                    {label}
                  </div>
                  <div style={{ marginTop: 6, fontWeight: 900 }}>{value}</div>
                </div>
              ))}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: 14,
              }}
            >
              <div
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: 14,
                  padding: 14,
                  background: '#ffffff',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <strong style={{ fontSize: 18 }}>Cliente y entrega</strong>
                <div style={{ color: '#334155', fontWeight: 700, lineHeight: 1.55 }}>
                  <strong>{selectedOrder.cliente}</strong>
                  <br />
                  Codigo cliente: {selectedOrder.clienteCodigo || '-'}
                  <br />
                  Telefono: {selectedOrder.telefono || '-'}
                  <br />
                  Direccion: {selectedOrder.direccion || '-'}
                  <br />
                  Referencia: {selectedOrder.referencia || '-'}
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: 14,
                  padding: 14,
                  background: '#ffffff',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <strong style={{ fontSize: 18 }}>Promociones y SICAR</strong>
                <div style={{ color: '#334155', fontWeight: 700, lineHeight: 1.55 }}>
                  Cupon: {selectedOrder?.cupon?.code || 'Sin cupon'}
                  <br />
                  Premio: {selectedOrder?.rewardRedemption?.rewardName || 'Sin premio'}
                  <br />
                  Cotizacion: {getQuoteLabel(selectedOrder)}
                  <br />
                  Estado puntos: {selectedOrder?.rewardPoints?.status || 'Sin movimiento'}
                </div>
              </div>
            </div>

            <div
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 14,
                padding: 14,
                background: '#ffffff',
                display: 'grid',
                gap: 12,
              }}
            >
              <strong style={{ fontSize: 18 }}>Detalle del pedido</strong>
              {Array.isArray(selectedOrder.items) && selectedOrder.items.length > 0 ? (
                <div style={{ display: 'grid', gap: 10 }}>
                  {selectedOrder.items.map((item, index) => (
                    <div
                      key={`${selectedOrder.firebaseKey}-item-${item.codigo || item.nombre}-${index}`}
                      style={{
                        border: '1px solid #edf2f7',
                        borderRadius: 12,
                        padding: 12,
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) auto',
                        gap: 10,
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <strong>{item.nombre}</strong>
                        <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                          {item.codigo || '-'} | {Number(item.cantidad || 0)} {item.unidad || 'lb'}
                        </div>
                        {item.descripcion && (
                          <div style={{ color: '#94a3b8', marginTop: 4, fontSize: 13 }}>{item.descripcion}</div>
                        )}
                      </div>
                      <strong>{formatCurrencyAmount(item.subtotal)}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: '#64748b', fontWeight: 800 }}>Este pedido no trae items estructurados.</div>
              )}
            </div>

            {selectedOrder.observaciones && (
              <div
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: 14,
                  padding: 14,
                  background: '#ffffff',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <strong style={{ fontSize: 18 }}>Notas del cliente</strong>
                <div style={{ color: '#334155', fontWeight: 700, whiteSpace: 'pre-wrap' }}>
                  {selectedOrder.observaciones}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function PromotionsManager({
  promotions,
  promotionForm,
  savingPromotion,
  cleaningPromotions,
  updatePromotionForm,
  savePromotion,
  editPromotion,
  togglePromotion,
  removePromotion,
  handlePromotionImageFile,
  clearExpiredPromotions,
  resetPromotionForm,
}) {
  const activeCount = promotions.filter((promotion) => getStorePromotionStatus(promotion) === 'active').length;
  const expiredCount = promotions.filter((promotion) => getStorePromotionStatus(promotion) === 'expired').length;

  return (
    <div
      className="cfg-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.2fr) minmax(360px, 0.8fr)',
        gap: 18,
        marginTop: 18,
        alignItems: 'start',
      }}
    >
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>Historias de promociones</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
              Cambia las historias que salen en la tienda y define desde cuando se publican y cuando vencen.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'start' }}>
            <span className="cfg-badge">{activeCount} activas</span>
            <span className={`cfg-badge ${expiredCount > 0 ? 'off' : ''}`}>{expiredCount} vencidas</span>
            <button
              type="button"
              className="cfg-button secondary"
              onClick={clearExpiredPromotions}
              disabled={cleaningPromotions}
            >
              {cleaningPromotions ? 'Limpiando...' : 'Borrar vencidas'}
            </button>
          </div>
        </div>

        {promotions.length === 0 ? (
          <div
            style={{
              padding: 28,
              border: '1px dashed #cbd5e1',
              borderRadius: 8,
              color: '#64748b',
              textAlign: 'center',
              fontWeight: 800,
            }}
          >
            No hay historias cargadas todavia.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {promotions.map((promotion) => {
              const status = getStorePromotionStatus(promotion);
              const statusClass = status === 'active' ? '' : 'off';

              return (
                <div
                  key={promotion.id}
                  style={{
                    border: '1px solid #edf2f7',
                    borderRadius: 12,
                    padding: 12,
                    display: 'grid',
                    gridTemplateColumns: '120px minmax(0, 1fr) auto',
                    gap: 12,
                    alignItems: 'center',
                  }}
                >
                  <img
                    src={promotion.image || '/tienda/branding/logo.png'}
                    alt={promotion.title}
                    style={{
                      width: '120px',
                      height: '120px',
                      objectFit: 'cover',
                      borderRadius: 16,
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                    }}
                  />
                  <div>
                    <strong style={{ fontSize: 18 }}>{promotion.title}</strong>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                      <span className={`cfg-badge ${statusClass}`}>{getPromotionStatusLabel(promotion)}</span>
                      <span className={`cfg-badge ${promotion.active === false ? 'off' : ''}`}>
                        {promotion.active === false ? 'Oculta' : 'Visible'}
                      </span>
                    </div>
                    <div style={{ color: '#64748b', marginTop: 8, fontSize: 13, lineHeight: 1.6 }}>
                      <div>Inicio: {promotion.startsAt ? formatAdminDateTime(promotion.startsAt) : 'Inmediato'}</div>
                      <div>Finaliza: {promotion.endsAt ? formatAdminDateTime(promotion.endsAt) : 'Sin vencimiento'}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button type="button" className="cfg-button secondary" onClick={() => editPromotion(promotion)}>
                      Editar
                    </button>
                    <button type="button" className="cfg-button secondary" onClick={() => togglePromotion(promotion)}>
                      {promotion.active === false ? 'Activar' : 'Desactivar'}
                    </button>
                    <button type="button" className="cfg-button secondary" onClick={() => removePromotion(promotion)}>
                      Borrar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <form
        onSubmit={savePromotion}
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
          display: 'grid',
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 22 }}>Historia</h2>
        <input
          className="cfg-input"
          value={promotionForm.title}
          onChange={(event) => updatePromotionForm('title', event.target.value)}
          placeholder="Titulo corto de la historia"
        />
        <input
          className="cfg-input"
          value={promotionForm.image}
          onChange={(event) => updatePromotionForm('image', event.target.value)}
          placeholder="URL de la imagen o imagen cargada"
        />
        <input className="cfg-input" type="file" accept="image/*" onChange={handlePromotionImageFile} />
        <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
          La historia se ocultara sola al vencer. Puedes subir una imagen nueva o pegar una URL publica.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <select
            className="cfg-select"
            value={promotionForm.active ? 'activo' : 'inactivo'}
            onChange={(event) => updatePromotionForm('active', event.target.value === 'activo')}
          >
            <option value="activo">Visible</option>
            <option value="inactivo">Oculta</option>
          </select>
          <input
            className="cfg-input"
            type="number"
            min="0"
            step="1"
            value={promotionForm.sortOrder}
            onChange={(event) => updatePromotionForm('sortOrder', event.target.value)}
            placeholder="Orden"
          />
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Inicio de vigencia</span>
            <input
              className="cfg-input"
              type="datetime-local"
              value={promotionForm.startsAt}
              onChange={(event) => updatePromotionForm('startsAt', event.target.value)}
            />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Final de vigencia</span>
            <input
              className="cfg-input"
              type="datetime-local"
              value={promotionForm.endsAt}
              onChange={(event) => updatePromotionForm('endsAt', event.target.value)}
            />
          </label>
        </div>
        {promotionForm.image && (
          <img
            src={promotionForm.image}
            alt="Vista previa de historia"
            style={{
              width: '100%',
              maxHeight: 320,
              objectFit: 'cover',
              background: '#f1f5f9',
              borderRadius: 14,
              border: '1px solid #e2e8f0',
            }}
          />
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="submit" className="cfg-button" disabled={savingPromotion}>
            {savingPromotion ? 'Guardando...' : 'Guardar historia'}
          </button>
          <button type="button" className="cfg-button secondary" onClick={resetPromotionForm}>
            Nueva
          </button>
        </div>
      </form>
    </div>
  );
}

function ProductPromotionsManager({
  promotions,
  promotionForm,
  products,
  savingPromotion,
  cleaningPromotions,
  updatePromotionForm,
  savePromotion,
  editPromotion,
  togglePromotion,
  removePromotion,
  clearExpiredPromotions,
  resetPromotionForm,
}) {
  const [productSearch, setProductSearch] = useState('');
  const isCollection = promotionForm.type === 'collection';
  const selectedCodes = Array.isArray(promotionForm.productCodes) ? promotionForm.productCodes : [];
  const selectedCodeSet = useMemo(() => new Set(selectedCodes), [selectedCodes]);
  const productDiscounts = Array.isArray(promotionForm.productDiscounts)
    ? promotionForm.productDiscounts
    : [];
  const discountByCode = useMemo(
    () =>
      new Map(
        normalizeStoreProductDiscountAssignments(
          productDiscounts,
          selectedCodes,
          promotionForm.discountPct
        ).map((assignment) => [assignment.code, assignment.discountPct])
      ),
    [productDiscounts, promotionForm.discountPct, selectedCodes]
  );
  const normalizedSearch = String(productSearch || '').trim().toLowerCase();
  const activeCount = promotions.filter((promotion) => getStoreProductPromotionStatus(promotion) === 'active').length;
  const expiredCount = promotions.filter((promotion) => getStoreProductPromotionStatus(promotion) === 'expired').length;

  const filteredProducts = useMemo(() => {
    const source = Array.isArray(products) ? products : [];
    return source
      .filter((product) => {
        if (!normalizedSearch) {
          return true;
        }

        return [product.code, product.name, product.category, product.subcategory]
          .join(' ')
          .toLowerCase()
          .includes(normalizedSearch);
      })
      .slice(0, 120);
  }, [normalizedSearch, products]);

  const selectedProducts = useMemo(() => {
    const source = Array.isArray(products) ? products : [];
    const productByCode = new Map(
      source.map((product) => [String(product.code || '').trim(), product])
    );

    return selectedCodes.map((code) =>
      productByCode.get(code) || {
        code,
        name: 'Articulo fuera del catalogo actual',
      }
    );
  }, [products, selectedCodes]);

  const toggleProductCode = (code) => {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) {
      return;
    }

    const isSelected = selectedCodeSet.has(cleanCode);
    const nextCodes = isSelected
      ? selectedCodes.filter((entry) => entry !== cleanCode)
      : [...selectedCodes, cleanCode];
    const currentAssignments = normalizeStoreProductDiscountAssignments(
      productDiscounts,
      selectedCodes,
      promotionForm.discountPct
    );
    const nextDiscounts = isSelected
      ? currentAssignments.filter((assignment) => assignment.code !== cleanCode)
      : [
          ...currentAssignments,
          {
            code: cleanCode,
            discountPct: promotionForm.discountPct,
          },
        ];

    updatePromotionForm('productCodes', nextCodes);
    updatePromotionForm('productDiscounts', nextDiscounts);
  };

  const updateProductDiscount = (code, discountPct) => {
    const nextDiscounts = selectedCodes.map((selectedCode) => ({
      code: selectedCode,
      discountPct:
        selectedCode === code ? discountPct : discountByCode.get(selectedCode) ?? '',
    }));

    updatePromotionForm('productDiscounts', nextDiscounts);
  };

  const applyDefaultDiscountToSelected = () => {
    const discountPct = promotionForm.discountPct;
    updatePromotionForm(
      'productDiscounts',
      selectedCodes.map((code) => ({ code, discountPct }))
    );
  };

  return (
    <div
      className="cfg-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.2fr) minmax(380px, 0.8fr)',
        gap: 18,
        marginTop: 18,
        alignItems: 'start',
      }}
    >
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>Promociones especiales</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
              Organiza selecciones destacadas o descuentos por artículo para la tienda virtual.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'start' }}>
            <button type="button" className="cfg-button secondary" style={{ background: '#eef4ff', color: '#0044c5', boxShadow: 'none' }} onClick={() => editPromotion(
              promotions.find(p => p.id === CHRISTMAS_MENU_2026.id) || CHRISTMAS_MENU_2026
            )}>Menú Navideño</button>
            <span className="cfg-badge">{activeCount} activas</span>
            <span className={`cfg-badge ${expiredCount > 0 ? 'off' : ''}`}>{expiredCount} vencidas</span>
            <button
              type="button"
              className="cfg-button secondary"
              onClick={clearExpiredPromotions}
              disabled={cleaningPromotions}
            >
              {cleaningPromotions ? 'Limpiando...' : 'Borrar vencidas'}
            </button>
          </div>
        </div>

        {promotions.length === 0 ? (
          <div
            style={{
              padding: 28,
              border: '1px dashed #cbd5e1',
              borderRadius: 8,
              color: '#64748b',
              textAlign: 'center',
              fontWeight: 800,
            }}
          >
            No hay promociones especiales cargadas todavia.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {promotions.map((promotion) => {
              const status = getStoreProductPromotionStatus(promotion);
              const statusClass = status === 'active' ? '' : 'off';
              const discountRange = getStoreProductPromotionDiscountRange(promotion);
              const discountSummary = promotion.type === 'collection' ? 'Selección destacada · sin descuento' : discountRange.varies
                ? `${discountRange.minimum}% a ${discountRange.maximum}% por articulo`
                : `${discountRange.maximum}% de descuento`;
              const promotionDiscounts = normalizeStoreProductDiscountAssignments(
                promotion.productDiscounts,
                promotion.productCodes,
                promotion.discountPct
              );

              return (
                <div
                  key={promotion.id}
                  style={{
                    border: '1px solid #edf2f7',
                    borderRadius: 12,
                    padding: 14,
                    display: 'grid',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: 18 }}>{promotion.title}</strong>
                      <div style={{ color: '#0f172a', marginTop: 6, fontWeight: 900 }}>
                        {discountSummary}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <span className={`cfg-badge ${statusClass}`}>{getPromotionStatusLabel(promotion)}</span>
                      <span className={`cfg-badge ${promotion.active === false ? 'off' : ''}`}>
                        {promotion.active === false ? 'Oculta' : 'Visible'}
                      </span>
                      <span className="cfg-badge">{promotion.productCodes?.length || 0} articulos</span>
                    </div>
                  </div>
                  <div style={{ color: '#64748b', fontSize: 13, lineHeight: 1.6, fontWeight: 700 }}>
                    <div>Inicio: {promotion.startsAt ? formatAdminDateTime(promotion.startsAt) : 'Inmediato'}</div>
                    <div>Finaliza: {promotion.endsAt ? formatAdminDateTime(promotion.endsAt) : 'Sin vencimiento'}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    {promotionDiscounts.map((assignment) => (
                      <span
                        key={`${promotion.id}-${assignment.code}`}
                        style={{
                          border: '1px solid #dbeafe',
                          borderRadius: 8,
                          padding: '6px 8px',
                          background: '#eff6ff',
                          color: '#0b438b',
                          fontSize: 12,
                          fontWeight: 900,
                        }}
                      >
                        {assignment.code}{promotion.type !== 'collection' && ` · ${assignment.discountPct}%`}
                      </span>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button type="button" className="cfg-button secondary" onClick={() => editPromotion(promotion)}>
                      Editar
                    </button>
                    <button type="button" className="cfg-button secondary" onClick={() => togglePromotion(promotion)}>
                      {promotion.active === false ? 'Activar' : 'Desactivar'}
                    </button>
                    <button type="button" className="cfg-button secondary" onClick={() => removePromotion(promotion)}>
                      Borrar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <form
        onSubmit={savePromotion}
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
          display: 'grid',
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 22 }}>{isCollection ? 'Selección de productos' : 'Promocion especial'}</h2>
        <label style={{ display: 'grid', gap: 6 }}>
          <span>Tipo de campaña</span>
          <select className="cfg-select" value={promotionForm.type || 'discount'} onChange={event => updatePromotionForm('type', event.target.value)}>
            <option value="discount">Promoción con descuento</option>
            <option value="collection">Selección sin descuento</option>
          </select>
        </label>
        {isCollection && <>
          <p style={{ margin: 0, color: '#475569', lineHeight: 1.5 }}>Los productos conservan su precio. Podés guardar la lista vacía y agregar artículos después.</p>
          <label style={{ display: 'grid', gap: 6 }}><span>Diseño de la selección</span>
            <select className="cfg-select" value={promotionForm.theme || ''} onChange={event => updatePromotionForm('theme', event.target.value)}>
              <option value="">Diseño habitual</option><option value="christmas">Navidad: anuncio y adornos en la tienda</option>
            </select>
          </label>
        </>}
        <input
          className="cfg-input"
          value={promotionForm.title}
          onChange={(event) => updatePromotionForm('title', event.target.value)}
          placeholder="Titulo de promocion (opcional)"
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {!isCollection && <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Porcentaje inicial</span>
            <input
              className="cfg-input"
              type="number"
              min="1"
              max="100"
              step="0.01"
              value={promotionForm.discountPct}
              onChange={(event) => updatePromotionForm('discountPct', event.target.value)}
              placeholder="Ej. 10"
            />
          </label>}
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Orden</span>
            <input
              className="cfg-input"
              type="number"
              min="0"
              step="1"
              value={promotionForm.sortOrder}
              onChange={(event) => updatePromotionForm('sortOrder', event.target.value)}
              placeholder="Orden"
            />
          </label>
        </div>
        {!isCollection && <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
          El porcentaje inicial se asigna a los articulos nuevos. Luego puedes definir un porcentaje distinto para cada uno.
        </div>}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <select
            className="cfg-select"
            value={promotionForm.active ? 'activo' : 'inactivo'}
            onChange={(event) => updatePromotionForm('active', event.target.value === 'activo')}
          >
            <option value="activo">Visible</option>
            <option value="inactivo">Oculta</option>
          </select>
          <div style={{ alignSelf: 'center', color: '#64748b', fontWeight: 800 }}>
            {selectedProducts.length} articulos seleccionados
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Inicio de vigencia</span>
            <input
              className="cfg-input"
              type="datetime-local"
              value={promotionForm.startsAt}
              onChange={(event) => updatePromotionForm('startsAt', event.target.value)}
            />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Final de vigencia</span>
            <input
              className="cfg-input"
              type="datetime-local"
              value={promotionForm.endsAt}
              onChange={(event) => updatePromotionForm('endsAt', event.target.value)}
            />
          </label>
        </div>
        <input
          className="cfg-input"
          value={productSearch}
          onChange={(event) => setProductSearch(event.target.value)}
          placeholder="Buscar articulos por codigo, nombre o categoria"
        />
        {selectedProducts.length > 0 && (
          <div
            style={{
              display: 'grid',
              gap: 8,
              padding: 12,
              border: '1px solid #dbeafe',
              borderRadius: 12,
              background: '#f8fbff',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong style={{ color: '#0f172a' }}>{isCollection ? 'Artículos del menú' : 'Descuento por articulo'}</strong>
              {!isCollection && <button
                type="button"
                className="cfg-button secondary"
                style={{ padding: '8px 10px' }}
                onClick={applyDefaultDiscountToSelected}
                disabled={!promotionForm.discountPct}
              >
                Aplicar {promotionForm.discountPct || 0}% a todos
              </button>}
            </div>
            {selectedProducts.map((product) => (
              <div
                key={`selected-${product.code}`}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) minmax(82px, 112px) 42px',
                  gap: 8,
                  alignItems: 'center',
                  padding: '9px 0',
                  borderTop: '1px solid #e2e8f0',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>{product.name}</strong>
                  <span style={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>{product.code}</span>
                </div>
                {isCollection ? <span style={{ color: '#475569', fontSize: 12 }}>Precio vigente</span> : <label style={{ position: 'relative' }}>
                  <span
                    style={{
                      position: 'absolute',
                      width: 1,
                      height: 1,
                      padding: 0,
                      margin: -1,
                      overflow: 'hidden',
                      clip: 'rect(0, 0, 0, 0)',
                      whiteSpace: 'nowrap',
                      border: 0,
                    }}
                  >
                    Porcentaje para {product.name}
                  </span>
                  <input
                    className="cfg-input"
                    type="number"
                    min="1"
                    max="100"
                    step="0.01"
                    value={discountByCode.get(product.code) ?? ''}
                    onChange={(event) => updateProductDiscount(product.code, event.target.value)}
                    placeholder="%"
                    aria-label={`Porcentaje de descuento para ${product.name}`}
                    style={{ paddingRight: 28 }}
                  />
                  <span
                    aria-hidden="true"
                    style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', fontWeight: 900, color: '#64748b' }}
                  >
                    %
                  </span>
                </label>}
                <button
                  type="button"
                  className="cfg-button secondary"
                  onClick={() => toggleProductCode(product.code)}
                  aria-label={`Quitar ${product.name} de la promocion`}
                  style={{ width: 42, height: 42, padding: 0, color: '#b91c1c', fontSize: 20 }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div
          style={{
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            maxHeight: 340,
            overflow: 'auto',
            display: 'grid',
            gap: 0,
          }}
        >
          {filteredProducts.map((product) => {
            const checked = selectedCodeSet.has(product.code);

            return (
              <label
                key={product.code}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'auto minmax(0, 1fr)',
                  gap: 10,
                  alignItems: 'start',
                  padding: 10,
                  borderBottom: '1px solid #eef2f7',
                  background: checked ? '#eff6ff' : '#fff',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleProductCode(product.code)}
                  style={{ marginTop: 3 }}
                />
                <div>
                  <strong>{product.code} · {product.name}</strong>
                  <div style={{ color: '#64748b', fontWeight: 700, fontSize: 13 }}>
                    {product.category} / {product.subcategory} · {formatCurrencyAmount(product.price)}
                  </div>
                </div>
              </label>
            );
          })}
          {filteredProducts.length === 0 && (
            <div style={{ padding: 16, color: '#64748b', fontWeight: 800 }}>
              No encontramos articulos con ese filtro.
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="submit" className="cfg-button" disabled={savingPromotion}>
            {savingPromotion ? 'Guardando...' : isCollection ? 'Guardar selección' : 'Guardar promocion'}
          </button>
          <button type="button" className="cfg-button secondary" onClick={resetPromotionForm}>
            Nueva
          </button>
        </div>
      </form>
    </div>
  );
}

function PopupAdsManager({
  products = [],
  popupAds,
  popupAdForm,
  savingPopupAd,
  cleaningPopupAds,
  updatePopupAdForm,
  savePopupAd,
  editPopupAd,
  togglePopupAd,
  removePopupAd,
  handlePopupAdImageFile,
  clearExpiredPopupAds,
  resetPopupAdForm,
}) {
  const activeCount = popupAds.filter((popupAd) => getStorePopupAdStatus(popupAd) === 'active').length;
  const expiredCount = popupAds.filter((popupAd) => getStorePopupAdStatus(popupAd) === 'expired').length;

  return (
    <div
      className="cfg-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.2fr) minmax(360px, 0.8fr)',
        gap: 18,
        marginTop: 18,
        alignItems: 'start',
      }}
    >
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>Anuncios popup</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
              Solo un popup puede estar activo a la vez. Si el cliente tiene su popup de cupon vigente, este anuncio no se le mostrara.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'start' }}>
            <span className="cfg-badge">{activeCount} activo</span>
            <span className={`cfg-badge ${expiredCount > 0 ? 'off' : ''}`}>{expiredCount} vencidos</span>
            <button
              type="button"
              className="cfg-button secondary"
              onClick={clearExpiredPopupAds}
              disabled={cleaningPopupAds}
            >
              {cleaningPopupAds ? 'Limpiando...' : 'Borrar vencidos'}
            </button>
          </div>
        </div>

        {popupAds.length === 0 ? (
          <div
            style={{
              padding: 28,
              border: '1px dashed #cbd5e1',
              borderRadius: 8,
              color: '#64748b',
              textAlign: 'center',
              fontWeight: 800,
            }}
          >
            No hay anuncios popup cargados todavia.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {popupAds.map((popupAd) => {
              const status = getStorePopupAdStatus(popupAd);
              const statusClass = status === 'active' ? '' : 'off';

              return (
                <div
                  key={popupAd.id}
                  style={{
                    border: '1px solid #edf2f7',
                    borderRadius: 12,
                    padding: 12,
                    display: 'grid',
                    gridTemplateColumns: '120px minmax(0, 1fr) auto',
                    gap: 12,
                    alignItems: 'center',
                  }}
                >
                  <img
                    src={popupAd.image || '/tienda/branding/logo.png'}
                    alt={popupAd.title}
                    style={{
                      width: '120px',
                      height: '160px',
                      objectFit: 'cover',
                      borderRadius: 16,
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                    }}
                  />
                  <div>
                    <strong style={{ fontSize: 18 }}>{popupAd.title}</strong>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                      <span className={`cfg-badge ${statusClass}`}>{getPopupAdStatusLabel(popupAd)}</span>
                      <span className={`cfg-badge ${popupAd.active === false ? 'off' : ''}`}>
                        {popupAd.active === false ? 'Apagado' : 'Visible'}
                      </span>
                      <span className="cfg-badge">{Math.max(1, Number(popupAd.maxViewsPerUser || 1))} vistas</span>
                      {popupAd.oncePerDay && <span className="cfg-badge">Maximo una vez al dia</span>}
                    </div>
                    <div style={{ color: '#64748b', marginTop: 8, fontSize: 13, lineHeight: 1.6 }}>
                      <div>Inicio: {popupAd.startsAt ? formatAdminDateTime(popupAd.startsAt) : 'Inmediato'}</div>
                      <div>Finaliza: {popupAd.endsAt ? formatAdminDateTime(popupAd.endsAt) : 'Sin vencimiento'}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button type="button" className="cfg-button secondary" onClick={() => editPopupAd(popupAd)}>
                      Editar
                    </button>
                    <button type="button" className="cfg-button secondary" onClick={() => togglePopupAd(popupAd)}>
                      {popupAd.active === false ? 'Activar' : 'Desactivar'}
                    </button>
                    <button type="button" className="cfg-button secondary" onClick={() => removePopupAd(popupAd)}>
                      Borrar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <form
        onSubmit={savePopupAd}
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
          display: 'grid',
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 22 }}>Anuncio popup</h2>
        <input
          className="cfg-input"
          value={popupAdForm.title}
          onChange={(event) => updatePopupAdForm('title', event.target.value)}
          placeholder="Titulo interno del anuncio"
        />
        <input
          className="cfg-input"
          value={popupAdForm.image}
          onChange={(event) => updatePopupAdForm('image', event.target.value)}
          placeholder="URL de la imagen o imagen cargada"
        />
        <input className="cfg-input" type="file" accept="image/*" onChange={handlePopupAdImageFile} />
        <div style={{ display: 'grid', gap: 8 }}>
          <strong style={{ color: '#0f172a', fontSize: 14 }}>Boton del anuncio (opcional)</strong>
          <input
            className="cfg-input"
            value={popupAdForm.ctaLabel}
            onChange={(event) => updatePopupAdForm('ctaLabel', event.target.value)}
            placeholder="Ejemplo: Comprar Combos"
          />
          <label style={{ display: 'grid', gap: 6 }}>
            <span>Producto que abre el boton</span>
            <select className="cfg-select" value={popupAdForm.targetProductCode}
              onChange={event => updatePopupAdForm('targetProductCode', event.target.value)}>
              <option value="">Abrir una categoria</option>
              {products.map(product => <option key={product.code} value={product.code}>
                {product.name} · {product.code}
              </option>)}
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <input
              className="cfg-input"
              value={popupAdForm.targetCategory}
              onChange={(event) => updatePopupAdForm('targetCategory', event.target.value)}
              placeholder="Categoria: promociones"
            />
            <input
              className="cfg-input"
              value={popupAdForm.targetSubcategory}
              onChange={(event) => updatePopupAdForm('targetSubcategory', event.target.value)}
              placeholder="Subcategoria: Combos"
            />
          </div>
          <span style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>
            Si seleccionas un producto, abre su detalle y solo se muestra donde este disponible.
            Sin producto, abre la categoria indicada. Para Casero: "promociones" y "Combos".
          </span>
        </div>
        <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
          Se mostrara maximo las veces configuradas por cliente o por navegador. Si lo activas, los otros popups quedaran apagados automaticamente.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <select
            className="cfg-select"
            value={popupAdForm.active ? 'activo' : 'inactivo'}
            onChange={(event) => updatePopupAdForm('active', event.target.value === 'activo')}
          >
            <option value="activo">Visible</option>
            <option value="inactivo">Oculto</option>
          </select>
          <input
            className="cfg-input"
            type="number"
            min="1"
            step="1"
            value={popupAdForm.maxViewsPerUser}
            onChange={(event) => updatePopupAdForm('maxViewsPerUser', event.target.value)}
            placeholder="Veces por cliente"
            aria-label="Maximo de apariciones por cliente"
          />
        </div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
          <input type="checkbox" checked={popupAdForm.oncePerDay}
            onChange={event => {
              updatePopupAdForm('oncePerDay', event.target.checked);
              if (event.target.checked && !popupAdForm.dailyLimitStartedAt) {
                updatePopupAdForm('dailyLimitStartedAt', new Date().toISOString());
              }
            }} />
          Maximo una vez al dia (hora de Nicaragua)
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input
            className="cfg-input"
            type="number"
            min="0"
            step="1"
            value={popupAdForm.sortOrder}
            onChange={(event) => updatePopupAdForm('sortOrder', event.target.value)}
            placeholder="Orden"
          />
          <div
            style={{
              alignSelf: 'stretch',
              display: 'grid',
              placeItems: 'center',
              borderRadius: 12,
              border: '1px dashed #cbd5e1',
              color: '#475569',
              fontWeight: 800,
              fontSize: 13,
              textAlign: 'center',
              padding: '10px 12px',
            }}
          >
            Solo una activa a la vez
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Inicio de vigencia</span>
            <input
              className="cfg-input"
              type="datetime-local"
              value={popupAdForm.startsAt}
              onChange={(event) => updatePopupAdForm('startsAt', event.target.value)}
            />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontWeight: 800, color: '#0f172a' }}>Final de vigencia</span>
            <input
              className="cfg-input"
              type="datetime-local"
              value={popupAdForm.endsAt}
              onChange={(event) => updatePopupAdForm('endsAt', event.target.value)}
            />
          </label>
        </div>
        {popupAdForm.image && (
          <img
            src={popupAdForm.image}
            alt="Vista previa de popup"
            style={{
              width: '100%',
              maxHeight: 420,
              objectFit: 'contain',
              background: '#f1f5f9',
              borderRadius: 14,
              border: '1px solid #e2e8f0',
            }}
          />
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="submit" className="cfg-button" disabled={savingPopupAd}>
            {savingPopupAd ? 'Guardando...' : 'Guardar popup'}
          </button>
          <button type="button" className="cfg-button secondary" onClick={resetPopupAdForm}>
            Nuevo
          </button>
        </div>
      </form>
    </div>
  );
}

function CouponsManager({
  coupons,
  couponsUnlocked,
  couponPin,
  couponForm,
  savingCoupon,
  welcomeCouponCampaign,
  savingWelcomeCouponCampaign,
  storeUsers,
  storeOrders,
  setCouponPin,
  unlockCoupons,
  updateCouponForm,
  saveCoupon,
  saveWelcomeCouponCampaignConfig,
  editCoupon,
  toggleCoupon,
  resetCouponForm,
}) {
  const [campaignDraft, setCampaignDraft] = useState(() => ({
    limit: String(welcomeCouponCampaign?.limit || ''),
    amount: String(welcomeCouponCampaign?.amount || ''),
    minimumPurchase: String(welcomeCouponCampaign?.minimumPurchase || ''),
    active: welcomeCouponCampaign?.active !== false,
  }));
  const [archivedCouponUsageByUser, setArchivedCouponUsageByUser] = useState({});

  useEffect(() => {
    setCampaignDraft({
      limit: String(welcomeCouponCampaign?.limit || ''),
      amount: String(welcomeCouponCampaign?.amount || ''),
      minimumPurchase: String(welcomeCouponCampaign?.minimumPurchase || ''),
      active: welcomeCouponCampaign?.active !== false,
    });
  }, [
    welcomeCouponCampaign?.active,
    welcomeCouponCampaign?.amount,
    welcomeCouponCampaign?.limit,
    welcomeCouponCampaign?.minimumPurchase,
  ]);

  const formatCouponValue = (coupon) =>
    coupon.type === 'amount' ? `C$ ${Number(coupon.value || 0).toFixed(2)}` : `${Number(coupon.value || 0)}%`;
  const normalizeOrderStatusText = (value = '') =>
    String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const isCanceledWelcomeOrder = (order = {}) => {
    const status = normalizeOrderStatusText(order?.estado || '');
    return status.includes('cancel') || status.includes('anulad');
  };
  const isDeliveredWelcomeOrder = (order = {}) =>
    normalizeOrderStatusText(order?.estado || '').includes('entregado');
  const getOrderTimestamp = (order = {}) =>
    Math.max(0, Number(order?.timestamp || 0), Number(order?.timestampIngresoMs || 0));
  const getWelcomeCouponStatusMeta = (status = 'available') => {
    if (status === 'used') {
      return { label: 'Canjeado', tone: '#065f46', background: '#dcfce7' };
    }

    if (status === 'reserved') {
      return { label: 'En pedido', tone: '#1d4ed8', background: '#dbeafe' };
    }

    if (status === 'claimed') {
      return { label: 'Activado', tone: '#92400e', background: '#fef3c7' };
    }

    if (status === 'expired') {
      return { label: 'Vencido', tone: '#991b1b', background: '#fee2e2' };
    }

    return { label: 'Disponible', tone: '#475569', background: '#e2e8f0' };
  };
  const formatCouponUsageLimit = (coupon) => {
    const limit = Math.max(0, Math.trunc(Number(coupon.maxUsesPerUser || 0)));
    if (limit <= 0) {
      return 'Sin limite por usuario';
    }

    return limit === 1 ? '1 uso por usuario' : `${limit} usos por usuario`;
  };
  const campaignAssignments = useMemo(
    () =>
      Object.entries(welcomeCouponCampaign?.assignments || {})
        .map(([userKey, assignment]) => ({
          userKey,
          ...assignment,
        }))
        .sort((left, right) => Number(right.assignedAt || 0) - Number(left.assignedAt || 0)),
    [welcomeCouponCampaign?.assignments]
  );

  useEffect(() => {
    let cancelled = false;
    const userKeys = campaignAssignments
      .map((assignment) => String(assignment.userKey || '').trim())
      .filter(Boolean);

    if (userKeys.length === 0) {
      setArchivedCouponUsageByUser({});
      return undefined;
    }

    Promise.all(
      userKeys.map(async (userKey) => {
        try {
          const snapshot = await get(ref(database, `${STORE_COUPON_ARCHIVE_USAGE_PATH}/${userKey}`));
          const value = snapshot.val();
          return [
            userKey,
            value && typeof value === 'object' ? value : {},
          ];
        } catch (error) {
          console.error(`No se pudo cargar el uso archivado del cupon para ${userKey}:`, error);
          return [userKey, {}];
        }
      })
    ).then((entries) => {
      if (cancelled) {
        return;
      }

      setArchivedCouponUsageByUser(
        entries.reduce((accumulator, [userKey, counts]) => {
          accumulator[userKey] = counts;
          return accumulator;
        }, {})
      );
    });

    return () => {
      cancelled = true;
    };
  }, [campaignAssignments]);

  const storeUsersByKey = useMemo(
    () =>
      (storeUsers || []).reduce((accumulator, user) => {
        const userKey = String(user?.key || '').trim();
        if (userKey) {
          accumulator[userKey] = user;
        }
        return accumulator;
      }, {}),
    [storeUsers]
  );
  const welcomeCouponOrdersByUser = useMemo(() => {
    const map = new Map();

    (storeOrders || []).forEach((order) => {
      if (!isStoreWelcomeCouponCoupon(order?.cupon || {}) && !isStoreWelcomeCouponCode(order?.cupon?.code)) {
        return;
      }

      const userKey = String(order?.storeUserKey || '').trim();
      if (!userKey) {
        return;
      }

      if (!map.has(userKey)) {
        map.set(userKey, []);
      }

      map.get(userKey).push(order);
    });

    map.forEach((orders, userKey) => {
      map.set(
        userKey,
        [...orders].sort((left, right) => getOrderTimestamp(right) - getOrderTimestamp(left))
      );
    });

    return map;
  }, [storeOrders]);
  const campaignAssignmentRows = useMemo(
    () =>
      campaignAssignments.map((assignment) => {
        const storeUser = storeUsersByKey[assignment.userKey] || {};
        const welcomeCoupon = normalizeStoreWelcomeCoupon(storeUser?.welcomeCoupon);
        const userOrders = welcomeCouponOrdersByUser.get(assignment.userKey) || [];
        const deliveredOrder = userOrders.find((order) => isDeliveredWelcomeOrder(order) && !isCanceledWelcomeOrder(order)) || null;
        const pendingOrder = userOrders.find((order) => !isCanceledWelcomeOrder(order) && !isDeliveredWelcomeOrder(order)) || null;
        const canceledOrders = userOrders.filter((order) => isCanceledWelcomeOrder(order));
        const archivedUsageMap =
          archivedCouponUsageByUser[String(assignment.userKey || '').trim()] &&
          typeof archivedCouponUsageByUser[String(assignment.userKey || '').trim()] === 'object'
            ? archivedCouponUsageByUser[String(assignment.userKey || '').trim()]
            : {};
        const archivedUsageEntries = Object.entries(archivedUsageMap || {});
        const couponCode = String(
          welcomeCoupon?.coupon?.code ||
            deliveredOrder?.cupon?.code ||
            pendingOrder?.cupon?.code ||
            canceledOrders[0]?.cupon?.code ||
            archivedUsageEntries[0]?.[0] ||
            ''
        ).trim();
        const archivedUsageCount = couponCode
          ? Number(archivedUsageMap[normalizeCouponCode(couponCode)] || 0)
          : archivedUsageEntries.reduce((sum, [, value]) => sum + Number(value || 0), 0);
        const usedCount = Math.max(deliveredOrder ? 1 : 0, archivedUsageCount);
        const effectiveStatus = deliveredOrder || archivedUsageCount > 0
          ? 'used'
          : pendingOrder
            ? 'reserved'
            : getStoreWelcomeCouponEffectiveStatus(welcomeCoupon, usedCount);
        const lastOrder = deliveredOrder || pendingOrder || canceledOrders[0] || null;
        const statusMeta = getWelcomeCouponStatusMeta(effectiveStatus);

        return {
          ...assignment,
          nombre: storeUser?.nombre || assignment.customerName || 'Cliente sin nombre',
          telefono: storeUser?.telefono || assignment.phoneSuffix || '',
          codigoCliente: storeUser?.codigo || '',
          couponCode,
          welcomeCoupon,
          userOrders,
          usedCount,
          deliveredOrder,
          pendingOrder,
          canceledOrders,
          archivedUsageCount,
          archiveOnlyUsed: !deliveredOrder && archivedUsageCount > 0,
          canceledCount: canceledOrders.length,
          effectiveStatus,
          statusMeta,
          claimedAt: Math.max(0, Number(welcomeCoupon?.claimedAt || 0)),
          usedAt: Math.max(
            0,
            Number(welcomeCoupon?.usedAt || 0),
            Number(deliveredOrder?.timestamp || 0),
            Number(deliveredOrder?.timestampIngresoMs || 0)
          ),
          lastOrder,
        };
      }),
    [archivedCouponUsageByUser, campaignAssignments, storeUsersByKey, welcomeCouponOrdersByUser]
  );
  const assignedCount = Math.max(0, Number(welcomeCouponCampaign?.assignedCount || 0));
  const campaignLimit = Math.max(0, Number(welcomeCouponCampaign?.limit || 0));
  const remainingCount = Math.max(0, campaignLimit - assignedCount);
  const claimedCount = campaignAssignmentRows.filter((row) => row.claimedAt > 0).length;
  const redeemedCount = campaignAssignmentRows.filter((row) => row.effectiveStatus === 'used').length;
  const reservedCount = campaignAssignmentRows.filter((row) => row.effectiveStatus === 'reserved').length;
  const expiredCount = campaignAssignmentRows.filter((row) => row.effectiveStatus === 'expired').length;
  const availableCount = campaignAssignmentRows.filter((row) => row.effectiveStatus === 'available').length;
  const canceledUseCount = campaignAssignmentRows.filter((row) => row.canceledCount > 0).length;
  const redeemedRows = useMemo(
    () =>
      campaignAssignmentRows
        .filter((row) => row.effectiveStatus === 'used')
        .sort((left, right) => Number(right.usedAt || 0) - Number(left.usedAt || 0)),
    [campaignAssignmentRows]
  );
  const handleSaveCampaign = async (event) => {
    event.preventDefault();
    const nextLimit = Math.max(assignedCount, 1, Math.trunc(Number(campaignDraft.limit || 0)));
    await saveWelcomeCouponCampaignConfig({
      limit: nextLimit,
      amount: Math.max(0, Number(campaignDraft.amount || 0)),
      minimumPurchase: Math.max(0, Number(campaignDraft.minimumPurchase || 0)),
      active: campaignDraft.active !== false,
    });
  };

  if (!couponsUnlocked) {
    return (
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 18,
          marginTop: 18,
          maxWidth: 520,
        }}
      >
        <div className="cfg-badge off">Acceso protegido</div>
        <h2 style={{ margin: '12px 0 6px', fontSize: 22 }}>Entrar a cupones</h2>
        <p style={{ margin: '0 0 14px', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
          Ingresa el PIN administrativo para crear o editar cupones de la tienda virtual.
        </p>
        <form onSubmit={unlockCoupons} style={{ display: 'grid', gap: 10 }}>
          <input
            className="cfg-input"
            type="password"
            inputMode="numeric"
            value={couponPin}
            onChange={(event) => setCouponPin(event.target.value)}
            placeholder="PIN"
          />
          <button type="submit" className="cfg-button">
            Entrar
          </button>
        </form>
      </section>
    );
  }

  return (
    <div
      className="cfg-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.35fr) minmax(340px, 0.85fr)',
        gap: 18,
        marginTop: 18,
        alignItems: 'start',
      }}
    >
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>Cupones activos</h2>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700 }}>
              El cliente escribe el codigo en el checkout de la tienda.
            </p>
          </div>
          <strong>{coupons.length} cupones</strong>
        </div>

        {coupons.length === 0 ? (
          <div
            style={{
              padding: 28,
              border: '1px dashed #cbd5e1',
              borderRadius: 8,
              color: '#64748b',
              textAlign: 'center',
              fontWeight: 800,
            }}
          >
            No hay cupones creados todavia.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {coupons.map((coupon) => (
              <div
                key={coupon.code}
                style={{
                  border: '1px solid #edf2f7',
                  borderRadius: 8,
                  padding: 12,
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) auto',
                  gap: 12,
                  alignItems: 'center',
                }}
              >
                <div>
                  <strong style={{ fontSize: 18 }}>{coupon.code}</strong>
                  <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                    {coupon.title || 'Cupon sin descripcion'} | {formatCouponValue(coupon)}
                  </div>
                  <div style={{ color: '#94a3b8', marginTop: 4, fontSize: 13 }}>
                    Minimo: C$ {Number(coupon.minimum || 0).toFixed(2)}
                    {` | ${formatCouponUsageLimit(coupon)}`}
                    {coupon.notes ? ` | ${coupon.notes}` : ''}
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <span className={`cfg-badge ${coupon.active === false ? 'off' : ''}`}>
                      {coupon.active === false ? 'Inactivo' : 'Activo'}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button type="button" className="cfg-button secondary" onClick={() => editCoupon(coupon)}>
                    Editar
                  </button>
                  <button type="button" className="cfg-button secondary" onClick={() => toggleCoupon(coupon)}>
                    {coupon.active === false ? 'Activar' : 'Desactivar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div
          style={{
            marginTop: 18,
            borderTop: '1px solid #e2e8f0',
            paddingTop: 18,
            display: 'grid',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 22 }}>Campana de bienvenida</h2>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700, lineHeight: 1.5 }}>
                Aqui controlas cuantos usuarios nuevos reciben el cupon automatico, cuantos ya se otorgaron y cuantos cupos siguen disponibles.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className={`cfg-badge ${welcomeCouponCampaign?.active === false ? 'off' : ''}`}>
                {welcomeCouponCampaign?.active === false ? 'Inactiva' : 'Activa'}
              </span>
              <span className="cfg-badge">Otorgados: {assignedCount}</span>
              <span className={`cfg-badge ${remainingCount <= 0 ? 'off' : ''}`}>Faltan: {remainingCount}</span>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 10,
            }}
          >
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Limite actual</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{campaignLimit}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Monto</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>C$ {Number(welcomeCouponCampaign?.amount || 0).toFixed(2)}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Compra minima</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>C$ {Number(welcomeCouponCampaign?.minimumPurchase || 0).toFixed(2)}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Restantes</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{remainingCount}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Activados</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{claimedCount}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Usados en pedido</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{redeemedCount}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>En pedido</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{reservedCount}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Disponibles</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{availableCount}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Vencidos</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{expiredCount}</div>
            </div>
            <div style={{ border: '1px solid #edf2f7', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
              <div style={{ color: '#64748b', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Intentos cancelados</div>
              <div style={{ marginTop: 6, fontWeight: 900, fontSize: 22 }}>{canceledUseCount}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 18 }}>Clientes que ya usaron el cupon C$200 en un pedido entregado</strong>
            {redeemedRows.length === 0 ? (
              <div
                style={{
                  padding: 18,
                  borderRadius: 12,
                  border: '1px dashed #cbd5e1',
                  color: '#64748b',
                  fontWeight: 800,
                  textAlign: 'center',
                }}
              >
                Todavia no hay clientes que hayan usado el cupon de bienvenida en un pedido entregado.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {redeemedRows.map((row) => (
                  <div
                    key={`redeemed-${row.userKey}`}
                    style={{
                      border: '1px solid #dcfce7',
                      borderRadius: 12,
                      padding: 12,
                      background: '#f0fdf4',
                      display: 'grid',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <strong style={{ color: '#14532d' }}>
                        {row.nombre} {row.telefono ? `| ${row.telefono}` : ''}
                      </strong>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          borderRadius: 999,
                          padding: '4px 10px',
                          fontSize: 12,
                          fontWeight: 900,
                          color: row.statusMeta.tone,
                          background: row.statusMeta.background,
                        }}
                      >
                        {row.statusMeta.label}
                      </span>
                    </div>
                    <div style={{ color: '#166534', fontSize: 13, fontWeight: 700 }}>
                      Codigo: {row.couponCode || '-'}
                      {row.codigoCliente ? ` | Cliente SICAR: ${row.codigoCliente}` : ''}
                    </div>
                    <div style={{ color: '#166534', fontSize: 13 }}>
                      Pedido: {row.deliveredOrder ? `#${formatOrderNumber(row.deliveredOrder)}` : row.archiveOnlyUsed ? 'Historial archivado' : '-'}
                      {row.usedAt ? ` | ${formatAdminDateTime(row.usedAt)}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 18 }}>Detalle de cupones otorgados</strong>
            {campaignAssignmentRows.length === 0 ? (
              <div
                style={{
                  padding: 18,
                  borderRadius: 12,
                  border: '1px dashed #cbd5e1',
                  color: '#64748b',
                  fontWeight: 800,
                  textAlign: 'center',
                }}
              >
                Aun no se ha otorgado ningun cupon de bienvenida.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {campaignAssignmentRows.map((assignment) => (
                  <div
                    key={`${assignment.userKey}-${assignment.slotNumber}`}
                    style={{
                      border: '1px solid #edf2f7',
                      borderRadius: 12,
                      padding: 12,
                      display: 'grid',
                      gridTemplateColumns: 'auto minmax(0, 1fr)',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 999,
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 900,
                      }}
                    >
                      {String(assignment.slotNumber || '').padStart(2, '0')}
                    </div>
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 10,
                          flexWrap: 'wrap',
                          alignItems: 'center',
                        }}
                      >
                        <div style={{ fontWeight: 900, color: '#0f172a' }}>
                          {assignment.nombre} {assignment.telefono ? `| Tel. ${assignment.telefono}` : ''}
                        </div>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            borderRadius: 999,
                            padding: '4px 10px',
                            fontSize: 12,
                            fontWeight: 900,
                            color: assignment.statusMeta.tone,
                            background: assignment.statusMeta.background,
                          }}
                        >
                          {assignment.statusMeta.label}
                        </span>
                      </div>
                      <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>
                        {assignment.userKey}
                        {assignment.assignedAt ? ` | ${formatAdminDateTime(assignment.assignedAt)}` : ''}
                      </div>
                      <div style={{ color: '#475569', fontSize: 13, marginTop: 6, display: 'grid', gap: 4 }}>
                        <div>
                          Codigo: {assignment.couponCode || '-'}
                          {assignment.codigoCliente ? ` | Cliente SICAR: ${assignment.codigoCliente}` : ''}
                        </div>
                        {assignment.claimedAt ? (
                          <div>Activado: {formatAdminDateTime(assignment.claimedAt)}</div>
                        ) : null}
                        {assignment.usedAt ? (
                          <div>Usado: {formatAdminDateTime(assignment.usedAt)}</div>
                        ) : null}
                        {assignment.archiveOnlyUsed ? (
                          <div>Uso archivado detectado: {assignment.archivedUsageCount} canje(s) en historial.</div>
                        ) : null}
                        {assignment.pendingOrder ? (
                          <div>
                            Pedido pendiente: #{formatOrderNumber(assignment.pendingOrder)} | Estado:{' '}
                            {assignment.pendingOrder.estado}
                          </div>
                        ) : null}
                        {assignment.deliveredOrder ? (
                          <div>
                            Ultimo pedido con cupón: #{formatOrderNumber(assignment.deliveredOrder)} | Estado:{' '}
                            {assignment.deliveredOrder.estado}
                          </div>
                        ) : null}
                        {assignment.canceledCount > 0 ? (
                          <div>Intentos cancelados: {assignment.canceledCount}</div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <div style={{ display: 'grid', gap: 18 }}>
        <form
          onSubmit={handleSaveCampaign}
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 8,
            padding: 16,
            display: 'grid',
            gap: 10,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 22 }}>Editar campana de bienvenida</h2>
          <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
            Si quieres agregar mas cupos, aumenta el limite total. El sistema nunca dejara el limite por debajo de los cupones ya otorgados.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              className="cfg-input"
              type="number"
              min="1"
              step="1"
              value={campaignDraft.limit}
              onChange={(event) => setCampaignDraft((current) => ({ ...current, limit: event.target.value }))}
              placeholder="Limite total de cupones"
            />
            <select
              className="cfg-select"
              value={campaignDraft.active ? 'activo' : 'inactivo'}
              onChange={(event) =>
                setCampaignDraft((current) => ({ ...current, active: event.target.value === 'activo' }))
              }
            >
              <option value="activo">Activa</option>
              <option value="inactivo">Inactiva</option>
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              className="cfg-input"
              type="number"
              min="0"
              step="0.01"
              value={campaignDraft.amount}
              onChange={(event) => setCampaignDraft((current) => ({ ...current, amount: event.target.value }))}
              placeholder="Monto del cupon"
            />
            <input
              className="cfg-input"
              type="number"
              min="0"
              step="0.01"
              value={campaignDraft.minimumPurchase}
              onChange={(event) =>
                setCampaignDraft((current) => ({ ...current, minimumPurchase: event.target.value }))
              }
              placeholder="Compra minima"
            />
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="submit" className="cfg-button" disabled={savingWelcomeCouponCampaign}>
              {savingWelcomeCouponCampaign ? 'Guardando...' : 'Guardar campana'}
            </button>
            <button
              type="button"
              className="cfg-button secondary"
              onClick={() =>
                setCampaignDraft({
                  limit: String(welcomeCouponCampaign?.limit || ''),
                  amount: String(welcomeCouponCampaign?.amount || ''),
                  minimumPurchase: String(welcomeCouponCampaign?.minimumPurchase || ''),
                  active: welcomeCouponCampaign?.active !== false,
                })
              }
            >
              Restaurar valores
            </button>
          </div>
        </form>

        <form
          onSubmit={saveCoupon}
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 8,
            padding: 16,
            display: 'grid',
            gap: 10,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 22 }}>Cupon</h2>
          <input
            className="cfg-input"
            value={couponForm.code}
            onChange={(event) => updateCouponForm('code', event.target.value.toUpperCase())}
            placeholder="Codigo. Ej: GRANADA10"
          />
          <input
            className="cfg-input"
            value={couponForm.title}
            onChange={(event) => updateCouponForm('title', event.target.value)}
            placeholder="Descripcion corta"
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <select
              className="cfg-select"
              value={couponForm.type}
              onChange={(event) => updateCouponForm('type', event.target.value)}
            >
              <option value="percent">Porcentaje</option>
              <option value="amount">Monto fijo</option>
            </select>
            <select
              className="cfg-select"
              value={couponForm.active ? 'activo' : 'inactivo'}
              onChange={(event) => updateCouponForm('active', event.target.value === 'activo')}
            >
              <option value="activo">Activo</option>
              <option value="inactivo">Inactivo</option>
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              className="cfg-input"
              type="number"
              min="0"
              step="0.01"
              value={couponForm.value}
              onChange={(event) => updateCouponForm('value', event.target.value)}
              placeholder={couponForm.type === 'amount' ? 'Monto C$' : 'Porcentaje'}
            />
            <input
              className="cfg-input"
              type="number"
              min="0"
              step="0.01"
              value={couponForm.minimum}
              onChange={(event) => updateCouponForm('minimum', event.target.value)}
              placeholder="Minimo de compra"
            />
          </div>
          <input
            className="cfg-input"
            type="number"
            min="0"
            step="1"
            value={couponForm.maxUsesPerUser}
            onChange={(event) => updateCouponForm('maxUsesPerUser', event.target.value)}
            placeholder="Usos maximos por usuario (0 = sin limite)"
          />
          <textarea
            className="cfg-textarea"
            value={couponForm.notes}
            onChange={(event) => updateCouponForm('notes', event.target.value)}
            placeholder="Notas internas"
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="submit" className="cfg-button" disabled={savingCoupon}>
              {savingCoupon ? 'Guardando...' : 'Guardar cupon'}
            </button>
            <button type="button" className="cfg-button secondary" onClick={resetCouponForm}>
              Nuevo
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function UsersManager({
  currentUsername,
  usersTab,
  setUsersTab,
  kitchenUser,
  kitchenForm,
  updateKitchenForm,
  saveKitchenAccess,
  savingKitchen,
  storeUsers,
  filteredStoreUsers,
  userSearch,
  setUserSearch,
  passwordForms,
  updatePasswordForm,
  saveClientPassword,
  savingPasswordKey,
  drivers,
  driverForm,
  savingDriver,
  updateDriverForm,
  saveDeliveryDriver,
  editDriver,
  linkDriverToUser,
  toggleDriver,
  resetDriverForm,
  startNewDriverForm,
}) {
  return (
    <section
      style={{
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 8,
        padding: 16,
        marginTop: 18,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>Equipo y accesos</h2>
          <p style={{ margin: '4px 0 0', color: '#64748b', fontWeight: 700 }}>
            Administrá preparadores, entregadores y accesos del equipo.
          </p>
        </div>
        <div className="cfg-tabs" style={{ marginTop: 0 }}>
          <button
            type="button"
            className={`cfg-tab ${usersTab === 'administrativo' ? 'active' : ''}`}
            onClick={() => setUsersTab('administrativo')}
          >
            Administrativo
          </button>
          <button
            type="button"
            className={`cfg-tab ${usersTab === 'cocina' ? 'active' : ''}`}
            onClick={() => setUsersTab('cocina')}
          >
            Acceso Cocina
          </button>
          <button
            type="button"
            className={`cfg-tab ${usersTab === 'preparadores' ? 'active' : ''}`}
            onClick={() => setUsersTab('preparadores')}
          >
            Preparadores
          </button>
          <button
            type="button"
            className={`cfg-tab ${usersTab === 'entregadores' ? 'active' : ''}`}
            onClick={() => setUsersTab('entregadores')}
          >
            Entregadores
          </button>
        </div>
      </div>

      {usersTab === 'administrativo' ? (
        <div
          style={{
            marginTop: 18,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 14,
          }}
        >
          <div
            style={{
              border: '1px solid #edf2f7',
              borderRadius: 8,
              padding: 16,
              background: '#f8fafc',
            }}
          >
            <div className="cfg-badge">Administrativo</div>
            <h3 style={{ margin: '12px 0 4px', fontSize: 20 }}>Panel interno</h3>
            <p style={{ margin: 0, color: '#64748b', lineHeight: 1.5, fontWeight: 700 }}>
              Este espacio queda separado para los usuarios del sistema administrativo.
            </p>
            <div style={{ marginTop: 14, color: '#0f172a', fontWeight: 900 }}>
              Usuario actual: {currentUsername || 'Administrador'}
            </div>
          </div>
          <div
            style={{
              border: '1px dashed #cbd5e1',
              borderRadius: 8,
              padding: 16,
              background: '#fff',
              color: '#64748b',
              lineHeight: 1.5,
              fontWeight: 700,
            }}
          >
            El directorio de consumidores se gestiona desde el modulo Clientes. Los roles y permisos
            administrativos siguen siendo validados por la autoridad actual del backend.
          </div>
        </div>
      ) : usersTab === 'preparadores' ? (
        <KitchenStaffAdminSection currentUsername={currentUsername} />
      ) : usersTab === 'cocina' ? (
        <div
          style={{
            marginTop: 18,
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(320px, 0.8fr)',
            gap: 14,
            alignItems: 'start',
          }}
        >
          <div
            style={{
              border: '1px solid #edf2f7',
              borderRadius: 8,
              padding: 16,
              background: '#f8fafc',
            }}
          >
            <div className={`cfg-badge ${kitchenUser.active === false ? 'off' : ''}`}>
              {kitchenUser.active === false ? 'Inactivo' : 'Activo'}
            </div>
            <h3 style={{ margin: '12px 0 4px', fontSize: 20 }}>Acceso unico para Cocina</h3>
            <p style={{ margin: 0, color: '#64748b', lineHeight: 1.5, fontWeight: 700 }}>
              Este es el unico usuario general para entrar al modulo Cocina. Todos los carniceros
              usan estas credenciales para ver y preparar pedidos.
            </p>
            <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
              <div style={{ color: '#0f172a', fontWeight: 900 }}>
                Usuario actual: {kitchenUser.username || 'cocina'}
              </div>
              <div style={{ color: '#64748b', fontWeight: 800 }}>
                Nombre visible: {kitchenUser.displayName || 'Cocina'}
              </div>
              <span className={`cfg-badge ${kitchenUser.hasPassword ? '' : 'off'}`}>
                {kitchenUser.hasPassword ? 'Con contrasena configurada' : 'Sin contrasena configurada'}
              </span>
            </div>
          </div>

          <form
            onSubmit={saveKitchenAccess}
            style={{
              border: '1px solid #edf2f7',
              borderRadius: 8,
              padding: 16,
              background: '#fff',
              display: 'grid',
              gap: 10,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 20 }}>Crear / editar usuario Cocina</h3>
            <input
              className="cfg-input"
              value={kitchenForm.username}
              onChange={(event) => updateKitchenForm('username', event.target.value.toLowerCase())}
              placeholder="Usuario. Ej: cocina"
            />
            <input
              className="cfg-input"
              value={kitchenForm.displayName}
              onChange={(event) => updateKitchenForm('displayName', event.target.value)}
              placeholder="Nombre visible"
            />
            <select
              className="cfg-select"
              value={kitchenForm.active ? 'activo' : 'inactivo'}
              onChange={(event) => updateKitchenForm('active', event.target.value === 'activo')}
            >
              <option value="activo">Activo</option>
              <option value="inactivo">Inactivo</option>
            </select>
            <input
              className="cfg-input"
              type="password"
              value={kitchenForm.password}
              onChange={(event) => updateKitchenForm('password', event.target.value)}
              placeholder={kitchenUser.hasPassword ? 'Nueva contrasena opcional' : 'Contrasena inicial'}
            />
            <input
              className="cfg-input"
              type="password"
              value={kitchenForm.confirmPassword}
              onChange={(event) => updateKitchenForm('confirmPassword', event.target.value)}
              placeholder="Confirmar contrasena"
            />
            <div style={{ color: '#64748b', fontSize: 13, fontWeight: 700, lineHeight: 1.45 }}>
              Si ya existe una contrasena y dejas estos campos vacios, se mantiene la actual.
            </div>
            <button type="submit" className="cfg-button" disabled={savingKitchen}>
              {savingKitchen ? 'Guardando...' : 'Guardar usuario Cocina'}
            </button>
          </form>
        </div>
      ) : usersTab === 'clientes' ? (
        <div style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <input
              className="cfg-input"
              value={userSearch}
              onChange={(event) => setUserSearch(event.target.value)}
              placeholder="Buscar cliente por nombre, telefono o codigo"
              style={{ maxWidth: 420 }}
            />
            <strong>{filteredStoreUsers.length} de {storeUsers.length} clientes</strong>
          </div>

          {filteredStoreUsers.length === 0 ? (
            <div
              style={{
                padding: 28,
                border: '1px dashed #cbd5e1',
                borderRadius: 8,
                color: '#64748b',
                textAlign: 'center',
                fontWeight: 800,
              }}
            >
              No hay clientes de tienda virtual para mostrar.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {filteredStoreUsers.map((user) => {
                const passwordForm = passwordForms[user.key] || {};
                return (
                  <form
                    key={user.key}
                    onSubmit={(event) => saveClientPassword(event, user)}
                    style={{
                      border: '1px solid #edf2f7',
                      borderRadius: 8,
                      padding: 14,
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                      gap: 14,
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 17 }}>{user.nombre || 'Cliente sin nombre'}</strong>
                      <div style={{ color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                        {user.telefono || 'Sin telefono'} {user.codigo ? `| ${user.codigo}` : ''}
                      </div>
                      <div style={{ color: '#94a3b8', marginTop: 4, fontSize: 13 }}>
                        {user.direccion || 'Sin direccion guardada'}
                      </div>
                      <div style={{ marginTop: 8 }}>
                        <span className={`cfg-badge ${user.hasPassword ? '' : 'off'}`}>
                          {user.hasPassword ? 'Con contrasena' : 'Sin contrasena'}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gap: 8 }}>
                      <input
                        className="cfg-input"
                        type="password"
                        value={passwordForm.password || ''}
                        onChange={(event) => updatePasswordForm(user.key, 'password', event.target.value)}
                        placeholder="Nueva contrasena"
                      />
                      <input
                        className="cfg-input"
                        type="password"
                        value={passwordForm.confirmPassword || ''}
                        onChange={(event) => updatePasswordForm(user.key, 'confirmPassword', event.target.value)}
                        placeholder="Confirmar contrasena"
                      />
                      <button type="submit" className="cfg-button" disabled={savingPasswordKey === user.key}>
                        {savingPasswordKey === user.key ? 'Actualizando...' : 'Cambiar contrasena'}
                      </button>
                    </div>
                  </form>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div style={{ marginTop: 18 }}>
          <DriversManager
            drivers={drivers}
            driverForm={driverForm}
            savingDriver={savingDriver}
            updateDriverForm={updateDriverForm}
            saveDeliveryDriver={saveDeliveryDriver}
            editDriver={editDriver}
            linkDriverToUser={linkDriverToUser}
            toggleDriver={toggleDriver}
            resetDriverForm={resetDriverForm}
            startNewDriverForm={startNewDriverForm}
            embedded
          />
        </div>
      )}
    </section>
  );
}
