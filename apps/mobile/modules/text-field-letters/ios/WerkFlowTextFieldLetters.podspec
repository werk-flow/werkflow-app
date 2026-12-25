Pod::Spec.new do |s|
  s.name           = 'WerkFlowTextFieldLetters'
  s.version        = '1.0.0'
  s.summary        = 'Keeps what is typed into a single-line field while the app lags'
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'WerkFlow'
  s.homepage       = 'https://github.com/werk-flow/werkflow-app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :path => '.' }
  s.static_framework = true

  s.source_files = '*.m'
  # Expo's generated Swift file imports every pod it links.
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
