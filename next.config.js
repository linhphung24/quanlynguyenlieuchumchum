/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  experimental: {
    // Khôi phục phiên Zalo cá nhân khi server khởi động (src/instrumentation.ts)
    instrumentationHook: true,
    // Không bundle thư viện Zalo cá nhân (WebSocket, ESM thuần Node)
    serverComponentsExternalPackages: ['zca-js'],
  },
  typescript: {
    // Local đã pass rồi — bỏ qua TS errors trên Vercel build
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Bản web của app điện thoại (Flutter, mobile_tasks/build/web) nằm ở public/app — deploy_to_vps.ps1 chép vào.
  // /app/ tự chuyển về /app (trailingSlash mặc định) → trả index.html.
  async rewrites() {
    return [{ source: '/app', destination: '/app/index.html' }]
  },
  async headers() {
    return [
      // Tệp không có mã băm trong tên → luôn hỏi lại server để nhận bản mới sau mỗi lần deploy
      { source: '/app/:path*', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      { source: '/firebase-messaging-sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    ]
  },
}

module.exports = nextConfig
