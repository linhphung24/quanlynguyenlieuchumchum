import type { Config } from 'tailwindcss'

// Xám ấm (nâu be) — thay slate/gray. 900 = nâu đậm #1a0f07 của tiệm
const WARM = {
  50: '#f8f4ef', 100: '#f1eae1', 200: '#e6dccf', 300: '#d6c7b6', 400: '#a8968a', 500: '#7a6656',
  600: '#5b4a3b', 700: '#43342a', 800: '#2c1f15', 900: '#1a0f07', 950: '#0f0803',
}
// Cam caramel — 500 = #c8773a
const CARAMEL = {
  50: '#fdf4ea', 100: '#fae4cc', 200: '#f3c89c', 300: '#e9a56e', 400: '#db8a4c', 500: '#c8773a',
  600: '#b0652d', 700: '#8f4f22', 800: '#6b3a10', 900: '#4a280b', 950: '#2b1706',
}
// Vàng cảnh báo — 100 = nền ô "Dưới định mức", 800 = chữ
const WARN = {
  50: '#fff7ec', 100: '#ffe7c7', 200: '#fdd39a', 300: '#f8b866', 400: '#ef9c3e', 500: '#e0841f',
  600: '#c26a12', 700: '#9a5210', 800: '#6b3a10', 900: '#4d2a0c', 950: '#2b1705',
}
// Đỏ lỗi / hết hàng / quá hạn — 100 = nền, 700 = chữ
const DANGER = {
  50: '#fdeeec', 100: '#fbd9d6', 200: '#f6b6b0', 300: '#ee8b82', 400: '#e05f55', 500: '#cc3b30',
  600: '#b3261e', 700: '#8c1d16', 800: '#6e1712', 900: '#4f110d', 950: '#2d0806',
}
// Xanh tốt / đã duyệt / thu tiền
const GOOD = {
  50: '#eef7f1', 100: '#dcefe2', 200: '#b9dfc6', 300: '#8cc8a3', 400: '#5aab7c', 500: '#348d5c',
  600: '#2e7d4f', 700: '#1f5e3a', 800: '#184a2e', 900: '#113522', 950: '#0a2014',
}

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/lib/shop/uiTokens.ts',
  ],
  theme: {
    extend: {
      screens: {
        // Màn thấp (vd màn POS vuông 1024×768): dùng `short:` để thu gọn khoảng trống theo CHIỀU CAO
        short: { raw: '(max-height: 820px)' },
      },
      colors: {
        // ── Phong cách C "Đậm & rõ" (16/12/2026): đổi bảng màu GỐC của Tailwind sang tông ấm của tiệm,
        // nên mọi class slate-* / gray-* / teal-* / amber-* / rose-* / red-* / emerald-* / green-* trong
        // toàn hệ thống tự theo. Giữ đủ 50–950 để class nào cũng có màu. cyan / blue giữ nguyên (dùng theo nghĩa).
        slate: WARM,
        gray: WARM,
        teal: CARAMEL, // màu nhấn cũ của phân hệ Chat → cam của tiệm
        amber: WARN,
        orange: WARN,
        rose: DANGER,
        red: DANGER,
        emerald: GOOD,
        green: GOOD,
        cream: '#fdf6ec',
        warm: '#f5e6cc',
        brown: '#3d1f0a',
        caramel: '#c8773a',
        gold: '#e8a44a',
        soft: '#8b5e3c',
        card: '#fffaf4',
        // Trang khách /shop (01/01/2027), lấy từ logo tiệm. `leaf` CHỈ dùng cho nút dẫn tới đặt hàng
        shop: { choc: '#351500', gold: '#e9cf9f', tag: '#f4e3bd', leaf: '#6cc04a', leafd: '#2f6b22', mut: '#765743', line: '#dccfc4', err: '#a3261b' },
      },
      fontFamily: {
        sans: [
          'Inter',
          'var(--font-inter)',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        display: [
          'Inter',
          'sans-serif',
        ],
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-8px)' },
        },
        toastIn: {
          from: { transform: 'translateX(110%)', opacity: '0' },
          to: { transform: 'translateX(0)', opacity: '1' },
        },
        spinCustom: {
          to: { transform: 'rotate(360deg)' },
        },
        fadeIn: {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        float: 'float 3s ease-in-out infinite',
        toastIn: 'toastIn 0.3s ease forwards',
        spinCustom: 'spinCustom 0.8s linear infinite',
        fadeIn: 'fadeIn 0.4s ease',
      },
    },
  },
  plugins: [],
}
export default config
