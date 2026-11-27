import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../state/app_state.dart';

class AccountScreen extends StatefulWidget {
  final VkAppState state;
  const AccountScreen({super.key, required this.state});

  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _isRegister = false;
  String? _error;

  Future<void> _submit() async {
    setState(() => _error = null);
    try {
      if (_isRegister) {
        await widget.state.registerCustomer(_nameCtrl.text.trim(), _emailCtrl.text.trim(), _passCtrl.text);
      } else {
        await widget.state.login(_emailCtrl.text.trim(), _passCtrl.text);
      }
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.state;
    if (s.user != null) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ListTile(
            leading: const CircleAvatar(child: Icon(Icons.person)),
            title: Text(s.user!['fullName'].toString(), style: const TextStyle(fontWeight: FontWeight.bold)),
            subtitle: Text('${s.user!['email']} • Roles: ${(s.user!['roles'] as List).join(', ')}'),
          ),
          const Divider(),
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
          const SizedBox(height: 16),
          ElevatedButton(
            onPressed: s.logout,
            child: Text(AppStrings.tr(s.locale, 'signOut')),
          ),
        ],
      );
    }

    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Center(child: Image.asset('assets/images/logo.jpg', height: 64)),
        const SizedBox(height: 12),
        Text(
          _isRegister ? AppStrings.tr(s.locale, 'register') : AppStrings.tr(s.locale, 'signIn'),
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 16),
        if (_isRegister) ...[
          TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder())),
          const SizedBox(height: 12),
        ],
        TextField(controller: _emailCtrl, decoration: const InputDecoration(labelText: 'Email', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        TextField(controller: _passCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Password', border: OutlineInputBorder())),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!, style: const TextStyle(color: Colors.red, fontSize: 12)),
        ],
        const SizedBox(height: 16),
        ElevatedButton(
          onPressed: _submit,
          child: Text(_isRegister ? AppStrings.tr(s.locale, 'register') : AppStrings.tr(s.locale, 'signIn')),
        ),
        TextButton(
          onPressed: () => setState(() => _isRegister = !_isRegister),
          child: Text(_isRegister ? 'Already have an account? Sign In' : 'New here? Create Account'),
        ),
      ],
    );
  }
}
