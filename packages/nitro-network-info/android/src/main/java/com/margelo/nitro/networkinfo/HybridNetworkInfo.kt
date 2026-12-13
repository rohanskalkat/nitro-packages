package com.margelo.nitro.networkinfo

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.net.Inet4Address
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong

class HybridNetworkInfo : HybridNetworkInfoSpec() {
  private data class ListenerEntry(
    val id: Long,
    val callback: Callback<(NativeNetworkState) -> Unit>,
  )

  companion object : HybridNetworkInfoSpec.Companion {
    private val TAG = HybridNetworkInfo::class.java.simpleName
    private const val EMIT_DELAY_MS = 250L

    private val nextListenerId = AtomicLong(0L)
    private val networkStateListeners =
      CopyOnWriteArrayList<ListenerEntry>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val emitRunnable = Runnable { emitNetworkState() }
    private val emitLock = Any()

    @Volatile
    private var isNetworkCallbackRegistered = false

    private val connectivityManager: ConnectivityManager
      get() = AndroidHost.context.getSystemService(ConnectivityManager::class.java)

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: android.net.Network) {
        scheduleEmitNetworkState()
      }

      override fun onLost(lostNetwork: android.net.Network) {
        // Ported from expo-network's fix for https://github.com/expo/expo/issues/37972.
        // On Android 13+, connectivityManager.activeNetwork can still return the
        // just-lost network after a delay, so onLost cannot reuse the debounced
        // emit. Compare against the current active network instead: when none or
        // the same one is active, emit a disconnected state immediately.
        mainHandler.removeCallbacks(emitRunnable)
        mainHandler.post {
          try {
            val activeNetwork = connectivityManager.activeNetwork
            if (activeNetwork == null || activeNetwork == lostNetwork) {
              emitToListeners(
                NativeNetworkState(
                  NativeNetworkStateType.NONE,
                  isConnected = false,
                  isInternetReachable = false,
                ),
              )
            } else {
              emitNetworkState()
            }
          } catch (error: SecurityException) {
            Log.w(TAG, "nitro-network-info could not read network state in onLost", error)
          } catch (error: Exception) {
            Log.w(TAG, "nitro-network-info dropped a network state update during teardown", error)
          }
        }
      }

      override fun onCapabilitiesChanged(
        network: android.net.Network,
        networkCapabilities: NetworkCapabilities,
      ) {
        scheduleEmitNetworkState()
      }

      override fun onBlockedStatusChanged(network: android.net.Network, blocked: Boolean) {
        scheduleEmitNetworkState()
      }
    }

    // MARK: - Lifecycle & Runtime Reset

    override fun initialize() {
      networkStateListeners.clear()
      unregisterNetworkCallbackIfNeeded()
    }

    // MARK: - Network state

    override fun getNetworkState(): Promise<NativeNetworkState> = runOnMainPromise {
      fetchNetworkState()
    }

    override fun getIpAddress(): Promise<String> = runOnMainPromise {
      val network = connectivityManager.activeNetwork ?: return@runOnMainPromise "0.0.0.0"
      val linkProperties = connectivityManager.getLinkProperties(network)
        ?: return@runOnMainPromise "0.0.0.0"
      val addresses = linkProperties.linkAddresses
        .map { it.address }
        .filterIsInstance<Inet4Address>()
        .filterNot { it.isLoopbackAddress || it.isMulticastAddress || it.isAnyLocalAddress }

      val address = addresses.firstOrNull { !it.isLinkLocalAddress } ?: addresses.firstOrNull()
      address?.hostAddress ?: "0.0.0.0"
    }

    override fun isAirplaneModeEnabled(): Promise<Boolean> = runOnMainPromise {
      Settings.Global.getInt(
        AndroidHost.context.contentResolver,
        Settings.Global.AIRPLANE_MODE_ON,
        0,
      ) != 0
    }

    override fun addOnNetworkStateChangedListener(
      listener: Callback<(NativeNetworkState) -> Unit>,
    ): ListenerSubscription {
      val entry = ListenerEntry(nextListenerId.incrementAndGet(), listener)
      networkStateListeners.add(entry)
      registerNetworkCallbackIfNeeded()
      return ListenerSubscription(
        Callback.native {
          networkStateListeners.remove(entry)
          if (networkStateListeners.isEmpty()) {
            unregisterNetworkCallbackIfNeeded()
          }
          Unit
        },
      )
    }

    // MARK: - ConnectivityManager callback lifecycle (lazy: registered only while listeners exist)

    private fun registerNetworkCallbackIfNeeded() {
      synchronized(emitLock) {
        if (isNetworkCallbackRegistered) return
        try {
          connectivityManager.registerDefaultNetworkCallback(networkCallback)
          isNetworkCallbackRegistered = true
        } catch (error: SecurityException) {
          Log.w(TAG, "nitro-network-info cannot observe connectivity: missing ACCESS_NETWORK_STATE", error)
        } catch (error: RuntimeException) {
          Log.e(TAG, "nitro-network-info cannot observe connectivity: too many callbacks", error)
        }
      }
    }

    private fun unregisterNetworkCallbackIfNeeded() {
      synchronized(emitLock) {
        mainHandler.removeCallbacks(emitRunnable)
        if (!isNetworkCallbackRegistered) return
        try {
          connectivityManager.unregisterNetworkCallback(networkCallback)
        } catch (error: Exception) {
          Log.w(TAG, "nitro-network-info could not unregister the network callback", error)
        } finally {
          isNetworkCallbackRegistered = false
        }
      }
    }

    /**
     * Emits the network state after a short debounce so `activeNetwork` has
     * settled, matching expo-network. Rapid successive calls collapse into one.
     */
    private fun scheduleEmitNetworkState() {
      mainHandler.removeCallbacks(emitRunnable)
      mainHandler.postDelayed(emitRunnable, EMIT_DELAY_MS)
    }

    private fun emitNetworkState() {
      try {
        emitToListeners(fetchNetworkState())
      } catch (error: SecurityException) {
        Log.w(TAG, "nitro-network-info could not read network state: missing ACCESS_NETWORK_STATE", error)
      } catch (error: Exception) {
        Log.w(TAG, "nitro-network-info dropped a delayed network state update during teardown", error)
      }
    }

    private fun emitToListeners(state: NativeNetworkState) {
      for (entry in networkStateListeners) {
        entry.callback.callAndForget(state)
      }
    }

    private fun fetchNetworkState(): NativeNetworkState {
      return try {
        val network = connectivityManager.activeNetwork
        val isInternetReachable = isInternetReachable()
        // Matching expo-network: an active network with unreadable
        // capabilities reports UNKNOWN, while no active network reports NONE.
        val connectionType = if (network != null) {
          connectionTypeFor(connectivityManager.getNetworkCapabilities(network))
        } else {
          null
        }

        val type = connectionType ?: NativeNetworkStateType.NONE
        NativeNetworkState(
          type,
          isConnected = type != NativeNetworkStateType.NONE &&
            type != NativeNetworkStateType.UNKNOWN,
          isInternetReachable = isInternetReachable,
        )
      } catch (error: Exception) {
        NativeNetworkState(NativeNetworkStateType.UNKNOWN, isConnected = false, isInternetReachable = false)
      }
    }

    private fun connectionTypeFor(capabilities: NetworkCapabilities?): NativeNetworkStateType =
      when {
        capabilities == null -> NativeNetworkStateType.UNKNOWN
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ->
          NativeNetworkStateType.CELLULAR
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
          capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI_AWARE) ->
          NativeNetworkStateType.WIFI
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) ->
          NativeNetworkStateType.BLUETOOTH
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ->
          NativeNetworkStateType.ETHERNET
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ->
          NativeNetworkStateType.VPN
        else -> NativeNetworkStateType.UNKNOWN
      }

    /**
     * Ported from expo-network's NetworkUtils.isInternetReachable: requires
     * INTERNET + VALIDATED capabilities, a usable (non-suspended) connection
     * state, and non-zero downstream bandwidth for VPN transports.
     */
    private fun isInternetReachable(): Boolean {
      val network = connectivityManager.activeNetwork ?: return false
      val capabilities = connectivityManager.getNetworkCapabilities(network) ?: return false

      val hasUsableConnectionState = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_SUSPENDED)
      } else {
        @Suppress("DEPRECATION")
        val networkInfo = try {
          connectivityManager.getNetworkInfo(network)
        } catch (error: SecurityException) {
          Log.w(TAG, "nitro-network-info could not read network state: missing ACCESS_NETWORK_STATE", error)
          null
        }
        @Suppress("DEPRECATION")
        networkInfo?.detailedState == NetworkInfo.DetailedState.CONNECTED
      }

      var isReachable =
        capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
          capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) &&
          hasUsableConnectionState

      if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
        isReachable = isReachable && capabilities.linkDownstreamBandwidthKbps != 0
      }

      return isReachable
    }

    private fun <T> runOnMainPromise(block: () -> T): Promise<T> {
      if (Looper.myLooper() === Looper.getMainLooper()) {
        return try {
          Promise.resolved(block())
        } catch (error: Throwable) {
          Promise.rejected(error)
        }
      }
      val promise = Promise<T>()
      mainHandler.post {
        try {
          promise.resolve(block())
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
      return promise
    }
  }
}
