import 'package:flutter/material.dart';
import '../config/app_config.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

class ProductDetailScreen extends StatefulWidget {
  final VkAppState state;
  final String slug;
  const ProductDetailScreen({super.key, required this.state, required this.slug});

  @override
  State<ProductDetailScreen> createState() => _ProductDetailScreenState();
}

class _ProductDetailScreenState extends State<ProductDetailScreen> {
  Map<String, dynamic>? _detail;
  String? _selectedVariantId;
  int _qty = 1;
  bool _loading = true;
  String? _error;

  final _reviewTitleCtrl = TextEditingController();
  final _reviewCommentCtrl = TextEditingController();
  int _reviewRating = 5;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.state.fetchProductBySlug(widget.slug);
      setState(() {
        _detail = res;
        final variants = (res['product']['variants'] as List?) ?? [];
        if (_selectedVariantId == null && variants.isNotEmpty) {
          _selectedVariantId = variants.first['id'].toString();
        }
      });
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final loc = s.locale;
    if (_loading) {
      return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    }
    if (_error != null || _detail == null) {
      return Scaffold(appBar: AppBar(), body: Center(child: Text(_error ?? 'Not found')));
    }

    final p = _detail!['product'] as Map<String, dynamic>;
    final shop = p['shop'] as Map<String, dynamic>;
    final variants = (p['variants'] as List?) ?? [];
    final images = (p['images'] as List?) ?? [];
    final reviews = (p['reviews'] as List?) ?? [];
    final selected = variants.cast<Map>().firstWhere(
          (v) => v['id'].toString() == _selectedVariantId,
          orElse: () => variants.first as Map,
        );

    final pricePaise = (selected['pricePaise'] as int) - ((selected['discountPaise'] as int?) ?? 0);
    final mrpPaise = (selected['mrpPaise'] as int?) ?? pricePaise;
    final inv = selected['inventory'] as Map?;
    final available = ((inv?['stockOnHand'] as int?) ?? 0) - ((inv?['stockReserved'] as int?) ?? 0);
    final imgUrl = images.isNotEmpty ? AppConfig.resolveMediaUrl(images.first['url']?.toString()) : '';
    final wishlisted = s.isWishlisted(p['id'].toString());

    return Scaffold(
      appBar: AppBar(
        title: Text((loc == 'ta' && p['titleTa'] != null ? p['titleTa'] : p['titleEn']).toString()),
        actions: [
          IconButton(
            icon: Icon(wishlisted ? Icons.favorite : Icons.favorite_border, color: wishlisted ? Colors.pink : null),
            onPressed: () async {
              if (s.user == null) {
                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Please sign in to save wishlist')));
                return;
              }
              final saved = await s.toggleWishlist(p['id'].toString());
              setState(() {});
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(saved ? 'Saved to wishlist' : 'Removed from wishlist')),
                );
              }
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: Container(
                height: 240,
                color: const Color(0xFFF1F5F9),
                child: imgUrl.isNotEmpty
                    ? Image.network(
                        imgUrl,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => Image.asset('assets/images/logo.jpg', fit: BoxFit.contain),
                      )
                    : Image.asset('assets/images/logo.jpg', fit: BoxFit.contain),
              ),
            ),
            const SizedBox(height: 14),
            Text(shop['name'].toString(), style: const TextStyle(color: Color(0xFF0B63F6), fontWeight: FontWeight.bold)),
            const SizedBox(height: 4),
            Text(
              (loc == 'ta' && p['titleTa'] != null ? p['titleTa'] : p['titleEn']).toString(),
              style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 6),
            Row(
              children: [
                const Icon(Icons.star, size: 16, color: Colors.amber),
                Text(' ${p['ratingAvg'] ?? 0}  •  SKU: ${selected['sku']}  •  '),
                Text(
                  available > 0 ? '$available ${AppStrings.tr(loc, 'inStock')}' : AppStrings.tr(loc, 'outOfStock'),
                  style: TextStyle(color: available > 0 ? Colors.green : Colors.red, fontWeight: FontWeight.w600),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(AppStrings.formatInr(pricePaise),
                    style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900)),
                if (mrpPaise > pricePaise) ...[
                  const SizedBox(width: 10),
                  Text(
                    AppStrings.formatInr(mrpPaise),
                    style: const TextStyle(decoration: TextDecoration.lineThrough, color: Colors.grey, fontSize: 15),
                  ),
                ],
              ],
            ),
            if (variants.length > 1) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: variants.map((v) {
                  final vm = v as Map;
                  final isSel = vm['id'].toString() == _selectedVariantId;
                  return ChoiceChip(
                    label: Text(vm['title'].toString()),
                    selected: isSel,
                    onSelected: (_) => setState(() => _selectedVariantId = vm['id'].toString()),
                  );
                }).toList(),
              ),
            ],
            const SizedBox(height: 14),
            Row(
              children: [
                IconButton.outlined(
                  onPressed: _qty > 1 ? () => setState(() => _qty--) : null,
                  icon: const Icon(Icons.remove),
                ),
                Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Text('$_qty', style: const TextStyle(fontWeight: FontWeight.bold))),
                IconButton.outlined(
                  onPressed: _qty < available ? () => setState(() => _qty++) : null,
                  icon: const Icon(Icons.add),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: available <= 0
                        ? null
                        : () async {
                            try {
                              await s.addToCart(selected['id'].toString(), _qty);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text('${AppStrings.tr(loc, 'addToCart')} (×$_qty)')),
                                );
                              }
                            } catch (e) {
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                              }
                            }
                          },
                    icon: const Icon(Icons.shopping_bag_outlined),
                    label: Text(AppStrings.tr(loc, 'addToCart')),
                  ),
                ),
              ],
            ),
            const Divider(height: 28),
            Text(
              (loc == 'ta' && p['descriptionTa'] != null ? p['descriptionTa'] : p['descriptionEn']).toString(),
              style: const TextStyle(height: 1.5),
            ),
            const Divider(height: 28),
            Text(AppStrings.tr(loc, 'reviews'), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            const SizedBox(height: 8),
            if (s.user != null)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(AppStrings.tr(loc, 'writeReview'), style: const TextStyle(fontWeight: FontWeight.bold)),
                      Row(
                        children: List.generate(5, (i) {
                          return IconButton(
                            icon: Icon(i < _reviewRating ? Icons.star : Icons.star_border, color: Colors.amber),
                            onPressed: () => setState(() => _reviewRating = i + 1),
                          );
                        }),
                      ),
                      TextField(controller: _reviewTitleCtrl, decoration: const InputDecoration(labelText: 'Title')),
                      TextField(controller: _reviewCommentCtrl, decoration: const InputDecoration(labelText: 'Comment')),
                      const SizedBox(height: 8),
                      ElevatedButton(
                        onPressed: () async {
                          await s.submitReview(p['id'].toString(), _reviewRating, _reviewTitleCtrl.text, _reviewCommentCtrl.text);
                          _reviewTitleCtrl.clear();
                          _reviewCommentCtrl.clear();
                          await _load();
                        },
                        child: const Text('Submit Review'),
                      ),
                    ],
                  ),
                ),
              ),
            ...reviews.map((r) {
              final rm = r as Map;
              return ListTile(
                contentPadding: EdgeInsets.zero,
                leading: CircleAvatar(child: Text('${rm['rating']}★')),
                title: Text((rm['title'] ?? rm['user']?['fullName'] ?? 'Verified Buyer').toString()),
                subtitle: Text((rm['comment'] ?? '').toString()),
              );
            }),
          ],
        ),
      ),
    );
  }
}
