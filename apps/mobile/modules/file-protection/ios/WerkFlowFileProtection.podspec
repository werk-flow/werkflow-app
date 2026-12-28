Pod::Spec.new do |s|
  s.name           = 'WerkFlowFileProtection'
  s.version        = '1.0.0'
  s.summary        = "Protects the files of the app at rest and keeps them out of backups"
  s.description    = s.summary
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'WerkFlow'
  s.homepage       = 'https://github.com/werk-flow/werkflow-app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
