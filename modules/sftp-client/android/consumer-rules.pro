# Keep JSch classes loaded dynamically via config maps (ciphers, kex, signatures, key parsers).
-keep class com.jcraft.jsch.** { *; }
-keep class com.github.mwiede.jsch.** { *; }

# Keep BouncyCastle provider classes invoked reflectively by JSch on Android.
-keep class org.bouncycastle.** { *; }
-dontwarn org.bouncycastle.**

# Optional desktop JVM APIs referenced by JSch (Kerberos/GSSAPI, Windows Pageant,
# Unix domain sockets, optional loggers) that are not bundled on Android.
-dontwarn org.ietf.jgss.**
-dontwarn javax.crypto.**
-dontwarn com.jcraft.jsch.jgss.*
-dontwarn com.sun.jna.**
-dontwarn org.apache.logging.log4j.**
-dontwarn org.slf4j.**
-dontwarn org.newsclub.net.unix.**
