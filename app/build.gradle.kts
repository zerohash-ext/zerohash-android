import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// ---------------------------------------------------------------------------
// TEST INFRA (see DO_NOT_COMMIT.md). Single source of truth for which Zerohash
// SDK build the demo app consumes.
//
// `useJitpack` defaults to FALSE — the demo builds against the local
// :zerohashsdk module so it works out of the box with no published artifact.
// Flip to true (or pass -PuseJitpack=true) once a JitPack artifact exists to
// test the published AAR instead. The hardcoded coordinates are placeholders.
// ---------------------------------------------------------------------------
val zerohashSdkGroup = "com.github.zerohash"
val zerohashSdkArtifact = "zerohash-android"
val zerohashSdkFallbackVersion = "0.0.1"

fun resolveLatestJitpackVersion(): String {
    (project.findProperty("zerohashSdkVersion") as String?)?.takeIf { it.isNotBlank() }
        ?.let { return it }
    return try {
        val api = uri("https://jitpack.io/api/builds/$zerohashSdkGroup/$zerohashSdkArtifact").toURL()
        val json = api.openConnection().apply {
            connectTimeout = 5000
            readTimeout = 5000
        }.getInputStream().bufferedReader().use { it.readText() }
        @Suppress("UNCHECKED_CAST")
        val builds = (JsonSlurper().parseText(json) as Map<String, Any?>)
            .let { it[zerohashSdkGroup] as? Map<String, Any?> }
            ?.let { it[zerohashSdkArtifact] as? Map<String, Any?> }
            ?: emptyMap()
        val latest = builds.filterValues { it == "ok" }.keys
            .maxWithOrNull(compareBy({ v ->
                v.split('.', '-').firstOrNull()?.toIntOrNull() ?: 0
            }, { v ->
                v.split('.', '-').getOrNull(1)?.toIntOrNull() ?: 0
            }, { v ->
                v.split('.', '-').getOrNull(2)?.toIntOrNull() ?: 0
            }))
        if (latest != null) {
            logger.lifecycle("ZerohashSDK: resolved latest JitPack version = $latest")
            latest
        } else {
            logger.warn("ZerohashSDK: no 'ok' builds on JitPack, falling back to $zerohashSdkFallbackVersion")
            zerohashSdkFallbackVersion
        }
    } catch (e: Exception) {
        logger.warn("ZerohashSDK: JitPack lookup failed (${e.message}); falling back to $zerohashSdkFallbackVersion")
        zerohashSdkFallbackVersion
    }
}

val useJitpack = (project.findProperty("useJitpack") as String?)?.toBoolean() ?: false
val zerohashSdkVersion = if (useJitpack) resolveLatestJitpackVersion() else ""
val zerohashSdkCoordinate = "$zerohashSdkGroup:$zerohashSdkArtifact:$zerohashSdkVersion"
val zerohashSdkSource =
    if (useJitpack) "JitPack: $zerohashSdkCoordinate"
    else "Local module: :zerohashsdk"
val zerohashSdkLabel =
    if (useJitpack) "Zerohash Fund Demo · $zerohashSdkArtifact $zerohashSdkVersion"
    else "Zerohash Fund Demo · local"

// Release signing (Play Console upload key, shared by both flavors). Not
// committed — see keystore.properties (gitignored). Falls back to unsigned if
// absent so local debug builds keep working without it.
val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}

val debugKeystorePropertiesFile = rootProject.file("debug-keystore.properties")
val debugKeystoreProperties = Properties().apply {
    if (debugKeystorePropertiesFile.exists()) {
        debugKeystorePropertiesFile.inputStream().use { load(it) }
    }
}

android {
    namespace = "com.zerohash.funddemo"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.zerohash.mockapp"
        // Play's automatic protection (enabled on both Play apps) rejects
        // bundles with minSdk below 24. The SDK itself stays at 21.
        minSdk = 24
        // Matches what partner apps ship. Android 15+ enforces edge-to-edge
        // from 35 up, so pinning lower here hides system-bar inset bugs that
        // every current integrator would hit.
        targetSdk = 36
        versionCode = 6
        versionName = "1.4"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "ZEROHASH_SDK_SOURCE", "\"$zerohashSdkSource\"")
        // Title shown on the SDK's WebViewActivity bar (overridden in AndroidManifest).
        resValue("string", "zerohash_sdk_webview_label", zerohashSdkLabel)
    }

    signingConfigs {
        if (debugKeystorePropertiesFile.exists()) {
            getByName("debug") {
                storeFile = file(debugKeystoreProperties.getProperty("storeFile"))
                storePassword = debugKeystoreProperties.getProperty("storePassword")
                keyAlias = debugKeystoreProperties.getProperty("keyAlias")
                keyPassword = debugKeystoreProperties.getProperty("keyPassword")
            }
        }
        if (keystorePropertiesFile.exists()) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    // Two Play Console apps from one codebase (AT-957). Each flavor is its own
    // applicationId, so each is its own Play listing. The applicationId of a
    // published app can never change, so don't rename these.
    //
    // - internal: the existing zerohash QA app. Keeps com.zerohash.mockapp,
    //   which the Maestro flows and BrowserStack runs launch by package name.
    // - external: the build handed to people outside zerohash.
    //
    // Both register the SDK's connectsdk-oauth://callback scheme (dictated by
    // connection-service), so with both installed on one device Android asks
    // which app should take the OAuth redirect.
    flavorDimensions += "distribution"
    productFlavors {
        create("internal") {
            dimension = "distribution"
            applicationId = "com.zerohash.mockapp"
        }
        create("external") {
            dimension = "distribution"
            applicationId = "com.zerohash.externaldemo"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        viewBinding = true
        buildConfig = true
    }
}

dependencies {
    // Zerohash SDK — source controlled by `useJitpack` at the top of this file.
    if (useJitpack) {
        implementation(zerohashSdkCoordinate)
    } else {
        implementation(project(":zerohashsdk"))
    }

    // Android
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    // ProxyController for WebViewProxy (debug-only proxy pinning, AT-891);
    // same version the SDK already uses.
    implementation("androidx.webkit:webkit:1.10.0")

    // Testing
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.5")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.1")
    // E2E (AUTH-3838): UI Automator reads the accessibility tree across frames,
    // reaching the fund-iframe subframe (Espresso-Web cannot).
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    androidTestImplementation("androidx.test:core-ktx:1.5.0")
    androidTestImplementation("androidx.test:runner:1.5.2")
}
