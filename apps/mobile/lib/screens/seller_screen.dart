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
  String? _notice;

  @override
  void initState() {
    super.initState();
    widget.state.loadSellerData();
  }

  Future<void> _uploadProductImage() async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(source: ImageSource.gallery);
    if (picked == null) return;
    try {
      final res = await widget.state.api.uploadSellerImage(File(picked.path));
      setState(() => _notice = 'Uploaded to R2: ${res['objectKey']}');
      await widget.state.loadSellerData();
    } catch (e) {
      setState(() => _notice = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final dash = s.sellerDashboard;
    if (s.user == null || dash == null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('Sign in with a Seller account to manage your shop.'),
            const SizedBox(height: 8),
            ElevatedButton(onPressed: s.loadSellerData, child: const Text('Reload Seller Hub')),
          ],
        ),
      );
    }

    final shop = dash['shop'] as Map;
    final storage = dash['storage'] as Map;
    final bucket = storage['bucket'] as Map?;

    return RefreshIndicator(
      onRefresh: s.loadSellerData,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text('${shop['name']} (${shop['status']})', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Card(
            child: ListTile(
              leading: const Icon(Icons.cloud_done, color: Color(0xFF0B63F6)),
              title: Text(AppStrings.tr(s.locale, 'storageStatus')),
              subtitle: Text(
                bucket != null
                    ? '${bucket['bucketName']} • ${(bucket['usagePercent'] as num).toStringAsFixed(1)}% used'
                    : storage['status'].toString(),
              ),
              trailing: ElevatedButton(
                onPressed: _uploadProductImage,
                child: Text(AppStrings.tr(s.locale, 'uploadImage'), style: const TextStyle(fontSize: 11)),
              ),
            ),
          ),
          if (_notice != null)
            Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(_notice!)),
          const SizedBox(height: 12),
          const Text('Seller Products (Live WebSocket Sync)', style: TextStyle(fontWeight: FontWeight.bold)),
          ...s.sellerProducts.map((prod) {
            final p = prod as Map;
            final variants = (p['variants'] as List?) ?? [];
            final v = variants.isNotEmpty ? variants.first as Map : null;
            return Card(
              child: ListTile(
                title: Text(p['titleEn'].toString()),
                subtitle: v != null ? Text('${v['sku']} • ${AppStrings.formatInr(v['pricePaise'] as int)}') : null,
                trailing: v == null
                    ? null
                    : OutlinedButton(
                        onPressed: () async {
                          await s.api.request(
                            '/seller/variants/${v['id']}/price',
                            method: 'PATCH',
                            body: {'pricePaise': (v['pricePaise'] as int) + 1000},
                          );
                          await s.loadSellerData();
                        },
                        child: Text(AppStrings.tr(s.locale, 'priceUpdateBtn'), style: const TextStyle(fontSize: 11)),
                      ),
              ),
            );
          }),
        ],
      ),
    );
  }
}
