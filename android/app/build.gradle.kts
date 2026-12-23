import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val local = Properties().apply {
    rootProject.file("server.properties").inputStream().use { load(it) }
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}
fun conf(name: String): String = System.getenv(name)?.takeIf { it.isNotBlank() } ?: local.getProperty(name, "")

android {
    namespace = "com.deviceguard.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.deviceguard.app"
        minSdk = 31
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        targetSdk = 35
        // The setup build is testOnly: some Samsung tablets accept only such an app for "dpm set-device-owner".
        // The normal build is not, because a testOnly app cannot update itself.
        manifestPlaceholders["testOnly"] = System.getenv("TEST_ONLY") ?: "false"
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = "1.0.$versionCode"
        buildConfigField("String", "SUPABASE_URL", "\"${conf("SUPABASE_URL").trimEnd('/')}\"")
        buildConfigField("String", "UPDATE_URL", "\"${conf("UPDATE_URL")}\"")
        buildConfigField("String", "SUPABASE_KEY", "\"${conf("SUPABASE_KEY")}\"")
    }
    signingConfigs {
        // Fixed test key: every debug build can update the previous one, on any computer.
        // The key is not in Git. Without it Gradle uses this computer's own debug key.
        getByName("debug") {
            val key = rootProject.file("keys/debug.jks")
            if (key.exists()) {
                storeFile = key; storePassword = "android"
                keyAlias = "debug"; keyPassword = "android"
            }
        }
        create("release") {
            val path = conf("RELEASE_KEYSTORE")
            if (path.isNotBlank()) {
                storeFile = file(path); storePassword = conf("RELEASE_STORE_PASSWORD")
                keyAlias = conf("RELEASE_KEY_ALIAS"); keyPassword = conf("RELEASE_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (conf("RELEASE_KEYSTORE").isNotBlank()) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
}
