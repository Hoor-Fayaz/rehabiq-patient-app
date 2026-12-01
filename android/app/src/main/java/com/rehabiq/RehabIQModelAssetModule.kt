package com.rehabiq

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream

/**
 * Resolves bundled ONNX model assets from android/app/src/main/assets/models/
 * into app-private local storage so onnxruntime-react-native can load them
 * completely offline from a filesystem path.
 */
class RehabIQModelAssetModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "RehabIQModelAsset"

    override fun getConstants(): MutableMap<String, Any> {
        val modelDir = File(reactContext.filesDir, "models")
        val target = File(modelDir, "rehabiq_mobiphysio_quality_v1.onnx")
        return hashMapOf(
            "mobiphysioQualityModelPath" to (if (target.exists()) target.absolutePath else ""),
            "modelsDir" to modelDir.absolutePath,
        )
    }

    @ReactMethod
    fun getModelPath(modelName: String, extension: String?, promise: Promise) {
        try {
            val ext = if (!extension.isNullOrBlank()) extension else "onnx"
            val fileName = "$modelName.$ext"
            val assetCandidates = listOf("models/$fileName", fileName)

            val assetManager = reactContext.assets
            var matchedAssetPath: String? = null
            var assetLength: Long = -1L

            for (candidate in assetCandidates) {
                try {
                    assetManager.openFd(candidate).use { fd ->
                        assetLength = fd.length
                        matchedAssetPath = candidate
                    }
                    break
                } catch (_: Exception) {
                    // Fallback when asset is compressed or not found via openFd
                    try {
                        assetManager.open(candidate).use {
                            matchedAssetPath = candidate
                        }
                        break
                    } catch (_: Exception) {
                        // Try next candidate
                    }
                }
            }

            val assetPath = matchedAssetPath
            if (assetPath == null) {
                promise.reject(
                    "E_MODEL_NOT_FOUND",
                    "Bundled ONNX model $fileName not found in Android assets/models/.",
                )
                return
            }

            val outDir = File(reactContext.filesDir, "models")
            if (!outDir.exists()) {
                outDir.mkdirs()
            }
            val outFile = File(outDir, fileName)

            val needsCopy = !outFile.exists() ||
                outFile.length() == 0L ||
                (assetLength > 0L && outFile.length() != assetLength)

            if (needsCopy) {
                assetManager.open(assetPath).use { input ->
                    FileOutputStream(outFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                        }
                        output.flush()
                    }
                }
            }

            promise.resolve(outFile.absolutePath)
        } catch (e: Exception) {
            promise.reject("E_MODEL_COPY_FAILED", "Failed to prepare ONNX asset: ${e.message}", e)
        }
    }
}
