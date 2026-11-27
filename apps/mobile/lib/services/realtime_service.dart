import 'package:socket_io_client/socket_io_client.dart' as io;
import '../config/app_config.dart';

class RealtimeService {
  io.Socket? _socket;

  void connect({
    String? accessToken,
    required void Function(Map<String, dynamic> event) onEvent,
  }) {
    disconnect();
    final opts = io.OptionBuilder()
        .setTransports(['websocket', 'polling'])
        .enableReconnection()
        .setAuth(accessToken != null ? {'token': accessToken} : <String, dynamic>{})
        .build();

    _socket = io.io('${AppConfig.websocketUrl}/ws', opts);
    _socket?.on('vkshop.event', (data) {
      if (data is Map) {
        onEvent(Map<String, dynamic>.from(data));
      }
    });
  }

  void sendHeartbeat() {
    _socket?.emit('heartbeat', {'ts': DateTime.now().millisecondsSinceEpoch});
  }

  void disconnect() {
    _socket?.dispose();
    _socket = null;
  }
}
