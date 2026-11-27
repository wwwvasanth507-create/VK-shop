import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../config/app_config.dart';

class ApiClient {
  final FlutterSecureStorage _secure = const FlutterSecureStorage();
  static const _accessKey = 'vk_access_token';
  static const _refreshKey = 'vk_refresh_token';
  static const _guestKey = 'vk_guest_token';

  Future<String?> getAccessToken() => _secure.read(key: _accessKey);

  Future<void> saveTokens(String access, String refresh) async {
    await _secure.write(key: _accessKey, value: access);
    await _secure.write(key: _refreshKey, value: refresh);
  }

  Future<void> clearTokens() async {
    await _secure.delete(key: _accessKey);
    await _secure.delete(key: _refreshKey);
  }

  Future<String> _getOrCreateGuestToken() async {
    final prefs = await SharedPreferences.getInstance();
    var token = prefs.getString(_guestKey);
    if (token == null || token.isEmpty) {
      token = 'and-${DateTime.now().microsecondsSinceEpoch}';
      await prefs.setString(_guestKey, token);
    }
    return token;
  }

  Future<bool> checkHealth() async {
    try {
      final res = await http
          .get(Uri.parse('${AppConfig.apiBaseUrl}/health'))
          .timeout(const Duration(seconds: 4));
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  Future<dynamic> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? body,
    bool retryOn401 = true,
  }) async {
    final token = await getAccessToken();
    final guest = await _getOrCreateGuestToken();
    final uri = Uri.parse('${AppConfig.apiBaseUrl}$path');

    final headers = <String, String>{
      'Content-Type': 'application/json',
      'x-guest-token': guest,
      if (token != null) 'Authorization': 'Bearer $token',
    };

    late http.Response res;
    const timeout = Duration(seconds: 10);
    if (method == 'POST') {
      res = await http
          .post(uri, headers: headers, body: body != null ? jsonEncode(body) : null)
          .timeout(timeout);
    } else if (method == 'PATCH') {
      res = await http
          .patch(uri, headers: headers, body: body != null ? jsonEncode(body) : null)
          .timeout(timeout);
    } else if (method == 'DELETE') {
      res = await http.delete(uri, headers: headers).timeout(timeout);
    } else {
      res = await http.get(uri, headers: headers).timeout(timeout);
    }

    if (res.statusCode == 401 && retryOn401) {
      final refreshed = await _tryRefresh();
      if (refreshed) {
        return request(path, method: method, body: body, retryOn401: false);
      }
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      String msg = res.reasonPhrase ?? 'API Error';
      try {
        final decoded = jsonDecode(res.body);
        if (decoded is Map && decoded['message'] != null) {
          final rawMsg = decoded['message'];
          msg = rawMsg is List ? rawMsg.join(', ') : rawMsg.toString();
        }
      } catch (_) {}
      throw Exception(msg);
    }

    if (res.body.isEmpty) return null;
    return jsonDecode(res.body);
  }

  Future<bool> _tryRefresh() async {
    final refreshToken = await _secure.read(key: _refreshKey);
    if (refreshToken == null) return false;
    try {
      final res = await http
          .post(
            Uri.parse('${AppConfig.apiBaseUrl}/auth/refresh'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'refreshToken': refreshToken}),
          )
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200 || res.statusCode == 201) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        await saveTokens(data['accessToken'] as String, data['refreshToken'] as String);
        return true;
      }
    } catch (_) {}
    await clearTokens();
    return false;
  }

  Future<Map<String, dynamic>> uploadSellerImage(File file, {String category = 'products'}) async {
    final token = await getAccessToken();
    final uri = Uri.parse('${AppConfig.apiBaseUrl}/storage/seller/uploads/direct');
    final req = http.MultipartRequest('POST', uri);
    if (token != null) req.headers['Authorization'] = 'Bearer $token';
    req.fields['category'] = category;
    req.fields['visibility'] = category == 'documents' ? 'PRIVATE' : 'PUBLIC';
    req.fields['idempotencyKey'] = 'mob-${DateTime.now().microsecondsSinceEpoch}';
    req.files.add(await http.MultipartFile.fromPath('file', file.path));

    final streamed = await req.send().timeout(const Duration(seconds: 30));
    final body = await streamed.stream.bytesToString();
    if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
      throw Exception('Upload failed: $body');
    }
    return jsonDecode(body) as Map<String, dynamic>;
  }
}
