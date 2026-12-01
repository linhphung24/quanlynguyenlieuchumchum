import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { AppProvider } from '@/contexts/AppContext'

const inter = Inter({
  subsets: ['latin', 'vietnamese'],
  variable: '--font-inter',
  display: 'swap',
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
    <html lang="vi" className={inter.variable}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className={`${inter.className} antialiased font-sans`}>
        <AppProvider>
          {children}
        </AppProvider>
      </body>
    </html>
  )
}
