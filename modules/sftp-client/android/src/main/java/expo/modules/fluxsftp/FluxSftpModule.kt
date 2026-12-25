package expo.modules.fluxsftp

import android.util.Base64
import com.jcraft.jsch.ChannelExec
import com.jcraft.jsch.ChannelSftp
import com.jcraft.jsch.HostKey
import com.jcraft.jsch.HostKeyRepository
import com.jcraft.jsch.JSch
import com.jcraft.jsch.JSchException
import com.jcraft.jsch.Session
import com.jcraft.jsch.SftpException
import com.jcraft.jsch.UIKeyboardInteractive
import com.jcraft.jsch.UserInfo
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.bouncycastle.crypto.KeyGenerationParameters
import org.bouncycastle.crypto.generators.Ed25519KeyPairGenerator
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.util.OpenSSHPrivateKeyUtil
import org.bouncycastle.crypto.util.OpenSSHPublicKeyUtil
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.util.io.pem.PemObject
import org.bouncycastle.util.io.pem.PemWriter
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.StringWriter
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Security
import java.util.concurrent.ConcurrentHashMap

private const val CONNECT_TIMEOUT_MS = 15_000
private const val SOCKET_TIMEOUT_MS = 20_000
private const val IDLE_TIMEOUT_MS = 90_000L
private const val IDLE_SWEEP_MS = 30_000L
private const val DEFAULT_MAX_READ_BYTES = 2 * 1024 * 1024
private const val DEFAULT_EXEC_TIMEOUT_MS = 30_000
private const val MAX_EXEC_TIMEOUT_MS = 120_000
private const val MAX_EXEC_OUTPUT_BYTES = 256 * 1024
private const val HOST_KEY_ALGORITHMS =
  "ssh-ed25519,ecdsa-sha2-nistp256,ecdsa-sha2-nistp384,ecdsa-sha2-nistp521,rsa-sha2-512,rsa-sha2-256"

private class SftpCodedException(
  code: String,
  message: String,
  cause: Throwable? = null,
) : CodedException(code, message, cause)

private class HostKeyMismatchInternal(
  val expectedFingerprint: String,
  val actualFingerprint: String,
  val hostKeyType: String,
) : RuntimeException("Host key fingerprint changed")

private class HostKeyCapturedInternal(
  val fingerprint: String,
  val keyType: String,
  val keyBase64: String,
) : RuntimeException("Host key captured during probe")

private class PooledSession(
  val accountId: String,
  val configSignature: String,
  val session: Session,
  val channel: ChannelSftp,
  val homeDir: String,
  val resolvedBaseDir: String,
  val hostKeyFingerprint: String,
  val hostKeyType: String,
  val mutex: Mutex = Mutex(),
  @Volatile var lastUsedAt: Long = System.currentTimeMillis(),
) {
  fun isHealthy(): Boolean =
    runCatching { session.isConnected && channel.isConnected && !channel.isClosed }.getOrDefault(false)

  fun closeQuietly() {
    runCatching { channel.disconnect() }
    runCatching { session.disconnect() }
  }
}

private object CryptoBootstrap {
  @Volatile
  private var initialized = false

  fun ensureReady() {
    if (initialized) return
    synchronized(this) {
      if (initialized) return
      // Android ships a stripped-down "BC" provider lacking Ed25519/Curve25519.
      // Appending (not inserting at index 1) leaves Android's Conscrypt TLS provider primary.
      val existing = Security.getProvider(BouncyCastleProvider.PROVIDER_NAME)
      if (existing == null || existing.javaClass.name != BouncyCastleProvider::class.java.name) {
        if (existing != null) Security.removeProvider(BouncyCastleProvider.PROVIDER_NAME)
        Security.addProvider(BouncyCastleProvider())
      }
      initialized = true
    }
  }
}

class FluxSftpModule : Module() {
  private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val poolLock = Mutex()
  private val pool = ConcurrentHashMap<String, PooledSession>()
  private val secureRandom = SecureRandom()

  override fun definition() = ModuleDefinition {
    Name("FluxSftp")

    OnCreate {
      CryptoBootstrap.ensureReady()
      startIdleReaper()
    }

    OnDestroy {
      pool.values.forEach { it.closeQuietly() }
      pool.clear()
      ioScope.cancel()
    }

    AsyncFunction("probeHostKey") { host: String, port: Int, promise: Promise ->
      launchSafely(promise, emptyList()) {
        CryptoBootstrap.ensureReady()
        probeHostKeyInternal(host.trim(), validatePort(port))
      }
    }

    AsyncFunction("generateEd25519KeyPair") { comment: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        CryptoBootstrap.ensureReady()
        generateEd25519Internal(comment.trim().ifEmpty { "flux@android" })
      }
    }

    AsyncFunction("connect") { params: Map<String, Any?>, promise: Promise ->
      val secrets = collectSecrets(params)
      launchSafely(promise, secrets) {
        CryptoBootstrap.ensureReady()
        val pooled = connectOrReuse(params)
        mapOf(
          "connected" to true,
          "resolvedBaseDir" to pooled.resolvedBaseDir,
          "homeDir" to pooled.homeDir,
          "fingerprint" to pooled.hostKeyFingerprint,
          "keyType" to pooled.hostKeyType,
        )
      }
    }

    AsyncFunction("disconnect") { accountId: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        poolLock.withLock {
          pool.remove(accountId)?.closeQuietly()
        }
        null
      }
    }

    AsyncFunction("disconnectAll") { promise: Promise ->
      launchSafely(promise, emptyList()) {
        poolLock.withLock {
          pool.values.forEach { it.closeQuietly() }
          pool.clear()
        }
        null
      }
    }

    AsyncFunction("listDir") { accountId: String, remotePath: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val target = resolveAndGuard(pooled, remotePath)
          val raw = pooled.channel.ls(target)
          val entries = ArrayList<Map<String, Any>>()
          for (item in raw) {
            val entry = item as? ChannelSftp.LsEntry ?: continue
            val name = entry.filename ?: continue
            if (name == "." || name == "..") continue
            val attrs = entry.attrs ?: continue
            val isSymlink = attrs.isLink
            val isDir = if (isSymlink) {
              // Follow symlinks carefully so linked dirs inside pubnix home directories open properly.
              runCatching { pooled.channel.stat(joinRemote(target, name)).isDir }.getOrDefault(false)
            } else {
              attrs.isDir
            }
            entries.add(
              mapOf(
                "name" to name,
                "path" to joinRemote(target, name),
                "isDir" to isDir,
                "isSymlink" to isSymlink,
                "size" to attrs.size,
                "modifiedAt" to (attrs.mTime.toLong() * 1000L),
              )
            )
          }
          entries
        }
      }
    }

    AsyncFunction("statFile") { accountId: String, remotePath: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val target = resolveAndGuard(pooled, remotePath)
          try {
            val attrs = pooled.channel.stat(target)
            mapOf(
              "exists" to true,
              "path" to target,
              "isDir" to attrs.isDir,
              "size" to attrs.size,
              "modifiedAt" to (attrs.mTime.toLong() * 1000L),
            )
          } catch (e: SftpException) {
            if (e.id == ChannelSftp.SSH_FX_NO_SUCH_FILE) {
              mapOf(
                "exists" to false,
                "path" to target,
                "isDir" to false,
                "size" to 0L,
                "modifiedAt" to 0L,
              )
            } else {
              throw e
            }
          }
        }
      }
    }

    AsyncFunction("readFile") { accountId: String, remotePath: String, maxBytes: Int, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          readFileInternal(pooled, remotePath, maxBytes)["content"] as String
        }
      }
    }

    AsyncFunction("readFileWithMeta") { accountId: String, remotePath: String, maxBytes: Int, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          readFileInternal(pooled, remotePath, maxBytes)
        }
      }
    }

    AsyncFunction("execCommand") { accountId: String, cwd: String, command: String, timeoutMs: Int, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val targetDir = resolveAndGuard(pooled, cwd)
          val trimmedCmd = command.trim()
          if (trimmedCmd.isEmpty()) {
            throw SftpCodedException("INVALID_COMMAND", "Command cannot be empty.")
          }
          val effectiveTimeout = timeoutMs.takeIf { it > 0 }?.coerceAtMost(MAX_EXEC_TIMEOUT_MS) ?: DEFAULT_EXEC_TIMEOUT_MS
          val quotedDir = "'" + targetDir.replace("'", "'\"'\"'") + "'"
          val wrappedCmd = "cd $quotedDir && { $trimmedCmd; }"
          val startedAt = System.currentTimeMillis()
          val exec = (pooled.session.openChannel("exec") as? ChannelExec)
            ?: throw SftpCodedException("EXEC_ERROR", "Server did not open an SSH exec channel.")
          try {
            exec.setCommand(wrappedCmd)
            exec.setInputStream(null)
            val stdout = ByteArrayOutputStream()
            val stderr = ByteArrayOutputStream()
            val inStream = exec.getInputStream()
            val errStream = exec.getErrStream()
            exec.connect(CONNECT_TIMEOUT_MS)

            val buf = ByteArray(4096)
            var timedOut = false
            var stdoutTruncated = false
            var stderrTruncated = false

            while (true) {
              while (inStream.available() > 0) {
                val read = inStream.read(buf, 0, buf.size)
                if (read <= 0) break
                val remaining = MAX_EXEC_OUTPUT_BYTES - stdout.size()
                if (remaining > 0) {
                  stdout.write(buf, 0, minOf(read, remaining))
                }
                if (read > remaining) stdoutTruncated = true
              }
              while (errStream.available() > 0) {
                val read = errStream.read(buf, 0, buf.size)
                if (read <= 0) break
                val remaining = MAX_EXEC_OUTPUT_BYTES - stderr.size()
                if (remaining > 0) {
                  stderr.write(buf, 0, minOf(read, remaining))
                }
                if (read > remaining) stderrTruncated = true
              }
              if (exec.isClosed) {
                // Drain any remaining buffered bytes after close.
                while (inStream.available() > 0) {
                  val read = inStream.read(buf, 0, buf.size)
                  if (read <= 0) break
                  val remaining = MAX_EXEC_OUTPUT_BYTES - stdout.size()
                  if (remaining > 0) stdout.write(buf, 0, minOf(read, remaining))
                  if (read > remaining) stdoutTruncated = true
                }
                while (errStream.available() > 0) {
                  val read = errStream.read(buf, 0, buf.size)
                  if (read <= 0) break
                  val remaining = MAX_EXEC_OUTPUT_BYTES - stderr.size()
                  if (remaining > 0) stderr.write(buf, 0, minOf(read, remaining))
                  if (read > remaining) stderrTruncated = true
                }
                break
              }
              if (System.currentTimeMillis() - startedAt > effectiveTimeout) {
                timedOut = true
                break
              }
              Thread.sleep(25)
            }

            var outStr = stdout.toString(StandardCharsets.UTF_8.name())
            var errStr = stderr.toString(StandardCharsets.UTF_8.name())
            if (stdoutTruncated) outStr += "\n… [output truncated at 256 KB]"
            if (stderrTruncated) errStr += "\n… [stderr truncated at 256 KB]"

            mapOf(
              "command" to trimmedCmd,
              "cwd" to targetDir,
              "exitCode" to (if (timedOut) -1 else exec.exitStatus),
              "stdout" to outStr,
              "stderr" to errStr,
              "timedOut" to timedOut,
              "durationMs" to (System.currentTimeMillis() - startedAt),
            )
          } finally {
            runCatching { exec.disconnect() }
          }
        }
      }
    }

    AsyncFunction("writeFileAtomic") { accountId: String, remotePath: String, content: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val target = resolveAndGuard(pooled, remotePath)
          val parent = parentOf(target)
          val name = target.substringAfterLast('/')
          if (name.isEmpty() || name == "." || name == "..") {
            throw SftpCodedException("INVALID_PATH", "Invalid destination filename.")
          }
          val randomTag = ByteArray(6).also { secureRandom.nextBytes(it) }.toHex()
          val tmpPath = joinRemote(parent, ".flux-tmp-$randomTag-$name")
          val bytes = content.toByteArray(StandardCharsets.UTF_8)

          try {
            ByteArrayInputStream(bytes).use { stream ->
              pooled.channel.put(stream, tmpPath, ChannelSftp.OVERWRITE)
            }
          } catch (e: Throwable) {
            runCatching { pooled.channel.rm(tmpPath) }
            throw e
          }

          // mwiede/jsch automatically uses posix-rename@openssh.com inside rename() when negotiated.
          var atomic = true
          try {
            pooled.channel.rename(tmpPath, target)
          } catch (renameError: SftpException) {
            val targetExists = runCatching { pooled.channel.lstat(target); true }.getOrDefault(false)
            if (!targetExists) {
              runCatching { pooled.channel.rm(tmpPath) }
              throw renameError
            }
            // Fallback for legacy SFTP servers without posix-rename: only remove target after tmp upload succeeded.
            atomic = false
            try {
              pooled.channel.rm(target)
              pooled.channel.rename(tmpPath, target)
            } catch (fallbackError: Throwable) {
              runCatching { pooled.channel.rm(tmpPath) }
              throw fallbackError
            }
          }

          val savedAttrs = runCatching { pooled.channel.stat(target) }.getOrNull()
          mapOf(
            "path" to target,
            "atomic" to atomic,
            "bytesWritten" to bytes.size,
            "modifiedAt" to ((savedAttrs?.mTime?.toLong() ?: 0L) * 1000L),
          )
        }
      }
    }

    AsyncFunction("makeDir") { accountId: String, remotePath: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val target = resolveAndGuard(pooled, remotePath)
          pooled.channel.mkdir(target)
          null
        }
      }
    }

    AsyncFunction("renamePath") { accountId: String, oldPath: String, newPath: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val src = resolveAndGuard(pooled, oldPath)
          val dst = resolveAndGuard(pooled, newPath)
          if (src == pooled.resolvedBaseDir) {
            throw SftpCodedException("INVALID_PATH", "Cannot rename the base directory.")
          }
          pooled.channel.rename(src, dst)
          null
        }
      }
    }

    AsyncFunction("deleteFile") { accountId: String, remotePath: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val target = resolveAndGuard(pooled, remotePath)
          if (target == pooled.resolvedBaseDir) {
            throw SftpCodedException("INVALID_PATH", "Cannot delete the base directory.")
          }
          pooled.channel.rm(target)
          null
        }
      }
    }

    AsyncFunction("deleteDir") { accountId: String, remotePath: String, promise: Promise ->
      launchSafely(promise, emptyList()) {
        withSession(accountId) { pooled ->
          val target = resolveAndGuard(pooled, remotePath)
          if (target == pooled.resolvedBaseDir || target == "/") {
            throw SftpCodedException("INVALID_PATH", "Cannot delete the base directory.")
          }
          deleteDirRecursive(pooled.channel, target)
          null
        }
      }
    }
  }

  private fun startIdleReaper() {
    ioScope.launch {
      while (true) {
        delay(IDLE_SWEEP_MS)
        val now = System.currentTimeMillis()
        poolLock.withLock {
          val expired = pool.values.filter { now - it.lastUsedAt > IDLE_TIMEOUT_MS || !it.isHealthy() }
          for (session in expired) {
            pool.remove(session.accountId, session)
            session.closeQuietly()
          }
        }
      }
    }
  }

  private fun launchSafely(promise: Promise, secrets: List<String>, block: suspend () -> Any?) {
    ioScope.launch {
      try {
        val result = block()
        promise.resolve(result)
      } catch (e: SftpCodedException) {
        promise.reject(e.code, redact(e.message ?: "SFTP error", secrets), null)
      } catch (e: SftpException) {
        val code = when (e.id) {
          ChannelSftp.SSH_FX_NO_SUCH_FILE -> "NOT_FOUND"
          ChannelSftp.SSH_FX_PERMISSION_DENIED -> "PERMISSION_DENIED"
          else -> "SFTP_ERROR"
        }
        promise.reject(code, redact(e.message ?: "SFTP operation failed", secrets), null)
      } catch (e: JSchException) {
        val cause = e.cause
        if (cause is HostKeyMismatchInternal) {
          promise.reject("HOST_KEY_MISMATCH", mismatchPayload(cause), null)
        } else {
          promise.reject(classifyJschError(e), redact(friendlyJschMessage(e), secrets), null)
        }
      } catch (e: HostKeyMismatchInternal) {
        promise.reject("HOST_KEY_MISMATCH", mismatchPayload(e), null)
      } catch (e: Throwable) {
        promise.reject("SFTP_ERROR", redact(e.message ?: "Unexpected SFTP error", secrets), null)
      }
    }
  }

  private fun readFileInternal(pooled: PooledSession, remotePath: String, maxBytes: Int): Map<String, Any> {
    val target = resolveAndGuard(pooled, remotePath)
    val limit = if (maxBytes > 0) maxBytes else DEFAULT_MAX_READ_BYTES
    val attrs = pooled.channel.stat(target)
    if (attrs.isDir) {
      throw SftpCodedException("IS_DIRECTORY", "Cannot open a directory as a file.")
    }
    if (attrs.size > limit) {
      throw SftpCodedException("FILE_TOO_LARGE", "File exceeds the editor size limit (${limit / 1024} KB).")
    }
    val out = ByteArrayOutputStream(attrs.size.toInt().coerceIn(0, 65_536))
    pooled.channel.get(target).use { input ->
      val buf = ByteArray(16_384)
      var total = 0
      while (true) {
        val read = input.read(buf)
        if (read <= 0) break
        total += read
        if (total > limit) {
          throw SftpCodedException("FILE_TOO_LARGE", "File exceeds the editor size limit.")
        }
        out.write(buf, 0, read)
      }
    }
    return mapOf(
      "path" to target,
      "content" to out.toString(StandardCharsets.UTF_8.name()),
      "size" to attrs.size,
      "modifiedAt" to (attrs.mTime.toLong() * 1000L),
    )
  }

  private suspend fun <T> withSession(accountId: String, block: (PooledSession) -> T): T {
    val pooled = pool[accountId]
      ?: throw SftpCodedException("NOT_CONNECTED", "Not connected to SFTP server.")
    return pooled.mutex.withLock {
      if (!pooled.isHealthy()) {
        poolLock.withLock { pool.remove(accountId, pooled) }
        pooled.closeQuietly()
        throw SftpCodedException("NOT_CONNECTED", "SFTP connection closed. Reconnecting...")
      }
      pooled.lastUsedAt = System.currentTimeMillis()
      try {
        val result = block(pooled)
        pooled.lastUsedAt = System.currentTimeMillis()
        result
      } catch (e: Throwable) {
        // Evict stale session immediately on transport/socket drops so retry opens a clean session.
        if (isTransportDrop(e) || !pooled.isHealthy()) {
          poolLock.withLock { pool.remove(accountId, pooled) }
          pooled.closeQuietly()
          if (isTransportDrop(e)) {
            throw SftpCodedException("NOT_CONNECTED", "Connection dropped. Reconnecting...", e)
          }
        }
        throw e
      }
    }
  }

  private fun isTransportDrop(e: Throwable): Boolean {
    if (e is java.io.IOException) return true
    val msg = e.message.orEmpty().lowercase()
    return e is JSchException && (
      "session is down" in msg ||
        "channel is not opened" in msg ||
        "pipe closed" in msg ||
        "broken pipe" in msg ||
        "connection reset" in msg ||
        "socket closed" in msg ||
        "eof" in msg
      )
  }

  private fun probeHostKeyInternal(host: String, port: Int): Map<String, Any> {
    if (host.isEmpty()) {
      throw SftpCodedException("INVALID_CONFIG", "Host is required.")
    }
    var captured: HostKeyCapturedInternal? = null
    val jsch = JSch()
    jsch.hostKeyRepository = object : EmptyHostKeyRepository() {
      override fun check(checkHost: String, key: ByteArray): Int {
        val fp = sha256Fingerprint(key)
        val type = runCatching { HostKey(checkHost, key).type }.getOrDefault("unknown")
        captured = HostKeyCapturedInternal(
          fingerprint = fp,
          keyType = type,
          keyBase64 = Base64.encodeToString(key, Base64.NO_WRAP),
        )
        // Return NOT_INCLUDED with StrictHostKeyChecking=yes so JSch aborts before authentication.
        return HostKeyRepository.NOT_INCLUDED
      }
    }

    val session = jsch.getSession("probe", host, port)
    session.setConfig("StrictHostKeyChecking", "yes")
    session.setConfig("server_host_key", HOST_KEY_ALGORITHMS)
    session.setConfig("PreferredAuthentications", "none")
    session.timeout = SOCKET_TIMEOUT_MS
    try {
      session.connect(CONNECT_TIMEOUT_MS)
    } catch (_: JSchException) {
      // Expected abort after capturing the host key during KEX.
    } finally {
      runCatching { session.disconnect() }
    }

    val found = captured ?: throw SftpCodedException("HOST_KEY_PROBE_FAILED", "Could not retrieve server host key.")
    return mapOf(
      "host" to host,
      "port" to port,
      "fingerprint" to found.fingerprint,
      "keyType" to found.keyType,
      "keyBase64" to found.keyBase64,
    )
  }

  private fun generateEd25519Internal(comment: String): Map<String, String> {
    val generator = Ed25519KeyPairGenerator()
    generator.init(KeyGenerationParameters(secureRandom, 255))
    val pair = generator.generateKeyPair()

    val privateBlob = OpenSSHPrivateKeyUtil.encodePrivateKey(pair.private)
    val privateWriter = StringWriter()
    PemWriter(privateWriter).use { writer ->
      writer.writeObject(PemObject("OPENSSH PRIVATE KEY", privateBlob))
    }

    val publicParams = pair.public as Ed25519PublicKeyParameters
    val publicWire = OpenSSHPublicKeyUtil.encodePublicKey(publicParams)
    val publicOpenSsh = "ssh-ed25519 ${Base64.encodeToString(publicWire, Base64.NO_WRAP)} $comment"

    return mapOf(
      "privateKeyOpenSsh" to privateWriter.toString(),
      "publicKeyOpenSsh" to publicOpenSsh,
      "fingerprint" to sha256Fingerprint(publicWire),
      "keyType" to "ssh-ed25519",
    )
  }

  private suspend fun connectOrReuse(params: Map<String, Any?>): PooledSession {
    val accountId = (params["accountId"] as? String)?.trim().orEmpty()
    val host = (params["host"] as? String)?.trim().orEmpty()
    val port = validatePort((params["port"] as? Number)?.toInt() ?: 22)
    val username = (params["username"] as? String)?.trim().orEmpty()
    val baseDirRaw = (params["baseDir"] as? String)?.trim().orEmpty().ifEmpty { "~" }
    val authMethod = (params["authMethod"] as? String)?.trim().orEmpty().ifEmpty { "key" }
    val expectedFingerprint = (params["expectedFingerprint"] as? String)?.trim().orEmpty()
    val expectedHostKeyType = (params["expectedHostKeyType"] as? String)?.trim().orEmpty()

    if (accountId.isEmpty() || host.isEmpty() || username.isEmpty()) {
      throw SftpCodedException("INVALID_CONFIG", "Host and username are required.")
    }
    if (expectedFingerprint.isEmpty()) {
      throw SftpCodedException("HOST_KEY_REQUIRED", "Server host key must be verified before connecting.")
    }

    val privateKeyStr = (params["privateKey"] as? String).orEmpty()
    val passphraseStr = (params["passphrase"] as? String).orEmpty()
    val passwordStr = (params["password"] as? String).orEmpty()
    val configSignature = sha256Hex(
      "$host|$port|$username|$baseDirRaw|$authMethod|$expectedFingerprint|$expectedHostKeyType|${privateKeyStr.length}|${passwordStr.length}"
    )

    poolLock.withLock {
      val existing = pool[accountId]
      if (existing != null && existing.configSignature == configSignature && existing.isHealthy()) {
        existing.lastUsedAt = System.currentTimeMillis()
        return existing
      }
      if (existing != null) {
        pool.remove(accountId)
        existing.closeQuietly()
      }
    }

    val jsch = JSch()
    var verifiedFingerprint = ""
    var verifiedKeyType = ""
    var mismatchError: HostKeyMismatchInternal? = null

    jsch.hostKeyRepository = object : EmptyHostKeyRepository() {
      override fun check(checkHost: String, key: ByteArray): Int {
        val actual = sha256Fingerprint(key)
        val actualType = runCatching { HostKey(checkHost, key).type }.getOrDefault("unknown")
        val fpMatches = MessageDigest.isEqual(
          actual.toByteArray(StandardCharsets.UTF_8),
          expectedFingerprint.toByteArray(StandardCharsets.UTF_8),
        )
        val typeMatches = expectedHostKeyType.isEmpty() || actualType == expectedHostKeyType
        if (fpMatches && typeMatches) {
          verifiedFingerprint = actual
          verifiedKeyType = actualType
          return HostKeyRepository.OK
        }
        mismatchError = HostKeyMismatchInternal(
          expectedFingerprint = expectedFingerprint,
          actualFingerprint = actual,
          hostKeyType = actualType,
        )
        return HostKeyRepository.CHANGED
      }
    }

    var privateKeyBytes: ByteArray? = null
    var passphraseBytes: ByteArray? = null
    var passwordBytes: ByteArray? = null
    var session: Session? = null
    var channel: ChannelSftp? = null

    try {
      if (authMethod == "key") {
        if (privateKeyStr.isBlank()) {
          throw SftpCodedException("MISSING_CREDENTIAL", "No SSH private key stored for this server.")
        }
        privateKeyBytes = privateKeyStr.toByteArray(StandardCharsets.UTF_8)
        passphraseBytes = if (passphraseStr.isNotEmpty()) passphraseStr.toByteArray(StandardCharsets.UTF_8) else null
        // Load key purely in memory so private key material never touches the filesystem.
        jsch.addIdentity("flux-$accountId", privateKeyBytes, null, passphraseBytes)
      } else {
        if (passwordStr.isEmpty()) {
          throw SftpCodedException("MISSING_CREDENTIAL", "No password stored for this server.")
        }
        passwordBytes = passwordStr.toByteArray(StandardCharsets.UTF_8)
      }

      val s = jsch.getSession(username, host, port)
      session = s
      s.setConfig("StrictHostKeyChecking", "yes")
      s.setConfig("server_host_key", HOST_KEY_ALGORITHMS)
      s.setConfig(
        "PreferredAuthentications",
        if (authMethod == "key") "publickey" else "password,keyboard-interactive",
      )
      s.setServerAliveInterval(15_000)
      s.setServerAliveCountMax(2)
      s.timeout = SOCKET_TIMEOUT_MS

      if (authMethod == "password" && passwordBytes != null) {
        val secret = passwordStr
        s.setPassword(passwordBytes)
        // Many pubnix OpenSSH servers use PAM keyboard-interactive instead of raw password auth.
        s.userInfo = object : UserInfo, UIKeyboardInteractive {
          override fun getPassphrase(): String? = null
          override fun getPassword(): String = secret
          override fun promptPassword(message: String?): Boolean = true
          override fun promptPassphrase(message: String?): Boolean = false
          override fun promptYesNo(message: String?): Boolean = false
          override fun showMessage(message: String?) {}
          override fun promptKeyboardInteractive(
            destination: String?,
            name: String?,
            instruction: String?,
            prompt: Array<out String>?,
            echo: BooleanArray?,
          ): Array<String> = Array(prompt?.size ?: 0) { secret }
        }
      }

      s.connect(CONNECT_TIMEOUT_MS)
      mismatchError?.let { throw it }

      val ch = (s.openChannel("sftp") as? ChannelSftp)
        ?: throw SftpCodedException("SFTP_ERROR", "Server did not open an SFTP channel.")
      channel = ch
      ch.connect(CONNECT_TIMEOUT_MS)

      val homeDir = normalizeAbsolutePath(ch.home.orEmpty().ifEmpty { "/" })
      val resolvedBaseDir = normalizeAbsolutePath(expandHome(baseDirRaw, homeDir))

      val pooled = PooledSession(
        accountId = accountId,
        configSignature = configSignature,
        session = s,
        channel = ch,
        homeDir = homeDir,
        resolvedBaseDir = resolvedBaseDir,
        hostKeyFingerprint = verifiedFingerprint,
        hostKeyType = verifiedKeyType,
      )
      poolLock.withLock {
        pool.put(accountId, pooled)?.closeQuietly()
      }
      return pooled
    } catch (e: Throwable) {
      runCatching { channel?.disconnect() }
      runCatching { session?.disconnect() }
      mismatchError?.let { throw it }
      throw e
    } finally {
      privateKeyBytes?.fill(0)
      passphraseBytes?.fill(0)
      passwordBytes?.fill(0)
    }
  }

  private fun deleteDirRecursive(channel: ChannelSftp, path: String) {
    val entries = channel.ls(path)
    for (item in entries) {
      val entry = item as? ChannelSftp.LsEntry ?: continue
      val name = entry.filename ?: continue
      if (name == "." || name == "..") continue
      val child = joinRemote(path, name)
      val attrs = entry.attrs ?: continue
      if (attrs.isDir && !attrs.isLink) {
        deleteDirRecursive(channel, child)
      } else {
        channel.rm(child)
      }
    }
    channel.rmdir(path)
  }

  private fun resolveAndGuard(pooled: PooledSession, rawPath: String): String {
    if (rawPath.contains('\u0000')) {
      throw SftpCodedException("INVALID_PATH", "Path contains invalid characters.")
    }
    val expanded = expandHome(rawPath.trim().ifEmpty { pooled.resolvedBaseDir }, pooled.homeDir)
    val absolute = if (expanded.startsWith('/')) expanded else joinRemote(pooled.resolvedBaseDir, expanded)
    val normalized = normalizeAbsolutePath(absolute)
    val base = pooled.resolvedBaseDir
    val inside = base == "/" || normalized == base || normalized.startsWith("$base/")
    if (!inside) {
      throw SftpCodedException("PATH_OUTSIDE_BASE", "Access outside the configured base directory is blocked.")
    }
    return normalized
  }

  private fun expandHome(path: String, homeDir: String): String = when {
    path == "~" -> homeDir
    path.startsWith("~/") -> joinRemote(homeDir, path.removePrefix("~/"))
    else -> path
  }

  private fun normalizeAbsolutePath(path: String): String {
    val parts = path.replace('\\', '/').split('/')
    val stack = ArrayDeque<String>()
    for (segment in parts) {
      when {
        segment.isEmpty() || segment == "." -> continue
        segment == ".." -> if (stack.isNotEmpty()) stack.removeLast()
        else -> stack.addLast(segment)
      }
    }
    return if (stack.isEmpty()) "/" else "/" + stack.joinToString("/")
  }

  private fun joinRemote(dir: String, name: String): String =
    when {
      dir.isEmpty() || dir == "/" -> "/${name.trimStart('/')}"
      else -> "${dir.trimEnd('/')}/${name.trimStart('/')}"
    }

  private fun parentOf(path: String): String {
    val idx = path.lastIndexOf('/')
    return if (idx <= 0) "/" else path.substring(0, idx)
  }

  private fun validatePort(port: Int): Int {
    if (port !in 1..65535) throw SftpCodedException("INVALID_CONFIG", "Port must be between 1 and 65535.")
    return port
  }

  private fun sha256Fingerprint(bytes: ByteArray): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
    return "SHA256:" + Base64.encodeToString(digest, Base64.NO_WRAP or Base64.NO_PADDING)
  }

  private fun sha256Hex(value: String): String =
    MessageDigest.getInstance("SHA-256").digest(value.toByteArray(StandardCharsets.UTF_8)).toHex()

  private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

  private fun mismatchPayload(e: HostKeyMismatchInternal): String =
    JSONObject().apply {
      put("expectedFingerprint", e.expectedFingerprint)
      put("actualFingerprint", e.actualFingerprint)
      put("hostKeyType", e.hostKeyType)
    }.toString()

  private fun classifyJschError(e: JSchException): String {
    val msg = e.message.orEmpty().lowercase()
    return when {
      "auth fail" in msg || "auth cancel" in msg -> "AUTH_FAILED"
      "unknownhost" in msg -> "UNKNOWN_HOST"
      "timeout" in msg || "timed out" in msg -> "TIMEOUT"
      "connection refused" in msg -> "CONNECTION_REFUSED"
      "invalid privatekey" in msg || "decryption failed" in msg -> "INVALID_KEY"
      else -> "CONNECT_FAILED"
    }
  }

  private fun friendlyJschMessage(e: JSchException): String {
    val msg = e.message.orEmpty()
    val lower = msg.lowercase()
    return when {
      "auth fail" in lower -> "Authentication failed. Check your username, key, passphrase, or password."
      "invalid privatekey" in lower -> "Could not parse the SSH private key. Make sure it is a valid OpenSSH/PEM key and the passphrase is correct."
      "unknownhost" in lower -> "Could not resolve hostname."
      "connection refused" in lower -> "Connection refused by server."
      "timed out" in lower || "timeout" in lower -> "Connection timed out."
      else -> msg.ifEmpty { "SSH connection failed." }
    }
  }

  private fun collectSecrets(params: Map<String, Any?>): List<String> =
    listOf("privateKey", "passphrase", "password")
      .mapNotNull { (params[it] as? String)?.takeIf { s -> s.length >= 3 } }

  private fun redact(message: String, secrets: List<String>): String {
    var clean = message
    for (secret in secrets) {
      if (secret.isNotEmpty() && clean.contains(secret)) {
        clean = clean.replace(secret, "[REDACTED]")
      }
      for (line in secret.lineSequence()) {
        val trimmed = line.trim()
        if (trimmed.length >= 16 && clean.contains(trimmed)) {
          clean = clean.replace(trimmed, "[REDACTED]")
        }
      }
    }
    clean = clean.replace(Regex("-----BEGIN [A-Z ]+-----[\\s\\S]*?-----END [A-Z ]+-----"), "[REDACTED KEY]")
    return clean
  }
}

private abstract class EmptyHostKeyRepository : HostKeyRepository {
  override fun add(hostkey: HostKey, ui: UserInfo?) {}
  override fun remove(host: String, type: String?) {}
  override fun remove(host: String, type: String?, key: ByteArray?) {}
  override fun getKnownHostsRepositoryID(): String = "flux-secure-store"
  override fun getHostKey(): Array<HostKey> = emptyArray()
  override fun getHostKey(host: String, type: String?): Array<HostKey> = emptyArray()
}
