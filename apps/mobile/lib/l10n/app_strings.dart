class AppStrings {
  static const Map<String, Map<String, String>> _dict = {
    'en': {
      'appTitle': 'VK Shop',
      'tagline': 'Trusted Multi-Vendor Marketplace',
      'home': 'Home',
      'cart': 'Cart',
      'orders': 'Orders',
      'seller': 'Seller Hub',
      'account': 'Account',
      'searchHint': 'Search products, brands, shops...',
      'featured': 'Featured Products',
      'newArrivals': 'New Arrivals',
      'addToCart': 'Add to Cart',
      'outOfStock': 'Out of Stock',
      'checkout': 'Checkout',
      'placeOrder': 'Place Order & Pay',
      'signIn': 'Sign In',
      'register': 'Register',
      'signOut': 'Sign Out',
      'priceUpdateBtn': '+₹10 Live Price',
      'uploadImage': 'Upload Image to R2',
      'storageStatus': 'Assigned R2 Bucket',
      'offlineNotice': 'Showing cached marketplace data (offline mode).',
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
      'featured': 'சிறப்புப் பொருட்கள்',
      'newArrivals': 'புதிய வரவுகள்',
      'addToCart': 'கூடையில் சேர்',
      'outOfStock': 'கையிருப்பு இல்லை',
      'checkout': 'பணம் செலுத்து',
      'placeOrder': 'ஆர்டர் & கட்டணம்',
      'signIn': 'உள்நுழைக',
      'register': 'பதிவு செய்க',
      'signOut': 'வெளியேறு',
      'priceUpdateBtn': '+₹10 நேரடி விலை',
      'uploadImage': 'R2-க்கு படம் பதிவேற்று',
      'storageStatus': 'ஒதுக்கப்பட்ட R2 வாளி',
      'offlineNotice': 'சேமிக்கப்பட்ட தரவு காட்டப்படுகிறது (ஆஃப்லைன்).',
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
