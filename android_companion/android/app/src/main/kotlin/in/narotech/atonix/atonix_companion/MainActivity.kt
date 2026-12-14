package `in`.narotech.atonix.atonix_companion

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.util.Locale

class MainActivity : FlutterActivity() {
    private val CHANNEL = "atonix/picker"
    private val NOTIFY_CHANNEL = "atonix/notify"
    private val PERM_CHANNEL = "atonix/permissions"
    private val SPEECH_CHANNEL = "atonix/speech"

    private val REQ_PICK = 9411
    private val REQ_PERM = 9412

    private var pendingResult: MethodChannel.Result? = null
    private var pendingIsImage = false
    private var pendingPermResult: MethodChannel.Result? = null

    private var speechChannel: MethodChannel? = null
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger

        MethodChannel(messenger, CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "pickFile" -> {
                    pendingResult = result
                    pendingIsImage = false
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    startActivityForResult(intent, REQ_PICK)
                }
                "pickPhoto" -> {
                    pendingResult = result
                    pendingIsImage = true
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "image/*"
                    }
                    startActivityForResult(intent, REQ_PICK)
                }
                "getCacheDir" -> {
                    result.success(cacheDir.absolutePath)
                }
                "saveImage" -> {
                    try {
                        val b64 = call.argument<String>("base64") ?: ""
                        val fileName = call.argument<String>("fileName") ?: "ATONIX-${System.currentTimeMillis()}.png"
                        val bytes = Base64.decode(b64, Base64.DEFAULT)
                        val dlDir = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS)
                        if (!dlDir.exists()) dlDir.mkdirs()
                        val outFile = File(dlDir, fileName)
                        outFile.writeBytes(bytes)
                        result.success(outFile.absolutePath)
                    } catch (e: Exception) {
                        result.error("SAVE_ERR", e.message, null)
                    }
                }
                "shareImage" -> {
                    try {
                        val b64 = call.argument<String>("base64") ?: ""
                        val fileName = call.argument<String>("fileName") ?: "ATONIX-${System.currentTimeMillis()}.png"
                        val bytes = Base64.decode(b64, Base64.DEFAULT)
                        val tmpFile = File(cacheDir, fileName)
                        tmpFile.writeBytes(bytes)
                        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", tmpFile)
                        val shareIntent = Intent(Intent.ACTION_SEND).apply {
                            type = "image/*"
                            putExtra(Intent.EXTRA_STREAM, uri)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        startActivity(Intent.createChooser(shareIntent, "Share Image"))
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("SHARE_ERR", e.message, null)
                    }
                }
                "installApk" -> {
                    val path = call.argument<String>("path") ?: ""
                    if (path.isEmpty() || !File(path).exists()) {
                        result.error("NO_FILE", "APK file not found", null)
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                        val permIntent = Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:$packageName")
                        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                        startActivity(permIntent)
                        result.success("PERMISSION_REQUIRED")
                    } else {
                        val apkFile = File(path)
                        val apkUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
                        val installIntent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(apkUri, "application/vnd.android.package-archive")
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(installIntent)
                        result.success("OK")
                    }
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(messenger, NOTIFY_CHANNEL).setMethodCallHandler { call, result ->
            if (call.method == "showNotification") {
                val title = call.argument<String>("title") ?: "ATONIX"
                val body = call.argument<String>("body") ?: ""
                val id = call.argument<Int>("id") ?: (System.currentTimeMillis() % 100000).toInt()
                postLocalNotification(title, body, id)
                result.success(true)
            } else {
                result.notImplemented()
            }
        }

        MethodChannel(messenger, PERM_CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "checkAll" -> result.success(checkAllPermissions())
                "requestPermission" -> {
                    val kind = call.argument<String>("kind") ?: ""
                    requestKindPermission(kind, result)
                }
                else -> result.notImplemented()
            }
        }

        val spChan = MethodChannel(messenger, SPEECH_CHANNEL)
        speechChannel = spChan
        spChan.setMethodCallHandler { call, result ->
            when (call.method) {
                "startListening" -> {
                    startSpeechRecognition(result)
                }
                "stopListening" -> {
                    runOnUiThread {
                        speechRecognizer?.stopListening()
                        result.success(true)
                    }
                }
                "speak" -> {
                    val text = call.argument<String>("text") ?: ""
                    speakText(text, result)
                }
                "stopSpeaking" -> {
                    runOnUiThread {
                        tts?.stop()
                        result.success(true)
                    }
                }
                else -> result.notImplemented()
            }
        }

        initTts()
    }

    private fun hasPerm(perm: String): Boolean {
        return ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun checkAllPermissions(): Map<String, Boolean> {
        val notifOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPerm(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        val nearbyOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPerm(Manifest.permission.NEARBY_WIFI_DEVICES) || hasPerm(Manifest.permission.ACCESS_FINE_LOCATION)
        } else {
            hasPerm(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        val micOk = hasPerm(Manifest.permission.RECORD_AUDIO)
        val storageOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPerm(Manifest.permission.READ_MEDIA_IMAGES)
        } else {
            hasPerm(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        return mapOf(
            "notifications" to notifOk,
            "nearby" to nearbyOk,
            "microphone" to micOk,
            "storage" to storageOk
        )
    }

    private fun requestKindPermission(kind: String, result: MethodChannel.Result) {
        val perms = when (kind) {
            "notifications" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                arrayOf(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                result.success(true)
                return
            }
            "nearby" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                arrayOf(Manifest.permission.NEARBY_WIFI_DEVICES, Manifest.permission.ACCESS_FINE_LOCATION)
            } else {
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
            }
            "microphone" -> arrayOf(Manifest.permission.RECORD_AUDIO)
            "storage" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                arrayOf(Manifest.permission.READ_MEDIA_IMAGES)
            } else {
                arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
            }
            else -> {
                result.success(false)
                return
            }
        }
        pendingPermResult?.success(false)
        pendingPermResult = result
        ActivityCompat.requestPermissions(this, perms, REQ_PERM)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_PERM) {
            val res = pendingPermResult ?: return
            pendingPermResult = null
            val granted = grantResults.isNotEmpty() && grantResults.any { it == PackageManager.PERMISSION_GRANTED }
            res.success(granted)
        }
    }

    private fun postLocalNotification(title: String, body: String, id: Int) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasPerm(Manifest.permission.POST_NOTIFICATIONS)
        ) {
            return
        }
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val chanId = "atonix_replies"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                chanId,
                "ATONIX Replies",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Real-time AI reply & status notifications"
            }
            mgr.createNotificationChannel(ch)
        }
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(this, chanId)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        mgr.notify(id, notif)
    }

    private fun initTts() {
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.getDefault()
                ttsReady = true
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                        runOnUiThread { speechChannel?.invokeMethod("onTtsStart", null) }
                    }
                    override fun onDone(utteranceId: String?) {
                        runOnUiThread { speechChannel?.invokeMethod("onTtsDone", null) }
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        runOnUiThread { speechChannel?.invokeMethod("onTtsDone", null) }
                    }
                })
            }
        }
    }

    private fun speakText(text: String, result: MethodChannel.Result) {
        if (!ttsReady || text.isBlank()) {
            result.success(false)
            return
        }
        runOnUiThread {
            val params = Bundle()
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, "atonix_tts_${System.currentTimeMillis()}")
            result.success(true)
        }
    }

    private fun startSpeechRecognition(result: MethodChannel.Result) {
        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) {
            result.error("NO_MIC_PERM", "Microphone permission is required.", null)
            return
        }
        runOnUiThread {
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                result.error("NO_STT", "Speech recognition is not available on this device.", null)
                return@runOnUiThread
            }
            speechRecognizer?.destroy()
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        speechChannel?.invokeMethod("onSpeechReady", null)
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {
                        speechChannel?.invokeMethod("onRmsChanged", rmsdB.toDouble())
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        speechChannel?.invokeMethod("onSpeechEnd", null)
                    }
                    override fun onError(error: Int) {
                        speechChannel?.invokeMethod("onSpeechError", error)
                    }
                    override fun onResults(results: Bundle?) {
                        val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull() ?: ""
                        speechChannel?.invokeMethod("onSpeechResult", text)
                    }
                    override fun onPartialResults(partialResults: Bundle?) {
                        val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull() ?: ""
                        if (text.isNotEmpty()) {
                            speechChannel?.invokeMethod("onSpeechPartial", text)
                        }
                    }
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
            }
            speechRecognizer?.startListening(intent)
            result.success(true)
        }
    }

    override fun onDestroy() {
        speechRecognizer?.destroy()
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_PICK) return
        val res = pendingResult ?: return
        pendingResult = null

        if (resultCode != Activity.RESULT_OK || data?.data == null) {
            res.success(null)
            return
        }

        val uri: Uri = data.data!!
        try {
            var name = if (pendingIsImage) "photo.jpg" else "file.txt"
            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0 && cursor.moveToFirst()) {
                    name = cursor.getString(idx) ?: name
                }
            }
            val mime = contentResolver.getType(uri) ?: if (pendingIsImage) "image/jpeg" else "text/plain"
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: ByteArray(0)
            if (bytes.size > 6 * 1024 * 1024) {
                res.error("TOO_LARGE", "Selected file exceeds 6 MB limit.", null)
                return
            }
            val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            res.success(mapOf("name" to name, "mime" to mime, "base64" to b64))
        } catch (e: Exception) {
            res.error("READ_ERR", e.message ?: "Failed to read file", null)
        }
    }
}
