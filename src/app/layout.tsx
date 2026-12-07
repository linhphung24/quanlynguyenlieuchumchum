import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import { AppProvider } from '@/contexts/AppContext'

// Font lưu sẵn trong repo (src/app/fonts) — build không phải tải từ Google Fonts (từng lỗi build khi Google trả URL lạ).
// 2 họ chữ: bộ latin + bộ tiếng Việt (chữ có dấu), ghép ở biến --font-inter.
const interLatin = localFont({
  src: './fonts/inter-latin.woff2',
  weight: '100 900',
  variable: '--font-inter-latin',
  display: 'swap',
  adjustFontFallback: false,
})
const interVi = localFont({
  src: './fonts/inter-vietnamese.woff2',
  weight: '100 900',
  variable: '--font-inter-vi',
  display: 'swap',
  adjustFontFallback: false,
  preload: false,
})

export const metadata: Metadata = {
  title: 'Quản lý tiệm bánh Chum Chum',
  description: 'Ứng dụng quản lý tiệm bánh Chum Chum',
  // PWA: cài lên màn hình chính (iPhone cần bước này mới nhận được thông báo đẩy). Manifest: app/manifest.ts
  appleWebApp: { capable: true, title: 'Chum Chum', statusBarStyle: 'default' },
  icons: { apple: '/pwa-icon/apple' },
  // Xác thực quyền sở hữu domain với Zalo (cách thẻ meta)
  other: {
    'zalo-platform-site-verification': 'UlYFSx_f6r9aueDnvFSbAI3XiJNCbsHYDZGu',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#c8773a',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="vi"
      className={`${interLatin.variable} ${interVi.variable}`}
      style={{ ['--font-inter' as string]: 'var(--font-inter-latin), var(--font-inter-vi)' }}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased font-sans">
        <AppProvider>
          {children}
        </AppProvider>
      </body>
    </html>
  )
}
