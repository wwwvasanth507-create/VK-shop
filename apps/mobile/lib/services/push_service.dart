import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'api_client.dart';

class PushNotificationService {
  static Future<void> initializeAndRegister(ApiClient api) async {
    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp();
      }
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission();
      final token = await messaging.getToken();
      if (token != null && await api.getAccessToken() != null) {
        await api.request(
          '/notifications/devices',
          method: 'POST',
          body: {'channel': 'FCM', 'token': token},
        );
      }
    } catch (_) {
      // Safe fallback when google-services.json is not yet configured in local dev builds
    }
  }
}
