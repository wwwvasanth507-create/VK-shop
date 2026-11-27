import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

class CartScreen extends StatefulWidget {
  final VkAppState state;
  const CartScreen({super.key, required this.state});

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  String _paymentMethod = 'UPI';
  String? _status;

  Future<void> _checkout() async {
    final s = widget.state;
    if (s.user == null) {
      setState(() => _status = 'Please sign in on the Account tab first.');
      return;
    }
    try {
      final addresses = (await s.api.request('/addresses') as List?) ?? [];
      String addressId;
      if (addresses.isNotEmpty) {
        addressId = addresses.first['id'].toString();
      } else {
        final created = await s.api.request('/addresses', method: 'POST', body: {
          'label': 'Home',
          'fullName': s.user!['fullName'] ?? 'VK Customer',
          'phone': '+919876543210',
          'addressLine1': 'Anna Salai',
          'city': 'Chennai',
          'state': 'Tamil Nadu',
          'pincode': '600002',
          'isDefault': true,
        });
        addressId = created['id'].toString();
      }

      final order = await s.api.request('/orders', method: 'POST', body: {
        'addressId': addressId,
        'deliveryMethod': 'STANDARD',
        'idempotencyKey': 'mob-ord-${DateTime.now().microsecondsSinceEpoch}',
      });
      await s.loadCart();
      await s.loadOrders();
      setState(() => _status = 'Order ${order['orderNumber']} created for $_paymentMethod payment!');
    } catch (e) {
      setState(() => _status = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final items = (s.cart?['items'] as List?) ?? [];
    final summary = s.cart?['summary'] as Map?;
    final total = (summary?['totalPaise'] as int?) ?? 0;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(AppStrings.tr(s.locale, 'cart'), style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 12),
        if (items.isEmpty)
          const Card(child: Padding(padding: EdgeInsets.all(24), child: Text('Your cart is empty.')))
        else ...[
          ...items.map((item) {
            final variant = item['variant'] as Map;
            final product = variant['product'] as Map;
            return Card(
              child: ListTile(
                title: Text(product['titleEn'].toString()),
                subtitle: Text('${variant['title']} × ${item['quantity']}'),
                trailing: Text(AppStrings.formatInr((variant['pricePaise'] as int) * (item['quantity'] as int))),
              ),
            );
          }),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            value: _paymentMethod,
            decoration: const InputDecoration(labelText: 'India Payment Method', border: OutlineInputBorder()),
            items: const [
              DropdownMenuItem(value: 'UPI', child: Text('UPI (GPay / PhonePe / Paytm)')),
              DropdownMenuItem(value: 'CARD', child: Text('Credit / Debit Card')),
              DropdownMenuItem(value: 'NETBANKING', child: Text('Net Banking')),
              DropdownMenuItem(value: 'WALLET', child: Text('Wallets')),
            ],
            onChanged: (v) => setState(() => _paymentMethod = v ?? 'UPI'),
          ),
          const SizedBox(height: 12),
          Text('Total: ${AppStrings.formatInr(total)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          ElevatedButton(
            onPressed: _checkout,
            child: Text(AppStrings.tr(s.locale, 'placeOrder')),
          ),
        ],
        if (_status != null) ...[
          const SizedBox(height: 12),
          Text(_status!, style: const TextStyle(fontWeight: FontWeight.w600)),
        ],
      ],
    );
  }
}
