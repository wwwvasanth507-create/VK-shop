import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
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
  Map<String, dynamic>? cart;
  List<dynamic> orders = [];
  Map<String, dynamic>? sellerDashboard;
  List<dynamic> sellerProducts = [];
  List<dynamic> sellerOrders = [];
  bool isOfflineFallback = false;
  bool loading = false;
  String? errorMessage;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    locale = prefs.getString('vk_locale') ?? 'en';
    final cachedFeed = prefs.getString('vk_cached_home');
    if (cachedFeed != null) {
      homeFeed = jsonDecode(cachedFeed) as Map<String, dynamic>;
    }
    notifyListeners();

    await refreshAuthAndRealtime();
    await loadHome();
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
        if (type.startsWith('product.') || type == 'inventory.updated') {
          loadHome();
        }
        if (type.startsWith('order.') && user != null) {
          loadOrders();
          loadSellerData();
        }
      },
    );
    await loadCart();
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
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('vk_cached_home', jsonEncode(data));
    } catch (e) {
      isOfflineFallback = homeFeed != null;
      errorMessage = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> search(String query) async {
    final res = await api.request('/catalog/products?q=${Uri.encodeQueryComponent(query)}');
    searchResults = (res['items'] as List?) ?? [];
    notifyListeners();
  }

  Future<void> loadCart() async {
    try {
      cart = Map<String, dynamic>.from(await api.request('/cart') as Map);
      notifyListeners();
    } catch (_) {}
  }

  Future<void> addToCart(String variantId, int qty) async {
    cart = Map<String, dynamic>.from(
      await api.request('/cart/items', method: 'POST', body: {'variantId': variantId, 'quantity': qty}) as Map,
    );
    notifyListeners();
  }

  Future<void> loadOrders() async {
    if (user == null) return;
    orders = (await api.request('/orders/my') as List?) ?? [];
    notifyListeners();
  }

  Future<void> loadSellerData() async {
    if (user == null) return;
    try {
      sellerDashboard = Map<String, dynamic>.from(await api.request('/seller/dashboard') as Map);
      sellerProducts = (await api.request('/seller/products') as List?) ?? [];
      sellerOrders = (await api.request('/seller/orders') as List?) ?? [];
      notifyListeners();
    } catch (_) {}
  }

  Future<void> login(String email, String password) async {
    final res = Map<String, dynamic>.from(
      await api.request('/auth/login', method: 'POST', body: {'email': email, 'password': password, 'platform': 'ANDROID'})
          as Map,
    );
    await api.saveTokens(res['accessToken'] as String, res['refreshToken'] as String);
    await refreshAuthAndRealtime();
  }

  Future<void> registerCustomer(String fullName, String email, String password) async {
    final res = Map<String, dynamic>.from(
      await api.request(
        '/auth/register',
        method: 'POST',
        body: {'fullName': fullName, 'email': email, 'password': password, 'preferredLocale': locale},
      ) as Map,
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
    sellerDashboard = null;
    await refreshAuthAndRealtime();
  }
}
