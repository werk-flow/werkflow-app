Pod::Spec.new do |s|
  s.name           = 'WerkFlowTextInsertion'
  s.version        = '1.0.0'
  s.summary        = "Puts words at the cursor of a text field"
  s.description    = s.summary
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'WerkFlow'
  s.homepage       = 'https://github.com/werk-flow/werkflow-app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :path => '.' }
  s.static_framework = true
  s.swift_version  = '6.0'

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
