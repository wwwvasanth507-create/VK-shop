import 'package:flutter/material.dart';
import '../config/app_config.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';
import 'notifications_wishlist_screens.dart';

class AccountScreen extends StatefulWidget {
  final VkAppState state;
  const AccountScreen({super.key, required this.state});

  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _shopNameCtrl = TextEditingController();
  final _cityCtrl = TextEditingController(text: 'Chennai');
  final _stateCtrl = TextEditingController(text: 'Tamil Nadu');
  final _pinCtrl = TextEditingController(text: '600001');
  final _serverCtrl = TextEditingController();

  String _mode = 'login'; // login | customer_reg | seller_reg
  String? _error;
  String? _info;

  @override
  void initState() {
    super.initState();
    _serverCtrl.text = AppConfig.serverOrigin;
  }

  Future<void> _submitAuth() async {
    setState(() {
      _error = null;
      _info = null;
    });
    try {
      if (_mode == 'login') {
        await widget.state.login(_emailCtrl.text.trim(), _passCtrl.text);
      } else if (_mode == 'customer_reg') {
        await widget.state.registerCustomer(
          _nameCtrl.text.trim(),
          _emailCtrl.text.trim(),
          _phoneCtrl.text.trim(),
          _passCtrl.text,
        );
      } else {
        await widget.state.registerSeller(
          fullName: _nameCtrl.text.trim(),
          email: _emailCtrl.text.trim(),
          phone: _phoneCtrl.text.trim(),
          password: _passCtrl.text,
          shopName: _shopNameCtrl.text.trim(),
          city: _cityCtrl.text.trim(),
          state: _stateCtrl.text.trim(),
          pincode: _pinCtrl.text.trim(),
        );
      }
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  Future<void> _saveServerOrigin(String url) async {
    _serverCtrl.text = url;
    final ok = await widget.state.updateServerOrigin(url);
    setState(() {
      _info = ok ? 'Connected to laptop backend: $url' : 'Could not reach $url (check Wi-Fi & server)';
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (s.user != null) ...[
          Card(
            child: ListTile(
              leading: const CircleAvatar(child: Icon(Icons.person)),
              title: Text(s.user!['fullName'].toString(), style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text('${s.user!['email']}\nRoles: ${(s.user!['roles'] as List).join(', ')}'),
            ),
          ),
          ListTile(
            leading: const Icon(Icons.favorite_outline),
            title: Text('${AppStrings.tr(s.locale, 'wishlist')} (${s.wishlistItems.length})'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => WishlistScreen(state: s)),
            ),
          ),
          ListTile(
            leading: const Icon(Icons.notifications_outlined),
            title: Text('${AppStrings.tr(s.locale, 'notifications')} (${s.unreadNotificationCount} unread)'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => NotificationsScreen(state: s)),
            ),
          ),
          if (s.adminShops.isNotEmpty) ...[
            const Divider(),
            const Text('Admin Quick Governance', style: TextStyle(fontWeight: FontWeight.bold)),
            ...s.adminShops.map((sh) {
              final sm = sh as Map;
              return Card(
                child: ListTile(
                  title: Text(sm['name'].toString()),
                  subtitle: Text('Status: ${sm['status']}'),
                  trailing: sm['status'] == 'PENDING'
                      ? FilledButton(
                          onPressed: () => s.approveShopAsAdmin(sm['id'].toString()),
                          child: const Text('Approve & R2'),
                        )
                      : null,
                ),
              );
            }),
          ],
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: s.logout,
            icon: const Icon(Icons.logout),
            label: Text(AppStrings.tr(s.locale, 'signOut')),
          ),
        ] else ...[
          Center(child: Image.asset('assets/images/logo.jpg', height: 56)),
          const SizedBox(height: 10),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'login', label: Text('Sign In')),
              ButtonSegment(value: 'customer_reg', label: Text('Customer')),
              ButtonSegment(value: 'seller_reg', label: Text('Seller')),
            ],
            selected: {_mode},
            onSelectionChanged: (val) => setState(() => _mode = val.first),
          ),
          const SizedBox(height: 12),
          if (_mode == 'login')
            Wrap(
              spacing: 6,
              children: [
                ActionChip(
                  label: const Text('Demo Customer', style: TextStyle(fontSize: 11)),
                  onPressed: () {
                    _emailCtrl.text = 'customer@vkshop.local';
                    _passCtrl.text = 'Customer@1234';
                  },
                ),
                ActionChip(
                  label: const Text('Demo Seller', style: TextStyle(fontSize: 11)),
                  onPressed: () {
                    _emailCtrl.text = 'seller@vkshop.local';
                    _passCtrl.text = 'Seller@1234';
                  },
                ),
                ActionChip(
                  label: const Text('Demo Admin', style: TextStyle(fontSize: 11)),
                  onPressed: () {
                    _emailCtrl.text = 'admin@vkshop.local';
                    _passCtrl.text = 'Admin@1234';
                  },
                ),
              ],
            ),
          const SizedBox(height: 8),
          if (_mode != 'login') ...[
            TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder())),
            const SizedBox(height: 8),
            TextField(controller: _phoneCtrl, decoration: const InputDecoration(labelText: 'Phone (+91...)', border: OutlineInputBorder())),
            const SizedBox(height: 8),
          ],
          TextField(controller: _emailCtrl, decoration: const InputDecoration(labelText: 'Email', border: OutlineInputBorder())),
          const SizedBox(height: 8),
          TextField(controller: _passCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Password', border: OutlineInputBorder())),
          if (_mode == 'seller_reg') ...[
            const SizedBox(height: 8),
            TextField(controller: _shopNameCtrl, decoration: const InputDecoration(labelText: 'Shop Name', border: OutlineInputBorder())),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(child: TextField(controller: _cityCtrl, decoration: const InputDecoration(labelText: 'City', border: OutlineInputBorder()))),
                const SizedBox(width: 6),
                Expanded(child: TextField(controller: _pinCtrl, decoration: const InputDecoration(labelText: 'Pincode', border: OutlineInputBorder()))),
              ],
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: const TextStyle(color: Colors.red, fontSize: 12)),
          ],
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _submitAuth,
            child: Text(_mode == 'login' ? AppStrings.tr(s.locale, 'signIn') : AppStrings.tr(s.locale, 'register')),
          ),
        ],

        const Divider(height: 28),
        ListTile(
          leading: const Icon(Icons.language),
          title: const Text('Language / மொழி'),
          trailing: Text(s.locale == 'ta' ? 'தமிழ்' : 'English'),
          onTap: s.toggleLocale,
        ),
        ListTile(
          leading: const Icon(Icons.brightness_6),
          title: const Text('Dark / Light Theme'),
          onTap: s.toggleTheme,
        ),
        ExpansionTile(
          leading: Icon(s.backendReachable ? Icons.wifi : Icons.wifi_off, color: s.backendReachable ? Colors.green : Colors.orange),
          title: Text(AppStrings.tr(s.locale, 'serverSettings')),
          subtitle: Text(AppConfig.serverOrigin, style: const TextStyle(fontSize: 11)),
          children: [
            Padding(
              padding: const EdgeInsets.all(8),
              child: Column(
                children: [
                  TextField(
                    controller: _serverCtrl,
                    decoration: const InputDecoration(labelText: 'Backend URL', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    children: [
                      ActionChip(label: const Text('Laptop Wi-Fi'), onPressed: () => _saveServerOrigin(AppConfig.laptopWifiDefault)),
                      ActionChip(label: const Text('Emulator'), onPressed: () => _saveServerOrigin(AppConfig.emulatorDefault)),
                      ActionChip(label: const Text('USB adb'), onPressed: () => _saveServerOrigin(AppConfig.usbReverseDefault)),
                    ],
                  ),
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: () => _saveServerOrigin(_serverCtrl.text),
                    child: const Text('Save & Test Connection'),
                  ),
                  if (_info != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_info!, style: const TextStyle(fontSize: 12))),
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }
}
