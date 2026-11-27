import 'package:flutter/material.dart';
import 'l10n/app_strings.dart';
import 'screens/account_screen.dart';
import 'screens/cart_screen.dart';
import 'screens/home_screen.dart';
import 'screens/notifications_wishlist_screens.dart';
import 'screens/orders_screen.dart';
import 'screens/seller_screen.dart';
import 'state/app_state.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final state = VkAppState();
  state.init();
  runApp(VkShopApp(state: state));
}

class VkShopApp extends StatelessWidget {
  final VkAppState state;
  const VkShopApp({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: state,
      builder: (context, _) {
        return MaterialApp(
          title: 'VK Shop',
          debugShowCheckedModeBanner: false,
          themeMode: state.themeMode,
          theme: ThemeData(
            colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF0B63F6)),
            useMaterial3: true,
          ),
          darkTheme: ThemeData(
            colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF0B63F6), brightness: Brightness.dark),
            useMaterial3: true,
          ),
          home: VkShell(state: state),
        );
      },
    );
  }
}

class VkShell extends StatefulWidget {
  final VkAppState state;
  const VkShell({super.key, required this.state});

  @override
  State<VkShell> createState() => _VkShellState();
}

class _VkShellState extends State<VkShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final pages = [
      HomeScreen(state: s),
      CartScreen(state: s),
      OrdersScreen(state: s),
      SellerScreen(state: s),
      AccountScreen(state: s),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.asset('assets/images/logo.jpg', height: 28, width: 28, fit: BoxFit.cover),
            ),
            const SizedBox(width: 8),
            const Text('VK Shop', style: TextStyle(fontWeight: FontWeight.bold)),
          ],
        ),
        actions: [
          if (s.user != null)
            IconButton(
              icon: Badge(
                isLabelVisible: s.unreadNotificationCount > 0,
                label: Text('${s.unreadNotificationCount}'),
                child: const Icon(Icons.notifications_outlined),
              ),
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => NotificationsScreen(state: s)),
                );
              },
            ),
          TextButton(
            onPressed: s.toggleLocale,
            child: Text(s.locale == 'en' ? 'தமிழ்' : 'EN'),
          ),
          IconButton(
            icon: const Icon(Icons.brightness_6_outlined),
            onPressed: s.toggleTheme,
          ),
        ],
      ),
      body: pages[_tab],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) {
          setState(() => _tab = i);
          if (i == 1) s.loadCart();
          if (i == 2) s.loadOrders();
          if (i == 3) s.loadSellerData();
        },
        destinations: [
          NavigationDestination(icon: const Icon(Icons.storefront_outlined), label: AppStrings.tr(s.locale, 'home')),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: s.cartCount > 0,
              label: Text('${s.cartCount}'),
              child: const Icon(Icons.shopping_cart_outlined),
            ),
            label: AppStrings.tr(s.locale, 'cart'),
          ),
          NavigationDestination(icon: const Icon(Icons.local_shipping_outlined), label: AppStrings.tr(s.locale, 'orders')),
          NavigationDestination(icon: const Icon(Icons.dashboard_outlined), label: AppStrings.tr(s.locale, 'seller')),
          NavigationDestination(icon: const Icon(Icons.person_outline), label: AppStrings.tr(s.locale, 'account')),
        ],
      ),
    );
  }
}
