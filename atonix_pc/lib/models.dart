import 'dart:convert';
import 'dart:io';

class AppConfig {
  String host;
  String port;
  String apiKey;
  String deviceName;
  String systemPrompt;
  String themeMode; // 'light' | 'dark'
  String themeVariant; // 'snow_white' | 'pure_white' | 'mild_white' | 'pure_dark' | 'grey_dark' | 'midnight_dark'
  int accentHex;
  bool compactDensity;
  bool animationsEnabled;
  bool autoCollectMemory;
  double temperature;
  double topP;
  int maxTokens;
  bool onboardingCompleted;
  bool notifyReplies;
  bool notifyErrors;
  bool autoReconnect;
  bool confirmDestructive;
  bool defaultUncensor;
  bool voiceAutoListen;
  bool voiceSpeakReplies;
  String? voiceModel;

  AppConfig({
    this.host = '127.0.0.1',
    this.port = '8080',
    this.apiKey = '',
    this.deviceName = 'ATONIX PC',
    this.systemPrompt = 'You are a helpful, concise local AI assistant.',
    this.themeMode = 'light',
    this.themeVariant = 'snow_white',
    this.accentHex = 0xFF5ED321,
    this.compactDensity = false,
    this.animationsEnabled = true,
    this.autoCollectMemory = true,
    this.temperature = 0.7,
    this.topP = 0.9,
    this.maxTokens = 2048,
    this.onboardingCompleted = false,
    this.notifyReplies = true,
    this.notifyErrors = true,
    this.autoReconnect = true,
    this.confirmDestructive = true,
    this.defaultUncensor = false,
    this.voiceAutoListen = true,
    this.voiceSpeakReplies = true,
    this.voiceModel,
  });

  Map<String, dynamic> toJson() => {
        'host': host,
        'port': port,
        'apiKey': apiKey,
        'deviceName': deviceName,
        'systemPrompt': systemPrompt,
        'themeMode': themeMode,
        'themeVariant': themeVariant,
        'accentHex': accentHex,
        'compactDensity': compactDensity,
        'animationsEnabled': animationsEnabled,
        'autoCollectMemory': autoCollectMemory,
        'temperature': temperature,
        'topP': topP,
        'maxTokens': maxTokens,
        'onboardingCompleted': onboardingCompleted,
        'notifyReplies': notifyReplies,
        'notifyErrors': notifyErrors,
        'autoReconnect': autoReconnect,
        'confirmDestructive': confirmDestructive,
        'defaultUncensor': defaultUncensor,
        'voiceAutoListen': voiceAutoListen,
        'voiceSpeakReplies': voiceSpeakReplies,
        'voiceModel': voiceModel,
      };

  factory AppConfig.fromJson(Map<String, dynamic> j) => AppConfig(
        host: (j['host'] as String?) ?? '192.168.1.36',
        port: (j['port'] as String?) ?? '8080',
        apiKey: (j['apiKey'] as String?) ?? '',
        deviceName: (j['deviceName'] as String?) ?? 'Android Phone',
        systemPrompt: (j['systemPrompt'] as String?) ??
            'You are a helpful, concise local AI assistant.',
        themeMode: (j['themeMode'] as String?) ?? 'light',
        themeVariant: (j['themeVariant'] as String?) ??
            (((j['themeMode'] as String?) == 'dark') ? 'grey_dark' : 'snow_white'),
        accentHex: (j['accentHex'] as int?) ?? 0xFF5ED321,
        compactDensity: (j['compactDensity'] as bool?) ?? false,
        animationsEnabled: (j['animationsEnabled'] as bool?) ?? true,
        autoCollectMemory: (j['autoCollectMemory'] as bool?) ?? true,
        temperature: ((j['temperature'] as num?) ?? 0.7).toDouble(),
        topP: ((j['topP'] as num?) ?? 0.9).toDouble(),
        maxTokens: (j['maxTokens'] as int?) ?? 2048,
        onboardingCompleted: (j['onboardingCompleted'] as bool?) ?? false,
        notifyReplies: (j['notifyReplies'] as bool?) ?? true,
        notifyErrors: (j['notifyErrors'] as bool?) ?? true,
        autoReconnect: (j['autoReconnect'] as bool?) ?? true,
        confirmDestructive: (j['confirmDestructive'] as bool?) ?? true,
        defaultUncensor: (j['defaultUncensor'] as bool?) ?? false,
        voiceAutoListen: (j['voiceAutoListen'] as bool?) ?? true,
        voiceSpeakReplies: (j['voiceSpeakReplies'] as bool?) ?? true,
        voiceModel: j['voiceModel'] as String?,
      );
}

class UserProfileData {
  String name;
  String dateOfBirth;
  String nation;
  String state;
  String languages;
  String occupation;
  String timezone;
  String responseStyle;
  String bio;

  UserProfileData({
    this.name = '',
    this.dateOfBirth = '',
    this.nation = '',
    this.state = '',
    this.languages = '',
    this.occupation = '',
    this.timezone = '',
    this.responseStyle = 'Balanced & Clear',
    this.bio = '',
  });

  Map<String, dynamic> toJson() => {
        'name': name,
        'dateOfBirth': dateOfBirth,
        'nation': nation,
        'state': state,
        'languages': languages,
        'occupation': occupation,
        'timezone': timezone,
        'responseStyle': responseStyle,
        'bio': bio,
      };

  factory UserProfileData.fromJson(Map<String, dynamic> j) => UserProfileData(
        name: (j['name'] as String?) ?? '',
        dateOfBirth: (j['dateOfBirth'] as String?) ?? '',
        nation: (j['nation'] as String?) ?? '',
        state: (j['state'] as String?) ?? '',
        languages: (j['languages'] as String?) ?? '',
        occupation: (j['occupation'] as String?) ?? '',
        timezone: (j['timezone'] as String?) ?? '',
        responseStyle: (j['responseStyle'] as String?) ?? 'Balanced & Clear',
        bio: (j['bio'] as String?) ?? '',
      );

  String toSystemBlock() {
    final lines = <String>[];
    if (name.trim().isNotEmpty) lines.add('Name: ${name.trim()}');
    if (dateOfBirth.trim().isNotEmpty) lines.add('Date of Birth: ${dateOfBirth.trim()}');
    if (nation.trim().isNotEmpty) lines.add('Nation: ${nation.trim()}');
    if (state.trim().isNotEmpty) lines.add('State: ${state.trim()}');
    if (languages.trim().isNotEmpty) lines.add('Languages: ${languages.trim()}');
    if (occupation.trim().isNotEmpty) lines.add('Occupation: ${occupation.trim()}');
    if (timezone.trim().isNotEmpty) lines.add('Timezone: ${timezone.trim()}');
    if (responseStyle.trim().isNotEmpty) lines.add('Preferred Style: ${responseStyle.trim()}');
    if (bio.trim().isNotEmpty) lines.add('Bio: ${bio.trim()}');
    if (lines.isEmpty) return '';
    return '\n[User Account Profile]\n${lines.join('\n')}\n';
  }
}

class MemoryItem {
  final String id;
  String category;
  String content;
  final String createdAt;
  bool confirmed;

  MemoryItem({
    required this.id,
    required this.category,
    required this.content,
    required this.createdAt,
    this.confirmed = true,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'category': category,
        'content': content,
        'createdAt': createdAt,
        'confirmed': confirmed,
      };

  factory MemoryItem.fromJson(Map<String, dynamic> j) => MemoryItem(
        id: (j['id'] as String?) ?? DateTime.now().millisecondsSinceEpoch.toString(),
        category: (j['category'] as String?) ?? 'Personal Preferences',
        content: (j['content'] as String?) ?? '',
        createdAt: (j['createdAt'] as String?) ?? '',
        confirmed: (j['confirmed'] as bool?) ?? true,
      );
}

class ChatMsg {
  final String id;
  final String role;
  String content;
  final String timestamp;
  String? model;
  int? approxTokens;
  int? latencyMs;
  String? attachmentName;
  String? attachmentText;
  String? attachmentImageBase64;
  String? attachmentMime;

  ChatMsg({
    required this.id,
    required this.role,
    required this.content,
    required this.timestamp,
    this.model,
    this.approxTokens,
    this.latencyMs,
    this.attachmentName,
    this.attachmentText,
    this.attachmentImageBase64,
    this.attachmentMime,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'role': role,
        'content': content,
        'timestamp': timestamp,
        'model': model,
        'approxTokens': approxTokens,
        'latencyMs': latencyMs,
        'attachmentName': attachmentName,
        'attachmentText': attachmentText,
        'attachmentImageBase64': attachmentImageBase64,
        'attachmentMime': attachmentMime,
      };

  factory ChatMsg.fromJson(Map<String, dynamic> j) => ChatMsg(
        id: (j['id'] as String?) ?? DateTime.now().microsecondsSinceEpoch.toString(),
        role: (j['role'] as String?) ?? 'user',
        content: (j['content'] as String?) ?? '',
        timestamp: (j['timestamp'] as String?) ?? '',
        model: j['model'] as String?,
        approxTokens: j['approxTokens'] as int?,
        latencyMs: j['latencyMs'] as int?,
        attachmentName: j['attachmentName'] as String?,
        attachmentText: j['attachmentText'] as String?,
        attachmentImageBase64: j['attachmentImageBase64'] as String?,
        attachmentMime: j['attachmentMime'] as String?,
      );
}

class ChatThread {
  final String id;
  String mode; // 'casual' | 'work'
  String title;
  bool pinned;
  String updatedAt;
  String? modelId;
  List<ChatMsg> messages;

  ChatThread({
    required this.id,
    required this.mode,
    required this.title,
    this.pinned = false,
    required this.updatedAt,
    this.modelId,
    required this.messages,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'mode': mode,
        'title': title,
        'pinned': pinned,
        'updatedAt': updatedAt,
        'modelId': modelId,
        'messages': messages.map((m) => m.toJson()).toList(),
      };

  factory ChatThread.fromJson(Map<String, dynamic> j) => ChatThread(
        id: (j['id'] as String?) ?? DateTime.now().microsecondsSinceEpoch.toString(),
        mode: (j['mode'] as String?) ?? 'casual',
        title: (j['title'] as String?) ?? 'New Chat',
        pinned: (j['pinned'] as bool?) ?? false,
        updatedAt: (j['updatedAt'] as String?) ?? '',
        modelId: j['modelId'] as String?,
        messages: ((j['messages'] as List<dynamic>?) ?? [])
            .whereType<Map<String, dynamic>>()
            .map(ChatMsg.fromJson)
            .toList(),
      );
}

class RequestStatEntry {
  final String model;
  final int statusCode;
  final int durationMs;
  final int tokens;
  final String timestamp;

  RequestStatEntry({
    required this.model,
    required this.statusCode,
    required this.durationMs,
    required this.tokens,
    required this.timestamp,
  });
}

class LocalStore {
  static String get _dirPath {
    if (Platform.isWindows) {
      final appData = Platform.environment['APPDATA'];
      if (appData != null && appData.isNotEmpty) {
        return '$appData\\ATONIX-PC';
      }
    }
    return '${Directory.systemTemp.path}${Platform.pathSeparator}atonix_pc_store';
  }

  static Future<File> _file(String name) async {
    final dir = Directory(_dirPath);
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
    return File('${dir.path}/$name');
  }

  static Future<AppConfig> loadConfig() async {
    try {
      final f = await _file('config.json');
      if (await f.exists()) {
        return AppConfig.fromJson(
          jsonDecode(await f.readAsString()) as Map<String, dynamic>,
        );
      }
    } catch (_) {}
    return AppConfig();
  }

  static Future<void> saveConfig(AppConfig cfg) async {
    try {
      final f = await _file('config.json');
      await f.writeAsString(jsonEncode(cfg.toJson()));
    } catch (_) {}
  }

  static Future<UserProfileData> loadProfile() async {
    try {
      final f = await _file('profile.json');
      if (await f.exists()) {
        return UserProfileData.fromJson(
          jsonDecode(await f.readAsString()) as Map<String, dynamic>,
        );
      }
    } catch (_) {}
    return UserProfileData();
  }

  static Future<void> saveProfile(UserProfileData p) async {
    try {
      final f = await _file('profile.json');
      await f.writeAsString(jsonEncode(p.toJson()));
    } catch (_) {}
  }

  static Future<List<MemoryItem>> loadMemories() async {
    try {
      final f = await _file('memories.json');
      if (await f.exists()) {
        final list = jsonDecode(await f.readAsString()) as List<dynamic>;
        return list.whereType<Map<String, dynamic>>().map(MemoryItem.fromJson).toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<void> saveMemories(List<MemoryItem> items) async {
    try {
      final f = await _file('memories.json');
      await f.writeAsString(jsonEncode(items.map((e) => e.toJson()).toList()));
    } catch (_) {}
  }

  static Future<List<ChatThread>> loadThreads() async {
    try {
      final f = await _file('threads.json');
      if (await f.exists()) {
        final list = jsonDecode(await f.readAsString()) as List<dynamic>;
        return list.whereType<Map<String, dynamic>>().map(ChatThread.fromJson).toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<void> saveThreads(List<ChatThread> threads) async {
    try {
      final f = await _file('threads.json');
      await f.writeAsString(jsonEncode(threads.map((e) => e.toJson()).toList()));
    } catch (_) {}
  }
}
