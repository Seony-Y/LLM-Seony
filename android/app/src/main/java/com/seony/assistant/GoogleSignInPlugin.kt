package com.seony.assistant

import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * 기기에 로그인된 구글 계정을 고르게 하고 ID 토큰을 넘긴다. 웹뷰 안에서는 구글 로그인 창이 열리지 않아 따로 둔다.
 * clientId는 웹 클라이언트 ID다. 토큰은 그 앞으로 나오고, 이 앱의 패키지와 서명은 안드로이드 클라이언트로 확인한다.
 */
@CapacitorPlugin(name = "GoogleSignIn")
class GoogleSignInPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    @PluginMethod
    fun signIn(call: PluginCall) {
        val clientId = call.getString("clientId")
        if (clientId.isNullOrEmpty()) {
            call.reject("구글 클라이언트 ID가 없습니다.")
            return
        }
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(GetSignInWithGoogleOption.Builder(clientId).build())
            .build()
        scope.launch {
            try {
                val credential = CredentialManager.create(context).getCredential(activity, request).credential
                if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                    call.resolve(JSObject().put("credential", GoogleIdTokenCredential.createFrom(credential.data).idToken))
                } else {
                    call.reject("구글 계정을 받지 못했어요.")
                }
            } catch (_: GetCredentialCancellationException) {
                call.reject("취소했어요.", "CANCELED")
            } catch (error: GetCredentialException) {
                call.reject(error.message ?: "구글 로그인을 하지 못했어요.")
            }
        }
    }
}
