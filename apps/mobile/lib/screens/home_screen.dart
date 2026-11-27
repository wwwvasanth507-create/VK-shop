import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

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
    final displayList = s.searchResults.isNotEmpty ? s.searchResults : [...featured, ...arrivals];

    return RefreshIndicator(
      onRefresh: s.loadHome,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (s.isOfflineFallback)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.amber.shade100,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                AppStrings.tr(loc, 'offlineNotice'),
                style: const TextStyle(fontSize: 12, color: Colors.black87),
              ),
            ),
          TextField(
            controller: _searchCtrl,
            decoration: InputDecoration(
              hintText: AppStrings.tr(loc, 'searchHint'),
              prefixIcon: const Icon(Icons.search),
              suffixIcon: IconButton(
                icon: const Icon(Icons.arrow_forward),
                onPressed: () => s.search(_searchCtrl.text.trim()),
              ),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            ),
            onSubmitted: (val) => s.search(val.trim()),
          ),
          const SizedBox(height: 16),
          if (categories.isNotEmpty) ...[
            SizedBox(
              height: 40,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: categories.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (ctx, i) {
                  final cat = categories[i] as Map;
                  return ActionChip(
                    label: Text(loc == 'ta' ? (cat['nameTa'] ?? cat['nameEn']).toString() : cat['nameEn'].toString()),
                    onPressed: () => s.search(cat['nameEn'].toString()),
                  );
                },
              ),
            ),
            const SizedBox(height: 16),
          ],
          Text(
            AppStrings.tr(loc, 'newArrivals'),
            style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 10),
          if (s.loading && displayList.isEmpty)
            const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()))
          else if (displayList.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('No published products found yet. Pull to refresh once backend is connected.'),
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
                childAspectRatio: 0.78,
              ),
              itemCount: displayList.length,
              itemBuilder: (ctx, idx) {
                final p = displayList[idx] as Map<String, dynamic>;
                final variants = (p['variants'] as List?) ?? [];
                final v = variants.isNotEmpty ? variants.first as Map : null;
                final price = v != null ? ((v['pricePaise'] as int) - ((v['discountPaise'] as int?) ?? 0)) : 0;
                final title = (loc == 'ta' && p['titleTa'] != null) ? p['titleTa'] : p['titleEn'];

                return Card(
                  clipBehavior: Clip.antiAlias,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  child: Padding(
                    padding: const EdgeInsets.all(10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Container(
                            width: double.infinity,
                            decoration: BoxDecoration(
                              color: Colors.blue.shade50,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Image.asset('assets/images/logo.jpg', fit: BoxFit.contain),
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
                        Text(
                          AppStrings.formatInr(price),
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: Color(0xFF0B63F6)),
                        ),
                        const SizedBox(height: 6),
                        SizedBox(
                          width: double.infinity,
                          child: ElevatedButton(
                            onPressed: v == null
                                ? null
                                : () async {
                                    await s.addToCart(v['id'].toString(), 1);
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        SnackBar(content: Text('${AppStrings.tr(loc, 'addToCart')}: $title')),
                                      );
                                    }
                                  },
                            child: Text(AppStrings.tr(loc, 'addToCart'), style: const TextStyle(fontSize: 11)),
                          ),
                        ),
                      ],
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
