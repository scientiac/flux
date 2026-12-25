# Keep JSch classes loaded dynamically via config maps (ciphers, kex, signatures, key parsers).
-keep class com.jcraft.jsch.** { *; }
-keep class com.github.mwiede.jsch.** { *; }

# Keep BouncyCastle provider classes invoked reflectively by JSch on Android.
-keep class org.bouncycastle.** { *; }
-dontwarn org.bouncycastle.**

# Optional desktop JVM APIs referenced by JSch (Kerberos/GSSAPI) that do not exist on Android.
-dontwarn org.ietf.jgss.**
-dontwarn javax.crypto.**
-dontwarn com.jcraft.jsch.jgss.*
