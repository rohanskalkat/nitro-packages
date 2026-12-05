package com.margelo.nitro.webbrowser

internal class NoPreferredPackageFound : Exception(
  "Cannot determine preferred package without satisfying it"
)

internal class PackageManagerNotFoundException : Exception("Package Manager not found")

internal class NoMatchingActivityException : Exception("No matching browser activity found")

internal class NoUrlProvidedException : Exception("No url provided")

internal class CustomTabsServiceUnavailable(packageName: String) : Exception(
  "The browser package \"$packageName\" does not provide a connectable Custom Tabs service"
)

internal class BrowserHeadersException(message: String) : Exception(message)
