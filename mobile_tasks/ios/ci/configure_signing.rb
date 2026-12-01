# Đặt ký thủ công (Manual signing) CHỈ cho target Runner — dùng trên GitHub Actions.
# Không truyền override qua dòng lệnh xcodebuild vì sẽ áp cả cho các Pods và làm build lỗi.
# Cần env: TEAM_ID, PROFILE_NAME, BUNDLE_ID. Gem xcodeproj có sẵn cùng CocoaPods.
require 'xcodeproj'

project_path = File.expand_path('../Runner.xcodeproj', __dir__)
project = Xcodeproj::Project.open(project_path)
target = project.targets.find { |t| t.name == 'Runner' } or abort('Không thấy target Runner')

target.build_configurations.each do |config|
  next unless %w[Release Profile].include?(config.name)
  s = config.build_settings
  s['CODE_SIGN_STYLE'] = 'Manual'
  s['DEVELOPMENT_TEAM'] = ENV.fetch('TEAM_ID')
  s['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
  s['CODE_SIGN_IDENTITY[sdk=iphoneos*]'] = 'Apple Distribution'
  s['PROVISIONING_PROFILE_SPECIFIER'] = ENV.fetch('PROFILE_NAME')
  s['PRODUCT_BUNDLE_IDENTIFIER'] = ENV.fetch('BUNDLE_ID')
  puts "Runner/#{config.name}: Manual signing, profile '#{s['PROVISIONING_PROFILE_SPECIFIER']}'"
end

project.save
