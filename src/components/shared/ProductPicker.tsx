'use client'

import { useState, useRef, useEffect } from 'react'
import { matchText } from '@/lib/searchText'
import { Product } from '@/types'

interface ProductPickerProps {
  products: Product[]
  value: string
  onChange: (name: string, unit: string) => void
  placeholder?: string
  className?: string
}

export default function ProductPicker({
  products,
  value,
  onChange,
  placeholder = '🔍 Tìm sản phẩm...',
  className = '',
}: ProductPickerProps) {
  const [query, setQuery] = useState(value)
  const [open, setOpen] = useState(false)
  const [dropPos, setDropPos] = useState<{ top: number; left: number; width: number } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setQuery(value)
  }, [value])

  // Đóng dropdown khi scroll trang, nhưng KHÔNG đóng khi scroll bên trong dropdown
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (dropdownRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [open])

  const active = products.filter((p: any) => p.IsActive !== false && p.is_active !== false)
  const filtered = query
    ? active.filter((p: any) => matchText(query, p.Name || p.name)).slice(0, 40)
    : active.slice(0, 40)

  // Tính vị trí fixed — thoát khỏi mọi overflow:hidden/auto
  const calcPos = () => {
    if (!inputRef.current) return
    const rect = inputRef.current.getBoundingClientRect()
    setDropPos({ top: rect.bottom + 2, left: rect.left, width: rect.width })
  }

  const handleFocus = () => {
    if (blurTimer.current) clearTimeout(blurTimer.current)
    calcPos()
    setOpen(true)
  }

  const handleBlur = () => {
    blurTimer.current = setTimeout(() => setOpen(false), 160)
  }

  const handleSelect = (p: any) => {
    const pName = p.Name || p.name || ''
    const pUnit = p.Unit || p.unit || ''
    setQuery(pName)
    onChange(pName, pUnit)
    setOpen(false)
  }

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setQuery(val)
    calcPos()
    if (!open) setOpen(true)
    onChange(val, '')
  }

  return (
    <>
      <div className={`relative ${className}`}>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleInput}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          className="w-full px-3 py-2.5 border-[1.5px] border-[#f5e6cc] rounded-lg text-sm bg-white text-[#3d1f0a] outline-none focus:border-[#c8773a] transition-colors font-sans"
          autoComplete="off"
        />
      </div>

      {/* Dropdown render ở ngoài DOM thường, dùng fixed để thoát overflow */}
      {open && dropPos && (
        <div
          ref={dropdownRef}
          style={{
            position: 'fixed',
            top: dropPos.top,
            left: dropPos.left,
            width: dropPos.width,
            zIndex: 9999,
          }}
          className="bg-white border border-[#f5e6cc] rounded-xl shadow-[0_8px_32px_rgba(0,0,0,0.12)] max-h-52 overflow-y-auto"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-sm text-[#8b5e3c] italic">Không tìm thấy sản phẩm</div>
          ) : (
            filtered.map((p: any) => (
              <div
                key={p.Id || p.id}
                onMouseDown={() => handleSelect(p)}
                className="flex items-center justify-between px-3 py-2.5 text-sm cursor-pointer hover:bg-[#fef4e8] text-[#3d1f0a] border-b border-[#f5e6cc] last:border-0"
              >
                <span className="font-medium">{p.Name || p.name}</span>
                <span className="text-xs text-[#8b5e3c] ml-2 flex-shrink-0">{p.Unit || p.unit}</span>
              </div>
            ))
          )}
        </div>
      )}
    </>
  )
}
