plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

android {
    namespace = "online.pulsezoom.launcher"
    compileSdk = 34
    defaultConfig {
        applicationId = "online.pulsezoom.launcher"
        minSdk = 21
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
        // Endereço do seu painel e código da empresa (Launcher Box > Baixar launcher mostra o endereço da TV)
        buildConfigField("String", "PANEL_URL", "\"https://pulsezoom.online\"")
        buildConfigField("String", "COMPANY", "\"company_1\"")
    }
    buildFeatures { buildConfig = true }
    buildTypes { release { isMinifyEnabled = false } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies { implementation("androidx.core:core-ktx:1.13.1") }
