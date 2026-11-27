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
  final _couponCtrl = TextEditingController();
  String _paymentMethod = 'UPI';
  String _deliveryMethod = 'STANDARD';
  String? _selectedAddressId;
  String? _status;
  bool _placing = false;

  Future<void> _showAddAddressDialog() async {
    final nameCtrl = TextEditingController(text: widget.state.user?['fullName']?.toString() ?? '');
    final phoneCtrl = TextEditingController(text: '+919876543210');
    final lineCtrl = TextEditingController();
    final cityCtrl = TextEditingController(text: 'Chennai');
    final stateCtrl = TextEditingController(text: 'Tamil Nadu');
    final pinCtrl = TextEditingController(text: '600001');

    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Delivery Address'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
              TextField(controller: phoneCtrl, decoration: const InputDecoration(labelText: 'Phone')),
              TextField(controller: lineCtrl, decoration: const InputDecoration(labelText: 'Address Line 1')),
              TextField(controller: cityCtrl, decoration: const InputDecoration(labelText: 'City')),
              TextField(controller: stateCtrl, decoration: const InputDecoration(labelText: 'State')),
              TextField(controller: pinCtrl, decoration: const InputDecoration(labelText: 'PIN Code')),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Save'),
          ),
        ],
      ),
    );

    if (saved == true && lineCtrl.text.trim().isNotEmpty) {
      final id = await widget.state.createAddress({
        'label': 'Home',
        'fullName': nameCtrl.text.trim(),
        'phone': phoneCtrl.text.trim(),
        'addressLine1': lineCtrl.text.trim(),
        'city': cityCtrl.text.trim(),
        'state': stateCtrl.text.trim(),
        'pincode': pinCtrl.text.trim(),
        'isDefault': true,
      });
      setState(() => _selectedAddressId = id);
    }
  }

  Future<void> _checkout() async {
    final s = widget.state;
    if (s.user == null) {
      setState(() => _status = 'Please sign in on the Account tab first.');
      return;
    }

    String? addrId = _selectedAddressId ?? (s.addresses.isNotEmpty ? (s.addresses.first as Map)['id'].toString() : null);
    if (addrId == null) {
      await _showAddAddressDialog();
      addrId = _selectedAddressId ?? (s.addresses.isNotEmpty ? (s.addresses.first as Map)['id'].toString() : null);
    }
    if (addrId == null) {
      setState(() => _status = 'Delivery address is required.');
      return;
    }

    setState(() {
      _placing = true;
      _status = null;
    });
    try {
      final order = await s.placeOrder(
        addressId: addrId,
        deliveryMethod: _deliveryMethod,
        paymentMethod: _paymentMethod,
      );
      setState(() => _status = 'Order ${order['orderNumber']} placed & confirmed via $_paymentMethod!');
    } catch (e) {
      setState(() => _status = e.toString());
    } finally {
      setState(() => _placing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final items = (s.cart?['items'] as List?) ?? [];
    final summary = s.cart?['summary'] as Map?;
    final subtotal = (summary?['subtotalPaise'] as int?) ?? 0;
    final discount = ((summary?['itemDiscountPaise'] as int?) ?? 0) + ((summary?['couponDiscountPaise'] as int?) ?? 0);
    final tax = (summary?['taxPaise'] as int?) ?? 0;
    final shipping = (summary?['shippingPaise'] as int?) ?? 0;
    final total = (summary?['totalPaise'] as int?) ?? 0;

    final currentAddrId = _selectedAddressId ?? (s.addresses.isNotEmpty ? (s.addresses.first as Map)['id'].toString() : null);

    return RefreshIndicator(
      onRefresh: s.loadCart,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(AppStrings.tr(s.locale, 'cart'), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          if (items.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(24), child: Text('Your cart is empty.')))
          else ...[
            ...items.map((item) {
              final im = item as Map;
              final variant = im['variant'] as Map;
              final product = variant['product'] as Map;
              final qty = im['quantity'] as int;
              final vid = im['variantId'].toString();
              return Card(
                child: ListTile(
                  title: Text(product['titleEn'].toString(), style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text('${variant['title']} • ${AppStrings.formatInr(variant['pricePaise'] as int)}'),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(icon: const Icon(Icons.remove_circle_outline), onPressed: () => s.updateCartQuantity(vid, qty - 1)),
                      Text('$qty', style: const TextStyle(fontWeight: FontWeight.bold)),
                      IconButton(icon: const Icon(Icons.add_circle_outline), onPressed: () => s.updateCartQuantity(vid, qty + 1)),
                    ],
                  ),
                ),
              );
            }),
            const SizedBox(height: 12),

            // Coupon
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _couponCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Promo Coupon (try VK10)',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: () => s.applyCoupon(_couponCtrl.text),
                  child: Text(AppStrings.tr(s.locale, 'applyCoupon')),
                ),
              ],
            ),
            const SizedBox(height: 12),

            // Summary Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  children: [
                    _RowLine('Subtotal', AppStrings.formatInr(subtotal)),
                    _RowLine('Discounts', '-${AppStrings.formatInr(discount)}', color: Colors.green),
                    _RowLine('GST / Tax', AppStrings.formatInr(tax)),
                    _RowLine('Shipping', AppStrings.formatInr(shipping)),
                    const Divider(),
                    _RowLine('Total (Server Verified)', AppStrings.formatInr(total), bold: true),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Delivery Address
            if (s.user != null)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Delivery Address', style: TextStyle(fontWeight: FontWeight.bold)),
                          TextButton.icon(
                            onPressed: _showAddAddressDialog,
                            icon: const Icon(Icons.add, size: 16),
                            label: const Text('Add New'),
                          ),
                        ],
                      ),
                      if (s.addresses.isEmpty)
                        const Text('No saved address yet. Tap Add New.', style: TextStyle(fontSize: 12))
                      else
                        RadioGroup<String>(
                          groupValue: currentAddrId,
                          onChanged: (v) => setState(() => _selectedAddressId = v),
                          child: Column(
                            children: s.addresses.map((a) {
                              final am = a as Map;
                              final id = am['id'].toString();
                              return RadioListTile<String>(
                                dense: true,
                                contentPadding: EdgeInsets.zero,
                                value: id,
                                title: Text('${am['fullName']} (${am['label']})'),
                                subtitle: Text('${am['addressLine1']}, ${am['city']} - ${am['pincode']}'),
                              );
                            }).toList(),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 10),

            DropdownButtonFormField<String>(
              initialValue: _deliveryMethod,
              decoration: const InputDecoration(labelText: 'Delivery Speed', border: OutlineInputBorder()),
              items: const [
                DropdownMenuItem(value: 'STANDARD', child: Text('Standard Delivery (₹49)')),
                DropdownMenuItem(value: 'EXPRESS', child: Text('Express Delivery (₹99)')),
              ],
              onChanged: (v) => setState(() => _deliveryMethod = v ?? 'STANDARD'),
            ),
            const SizedBox(height: 10),

            DropdownButtonFormField<String>(
              initialValue: _paymentMethod,
              decoration: const InputDecoration(labelText: 'India Payment Method', border: OutlineInputBorder()),
              items: const [
                DropdownMenuItem(value: 'UPI', child: Text('UPI (GPay / PhonePe / Paytm)')),
                DropdownMenuItem(value: 'CARD', child: Text('Credit / Debit Card')),
                DropdownMenuItem(value: 'NETBANKING', child: Text('Net Banking')),
                DropdownMenuItem(value: 'WALLET', child: Text('Wallets')),
              ],
              onChanged: (v) => setState(() => _paymentMethod = v ?? 'UPI'),
            ),
            const SizedBox(height: 14),

            FilledButton(
              onPressed: _placing ? null : _checkout,
              child: Text(_placing ? 'Placing Order...' : AppStrings.tr(s.locale, 'placeOrder')),
            ),
          ],
          if (_status != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: Colors.blue.shade50, borderRadius: BorderRadius.circular(12)),
              child: Text(_status!, style: const TextStyle(fontWeight: FontWeight.w600, color: Colors.black87)),
            ),
          ],
        ],
      ),
    );
  }
}

class _RowLine extends StatelessWidget {
  final String label;
  final String value;
  final bool bold;
  final Color? color;
  const _RowLine(this.label, this.value, {this.bold = false, this.color});

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(fontWeight: bold ? FontWeight.bold : FontWeight.normal, color: color);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [Text(label, style: style), Text(value, style: style)],
      ),
    );
  }
}
