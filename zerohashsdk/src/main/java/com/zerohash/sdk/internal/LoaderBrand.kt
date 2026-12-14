package com.zerohash.sdk.internal

import org.json.JSONObject

internal enum class LoaderBrand(val dotColors: List<Int>) {
    ZEROHASH(listOf(0xFFCCFFD0.toInt(), 0xFFABF9B1.toInt(), 0xFF8FEB96.toInt())),
    CONNECT(listOf(0xFFFCFC99.toInt(), 0xFFF2F07D.toInt(), 0xFFF0D53E.toInt()));

    companion object {
        private val authStandaloneAppIdentifiers = setOf("crypto-deposits", "crypto-withdrawals")

        fun resolve(jwt: String, appIdentifier: String?): LoaderBrand {
            if (appIdentifier in authStandaloneAppIdentifiers && hasAuthPolicyEnabled(jwt)) {
                return CONNECT
            }
            return ZEROHASH
        }

        fun hasAuthPolicyEnabled(jwt: String): Boolean {
            val segments = jwt.split(".")
            if (segments.size < 2) return false
            val payload = try {
                JSONObject(String(Base64Util.urlSafeDecode(segments[1]), Charsets.UTF_8))
            } catch (e: Exception) {
                return false
            }
            if (payload.optBoolean("auth_policy_enabled", false)) return true
            return payload.optJSONObject("payload")?.optBoolean("auth_policy_enabled", false) == true
        }
    }
}
