import java.util.Properties

plugins {
    id("com.android.application")
}

/*
 * The signing key lives OUTSIDE the project (never on GitHub): Desktop\green-crown-android-cle\cle.properties,
 * or the file named by GREENCROWN_ANDROID_KEY. Every version must be signed with the same key, or Android
 * refuses to install it over the app people already have. Keep a copy of that folder somewhere safe.
 */
val keyFile = file(System.getenv("GREENCROWN_ANDROID_KEY") ?: "${System.getProperty("user.home")}/Desktop/green-crown-android-cle/cle.properties")
val key = Properties().apply { if (keyFile.exists()) keyFile.inputStream().use { load(it) } }

android {
    namespace = "tn.greencrown.app"
    compileSdk {
        version = release(36) { minorApiLevel = 1 }
    }

    defaultConfig {
        // never change applicationId: a new one is a different app for Android
        applicationId = "tn.greencrown.app"
        minSdk = 24
        targetSdk = 36
        // each new APK: add one to versionCode and change versionName (android/build-apk.mjs reads both)
        versionCode = 2
        versionName = "1.0.1"
    }

    signingConfigs {
        create("release") {
            if (keyFile.exists()) {
                storeFile = keyFile.resolveSibling(key.getProperty("storeFile"))
                storePassword = key.getProperty("storePassword")
                keyAlias = key.getProperty("keyAlias")
                keyPassword = key.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// No libraries: the app is one screen on Android's own WebView.
