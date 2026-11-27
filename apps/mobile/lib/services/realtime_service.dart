import 'dart:async';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../config/app_config.dart';

class RealtimeService {
  io.Socket? _socket;
  Timer? _heartbeatTimer;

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

    _heartbeatTimer = Timer.periodic(const Duration(seconds: 25), (_) {
      sendHeartbeat();
    });
  }

  void sendHeartbeat() {
    _socket?.emit('heartbeat', {'ts': DateTime.now().millisecondsSinceEpoch});
  }

  void disconnect() {
    _heartbeatTimer?.cancel();
    _heartbeatTimer = null;
    _socket?.dispose();
    _socket = null;
  }
}
