package com.margelo.nitro.networkinfo

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import androidx.core.os.HandlerCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections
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
    private val networkStateListeners = CopyOnWriteArrayList<ListenerEntry>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val emitRunnable = Runnable { emitNetworkState() }
    private val emitToken = Any()
    private val emitLock = Any()

    // All three guarded by emitLock.
    private var isNetworkCallbackRegistered = false
    private var registeredConnectivityManager: ConnectivityManager? = null
    private var lastEmittedState: NativeNetworkState? = null

    // applicationContext keeps the system service reachable even if the host
    // Activity backing AndroidHost.context is swapped.
    private val connectivityManager: ConnectivityManager
      get() = requireNotNull(
        AndroidHost.context.applicationContext.getSystemService(ConnectivityManager::class.java)
      ) { "ConnectivityManager is unavailable" }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        scheduleEmitNetworkState()
      }

      override fun onLost(lostNetwork: Network) {
        // Ported from expo-network's fix for https://github.com/expo/expo/issues/37972.
        // On Android 13+, connectivityManager.activeNetwork can still return the
        // just-lost network after a delay, so onLost cannot reuse the debounced
        // emit. Compare against the current active network instead: when none or
        // the same one is active, emit a disconnected state immediately; when a
        // different network is already active, let the debounced emit report it
        // once its capabilities settle.
        synchronized(emitLock) {
          if (!isNetworkCallbackRegistered || networkStateListeners.isEmpty()) return
        }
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
            scheduleEmitNetworkState()
          }
        } catch (error: SecurityException) {
          Log.w(TAG, "nitro-network-info could not read network state in onLost", error)
        } catch (error: Exception) {
          Log.w(TAG, "nitro-network-info dropped a network state update during teardown", error)
        }
      }

      override fun onCapabilitiesChanged(
        network: Network,
        networkCapabilities: NetworkCapabilities,
      ) {
        scheduleEmitNetworkState()
      }

      override fun onBlockedStatusChanged(network: Network, blocked: Boolean) {
        scheduleEmitNetworkState()
      }
    }

    // MARK: - Lifecycle & Runtime Reset

    override fun initialize() {
      synchronized(emitLock) {
        networkStateListeners.clear()
        unregisterNetworkCallbackLocked()
      }
    }

    // MARK: - Network state

    override fun getNetworkState(): Promise<NativeNetworkState> = Promise.async {
      fetchNetworkState()
    }

    override fun getIpAddress(): Promise<String> = Promise.async {
      readIpAddress()
    }

    override fun isAirplaneModeEnabled(): Promise<Boolean> = Promise.async {
      Settings.Global.getInt(
        AndroidHost.context.applicationContext.contentResolver,
        Settings.Global.AIRPLANE_MODE_ON,
        0,
      ) != 0
    }

    override fun addOnNetworkStateChangedListener(
      listener: Callback<(NativeNetworkState) -> Unit>,
    ): ListenerSubscription {
      val entry = ListenerEntry(nextListenerId.incrementAndGet(), listener)
      // Mutate the listener list and start the callback atomically so a
      // concurrent remove cannot unregister a registration it doesn't own.
      synchronized(emitLock) {
        networkStateListeners.add(entry)
        registerNetworkCallbackLocked()
      }
      return ListenerSubscription(
        Callback.native {
          synchronized(emitLock) {
            if (networkStateListeners.remove(entry) && networkStateListeners.isEmpty()) {
              unregisterNetworkCallbackLocked()
            }
          }
          Unit
        },
      )
    }

    // MARK: - ConnectivityManager callback lifecycle (lazy: registered only while listeners exist)

    // Callers must hold emitLock: the register/unregister decision is made
    // atomically with the listener mutation that triggered it.
    private fun registerNetworkCallbackLocked() {
      if (isNetworkCallbackRegistered) return
      val manager = try {
        AndroidHost.context.applicationContext.getSystemService(ConnectivityManager::class.java)
      } catch (error: RuntimeException) {
        Log.e(TAG, "nitro-network-info cannot observe connectivity: ${error.message}", error)
        return
      }
      if (manager == null) {
        Log.e(TAG, "nitro-network-info cannot observe connectivity: ConnectivityManager unavailable")
        return
      }
      try {
        // Registering with mainHandler confines every callback to the main
        // thread, so emissions serialize with the debounce handler naturally.
        manager.registerDefaultNetworkCallback(networkCallback, mainHandler)
        registeredConnectivityManager = manager
        isNetworkCallbackRegistered = true
      } catch (error: SecurityException) {
        Log.w(TAG, "nitro-network-info cannot observe connectivity: missing ACCESS_NETWORK_STATE", error)
      } catch (error: RuntimeException) {
        Log.e(TAG, "nitro-network-info cannot observe connectivity: ${error.message}", error)
      }
    }

    private fun unregisterNetworkCallbackLocked() {
      // Cancels the queued debounce and any pending callback work posted with
      // emitToken, so nothing emits to listeners after teardown.
      mainHandler.removeCallbacksAndMessages(emitToken)
      lastEmittedState = null
      val manager = registeredConnectivityManager ?: run {
        isNetworkCallbackRegistered = false
        return
      }
      registeredConnectivityManager = null
      isNetworkCallbackRegistered = false
      try {
        manager.unregisterNetworkCallback(networkCallback)
      } catch (error: Exception) {
        Log.w(TAG, "nitro-network-info could not unregister the network callback", error)
      }
    }

    /**
     * Emits the network state after a short debounce so `activeNetwork` has
     * settled, matching expo-network. Rapid successive calls collapse into one.
     */
    private fun scheduleEmitNetworkState() {
      mainHandler.removeCallbacks(emitRunnable)
      HandlerCompat.postDelayed(mainHandler, emitRunnable, emitToken, EMIT_DELAY_MS)
    }

    private fun emitNetworkState() {
      synchronized(emitLock) {
        if (!isNetworkCallbackRegistered || networkStateListeners.isEmpty()) return
      }
      try {
        emitToListeners(fetchNetworkState())
      } catch (error: SecurityException) {
        Log.w(TAG, "nitro-network-info could not read network state: missing ACCESS_NETWORK_STATE", error)
      } catch (error: Exception) {
        Log.w(TAG, "nitro-network-info dropped a delayed network state update during teardown", error)
      }
    }

    private fun emitToListeners(state: NativeNetworkState) {
      // onCapabilitiesChanged fires on RSSI/bandwidth fluctuations; skip
      // emissions that carry no state change so JS listeners and
      // useNetworkState re-renders only fire on real transitions.
      synchronized(emitLock) {
        if (state == lastEmittedState) return
        lastEmittedState = state
      }
      for (entry in networkStateListeners) {
        entry.callback.callAndForget(state)
      }
    }

    private fun fetchNetworkState(): NativeNetworkState {
      // Read the network and its capabilities once: reading activeNetwork
      // twice (here and inside isInternetReachable) can tear across a network
      // switch and produce impossible states like NONE + reachable.
      val network = connectivityManager.activeNetwork
        ?: return NativeNetworkState(
          NativeNetworkStateType.NONE,
          isConnected = false,
          isInternetReachable = false,
        )
      val capabilities = connectivityManager.getNetworkCapabilities(network)

      // Matching expo-network: an active network with unreadable capabilities
      // reports UNKNOWN, while no active network reports NONE.
      val type = connectionTypeFor(capabilities)
      val isConnected =
        type != NativeNetworkStateType.NONE && type != NativeNetworkStateType.UNKNOWN
      return NativeNetworkState(
        type,
        isConnected = isConnected,
        isInternetReachable = isConnected && isInternetReachable(network, capabilities),
      )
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
    private fun isInternetReachable(
      network: Network,
      capabilities: NetworkCapabilities?,
    ): Boolean {
      if (capabilities == null) return false

      val hasUsableConnectionState = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_SUSPENDED)
      } else {
        @Suppress("DEPRECATION")
        connectivityManager.getNetworkInfo(network)?.detailedState ==
          android.net.NetworkInfo.DetailedState.CONNECTED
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

    private fun readIpAddress(): String {
      try {
        val network = connectivityManager.activeNetwork
        val linkProperties = network?.let { connectivityManager.getLinkProperties(it) }
        val addresses = linkProperties?.linkAddresses
          ?.map { it.address }
          ?.filterIsInstance<Inet4Address>()
          ?.filterNot { it.isLoopbackAddress || it.isMulticastAddress || it.isAnyLocalAddress }
          ?: emptyList()
        val address = (addresses.firstOrNull { !it.isLinkLocalAddress } ?: addresses.firstOrNull())
          ?.hostAddress
        if (address != null) return address
      } catch (error: SecurityException) {
        Log.w(TAG, "nitro-network-info could not read link properties: missing ACCESS_NETWORK_STATE", error)
      }
      return interfaceIpAddress()
    }

    // Fallback for networks without usable link properties (IPv6-only CLAT
    // cellular, local-only Wi-Fi): enumerate interfaces for an IPv4 address.
    private fun interfaceIpAddress(): String {
      return try {
        val addresses = Collections.list(NetworkInterface.getNetworkInterfaces())
          .filter { it.isUp && !it.isLoopback }
          .flatMap { Collections.list(it.inetAddresses) }
          .filterIsInstance<Inet4Address>()
          .filterNot { it.isLoopbackAddress || it.isMulticastAddress || it.isAnyLocalAddress }
        (addresses.firstOrNull { !it.isLinkLocalAddress } ?: addresses.firstOrNull())
          ?.hostAddress ?: "0.0.0.0"
      } catch (error: Exception) {
        "0.0.0.0"
      }
    }
  }
}
