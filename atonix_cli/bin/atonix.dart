import 'dart:convert';
import 'dart:io';

class CliConfig {
  String bindHost;
  int port;
  String apiKey;
  int ctxSize;
  int gpuLayers;
  int threads;
  String? activeModelPath;
  List<String> modelPaths;
  List<String> scanFolders;

  CliConfig({
    this.bindHost = '0.0.0.0',
    this.port = 8080,
    this.apiKey = '',
    this.ctxSize = 8192,
    this.gpuLayers = 99,
    this.threads = 6,
    this.activeModelPath,
    List<String>? modelPaths,
    List<String>? scanFolders,
  })  : modelPaths = modelPaths ?? [],
        scanFolders = scanFolders ?? [];

  static String get appDir {
    final appData = Platform.environment['APPDATA'] ?? Directory.systemTemp.path;
    return '$appData${Platform.pathSeparator}ATONIX-CLI';
  }

  static String get _cfgPath => '$appDir${Platform.pathSeparator}config.json';
  static String get _pidPath => '$appDir${Platform.pathSeparator}server.json';

  static Future<CliConfig> load() async {
    try {
      final f = File(_cfgPath);
      if (await f.exists()) {
        final j = jsonDecode(await f.readAsString()) as Map<String, dynamic>;
        return CliConfig(
          bindHost: (j['bindHost'] as String?) ?? '0.0.0.0',
          port: (j['port'] as int?) ?? 8080,
          apiKey: (j['apiKey'] as String?) ?? '',
          ctxSize: (j['ctxSize'] as int?) ?? 8192,
          gpuLayers: (j['gpuLayers'] as int?) ?? 99,
          threads: (j['threads'] as int?) ?? 6,
          activeModelPath: j['activeModelPath'] as String?,
          modelPaths: ((j['modelPaths'] as List<dynamic>?) ?? []).cast<String>(),
          scanFolders: ((j['scanFolders'] as List<dynamic>?) ?? []).cast<String>(),
        );
      }
    } catch (_) {}
    final cfg = CliConfig();
    final userProfile = Platform.environment['USERPROFILE'];
    if (userProfile != null) {
      final dl = '$userProfile${Platform.pathSeparator}Downloads${Platform.pathSeparator}ATONIX-Models';
      if (Directory(dl).existsSync()) cfg.scanFolders.add(dl);
    }
    return cfg;
  }

  Future<void> save() async {
    final f = File(_cfgPath);
    await f.parent.create(recursive: true);
    await f.writeAsString(jsonEncode({
      'bindHost': bindHost,
      'port': port,
      'apiKey': apiKey,
      'ctxSize': ctxSize,
      'gpuLayers': gpuLayers,
      'threads': threads,
      'activeModelPath': activeModelPath,
      'modelPaths': modelPaths,
      'scanFolders': scanFolders,
    }));
  }

  String get localUrl => 'http://127.0.0.1:$port';

  Map<String, String> headers() {
    final h = <String, String>{
      'Content-Type': 'application/json',
      'X-Atonix-Client': 'ATONIX CLI',
    };
    if (apiKey.trim().isNotEmpty) {
      h['Authorization'] = 'Bearer ${apiKey.trim()}';
    }
    return h;
  }
}

Future<void> main(List<String> args) async {
  final cfg = await CliConfig.load();
  if (args.isEmpty || args.contains('--help') || args.contains('-h')) {
    _printHelp();
    return;
  }

  final cmd = args.first.toLowerCase();
  final rest = args.skip(1).toList();

  switch (cmd) {
    case 'add':
    case 'import':
      await _handleAdd(cfg, rest);
      break;
    case 'models':
    case 'list':
      await _handleModels(cfg);
      break;
    case 'serve':
    case 'start':
      await _handleServe(cfg, rest);
      break;
    case 'stop':
      await _handleStop();
      break;
    case 'status':
      await _handleStatus(cfg);
      break;
    case 'config':
      await _handleConfig(cfg, rest);
      break;
    case 'ask':
      await _handleAsk(cfg, rest);
      break;
    case 'chat':
      await _handleChat(cfg, rest);
      break;
    case 'update':
    case 'updates':
      await _handleUpdate(rest);
      break;
    case '--version':
    case '-v':
      stdout.writeln('ATONIX CLI v26.12.14.2');
      break;
    default:
      stderr.writeln('Unknown command: $cmd');
      _printHelp();
      exitCode = 1;
  }
}

void _printHelp() {
  stdout.writeln('''
ATONIX CLI — Standalone Local AI Host & Chat

Usage:
  atonix add <gguf_file_or_folder>   Import a GGUF model or folder
  atonix models                      List available local GGUF models
  atonix serve [model_index_or_path] Start standalone llama.cpp API server
  atonix stop                        Stop running ATONIX CLI server
  atonix status                      Show server status, PID, and LAN URL
  atonix config [--port 8080] [--bind 0.0.0.0] [--ctx 8192] [--ngl 99] [--threads 6] [--key <k>]
  atonix ask "<prompt>" [--web]      Ask a single question (auto-starts model if needed)
  atonix chat [--web]                Start interactive streaming chat
  atonix update [--download]         Check for updates, view patch notes, and download
''');
}

const String _kCliVersion = '26.12.14.2';

bool _isNewerCliVersion(String latest, String current) {
  List<int> parse(String s) => s
      .trim()
      .replaceFirst(RegExp(r'^[vV]'), '')
      .split(RegExp(r'[.\-+]'))
      .map((e) => int.tryParse(e) ?? 0)
      .toList();
  final l = parse(latest);
  final c = parse(current);
  final maxLen = l.length > c.length ? l.length : c.length;
  for (var i = 0; i < maxLen; i++) {
    final lv = i < l.length ? l[i] : 0;
    final cv = i < c.length ? c[i] : 0;
    if (lv > cv) return true;
    if (lv < cv) return false;
  }
  return false;
}

Future<void> _handleUpdate(List<String> args) async {
  stdout.writeln('ATONIX CLI v$_kCliVersion — Checking for updates...');
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 10);
  String? latest;
  String notes = '';
  String dlUrl = '';
  String fileName = 'ATONIX-CLI-win64.zip';

  try {
    final req = await client.getUrl(Uri.parse('https://api.github.com/repos/narotechindia-code/atonix/releases/latest'));
    req.headers.set('User-Agent', 'ATONIX-CLI-Updater/1.0');
    final resp = await req.close();
    if (resp.statusCode == 200) {
      final json = jsonDecode(await resp.transform(utf8.decoder).join()) as Map<String, dynamic>;
      latest = (json['tag_name'] ?? _kCliVersion).toString().replaceFirst(RegExp(r'^[vV]'), '');
      notes = (json['body'] ?? '').toString();
      for (final a in (json['assets'] as List? ?? [])) {
        if (a is Map && (a['name'] ?? '').toString().contains('ATONIX-CLI')) {
          dlUrl = (a['browser_download_url'] ?? '').toString();
          fileName = (a['name'] ?? fileName).toString();
          break;
        }
      }
    }
  } catch (_) {}

  if (latest == null) {
    try {
      final req = await client.getUrl(Uri.parse('https://atonix.narotech.in/updates.json'));
      final resp = await req.close();
      if (resp.statusCode == 200) {
        final json = jsonDecode(await resp.transform(utf8.decoder).join()) as Map<String, dynamic>;
        latest = (json['version'] ?? _kCliVersion).toString().replaceFirst(RegExp(r'^[vV]'), '');
        notes = (json['notes'] ?? '').toString();
        final plat = (json['platforms'] as Map?)?['cli'] as Map?;
        dlUrl = (plat?['url'] ?? '').toString();
        if (dlUrl.startsWith('./')) dlUrl = 'https://atonix.narotech.in/${dlUrl.substring(2)}';
        fileName = (plat?['fileName'] ?? fileName).toString();
      }
    } catch (_) {}
  }

  if (latest == null) {
    stderr.writeln('Unable to reach update server.');
    client.close();
    exitCode = 1;
    return;
  }

  final hasUpdate = _isNewerCliVersion(latest, _kCliVersion);
  stdout.writeln(hasUpdate
      ? '\nUpdate available: v$_kCliVersion -> v$latest'
      : '\nYou are on the latest version (v$latest).');
  if (notes.isNotEmpty) {
    stdout.writeln('\nPatch Notes:\n$notes');
  }
  if (hasUpdate && dlUrl.isNotEmpty) {
    stdout.writeln('\nDownload URL: $dlUrl');
    if (args.contains('--install') && Platform.isWindows) {
      final tmpDir = Directory('${Directory.systemTemp.path}\\atonix_cli_update');
      if (await tmpDir.exists()) await tmpDir.delete(recursive: true);
      await tmpDir.create(recursive: true);
      final zipPath = '${tmpDir.path}\\$fileName';
      stdout.writeln('Downloading $fileName...');
      final req = await client.getUrl(Uri.parse(dlUrl));
      final resp = await req.close();
      await resp.pipe(File(zipPath).openWrite());
      final extDir = '${tmpDir.path}\\extracted';
      await Process.run('powershell', [
        '-NoProfile',
        '-Command',
        "Expand-Archive -Path '$zipPath' -DestinationPath '$extDir' -Force",
      ]);
      final currentExe = Platform.resolvedExecutable;
      final newExe = '$extDir\\atonix.exe';
      if (await File(newExe).exists() && currentExe.toLowerCase().endsWith('.exe')) {
        final cmdFile = File('${tmpDir.path}\\apply_cli_update.cmd');
        await cmdFile.writeAsString('@echo off\r\ntimeout /t 1 /nobreak >nul\r\nmove /Y "$newExe" "$currentExe"\r\necho ATONIX CLI updated to v$latest!\r\n');
        await Process.start('cmd', ['/c', 'start', '', '/min', cmdFile.path], mode: ProcessStartMode.detached);
        stdout.writeln('Applying update to $currentExe...');
      } else {
        stdout.writeln('Extracted update to $extDir');
      }
    } else if (args.contains('--download')) {
      final home = Platform.environment['USERPROFILE'] ?? Platform.environment['HOME'] ?? '.';
      final outPath = '$home${Platform.pathSeparator}Downloads${Platform.pathSeparator}$fileName';
      stdout.writeln('Downloading to $outPath ...');
      final req = await client.getUrl(Uri.parse(dlUrl));
      final resp = await req.close();
      final sink = File(outPath).openWrite();
      await resp.pipe(sink);
      stdout.writeln('Saved: $outPath');
    } else {
      stdout.writeln('Run `atonix update --install` (or `--download`) to update.');
    }
  }
  client.close();
}

String? _flagVal(List<String> args, String flag) {
  final i = args.indexOf(flag);
  if (i >= 0 && i + 1 < args.length) return args[i + 1];
  return null;
}

String? _findLlamaServer() {
  final exeDir = File(Platform.resolvedExecutable).parent.path;
  final candidates = [
    '$exeDir${Platform.pathSeparator}llama${Platform.pathSeparator}llama-server.exe',
    '$exeDir${Platform.pathSeparator}llama-server.exe',
    '$exeDir${Platform.pathSeparator}..${Platform.pathSeparator}ATONIX-Host${Platform.pathSeparator}resources${Platform.pathSeparator}llama${Platform.pathSeparator}llama-server.exe',
  ];
  for (final c in candidates) {
    if (File(c).existsSync()) return File(c).absolute.path;
  }
  return null;
}

List<File> _discoverModels(CliConfig cfg) {
  final seen = <String>{};
  final out = <File>[];

  void addIfValid(String p) {
    final norm = File(p).absolute.path;
    if (norm.toLowerCase().endsWith('.gguf') && File(norm).existsSync()) {
      if (seen.add(norm.toLowerCase())) out.add(File(norm));
    }
  }

  for (final p in cfg.modelPaths) {
    addIfValid(p);
  }
  for (final dirPath in cfg.scanFolders) {
    final d = Directory(dirPath);
    if (!d.existsSync()) continue;
    try {
      for (final ent in d.listSync(recursive: true, followLinks: false)) {
        if (ent is File && ent.path.toLowerCase().endsWith('.gguf')) {
          addIfValid(ent.path);
        }
      }
    } catch (_) {}
  }
  return out;
}

String _fmtBytes(int bytes) {
  if (bytes >= 1024 * 1024 * 1024) {
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
  }
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

Future<void> _handleAdd(CliConfig cfg, List<String> args) async {
  var target = args.join(' ').trim().replaceAll('"', '');
  if (target.isEmpty) {
    stdout.write('Enter path to .gguf file or folder: ');
    target = (stdin.readLineSync() ?? '').trim().replaceAll('"', '');
  }
  if (target.isEmpty) return;

  if (FileSystemEntity.isDirectorySync(target)) {
    final abs = Directory(target).absolute.path;
    if (!cfg.scanFolders.contains(abs)) cfg.scanFolders.add(abs);
    await cfg.save();
    final found = _discoverModels(cfg);
    stdout.writeln('Added folder: $abs (Total discovered models: ${found.length})');
  } else if (File(target).existsSync() && target.toLowerCase().endsWith('.gguf')) {
    final abs = File(target).absolute.path;
    if (!cfg.modelPaths.contains(abs)) cfg.modelPaths.add(abs);
    cfg.activeModelPath ??= abs;
    await cfg.save();
    stdout.writeln('Imported model: $abs');
  } else {
    stderr.writeln('Not a valid .gguf file or directory: $target');
    exitCode = 1;
  }
}

Future<void> _handleModels(CliConfig cfg) async {
  final models = _discoverModels(cfg);
  if (models.isEmpty) {
    stdout.writeln('No GGUF models found.');
    stdout.writeln('Import one with: atonix add "C:\\path\\to\\model.gguf"');
    return;
  }
  stdout.writeln('Local GGUF Models (${models.length}):');
  for (var i = 0; i < models.length; i++) {
    final f = models[i];
    final name = f.uri.pathSegments.last;
    final mark = (cfg.activeModelPath?.toLowerCase() == f.path.toLowerCase()) ? '*' : ' ';
    stdout.writeln('  [$i]$mark $name (${_fmtBytes(f.lengthSync())})');
    stdout.writeln('       ${f.path}');
  }
}

Future<List<String>> _getLanIps() async {
  final ips = <String>[];
  try {
    final ifaces = await NetworkInterface.list(type: InternetAddressType.IPv4);
    for (final iface in ifaces) {
      for (final addr in iface.addresses) {
        if (!addr.isLoopback && !addr.address.startsWith('169.254.')) {
          ips.add(addr.address);
        }
      }
    }
  } catch (_) {}
  return ips;
}

Future<bool> _isServerHealthy(CliConfig cfg) async {
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 2);
  try {
    final req = await client.getUrl(Uri.parse('${cfg.localUrl}/health'));
    final resp = await req.close().timeout(const Duration(seconds: 2));
    await resp.drain();
    return resp.statusCode == 200;
  } catch (_) {
    return false;
  } finally {
    client.close();
  }
}

Future<File?> _pickModelInteractive(CliConfig cfg, String? selector) async {
  final models = _discoverModels(cfg);
  if (selector != null && selector.trim().isNotEmpty) {
    final s = selector.trim().replaceAll('"', '');
    if (File(s).existsSync()) return File(s).absolute;
    final idx = int.tryParse(s);
    if (idx != null && idx >= 0 && idx < models.length) return models[idx];
    for (final m in models) {
      if (m.path.toLowerCase().contains(s.toLowerCase())) return m;
    }
    stderr.writeln('Model not found: $s');
    return null;
  }

  if (models.isEmpty) {
    stdout.write('No saved GGUF models. Enter full path to a .gguf file: ');
    final p = (stdin.readLineSync() ?? '').trim().replaceAll('"', '');
    if (p.isNotEmpty && File(p).existsSync()) {
      cfg.modelPaths.add(File(p).absolute.path);
      await cfg.save();
      return File(p).absolute;
    }
    return null;
  }

  if (models.length == 1) return models.first;
  stdout.writeln('Select a GGUF model:');
  for (var i = 0; i < models.length; i++) {
    final f = models[i];
    stdout.writeln('  [$i] ${f.uri.pathSegments.last} (${_fmtBytes(f.lengthSync())})');
  }
  stdout.write('Enter number [0-${models.length - 1}]: ');
  final ans = int.tryParse((stdin.readLineSync() ?? '').trim());
  if (ans == null || ans < 0 || ans >= models.length) return null;
  return models[ans];
}

Future<bool> _handleServe(CliConfig cfg, List<String> args) async {
  final llama = _findLlamaServer();
  if (llama == null) {
    stderr.writeln('llama-server.exe not found in ATONIX-CLI\\llama\\');
    exitCode = 1;
    return false;
  }

  final selector = args.isNotEmpty ? args.join(' ') : null;
  final modelFile = await _pickModelInteractive(cfg, selector);
  if (modelFile == null) {
    exitCode = 1;
    return false;
  }

  await _handleStop(silent: true);

  cfg.activeModelPath = modelFile.path;
  await cfg.save();

  final modelName = modelFile.uri.pathSegments.last;
  stdout.writeln('Starting standalone ATONIX CLI server...');
  stdout.writeln('  Engine : $llama');
  stdout.writeln('  Model  : $modelName');
  stdout.writeln('  Config : ctx=${cfg.ctxSize}, ngl=${cfg.gpuLayers}, threads=${cfg.threads}');

  final cmdArgs = <String>[
    '-m', modelFile.path,
    '--host', cfg.bindHost,
    '--port', '${cfg.port}',
    '-c', '${cfg.ctxSize}',
    '-ngl', '${cfg.gpuLayers}',
    '-t', '${cfg.threads}',
    '--alias', modelName,
    if (cfg.apiKey.trim().isNotEmpty) ...['--api-key', cfg.apiKey.trim()],
  ];

  final logFile = File('${CliConfig.appDir}${Platform.pathSeparator}server.log');
  await logFile.parent.create(recursive: true);

  final proc = await Process.start(
    llama,
    cmdArgs,
    workingDirectory: File(llama).parent.path,
    mode: ProcessStartMode.detachedWithStdio,
  );
  // Drain detached stdio briefly or write PID metadata
  final pidFile = File(CliConfig._pidPath);
  await pidFile.writeAsString(jsonEncode({
    'pid': proc.pid,
    'model': modelName,
    'path': modelFile.path,
    'port': cfg.port,
    'bindHost': cfg.bindHost,
    'startedAt': DateTime.now().toIso8601String(),
  }));

  stdout.write('Loading model into memory');
  var ready = false;
  for (var i = 0; i < 90; i++) {
    await Future.delayed(const Duration(seconds: 1));
    stdout.write('.');
    if (await _isServerHealthy(cfg)) {
      ready = true;
      break;
    }
  }
  stdout.writeln();

  if (!ready) {
    stderr.writeln('Server did not respond on ${cfg.localUrl}/health within 90s.');
    exitCode = 1;
    return false;
  }

  final ips = await _getLanIps();
  stdout.writeln('ATONIX CLI Server is READY (PID ${proc.pid})');
  stdout.writeln('  Local URL : http://127.0.0.1:${cfg.port}');
  for (final ip in ips) {
    stdout.writeln('  LAN URL   : http://$ip:${cfg.port}');
  }
  return true;
}

Future<void> _handleStop({bool silent = false}) async {
  final f = File(CliConfig._pidPath);
  if (await f.exists()) {
    try {
      final data = jsonDecode(await f.readAsString()) as Map<String, dynamic>;
      final pid = data['pid'] as int?;
      if (pid != null) {
        await Process.run('taskkill', ['/PID', '$pid', '/T', '/F']);
        if (!silent) stdout.writeln('Stopped ATONIX CLI server (PID $pid).');
      }
    } catch (_) {}
    try { await f.delete(); } catch (_) {}
  } else if (!silent) {
    stdout.writeln('No running ATONIX CLI server tracked.');
  }
}

Future<void> _handleStatus(CliConfig cfg) async {
  final healthy = await _isServerHealthy(cfg);
  final ips = await _getLanIps();
  final f = File(CliConfig._pidPath);
  Map<String, dynamic>? info;
  if (await f.exists()) {
    try { info = jsonDecode(await f.readAsString()) as Map<String, dynamic>; } catch (_) {}
  }

  stdout.writeln('ATONIX CLI Server: ${healthy ? "RUNNING" : "STOPPED"}');
  if (info != null) {
    stdout.writeln('  PID      : ${info['pid']}');
    stdout.writeln('  Model    : ${info['model']}');
  }
  stdout.writeln('  Local    : http://127.0.0.1:${cfg.port}');
  if (cfg.bindHost == '0.0.0.0') {
    for (final ip in ips) {
      stdout.writeln('  LAN      : http://$ip:${cfg.port}');
    }
  }
}

Future<void> _handleConfig(CliConfig cfg, List<String> args) async {
  final p = int.tryParse(_flagVal(args, '--port') ?? '');
  final b = _flagVal(args, '--bind');
  final c = int.tryParse(_flagVal(args, '--ctx') ?? '');
  final n = int.tryParse(_flagVal(args, '--ngl') ?? '');
  final t = int.tryParse(_flagVal(args, '--threads') ?? '');
  final k = _flagVal(args, '--key');

  if (p != null) cfg.port = p;
  if (b != null) cfg.bindHost = b;
  if (c != null) cfg.ctxSize = c;
  if (n != null) cfg.gpuLayers = n;
  if (t != null) cfg.threads = t;
  if (k != null) cfg.apiKey = k;

  if (args.isNotEmpty) {
    await cfg.save();
    stdout.writeln('Saved ATONIX CLI configuration.');
  }
  stdout.writeln('Bind Host : ${cfg.bindHost}');
  stdout.writeln('Port      : ${cfg.port}');
  stdout.writeln('Context   : ${cfg.ctxSize}');
  stdout.writeln('GPU Layers: ${cfg.gpuLayers}');
  stdout.writeln('Threads   : ${cfg.threads}');
  stdout.writeln('API Key   : ${cfg.apiKey.isEmpty ? "(none)" : "configured"}');
}

Future<bool> _ensureServerRunning(CliConfig cfg, String? modelFlag) async {
  if (await _isServerHealthy(cfg)) return true;
  stdout.writeln('No local inference server running on port ${cfg.port}. Starting one now...');
  return _handleServe(cfg, modelFlag != null ? [modelFlag] : []);
}

Future<String> _searchWeb(String query) async {
  final results = <String>[];
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 6);
  try {
    final uri = Uri.parse('https://www.bing.com/search?q=${Uri.encodeQueryComponent(query)}&format=rss');
    final req = await client.getUrl(uri);
    req.headers.set('User-Agent', 'Mozilla/5.0');
    final resp = await req.close().timeout(const Duration(seconds: 6));
    if (resp.statusCode == 200) {
      final xml = await resp.transform(utf8.decoder).join();
      final itemRx = RegExp(r'<item>([\s\S]*?)<\/item>', caseSensitive: false);
      for (final m in itemRx.allMatches(xml).take(4)) {
        final b = m.group(1) ?? '';
        final t = _tag(b, 'title');
        final d = _tag(b, 'description');
        if (t.isNotEmpty) results.add('- $t: $d');
      }
    }
  } catch (_) {
  } finally {
    client.close();
  }
  return results.isEmpty ? '' : '\n[Live Web Search Results]\n${results.join('\n')}\n';
}

String _tag(String b, String tag) {
  final m = RegExp('<$tag[^>]*>([\\s\\S]*?)<\\/$tag>', caseSensitive: false).firstMatch(b);
  if (m == null) return '';
  return (m.group(1) ?? '').replaceAll(RegExp(r'<[^>]+>'), ' ').replaceAll(RegExp(r'\s+'), ' ').trim();
}

Future<String> _streamCompletion(CliConfig cfg, List<Map<String, String>> messages) async {
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 12);
  final buf = StringBuffer();
  try {
    final req = await client.postUrl(Uri.parse('${cfg.localUrl}/v1/chat/completions'));
    cfg.headers().forEach((k, v) => req.headers.set(k, v));
    req.write(jsonEncode({
      'messages': messages,
      'stream': true,
    }));
    final resp = await req.close();
    if (resp.statusCode != 200) {
      final err = await resp.transform(utf8.decoder).join();
      throw Exception('HTTP ${resp.statusCode}: $err');
    }
    var lineBuf = '';
    await for (final chunk in resp.transform(utf8.decoder)) {
      lineBuf += chunk;
      while (lineBuf.contains('\n')) {
        final idx = lineBuf.indexOf('\n');
        final line = lineBuf.substring(0, idx).trim();
        lineBuf = lineBuf.substring(idx + 1);
        if (!line.startsWith('data:')) continue;
        final d = line.substring(5).trim();
        if (d == '[DONE]') break;
        try {
          final tok = (jsonDecode(d)['choices'] as List?)?.first?['delta']?['content'] as String?;
          if (tok != null) {
            stdout.write(tok);
            buf.write(tok);
          }
        } catch (_) {}
      }
    }
    stdout.writeln();
  } finally {
    client.close();
  }
  return buf.toString();
}

Future<void> _handleAsk(CliConfig cfg, List<String> args) async {
  final web = args.contains('--web');
  final modelFlag = _flagVal(args, '--model');
  final promptParts = <String>[];
  for (var i = 0; i < args.length; i++) {
    if (args[i] == '--web') continue;
    if (args[i] == '--model') { i++; continue; }
    promptParts.add(args[i]);
  }
  var prompt = promptParts.join(' ').trim();
  if (prompt.isEmpty) {
    stderr.writeln('Usage: atonix ask "<prompt>" [--model <path_or_index>] [--web]');
    exitCode = 1;
    return;
  }
  if (!await _ensureServerRunning(cfg, modelFlag)) return;
  if (web) {
    stdout.writeln('[Searching web...]');
    prompt += await _searchWeb(prompt);
  }
  await _streamCompletion(cfg, [{'role': 'user', 'content': prompt}]);
}

Future<void> _handleChat(CliConfig cfg, List<String> args) async {
  var web = args.contains('--web');
  final modelFlag = _flagVal(args, '--model');
  if (!await _ensureServerRunning(cfg, modelFlag)) return;

  final history = <Map<String, String>>[];
  stdout.writeln('\nATONIX CLI Chat (${cfg.localUrl}) · Commands: /web, /models, /clear, /stop, /exit');
  while (true) {
    stdout.write('\nYou> ');
    final line = stdin.readLineSync();
    if (line == null || line.trim() == '/exit') break;
    final input = line.trim();
    if (input.isEmpty) continue;
    if (input == '/clear') {
      history.clear();
      stdout.writeln('[Cleared conversation]');
      continue;
    }
    if (input == '/web') {
      web = !web;
      stdout.writeln('[Web Search: ${web ? "ON" : "OFF"}]');
      continue;
    }
    if (input == '/models') {
      await _handleModels(cfg);
      continue;
    }
    if (input == '/stop') {
      await _handleStop();
      break;
    }
    var prompt = input;
    if (web) {
      stdout.writeln('[Searching web...]');
      prompt += await _searchWeb(input);
    }
    history.add({'role': 'user', 'content': prompt});
    stdout.write('AI> ');
    final reply = await _streamCompletion(cfg, history);
    history.add({'role': 'assistant', 'content': reply});
  }
}
