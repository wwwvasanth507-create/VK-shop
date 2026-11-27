import 'package:flutter/material.dart';
import '../config/app_config.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';
import 'product_detail_screen.dart';

class HomeScreen extends StatefulWidget {
  final VkAppState state;
  const HomeScreen({super.key, required this.state});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _searchCtrl = TextEditingController();

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    final loc = s.locale;
    final feed = s.homeFeed;
    final featured = (feed?['featuredProducts'] as List?) ?? [];
    final arrivals = (feed?['newArrivals'] as List?) ?? [];
    final categories = (feed?['categories'] as List?) ?? [];

    final bool showingSearch = _searchCtrl.text.trim().isNotEmpty || s.activeCategorySlug != null || s.searchResults.isNotEmpty;
    final displayList = showingSearch ? s.searchResults : (arrivals.isNotEmpty ? arrivals : featured);

    return RefreshIndicator(
      onRefresh: s.loadHome,
      child: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          if (!s.backendReachable)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.amber.shade100,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                '${AppStrings.tr(loc, 'offlineNotice')} (${AppConfig.serverOrigin})',
                style: const TextStyle(fontSize: 12, color: Colors.black87),
              ),
            ),

          // Search + Sort bar
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  decoration: InputDecoration(
                    hintText: AppStrings.tr(loc, 'searchHint'),
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: _searchCtrl.text.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.clear),
                            onPressed: () {
                              _searchCtrl.clear();
                              s.clearSearchFilters();
                            },
                          )
                        : null,
                    isDense: true,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  onSubmitted: (val) => s.search(val),
                ),
              ),
              const SizedBox(width: 8),
              PopupMenuButton<String>(
                icon: const Icon(Icons.sort),
                onSelected: (sort) => s.search(_searchCtrl.text, sort: sort),
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'newest', child: Text('Newest')),
                  PopupMenuItem(value: 'price_asc', child: Text('Price: Low to High')),
                  PopupMenuItem(value: 'price_desc', child: Text('Price: High to Low')),
                  PopupMenuItem(value: 'rating', child: Text('Top Rated')),
                ],
              ),
            ],
          ),
          const SizedBox(height: 12),

          // Categories
          if (categories.isNotEmpty) ...[
            SizedBox(
              height: 40,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: categories.length + 1,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (ctx, i) {
                  if (i == 0) {
                    return ChoiceChip(
                      label: const Text('All'),
                      selected: s.activeCategorySlug == null,
                      onSelected: (_) {
                        _searchCtrl.clear();
                        s.clearSearchFilters();
                      },
                    );
                  }
                  final cat = categories[i - 1] as Map;
                  final slug = cat['slug'].toString();
                  final label = loc == 'ta' ? (cat['nameTa'] ?? cat['nameEn']).toString() : cat['nameEn'].toString();
                  return ChoiceChip(
                    label: Text(label),
                    selected: s.activeCategorySlug == slug,
                    onSelected: (_) => s.search(_searchCtrl.text, categorySlug: slug),
                  );
                },
              ),
            ),
            const SizedBox(height: 14),
          ],

          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                showingSearch ? 'Results (${displayList.length})' : AppStrings.tr(loc, 'newArrivals'),
                style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
              ),
              FilterChip(
                label: const Text('In Stock', style: TextStyle(fontSize: 11)),
                selected: s.inStockOnly,
                onSelected: (val) => s.search(_searchCtrl.text, inStock: val),
              ),
            ],
          ),
          const SizedBox(height: 10),

          if (s.loading && displayList.isEmpty)
            const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()))
          else if (displayList.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(AppStrings.tr(loc, 'noProducts')),
              ),
            )
          else
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: 0.72,
              ),
              itemCount: displayList.length,
              itemBuilder: (ctx, idx) {
                final p = displayList[idx] as Map<String, dynamic>;
                final variants = (p['variants'] as List?) ?? [];
                final v = variants.isNotEmpty ? variants.first as Map : null;
                final price = v != null ? ((v['pricePaise'] as int) - ((v['discountPaise'] as int?) ?? 0)) : 0;
                final mrp = (v?['mrpPaise'] as int?) ?? price;
                final title = (loc == 'ta' && p['titleTa'] != null) ? p['titleTa'] : p['titleEn'];
                final imgs = (p['images'] as List?) ?? [];
                final imgUrl = imgs.isNotEmpty ? AppConfig.resolveMediaUrl(imgs.first['url']?.toString()) : '';

                return InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => ProductDetailScreen(state: s, slug: p['slug'].toString()),
                      ),
                    );
                  },
                  child: Card(
                    clipBehavior: Clip.antiAlias,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                    child: Padding(
                      padding: const EdgeInsets.all(10),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(10),
                              child: Container(
                                width: double.infinity,
                                color: Colors.blue.shade50,
                                child: imgUrl.isNotEmpty
                                    ? Image.network(
                                        imgUrl,
                                        fit: BoxFit.cover,
                                        errorBuilder: (_, __, ___) => Image.asset('assets/images/logo.jpg', fit: BoxFit.contain),
                                      )
                                    : Image.asset('assets/images/logo.jpg', fit: BoxFit.contain),
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            title.toString(),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                          ),
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              Text(
                                AppStrings.formatInr(price),
                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: Color(0xFF0B63F6)),
                              ),
                              if (mrp > price) ...[
                                const SizedBox(width: 6),
                                Text(
                                  AppStrings.formatInr(mrp),
                                  style: const TextStyle(fontSize: 11, color: Colors.grey, decoration: TextDecoration.lineThrough),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 6),
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton(
                              onPressed: v == null
                                  ? null
                                  : () async {
                                      try {
                                        await s.addToCart(v['id'].toString(), 1);
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text('${AppStrings.tr(loc, 'addToCart')}: $title')),
                                          );
                                        }
                                      } catch (e) {
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                                        }
                                      }
                                    },
                              child: Text(AppStrings.tr(loc, 'addToCart'), style: const TextStyle(fontSize: 11)),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
        ],
      ),
    );
  }
}
