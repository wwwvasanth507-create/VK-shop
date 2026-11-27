import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

class OrdersScreen extends StatelessWidget {
  final VkAppState state;
  const OrdersScreen({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    if (state.user == null) {
      return const Center(child: Text('Sign in to view your orders.'));
    }
    return RefreshIndicator(
      onRefresh: state.loadOrders,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(AppStrings.tr(state.locale, 'orders'), style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 12),
          if (state.orders.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(24), child: Text('No orders placed yet.')))
          else
            ...state.orders.map((ord) {
              final o = ord as Map;
              return Card(
                child: ListTile(
                  title: Text(o['orderNumber'].toString(), style: const TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: Text('Status: ${o['status']}'),
                  trailing: Text(AppStrings.formatInr((o['totalPaise'] as int?) ?? 0)),
                ),
              );
            }),
        ],
      ),
    );
  }
}
