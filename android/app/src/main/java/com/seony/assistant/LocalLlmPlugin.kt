package com.seony.assistant

import android.net.ConnectivityManager
import com.arm.aichat.AiChat
import com.arm.aichat.InferenceEngine
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

@CapacitorPlugin(name = "LocalLlm")
class LocalLlmPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private lateinit var engine: InferenceEngine
    private var ready: Deferred<Unit>? = null
    private var download: Job? = null
    @Volatile private var received = 0L
    /** 엔진은 한 번에 하나만 답할 수 있어, 겹친 질문은 차례로 답한다. */
    private val chatLock = Mutex()

    /** 모델을 처음 쓸 때 한 번 올린다. 모델이 없어 실패했으면 내려받은 뒤 다시 올린다. */
    @Synchronized
    private fun prepare(): Deferred<Unit> {
        ready?.let { if (!it.isCompleted || it.getCompletionExceptionOrNull() == null) return it }
        return scope.async {
            if (!::engine.isInitialized) engine = AiChat.getInferenceEngine(context)
            // 엔진은 앱 안에 하나뿐이라 화면이 다시 만들어져도 그대로 남는다. 이미 올린 모델은 다시 쓴다.
            when (val state = engine.state.first {
                it is InferenceEngine.State.Initialized ||
                    it is InferenceEngine.State.ModelReady ||
                    it is InferenceEngine.State.Error
            }) {
                // 엔진은 한 번 오류가 나면 앱이 다시 켜질 때까지 되돌릴 수 없다. 사용 방법에도 적어 두었다.
                is InferenceEngine.State.Error -> throw IllegalStateException(BROKEN, state.exception)
                is InferenceEngine.State.ModelReady -> return@async
                else -> Unit
            }

            val modelFile = ensureModelFile()
            engine.loadModel(modelFile.absolutePath)
            engine.setSystemPrompt("You are a concise personal assistant. Reply in the user's language.")
        }.also { ready = it }
    }

    @PluginMethod
    fun available(call: PluginCall) {
        call.resolve(JSObject().put("available", prepared() || bundled()))
    }

    /** 설정에서 보여줄 폰 AI 상태. */
    @PluginMethod
    fun status(call: PluginCall) {
        val connectivity = context.getSystemService(ConnectivityManager::class.java)
        call.resolve(
            JSObject()
                .put("available", prepared() || bundled())
                // 앱에 들어 있는 모델은 지워도 다시 생기므로 지우기를 보이지 않는다.
                .put("removable", prepared() && !bundled())
                .put("downloading", download?.isActive == true)
                .put("received", if (download?.isActive == true) received else partFile().length())
                .put("total", MODEL_BYTES)
                // 예전 앱에 들어 있던 모델이 남아 있으면 받는 모델과 크기가 다르다.
                .put("size", modelFile().length())
                .put("metered", connectivity.isActiveNetworkMetered)
        )
    }

    /** 모델을 내려받는다. 끊겼다가 다시 부르면 받은 데까지 이어 받는다. 진행은 downloadProgress로 알린다. */
    @PluginMethod
    fun download(call: PluginCall) {
        if (download?.isActive == true) {
            call.reject("이미 내려받는 중이에요.")
            return
        }
        download = scope.launch(Dispatchers.IO) {
            try {
                fetchModel()
                call.resolve()
            } catch (_: CancellationException) {
                call.reject("내려받기를 멈췄어요.", "CANCELED")
            } catch (error: Exception) {
                call.reject(error.message ?: "폰 AI를 내려받지 못했어요.")
            }
        }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        download?.cancel()
        call.resolve()
    }

    /** 내려받은 모델을 지워 공간을 비운다. 올려 둔 모델도 내려 메모리와 파일 공간을 바로 돌려받는다. */
    @PluginMethod
    fun deleteModel(call: PluginCall) {
        download?.cancel()
        scope.launch(Dispatchers.IO) {
            chatLock.withLock {
                if (::engine.isInitialized && engine.state.value is InferenceEngine.State.ModelReady) {
                    runCatching { engine.cleanUp() }
                }
                synchronized(this@LocalLlmPlugin) { ready = null }
                modelFile().delete()
                partFile().delete()
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun chat(call: PluginCall) {
        val prompt = call.getString("prompt")?.trim()
        if (prompt.isNullOrEmpty()) {
            call.reject("물어볼 말이 비어 있어요.")
            return
        }

        scope.async {
            try {
                val text = chatLock.withLock {
                    prepare().await()
                    engine.sendUserPrompt(prompt, 512).toList().joinToString("").trim()
                }
                if (text.isEmpty()) error("폰 AI가 대답을 만들지 못했어요. 다시 물어봐 주세요.")
                call.resolve(JSObject().put("text", text))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                val broken = ::engine.isInitialized && engine.state.value is InferenceEngine.State.Error
                call.reject(if (broken) BROKEN else error.message ?: "폰 AI가 대답하지 못했어요.", error)
            }
        }
    }

    private fun modelsDir() = File(context.filesDir, "models").apply { mkdirs() }

    private fun modelFile() = File(modelsDir(), MODEL_FILE)

    private fun partFile() = File(modelsDir(), "$MODEL_FILE.part")

    private fun prepared() = modelFile().length() > 0

    private fun bundled() = context.assets.list("models")?.contains(MODEL_FILE) == true

    private suspend fun ensureModelFile() = withContext(Dispatchers.IO) {
        val modelFile = modelFile()
        if (!prepared()) {
            if (!bundled()) error("폰 AI를 먼저 내려받아 주세요.")
            val temporaryFile = File(modelsDir(), "$MODEL_FILE.tmp")
            context.assets.open("models/$MODEL_FILE").use { input ->
                temporaryFile.outputStream().buffered(1024 * 1024).use(input::copyTo)
            }
            if (!temporaryFile.renameTo(modelFile)) error("폰 AI를 준비하지 못했어요.")
        }
        modelFile
    }

    private suspend fun fetchModel() = withContext(Dispatchers.IO) {
        val part = partFile()
        // 다 받고 확인하던 중에 앱이 꺼졌으면 남은 것이 없으니 받지 않고 확인만 한다.
        // 크기가 넘치면 이어 받을 수 없으니 처음부터 받는다.
        if (part.length() > MODEL_BYTES) part.delete()
        received = part.length()
        if (received < MODEL_BYTES) fetchPart(part)
        else notifyListeners("downloadProgress", JSObject().put("received", received).put("total", MODEL_BYTES))
        // 받은 파일이 그 모델이 맞는지 본다. 틀리면 이어 받을 수도 없으니 지운다.
        if (part.length() != MODEL_BYTES || sha256(part) != MODEL_SHA256) {
            part.delete()
            error("받은 파일이 올바르지 않아요. 다시 내려받아 주세요.")
        }
        if (!part.renameTo(modelFile())) error("폰 AI를 준비하지 못했어요.")
        notifyListeners("downloadProgress", JSObject().put("received", MODEL_BYTES).put("total", MODEL_BYTES))
    }

    private suspend fun fetchPart(part: File) = withContext(Dispatchers.IO) {
        if (modelsDir().usableSpace < MODEL_BYTES - received + SPARE_BYTES) {
            error("저장 공간이 부족해요. ${gigabytes(MODEL_BYTES - received + SPARE_BYTES)}GB 이상 비워 주세요.")
        }
        val connection = open(received)
        try {
            // 이어 받기를 받아주지 않으면 처음부터 받는다.
            if (connection.responseCode == HttpURLConnection.HTTP_OK) received = 0
            else if (connection.responseCode == 416) {
                // 받아 둔 조각이 서버 파일과 맞지 않는다. 다음에 처음부터 받게 지운다.
                part.delete()
                error("받던 파일이 맞지 않아 지웠어요. 다시 내려받아 주세요.")
            } else if (connection.responseCode != HttpURLConnection.HTTP_PARTIAL) {
                error("폰 AI를 받지 못했어요. 잠시 뒤에 다시 해 주세요. (${connection.responseCode})")
            }
            FileOutputStream(part, received > 0).buffered(1024 * 1024).use { output ->
                connection.inputStream.use { input ->
                    val buffer = ByteArray(256 * 1024)
                    var reportedAt = 0L
                    while (true) {
                        ensureActive()
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        received += read
                        val now = System.currentTimeMillis()
                        if (now - reportedAt > PROGRESS_INTERVAL) {
                            reportedAt = now
                            notifyListeners("downloadProgress", JSObject().put("received", received).put("total", MODEL_BYTES))
                        }
                    }
                }
            }
        } finally {
            connection.disconnect()
        }
    }

    /** 다른 주소로 넘겨줘도 Range를 다시 붙이도록 직접 따라간다. */
    private fun open(from: Long): HttpURLConnection {
        var location = URL(MODEL_URL)
        repeat(MAX_REDIRECTS) {
            val connection = location.openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            if (from > 0) connection.setRequestProperty("Range", "bytes=$from-")
            if (connection.responseCode !in 300..399) return connection
            location = URL(location, connection.getHeaderField("Location"))
            connection.disconnect()
        }
        error("폰 AI를 받을 주소를 찾지 못했어요.")
    }

    /** 1GB가 넘어 몇 초 걸리므로 멈추기를 누르면 바로 멈춘다. */
    private suspend fun sha256(file: File): String = withContext(Dispatchers.IO) {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered(1024 * 1024).use { input ->
            val buffer = ByteArray(1024 * 1024)
            while (true) {
                ensureActive()
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun gigabytes(bytes: Long) = "%.1f".format(bytes / 1_000_000_000.0)

    override fun handleOnDestroy() {
        // engine.destroy()는 앱 안에 하나뿐인 엔진을 다시 쓸 수 없게 만들어, 화면이 다시 만들어진 뒤
        // 폰 AI가 영영 답하지 않았다. 엔진과 올린 모델은 앱이 끝날 때까지 두고 다음 화면이 이어 쓴다.
        scope.cancel()
        super.handleOnDestroy()
    }

    companion object {
        private const val MODEL_FILE = "qwen3-1.7b-q4.gguf"
        private const val BROKEN = "폰 AI에 문제가 생겼어요. 최근 앱 목록에서 앱을 완전히 껐다가 다시 켜 주세요."
        /** 앱에 넣지 않았을 때 받는 모델. Qwen3 1.7B를 unsloth가 Q4_K_M으로 줄인 것, Apache 2.0. */
        private const val MODEL_URL = "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf"
        private const val MODEL_BYTES = 1_107_409_472L
        private const val MODEL_SHA256 = "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897"
        /** 받는 동안 다른 앱이 쓸 여유. */
        private const val SPARE_BYTES = 300_000_000L
        private const val PROGRESS_INTERVAL = 300L
        private const val MAX_REDIRECTS = 5
    }
}
