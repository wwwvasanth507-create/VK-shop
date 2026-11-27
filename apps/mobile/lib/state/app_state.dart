import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../config/app_config.dart';
import '../services/api_client.dart';
import '../services/realtime_service.dart';
import '../services/push_service.dart';

class VkAppState extends ChangeNotifier {
  final ApiClient api = ApiClient();
  final RealtimeService realtime = RealtimeService();

  String locale = 'en';
  ThemeMode themeMode = ThemeMode.system;
  Map<String, dynamic>? user;
  Map<String, dynamic>? homeFeed;
  List<dynamic> searchResults = [];
  String? activeCategorySlug;
  String activeSort = 'newest';
  bool inStockOnly = false;

  Map<String, dynamic>? cart;
  String activeCoupon = '';
  List<dynamic> wishlistItems = [];
  List<dynamic> addresses = [];
  List<dynamic> orders = [];
  List<dynamic> notifications = [];
  List<dynamic> supportTickets = [];

  Map<String, dynamic>? sellerDashboard;
  List<dynamic> sellerProducts = [];
  List<dynamic> sellerOrders = [];

  // Optional Admin quick governance lists when signed in as Admin/Super Admin
  List<dynamic> adminShops = [];
  List<dynamic> adminBuckets = [];

  bool isOfflineFallback = false;
  bool backendReachable = false;
  bool loading = false;
  String? errorMessage;

  int get cartCount {
    final items = (cart?['items'] as List?) ?? [];
    int sum = 0;
    for (final item in items) {
      sum += ((item as Map)['quantity'] as int?) ?? 0;
    }
    return sum;
  }

  int get unreadNotificationCount =>
      notifications.where((n) => (n as Map)['readAt'] == null).length;

  Future<void> init() async {
    await AppConfig.loadSavedOrigin();
    final prefs = await SharedPreferences.getInstance();
    locale = prefs.getString('vk_locale') ?? 'en';
    final cachedFeed = prefs.getString('vk_cached_home');
    if (cachedFeed != null) {
      homeFeed = jsonDecode(cachedFeed) as Map<String, dynamic>;
    }
    notifyListeners();

    backendReachable = await api.checkHealth();
    await refreshAuthAndRealtime();
    await loadHome();
  }

  Future<bool> updateServerOrigin(String origin) async {
    await AppConfig.setServerOrigin(origin);
    backendReachable = await api.checkHealth();
    if (backendReachable) {
      await refreshAuthAndRealtime();
      await loadHome();
    } else {
      notifyListeners();
    }
    return backendReachable;
  }

  Future<void> toggleLocale() async {
    locale = locale == 'en' ? 'ta' : 'en';
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('vk_locale', locale);
    notifyListeners();
  }

  void toggleTheme() {
    themeMode = themeMode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
    notifyListeners();
  }

  Future<void> refreshAuthAndRealtime() async {
    final token = await api.getAccessToken();
    if (token != null) {
      try {
        user = Map<String, dynamic>.from(await api.request('/auth/me') as Map);
        await PushNotificationService.initializeAndRegister(api);
      } catch (_) {
        user = null;
      }
    } else {
      user = null;
    }

    realtime.connect(
      accessToken: token,
      onEvent: (evt) {
        final type = evt['type']?.toString() ?? '';
        if (type.startsWith('product.') || type == 'inventory.updated' || type == 'shop.status_updated') {
          loadHome();
          if (searchResults.isNotEmpty) {
            search('');
          }
          if (user != null) loadSellerData();
        }
        if (type.startsWith('order.') && user != null) {
          loadOrders();
          loadSellerData();
        }
        if (type == 'notification.created' && user != null) {
          loadNotifications();
        }
      },
    );

    await loadCart();
    if (user != null) {
      await Future.wait([
        loadWishlist(),
        loadAddresses(),
        loadNotifications(),
        loadOrders(),
        loadSellerData(),
        loadAdminQuickData(),
      ]);
    }
    notifyListeners();
  }

  Future<void> loadHome() async {
    loading = true;
    errorMessage = null;
    notifyListeners();
    try {
      final data = Map<String, dynamic>.from(await api.request('/catalog/home') as Map);
      homeFeed = data;
      isOfflineFallback = false;
      backendReachable = true;
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('vk_cached_home', jsonEncode(data));
    } catch (e) {
      backendReachable = false;
      isOfflineFallback = homeFeed != null;
      errorMessage = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> search(String query, {String? categorySlug, String? sort, bool? inStock}) async {
    if (categorySlug != null) activeCategorySlug = categorySlug.isEmpty ? null : categorySlug;
    if (sort != null) activeSort = sort;
    if (inStock != null) inStockOnly = inStock;

    final params = <String, String>{'sort': activeSort};
    if (query.trim().isNotEmpty) params['q'] = query.trim();
    if (activeCategorySlug != null) params['category'] = activeCategorySlug!;
    if (inStockOnly) params['inStock'] = 'true';

    final uri = Uri(queryParameters: params);
    final res = await api.request('/catalog/products?${uri.query}');
    searchResults = (res['items'] as List?) ?? [];
    notifyListeners();
  }

  void clearSearchFilters() {
    activeCategorySlug = null;
    searchResults = [];
    notifyListeners();
  }

  Future<Map<String, dynamic>> fetchProductBySlug(String slug) async {
    return Map<String, dynamic>.from(await api.request('/catalog/products/$slug') as Map);
  }

  Future<void> submitReview(String productId, int rating, String title, String comment) async {
    await api.request(
      '/catalog/products/$productId/reviews',
      method: 'POST',
      body: {'rating': rating, 'title': title, 'comment': comment},
    );
    notifyListeners();
  }

  Future<void> loadCart() async {
    try {
      final qs = activeCoupon.isNotEmpty
          ? '?couponCode=${Uri.encodeQueryComponent(activeCoupon)}'
          : '';
      cart = Map<String, dynamic>.from(await api.request('/cart$qs') as Map);
      notifyListeners();
    } catch (_) {}
  }

  Future<void> applyCoupon(String code) async {
    activeCoupon = code.trim().toUpperCase();
    await loadCart();
  }

  Future<void> addToCart(String variantId, int qty) async {
    cart = Map<String, dynamic>.from(
      await api.request('/cart/items', method: 'POST', body: {'variantId': variantId, 'quantity': qty})
          as Map,
    );
    notifyListeners();
  }

  Future<void> updateCartQuantity(String variantId, int qty) async {
    if (qty <= 0) {
      cart = Map<String, dynamic>.from(await api.request('/cart/items/$variantId', method: 'DELETE') as Map);
    } else {
      cart = Map<String, dynamic>.from(
        await api.request('/cart/items', method: 'POST', body: {'variantId': variantId, 'quantity': qty})
            as Map,
      );
    }
    notifyListeners();
  }

  Future<void> loadWishlist() async {
    if (user == null) return;
    try {
      final res = await api.request('/wishlist') as Map;
      wishlistItems = (res['items'] as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<bool> toggleWishlist(String productId) async {
    final res = await api.request('/wishlist/$productId', method: 'POST') as Map;
    await loadWishlist();
    return res['saved'] == true;
  }

  bool isWishlisted(String productId) {
    return wishlistItems.any((w) => (w as Map)['productId'] == productId);
  }

  Future<void> loadAddresses() async {
    if (user == null) return;
    try {
      addresses = (await api.request('/addresses') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<String> createAddress(Map<String, dynamic> payload) async {
    final created = await api.request('/addresses', method: 'POST', body: payload) as Map;
    await loadAddresses();
    return created['id'].toString();
  }

  Future<void> deleteAddress(String id) async {
    await api.request('/addresses/$id', method: 'DELETE');
    await loadAddresses();
  }

  Future<Map<String, dynamic>> placeOrder({
    required String addressId,
    required String deliveryMethod,
    required String paymentMethod,
  }) async {
    final order = Map<String, dynamic>.from(
      await api.request('/orders', method: 'POST', body: {
        'addressId': addressId,
        'deliveryMethod': deliveryMethod,
        if (activeCoupon.isNotEmpty) 'couponCode': activeCoupon,
        'idempotencyKey': 'mob-ord-${DateTime.now().microsecondsSinceEpoch}',
      }) as Map,
    );

    // Confirm payment in local-laptop mode or initiate gateway in production
    try {
      await api.request('/payments/local-confirm', method: 'POST', body: {
        'orderId': order['id'],
        'method': paymentMethod,
        'idempotencyKey': 'mob-pay-${DateTime.now().microsecondsSinceEpoch}',
      });
    } catch (_) {
      // Fallback: attempt standard Razorpay initiate if local-confirm is disabled in production
      await api.request('/payments/initiate', method: 'POST', body: {
        'orderId': order['id'],
        'method': paymentMethod,
        'idempotencyKey': 'mob-pay-${DateTime.now().microsecondsSinceEpoch}',
      });
    }

    activeCoupon = '';
    await Future.wait([loadCart(), loadOrders(), loadNotifications(), loadSellerData()]);
    return order;
  }

  Future<void> loadOrders() async {
    if (user == null) return;
    try {
      orders = (await api.request('/orders/my') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<void> loadNotifications() async {
    if (user == null) return;
    try {
      notifications = (await api.request('/notifications') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<void> markNotificationRead(String id) async {
    await api.request('/notifications/$id/read', method: 'PATCH');
    await loadNotifications();
  }

  Future<void> loadSupportTickets() async {
    if (user == null) return;
    try {
      supportTickets = (await api.request('/support/tickets') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<void> createSupportTicket(String subject, String description) async {
    await api.request('/support/tickets', method: 'POST', body: {'subject': subject, 'description': description});
    await loadSupportTickets();
  }

  Future<void> loadSellerData() async {
    if (user == null) return;
    final roles = (user!['roles'] as List?) ?? [];
    if (!roles.contains('SELLER')) {
      sellerDashboard = null;
      return;
    }
    try {
      sellerDashboard = Map<String, dynamic>.from(await api.request('/seller/dashboard') as Map);
      sellerProducts = (await api.request('/seller/products') as List?) ?? [];
      sellerOrders = (await api.request('/seller/orders') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<void> createSellerProduct({
    required String categoryId,
    required String titleEn,
    String? titleTa,
    required String descriptionEn,
    required String sku,
    required int pricePaise,
    required int mrpPaise,
    required int initialStock,
    File? imageFile,
  }) async {
    final images = <Map<String, dynamic>>[];
    if (imageFile != null) {
      final uploaded = await api.uploadSellerImage(imageFile);
      images.add({
        'objectKey': uploaded['objectKey'],
        'url': uploaded['publicUrl'] ?? '${AppConfig.mediaBaseUrl}/${uploaded['objectKey']}',
        'isPrimary': true,
      });
    }
    await api.request('/seller/products', method: 'POST', body: {
      'categoryId': categoryId,
      'titleEn': titleEn,
      if (titleTa != null && titleTa.isNotEmpty) 'titleTa': titleTa,
      'descriptionEn': descriptionEn,
      'variants': [
        {
          'sku': sku,
          'title': 'Standard',
          'pricePaise': pricePaise,
          'mrpPaise': mrpPaise,
          'initialStock': initialStock,
        },
      ],
      'images': images,
    });
    await Future.wait([loadSellerData(), loadHome()]);
  }

  Future<void> updateVariantPrice(String variantId, int pricePaise) async {
    await api.request('/seller/variants/$variantId/price', method: 'PATCH', body: {'pricePaise': pricePaise});
    await Future.wait([loadSellerData(), loadHome()]);
  }

  Future<void> adjustVariantStock(String variantId, int delta, String reason) async {
    await api.request('/seller/variants/$variantId/inventory', method: 'POST', body: {'delta': delta, 'reason': reason});
    await Future.wait([loadSellerData(), loadHome()]);
  }

  Future<void> deleteSellerProduct(String productId) async {
    await api.request('/seller/products/$productId', method: 'DELETE');
    await Future.wait([loadSellerData(), loadHome()]);
  }

  Future<void> updateSellerOrderStatus(String sellerOrderId, String status, {String? tracking}) async {
    await api.request('/seller/orders/$sellerOrderId/status', method: 'PATCH', body: {
      'status': status,
      if (tracking != null && tracking.isNotEmpty) 'carrier': 'VK Express',
      if (tracking != null && tracking.isNotEmpty) 'trackingNumber': tracking,
    });
    await Future.wait([loadSellerData(), loadOrders()]);
  }

  Future<void> loadAdminQuickData() async {
    if (user == null) return;
    final roles = (user!['roles'] as List?) ?? [];
    if (!roles.contains('SUPER_ADMIN') && !roles.contains('ADMIN')) return;
    try {
      adminShops = (await api.request('/admin/shops') as List?) ?? [];
      adminBuckets = (await api.request('/storage/admin/buckets') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<void> approveShopAsAdmin(String shopId) async {
    await api.request('/admin/shops/$shopId/status', method: 'PATCH', body: {'status': 'APPROVED'});
    await loadAdminQuickData();
  }

  Future<void> login(String email, String password) async {
    final res = Map<String, dynamic>.from(
      await api.request('/auth/login', method: 'POST', body: {
        'email': email,
        'password': password,
        'platform': 'ANDROID',
      }) as Map,
    );
    await api.saveTokens(res['accessToken'] as String, res['refreshToken'] as String);
    await refreshAuthAndRealtime();
  }

  Future<void> registerCustomer(String fullName, String email, String phone, String password) async {
    final res = Map<String, dynamic>.from(
      await api.request('/auth/register', method: 'POST', body: {
        'fullName': fullName,
        'email': email,
        if (phone.isNotEmpty) 'phone': phone,
        'password': password,
        'preferredLocale': locale,
      }) as Map,
    );
    await api.saveTokens(res['accessToken'] as String, res['refreshToken'] as String);
    await refreshAuthAndRealtime();
  }

  Future<void> registerSeller({
    required String fullName,
    required String email,
    required String phone,
    required String password,
    required String shopName,
    required String city,
    required String state,
    required String pincode,
  }) async {
    final res = Map<String, dynamic>.from(
      await api.request('/auth/register-seller', method: 'POST', body: {
        'fullName': fullName,
        'email': email,
        if (phone.isNotEmpty) 'phone': phone,
        'password': password,
        'shopName': shopName,
        'city': city,
        'state': state,
        'pincode': pincode,
        'preferredLocale': locale,
      }) as Map,
    );
    await api.saveTokens(res['accessToken'] as String, res['refreshToken'] as String);
    await refreshAuthAndRealtime();
  }

  Future<void> logout() async {
    try {
      await api.request('/auth/logout', method: 'POST');
    } catch (_) {}
    await api.clearTokens();
    user = null;
    orders = [];
    wishlistItems = [];
    addresses = [];
    notifications = [];
    sellerDashboard = null;
    sellerProducts = [];
    sellerOrders = [];
    adminShops = [];
    adminBuckets = [];
    await refreshAuthAndRealtime();
  }
}
