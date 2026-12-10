Pod::Spec.new do |s|
  s.name           = 'IronfitArrival'
  s.version        = '1.0.0'
  s.summary        = 'Aviso al llegar al gimnasio de Iron Fit.'
  s.description    = 'Programa la notificación local que sale al entrar en la zona del gimnasio.'
  s.license        = 'UNLICENSED'
  s.author         = 'Iron Fit Club'
  s.homepage       = 'https://www.ironfitclub.org'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreLocation', 'UserNotifications'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
