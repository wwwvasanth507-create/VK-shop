import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

class SellerScreen extends StatefulWidget {
  final VkAppState state;
  const SellerScreen({super.key, required this.state});

  @override
  State<SellerScreen> createState() => _SellerScreenState();
}

class _SellerScreenState extends State<SellerScreen> {
  final _titleEnCtrl = TextEditingController();
  final _titleTaCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _skuCtrl = TextEditingController();
  final _priceCtrl = TextEditingController(text: '999');
  final _stockCtrl = TextEditingController(text: '20');
  String? _selectedCatId;
  File? _pickedImage;
  String? _notice;
  bool _publishing = false;

  @override
  void initState() {
    super.initState();
    widget.state.loadSellerData();
  }

  Future<void> _pickImage() async {
    final picked = await ImagePicker().pickImage(source: ImageSource.gallery);
    if (picked != null) {
      setState(() => _pickedImage = File(picked.path));
    }
  }

  Future<void> _publishProduct() async {
    final s = widget.state;
    final cats = (s.homeFeed?['categories'] as List?) ?? [];
    final catId = _selectedCatId ?? (cats.isNotEmpty ? (cats.first as Map)['id'].toString() : null);
    if (catId == null || _titleEnCtrl.text.trim().isEmpty || _skuCtrl.text.trim().isEmpty) {
      setState(() => _notice = 'Title, Category, and SKU are required.');
      return;
    }

    setState(() {
      _publishing = true;
      _notice = null;
    });
    try {
      final pricePaise = ((double.tryParse(_priceCtrl.text) ?? 999) * 100).round();
      final stock = int.tryParse(_stockCtrl.text) ?? 10;
      await s.createSellerProduct(
        categoryId: catId,
        titleEn: _titleEnCtrl.text.trim(),
        titleTa: _titleTaCtrl.text.trim(),
        descriptionEn: _descCtrl.text.trim().isEmpty ? _titleEnCtrl.text.trim() : _descCtrl.text.trim(),
        sku: _skuCtrl.text.trim(),
        pricePaise: pricePaise,
        mrpPaise: pricePaise,
        initialStock: stock,
        imageFile: _pickedImage,
      );
      _titleEnCtrl.clear();
      _titleTaCtrl.clear();
      _descCtrl.clear();
      _skuCtrl.clear();
      setState(() {
        _pickedImage = null;
        _notice = 'Product published & synced via WebSockets!';
      });
    } catch (e) {
      setState(() => _notice = e.toString());
    } finally {
      setState(() => _publishing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final dash = s.sellerDashboard;
    if (s.user == null || dash == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('Sign in with a Seller account (or register a Seller Shop on the Account tab) to manage your store.', textAlign: TextAlign.center),
              const SizedBox(height: 10),
              ElevatedButton(onPressed: s.loadSellerData, child: const Text('Reload Seller Hub')),
            ],
          ),
        ),
      );
    }

    final shop = dash['shop'] as Map;
    final metrics = dash['metrics'] as Map;
    final storage = dash['storage'] as Map;
    final bucket = storage['bucket'] as Map?;
    final cats = (s.homeFeed?['categories'] as List?) ?? [];
    final catId = _selectedCatId ?? (cats.isNotEmpty ? (cats.first as Map)['id'].toString() : null);

    return RefreshIndicator(
      onRefresh: s.loadSellerData,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text('${shop['name']}', style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
              ),
              Chip(label: Text(shop['status'].toString())),
            ],
          ),
          const SizedBox(height: 8),

          // KPIs & R2 Storage
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Products: ${metrics['productCount']} • Orders: ${metrics['totalOrders']} • Payout: ${AppStrings.formatInr((metrics['netPayoutPaise'] as int?) ?? 0)}',
                      style: const TextStyle(fontWeight: FontWeight.bold)),
                  const Divider(),
                  Row(
                    children: [
                      const Icon(Icons.cloud_done, color: Color(0xFF0B63F6)),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          bucket != null
                              ? '${AppStrings.tr(s.locale, 'storageStatus')}: ${bucket['bucketName']} (${(bucket['usagePercent'] as num).toStringAsFixed(1)}% used)'
                              : 'Storage Status: ${storage['status']}',
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),

          if (_notice != null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Text(_notice!, style: const TextStyle(color: Color(0xFF0B63F6), fontWeight: FontWeight.w600)),
            ),

          // Publish New Product Form
          ExpansionTile(
            title: const Text('Publish New Product', style: TextStyle(fontWeight: FontWeight.bold)),
            initiallyExpanded: false,
            children: [
              Padding(
                padding: const EdgeInsets.all(8),
                child: Column(
                  children: [
                    if (cats.isNotEmpty)
                      DropdownButtonFormField<String>(
                        initialValue: catId,
                        decoration: const InputDecoration(labelText: 'Category', border: OutlineInputBorder()),
                        items: cats.map((c) => DropdownMenuItem(value: (c as Map)['id'].toString(), child: Text(c['nameEn'].toString()))).toList(),
                        onChanged: (v) => setState(() => _selectedCatId = v),
                      ),
                    const SizedBox(height: 8),
                    TextField(controller: _titleEnCtrl, decoration: const InputDecoration(labelText: 'Title (English)', border: OutlineInputBorder())),
                    const SizedBox(height: 8),
                    TextField(controller: _titleTaCtrl, decoration: const InputDecoration(labelText: 'Title (தமிழ் - optional)', border: OutlineInputBorder())),
                    const SizedBox(height: 8),
                    TextField(controller: _descCtrl, decoration: const InputDecoration(labelText: 'Description', border: OutlineInputBorder())),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(child: TextField(controller: _skuCtrl, decoration: const InputDecoration(labelText: 'SKU', border: OutlineInputBorder()))),
                        const SizedBox(width: 8),
                        Expanded(child: TextField(controller: _priceCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Price (₹)', border: OutlineInputBorder()))),
                        const SizedBox(width: 8),
                        Expanded(child: TextField(controller: _stockCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Stock', border: OutlineInputBorder()))),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        OutlinedButton.icon(
                          onPressed: _pickImage,
                          icon: const Icon(Icons.photo_library_outlined),
                          label: Text(_pickedImage == null ? 'Pick Photo' : 'Photo Ready'),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: FilledButton(
                            onPressed: _publishing ? null : _publishProduct,
                            child: Text(_publishing ? 'Publishing...' : 'Publish'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: 10),
          Text('Catalog (${s.sellerProducts.length})', style: const TextStyle(fontWeight: FontWeight.bold)),
          ...s.sellerProducts.map((prod) {
            final p = prod as Map;
            final variants = (p['variants'] as List?) ?? [];
            final v = variants.isNotEmpty ? variants.first as Map : null;
            final stock = (v?['inventory']?['stockOnHand'] as int?) ?? 0;
            return Card(
              child: ListTile(
                title: Text(p['titleEn'].toString(), style: const TextStyle(fontWeight: FontWeight.w600)),
                subtitle: v != null ? Text('${v['sku']} • ${AppStrings.formatInr(v['pricePaise'] as int)} • Stock: $stock') : null,
                trailing: v == null
                    ? null
                    : Wrap(
                        spacing: 4,
                        children: [
                          IconButton(
                            tooltip: '+₹10 Price',
                            icon: const Icon(Icons.currency_rupee, size: 18),
                            onPressed: () => s.updateVariantPrice(v['id'].toString(), (v['pricePaise'] as int) + 1000),
                          ),
                          IconButton(
                            tooltip: '+5 Stock',
                            icon: const Icon(Icons.add_box_outlined, size: 18),
                            onPressed: () => s.adjustVariantStock(v['id'].toString(), 5, 'RESTOCK'),
                          ),
                          IconButton(
                            tooltip: 'Delete',
                            icon: const Icon(Icons.delete_outline, size: 18, color: Colors.red),
                            onPressed: () => s.deleteSellerProduct(p['id'].toString()),
                          ),
                        ],
                      ),
              ),
            );
          }),

          const SizedBox(height: 12),
          Text('Incoming Suborders (${s.sellerOrders.length})', style: const TextStyle(fontWeight: FontWeight.bold)),
          ...s.sellerOrders.map((ord) {
            final o = ord as Map;
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(o['subOrderNumber'].toString(), style: const TextStyle(fontWeight: FontWeight.bold)),
                        Text(o['status'].toString(), style: const TextStyle(color: Color(0xFF0B63F6), fontWeight: FontWeight.bold)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      children: ['CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED'].map((st) {
                        return ActionChip(
                          label: Text(st, style: const TextStyle(fontSize: 10)),
                          onPressed: () => s.updateSellerOrderStatus(
                            o['id'].toString(),
                            st,
                            tracking: st == 'SHIPPED' ? 'VK-${DateTime.now().millisecondsSinceEpoch}' : null,
                          ),
                        );
                      }).toList(),
                    ),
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
