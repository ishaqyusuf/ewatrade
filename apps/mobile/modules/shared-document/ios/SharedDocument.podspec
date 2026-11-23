Pod::Spec.new do |s|
  s.name           = 'SharedDocument'
  s.version        = '1.0.0'
  s.summary        = 'Imports images and PDFs shared by other apps'
  s.homepage       = 'https://ewatrade.com'
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'EwaTrade'
  s.platform       = :ios, '15.1'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
end
