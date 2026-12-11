// App de Apple Watch (SwiftUI nativo). La genera @bacons/apple-targets en el
// prebuild: todo lo que hay en esta carpeta entra al target del reloj.
// Ver ../README.md.

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: 'watch',
  name: 'IronFitWatch',
  displayName: 'Iron Fit',
  // org.ironfitclub.app.watch (tiene que empezar con el id de la app del iPhone).
  bundleIdentifier: '.watch',
  deploymentTarget: '10.0',
  icon: '../../assets/images/icon.png',
  colors: {
    $accent: '#e84b1f',
  },
  frameworks: ['HealthKit', 'WatchConnectivity', 'WidgetKit', 'UserNotifications', 'CoreLocation', 'MapKit'],
  entitlements: {
    'com.apple.developer.healthkit': true,
    'com.apple.developer.healthkit.access': [],
    // Compartido con la complicación (targets/watch-widget).
    'com.apple.security.application-groups': ['group.org.ironfitclub.app'],
  },
});
