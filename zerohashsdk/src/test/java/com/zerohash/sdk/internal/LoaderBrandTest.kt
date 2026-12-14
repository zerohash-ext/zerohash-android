package com.zerohash.sdk.internal

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LoaderBrandTest {

    private fun jwtWith(claims: JSONObject): String {
        val header = Base64Util.urlSafeEncode("""{"alg":"HS256","typ":"JWT"}""".toByteArray())
        val payload = Base64Util.urlSafeEncode(claims.toString().toByteArray())
        return "$header.$payload.signature"
    }

    private val authJwt = jwtWith(JSONObject().put("auth_policy_enabled", true))
    private val noAuthJwt = jwtWith(JSONObject().put("auth_policy_enabled", false))

    @Test
    fun `auth standalone flows with auth enabled use the Connect dots`() {
        assertEquals(LoaderBrand.CONNECT, LoaderBrand.resolve(authJwt, "crypto-deposits"))
        assertEquals(LoaderBrand.CONNECT, LoaderBrand.resolve(authJwt, "crypto-withdrawals"))
    }

    @Test
    fun `auth standalone flows without auth use the zerohash dots`() {
        assertEquals(LoaderBrand.ZEROHASH, LoaderBrand.resolve(noAuthJwt, "crypto-deposits"))
        assertEquals(LoaderBrand.ZEROHASH, LoaderBrand.resolve(noAuthJwt, "crypto-withdrawals"))
    }

    @Test
    fun `fund flows stay zerohash even with auth enabled`() {
        assertEquals(LoaderBrand.ZEROHASH, LoaderBrand.resolve(authJwt, "fund"))
        assertEquals(LoaderBrand.ZEROHASH, LoaderBrand.resolve(authJwt, "fund-withdrawals"))
    }

    @Test
    fun `a URL without a flow fragment uses the zerohash dots`() {
        assertEquals(LoaderBrand.ZEROHASH, LoaderBrand.resolve(authJwt, null))
    }

    @Test
    fun `auth policy nested under payload counts as enabled`() {
        val jwt = jwtWith(JSONObject().put("payload", JSONObject().put("auth_policy_enabled", true)))

        assertTrue(LoaderBrand.hasAuthPolicyEnabled(jwt))
    }

    @Test
    fun `a malformed token has no auth policy`() {
        assertFalse(LoaderBrand.hasAuthPolicyEnabled(""))
        assertFalse(LoaderBrand.hasAuthPolicyEnabled("not-a-jwt"))
        assertFalse(LoaderBrand.hasAuthPolicyEnabled("header.%%%.signature"))
        assertFalse(LoaderBrand.hasAuthPolicyEnabled("header.${Base64Util.urlSafeEncode("[1]".toByteArray())}.signature"))
    }
}
