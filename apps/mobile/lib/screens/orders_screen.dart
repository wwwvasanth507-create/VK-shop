import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

class OrdersScreen extends StatelessWidget {
  final VkAppState state;
  const OrdersScreen({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    if (state.user == null) {
      return const Center(child: Text('Sign in on the Account tab to track your orders.'));
    }
    return RefreshIndicator(
      onRefresh: state.loadOrders,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(AppStrings.tr(state.locale, 'orders'), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          if (state.orders.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(24), child: Text('No orders placed yet.')))
          else
            ...state.orders.map((ord) {
              final o = ord as Map;
              final subOrders = (o['sellerOrders'] as List?) ?? [];
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(o['orderNumber'].toString(), style: const TextStyle(fontWeight: FontWeight.bold)),
                          Chip(label: Text(o['status'].toString(), style: const TextStyle(fontSize: 11))),
                        ],
                      ),
                      Text('Total: ${AppStrings.formatInr((o['totalPaise'] as int?) ?? 0)}',
                          style: const TextStyle(fontWeight: FontWeight.w600)),
                      const Divider(),
                      ...subOrders.map((so) {
                        final sm = so as Map;
                        final shop = sm['shop'] as Map?;
                        final items = (sm['items'] as List?) ?? [];
                        final shipments = (sm['shipments'] as List?) ?? [];
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text('${shop?['name'] ?? 'Seller'} • ${sm['subOrderNumber']}',
                                      style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                                  Text(sm['status'].toString(),
                                      style: const TextStyle(color: Color(0xFF0B63F6), fontWeight: FontWeight.bold, fontSize: 12)),
                                ],
                              ),
                              ...items.map((it) {
                                final im = it as Map;
                                return Text('  • ${im['productTitle']} × ${im['quantity']}', style: const TextStyle(fontSize: 12));
                              }),
                              if (shipments.isNotEmpty)
                                Text(
                                  '  Tracking: ${shipments.first['carrier']} (${shipments.first['trackingNumber']})',
                                  style: const TextStyle(fontSize: 11, color: Colors.green),
                                ),
                            ],
                          ),
                        );
                      }),
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
