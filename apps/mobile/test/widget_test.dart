import 'package:flutter_test/flutter_test.dart';
import 'package:vk_shop/l10n/app_strings.dart';

void main() {
  test('VK Shop bilingual localization & INR formatting', () {
    expect(AppStrings.tr('en', 'appTitle'), 'VK Shop');
    expect(AppStrings.tr('ta', 'cart'), 'கூடை');
    expect(AppStrings.formatInr(129900), '₹1299');
    expect(AppStrings.formatInr(129950), '₹1299.50');
  });
}
