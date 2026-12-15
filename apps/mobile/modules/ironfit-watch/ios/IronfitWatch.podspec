Pod::Spec.new do |s|
  s.name           = 'IronfitWatch'
  s.version        = '1.0.0'
  s.summary        = 'Puente con la app de Apple Watch de Iron Fit (WatchConnectivity).'
  s.description    = 'Manda al reloj el enlace de sesión y lee si el reloj ya está conectado.'
  s.license        = 'UNLICENSED'
  s.author         = 'Iron Fit Club'
  s.homepage       = 'https://www.ironfitclub.org'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity', 'HealthKit', 'CoreLocation'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
