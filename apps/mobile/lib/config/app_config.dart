import 'package:shared_preferences/shared_preferences.dart';

class AppConfig {
  static const String brandName = 'VK Shop';
  static const String laptopWifiDefault = 'http://10.137.231.96:4000';
  static const String emulatorDefault = 'http://10.0.2.2:4000';
  static const String usbReverseDefault = 'http://127.0.0.1:4000';

  static const String _envOverride = String.fromEnvironment('API_ORIGIN', defaultValue: '');
  static String _serverOrigin = _envOverride.isNotEmpty ? _envOverride : laptopWifiDefault;

  static String get serverOrigin => _serverOrigin;
  static String get apiBaseUrl => '$_serverOrigin/api/v1';
  static String get websocketUrl => _serverOrigin;
  static String get mediaBaseUrl => '$_serverOrigin/api/v1/media';

  static Future<void> loadSavedOrigin() async {
    if (_envOverride.isNotEmpty) return;
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('vk_server_origin');
    if (saved != null && saved.trim().isNotEmpty) {
      _serverOrigin = saved.trim().replaceAll(RegExp(r'/+$'), '');
    }
  }

  static Future<void> setServerOrigin(String origin) async {
    final normalized = origin.trim().replaceAll(RegExp(r'/+$'), '');
    _serverOrigin = normalized;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('vk_server_origin', normalized);
  }

  static String resolveMediaUrl(String? rawUrl) {
    if (rawUrl == null || rawUrl.isEmpty) return '';
    try {
      final parsed = Uri.parse(rawUrl);
      final current = Uri.parse(_serverOrigin);
      if (parsed.path.contains('/media/')) {
        return parsed.replace(scheme: current.scheme, host: current.host, port: current.port).toString();
      }
      return rawUrl;
    } catch (_) {
      return rawUrl;
    }
  }
}
