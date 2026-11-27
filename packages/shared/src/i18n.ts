import { LocaleCode } from '@vkshop/types';

export const I18N_DICTIONARY = {
  en: {
    brandName: 'VK Shop',
    tagline: 'Trusted Multi-Vendor Marketplace',
    searchPlaceholder: 'Search products, brands, and shops...',
    categories: 'Categories',
    featuredProducts: 'Featured Products',
    trendingProducts: 'Trending Now',
    newArrivals: 'New Arrivals',
    offers: 'Top Offers',
    popularShops: 'Popular Shops',
    cart: 'Cart',
    wishlist: 'Wishlist',
    checkout: 'Checkout',
    orders: 'My Orders',
    login: 'Sign In',
    register: 'Create Account',
    logout: 'Sign Out',
    addToCart: 'Add to Cart',
    outOfStock: 'Out of Stock',
    sellerDashboard: 'Seller Hub',
    adminDashboard: 'Admin Console',
    storageFull: 'Your assigned storage bucket is full. Contact support for migration.',
    pendingAllocation: 'Storage allocation pending — awaiting available R2 bucket.',
    orderPlacedTitle: 'Order Placed Successfully',
    languageLabel: 'Language',
  },
  ta: {
    brandName: 'VK Shop',
    tagline: 'நம்பகமான பல-விற்பனையாளர் சந்தை',
    searchPlaceholder: 'பொருட்கள், பிராண்டுகள் மற்றும் கடைகளைத் தேடுங்கள்...',
    categories: 'வகைகள்',
    featuredProducts: 'சிறப்புப் பொருட்கள்',
    trendingProducts: 'பிரபலமானவை',
    newArrivals: 'புதிய வரவுகள்',
    offers: 'சிறப்பு சலுகைகள்',
    popularShops: 'பிரபல கடைகள்',
    cart: 'கூடை',
    wishlist: 'விருப்பப் பட்டியல்',
    checkout: 'பணம் செலுத்து',
    orders: 'எனது ஆர்டர்கள்',
    login: 'உள்நுழைக',
    register: 'கணக்கு உருவாக்கு',
    logout: 'வெளியேறு',
    addToCart: 'கூடையில் சேர்',
    outOfStock: 'கையிருப்பு இல்லை',
    sellerDashboard: 'விற்பனையாளர் மையம்',
    adminDashboard: 'நிர்வாகப் பலகை',
    storageFull: 'உங்கள் சேமிப்பக வாளி நிரம்பிவிட்டது. இடமாற்றத்திற்கு நிர்வாகியைத் தொடர்பு கொள்ளவும்.',
    pendingAllocation: 'சேமிப்பக ஒதுக்கீடு நிலுவையில் உள்ளது.',
    orderPlacedTitle: 'ஆர்டர் வெற்றிகரமாக பதிவு செய்யப்பட்டது',
    languageLabel: 'மொழி',
  },
} as const;

export type I18nKey = keyof typeof I18N_DICTIONARY.en;

export function t(locale: LocaleCode | 'en' | 'ta', key: I18nKey): string {
  const dict = locale === 'ta' ? I18N_DICTIONARY.ta : I18N_DICTIONARY.en;
  return dict[key] ?? I18N_DICTIONARY.en[key];
}
