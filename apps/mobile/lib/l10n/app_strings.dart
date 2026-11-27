class AppStrings {
  static const Map<String, Map<String, String>> _dict = {
    'en': {
      'appTitle': 'VK Shop',
      'tagline': 'Trusted Multi-Vendor Marketplace',
      'home': 'Home',
      'cart': 'Cart',
      'orders': 'Orders',
      'seller': 'Seller',
      'account': 'Account',
      'searchHint': 'Search products, brands, shops...',
      'categories': 'Categories',
      'featured': 'Featured Products',
      'trending': 'Trending Now',
      'newArrivals': 'New Arrivals',
      'popularShops': 'Popular Shops',
      'addToCart': 'Add to Cart',
      'outOfStock': 'Out of Stock',
      'inStock': 'In Stock',
      'checkout': 'Checkout',
      'placeOrder': 'Place Order & Pay',
      'signIn': 'Sign In',
      'register': 'Register',
      'signOut': 'Sign Out',
      'wishlist': 'Wishlist',
      'notifications': 'Notifications',
      'reviews': 'Customer Reviews',
      'writeReview': 'Write a Review',
      'applyCoupon': 'Apply',
      'uploadImage': 'Upload Image to R2',
      'storageStatus': 'Assigned R2 Bucket',
      'offlineNotice': 'Showing cached marketplace data (offline / server unreachable).',
      'noProducts': 'No matching products found.',
      'serverSettings': 'Laptop Backend Connection',
    },
    'ta': {
      'appTitle': 'VK Shop',
      'tagline': 'நம்பகமான பல-விற்பனையாளர் சந்தை',
      'home': 'முகப்பு',
      'cart': 'கூடை',
      'orders': 'ஆர்டர்கள்',
      'seller': 'விற்பனையாளர்',
      'account': 'கணக்கு',
      'searchHint': 'பொருட்கள், பிராண்டுகள், கடைகள் தேடு...',
      'categories': 'வகைகள்',
      'featured': 'சிறப்புப் பொருட்கள்',
      'trending': 'பிரபலமானவை',
      'newArrivals': 'புதிய வரவுகள்',
      'popularShops': 'பிரபல கடைகள்',
      'addToCart': 'கூடையில் சேர்',
      'outOfStock': 'கையிருப்பு இல்லை',
      'inStock': 'கையிருப்பில் உள்ளது',
      'checkout': 'பணம் செலுத்து',
      'placeOrder': 'ஆர்டர் & கட்டணம்',
      'signIn': 'உள்நுழைக',
      'register': 'பதிவு செய்க',
      'signOut': 'வெளியேறு',
      'wishlist': 'விருப்பப் பட்டியல்',
      'notifications': 'அறிவிப்புகள்',
      'reviews': 'வாடிக்கையாளர் மதிப்புரைகள்',
      'writeReview': 'மதிப்புரை எழுதுங்கள்',
      'applyCoupon': 'பயன்படுத்து',
      'uploadImage': 'R2-க்கு படம் பதிவேற்று',
      'storageStatus': 'ஒதுக்கப்பட்ட R2 வாளி',
      'offlineNotice': 'சேமிக்கப்பட்ட தரவு காட்டப்படுகிறது (சேவையகத்துடன் இணைக்க முடியவில்லை).',
      'noProducts': 'பொருட்கள் எதுவும் கிடைக்கவில்லை.',
      'serverSettings': 'மடிக்கணினி சேவையக இணைப்பு',
    },
  };

  static String tr(String locale, String key) {
    return _dict[locale]?[key] ?? _dict['en']![key] ?? key;
  }

  static String formatInr(int paise) {
    final rupees = paise / 100.0;
    return paise % 100 == 0
        ? '₹${rupees.toStringAsFixed(0)}'
        : '₹${rupees.toStringAsFixed(2)}';
  }
}
