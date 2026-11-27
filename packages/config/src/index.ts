import { MediaCategory } from '@vkshop/types';

export const BRAND_CONFIG = {
  name: 'VK Shop',
  taglineEn: 'Premium Multi-Vendor Marketplace',
  taglineTa: 'நம்பகமான பல-விற்பனையாளர் சந்தை',
  supportEmail: 'support@vkshop.example',
  currency: 'INR',
  currencySymbol: '₹',
  country: 'IN',
  defaultLocale: 'en',
  supportedLocales: ['en', 'ta'] as const,
} as const;

export const API_CONFIG = {
  prefix: 'api',
  version: 'v1',
  realtimeNamespace: '/ws',
  defaultPort: 4000,
} as const;

/** 9.5 GiB in exact bytes = 9.5 * 1024 * 1024 * 1024 */
export const DEFAULT_BUCKET_CAPACITY_BYTES = 10200547328n;

/** Initial reservation per newly onboarded seller (10 MB) */
export const DEFAULT_SELLER_INITIAL_RESERVATION_BYTES = 10n * 1024n * 1024n;

export const STORAGE_ALERT_THRESHOLDS = [70, 85, 95, 100] as const;

export const ALLOWED_MIME_TYPES: Record<MediaCategory, readonly string[]> = {
  [MediaCategory.PRODUCTS]: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
  [MediaCategory.IMAGES]: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
  [MediaCategory.LOGO]: ['image/jpeg', 'image/png', 'image/webp'],
  [MediaCategory.BANNER]: ['image/jpeg', 'image/png', 'image/webp'],
  [MediaCategory.VIDEOS]: ['video/mp4', 'video/webm'],
  [MediaCategory.DOCUMENTS]: ['application/pdf', 'image/jpeg', 'image/png'],
};

export const MAX_UPLOAD_SIZE_BYTES: Record<MediaCategory, number> = {
  [MediaCategory.PRODUCTS]: 15 * 1024 * 1024,
  [MediaCategory.IMAGES]: 15 * 1024 * 1024,
  [MediaCategory.LOGO]: 5 * 1024 * 1024,
  [MediaCategory.BANNER]: 10 * 1024 * 1024,
  [MediaCategory.VIDEOS]: 150 * 1024 * 1024,
  [MediaCategory.DOCUMENTS]: 20 * 1024 * 1024,
};

export const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};
