// Complicación de la esfera del Apple Watch (WidgetKit). @bacons/apple-targets
// la embebe dentro de la app del reloj (targets/watch). Lee lo que la app deja
// en el App Group (Snapshot.swift).

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: 'watch-widget',
  name: 'IronFitComplication',
  displayName: 'Iron Fit',
  // Tiene que empezar con el id de la app del reloj (org.ironfitclub.app.watch).
  // No puede terminar en ".complication": Apple reserva ese sufijo para el push
  // de complicaciones y rechaza el App ID ("is not available").
  bundleIdentifier: '.watch.widget',
  deploymentTarget: '10.0',
  colors: {
    $accent: '#e84b1f',
    $widgetBackground: '#0a0a0a',
  },
  entitlements: {
    'com.apple.security.application-groups': ['group.org.ironfitclub.app'],
  },
});
