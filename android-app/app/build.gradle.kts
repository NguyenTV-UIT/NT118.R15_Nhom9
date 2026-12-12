plugins {
    alias(libs.plugins.android.application)
}

/*
 * Firebase (thông báo khi app đang tắt): đọc app/google-services.json nếu có.
 * Không dùng plugin google-services, để máy nào CHƯA có file này vẫn build được (chỉ không có thông báo ngoài app).
 * File này KHÔNG commit (đã có trong .gitignore) - xem deploy/FCM.md để lấy file.
 */
val firebaseConfig: Map<String, String> = run {
    val file = file("google-services.json")
    if (!file.exists()) return@run emptyMap()
    @Suppress("UNCHECKED_CAST")
    val json = groovy.json.JsonSlurper().parse(file) as Map<String, Any?>
    val project = json["project_info"] as Map<String, Any?>
    val clients = json["client"] as List<Map<String, Any?>>
    val client = clients.firstOrNull {
        val info = (it["client_info"] as Map<String, Any?>)["android_client_info"] as Map<String, Any?>
        info["package_name"] == "com.datezone.app"
    } ?: throw GradleException("google-services.json không có app Android 'com.datezone.app' - tải lại đúng file trong Firebase Console")
    val apiKey = (client["api_key"] as List<Map<String, Any?>>).first()["current_key"] as String
    mapOf(
        "FIREBASE_APP_ID" to ((client["client_info"] as Map<String, Any?>)["mobilesdk_app_id"] as String),
        "FIREBASE_API_KEY" to apiKey,
        "FIREBASE_PROJECT_ID" to (project["project_id"] as String),
        "FIREBASE_SENDER_ID" to (project["project_number"] as String),
    )
}

android {
    namespace = "com.datezone.app"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.datezone.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        for (key in listOf("FIREBASE_APP_ID", "FIREBASE_API_KEY", "FIREBASE_PROJECT_ID", "FIREBASE_SENDER_ID")) {
            buildConfigField("String", key, "\"${firebaseConfig[key] ?: ""}\"")
        }
        buildConfigField("String", "API_BASE_URL", "\"${providers.gradleProperty("datezone.apiBaseUrl").getOrElse("http://13.228.203.107/api/")}\"")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        release {
            optimization {
                enable = false
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation(libs.activity.ktx)
    implementation(libs.appcompat)
    implementation(libs.constraintlayout)
    implementation(libs.material)
    implementation(libs.stream.webrtc)
    implementation(libs.firebase.messaging)
    testImplementation(libs.junit)
    androidTestImplementation(libs.espresso.core)
    androidTestImplementation(libs.ext.junit)
}
