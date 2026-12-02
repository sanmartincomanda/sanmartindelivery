import { BOX_HOME_SECTION_ID } from '../../services/storeBoxAnnouncement.js';
import { isRetailHomePromotion } from './retailHomePromotions.js';

// The artwork is valid through December 28, inclusive, in Nicaragua.
export const isChristmasDiscountBannerActive = (now = Date.now()) =>
  now >= Date.parse('2026-12-01T00:00:00-06:00') && now < Date.parse('2026-12-29T00:00:00-06:00');

export function getChristmasBannerIndex(sections = []) {
  return sections.reduce((last, section, index) =>
    section.id === BOX_HOME_SECTION_ID || isRetailHomePromotion(section) ? index : last,
  sections.length ? 0 : -1);
}
