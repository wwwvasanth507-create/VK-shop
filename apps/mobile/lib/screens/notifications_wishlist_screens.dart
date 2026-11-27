import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';
import 'product_detail_screen.dart';

class NotificationsScreen extends StatelessWidget {
  final VkAppState state;
  const NotificationsScreen({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    final loc = state.locale;
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.tr(loc, 'notifications'))),
      body: state.notifications.isEmpty
          ? const Center(child: Text('No notifications yet.'))
          : RefreshIndicator(
              onRefresh: state.loadNotifications,
              child: ListView.builder(
                itemCount: state.notifications.length,
                itemBuilder: (ctx, i) {
                  final n = state.notifications[i] as Map;
                  final unread = n['readAt'] == null;
                  final title = loc == 'ta' ? (n['titleTa'] ?? n['titleEn']) : n['titleEn'];
                  final body = loc == 'ta' ? (n['bodyTa'] ?? n['bodyEn']) : n['bodyEn'];
                  return ListTile(
                    leading: Icon(
                      unread ? Icons.notifications_active : Icons.notifications_none,
                      color: unread ? const Color(0xFF0B63F6) : Colors.grey,
                    ),
                    title: Text(title.toString(), style: TextStyle(fontWeight: unread ? FontWeight.bold : FontWeight.normal)),
                    subtitle: Text(body.toString()),
                    onTap: () => state.markNotificationRead(n['id'].toString()),
                  );
                },
              ),
            ),
    );
  }
}

class WishlistScreen extends StatelessWidget {
  final VkAppState state;
  const WishlistScreen({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    final loc = state.locale;
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.tr(loc, 'wishlist'))),
      body: state.wishlistItems.isEmpty
          ? const Center(child: Text('Your wishlist is empty.'))
          : ListView.builder(
              itemCount: state.wishlistItems.length,
              itemBuilder: (ctx, i) {
                final item = state.wishlistItems[i] as Map;
                final p = item['product'] as Map;
                final variants = (p['variants'] as List?) ?? [];
                final v = variants.isNotEmpty ? variants.first as Map : null;
                return Card(
                  margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: ListTile(
                    title: Text(p['titleEn'].toString()),
                    subtitle: v != null ? Text(AppStrings.formatInr(v['pricePaise'] as int)) : null,
                    trailing: IconButton(
                      icon: const Icon(Icons.delete_outline, color: Colors.red),
                      onPressed: () => state.toggleWishlist(p['id'].toString()),
                    ),
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => ProductDetailScreen(state: state, slug: p['slug'].toString()),
                        ),
                      );
                    },
                  ),
                );
              },
            ),
    );
  }
}
