'use client'

import { useState, useEffect, useRef } from 'react'

/**
 * Ô nhập ngày luôn hiển thị dd/mm/yyyy, không phụ thuộc ngôn ngữ trình duyệt / Windows.
 * (<input type="date"> gốc hiện theo locale máy → máy tiếng Anh ra mm/dd/yyyy.)
 *
 * Thay thế trực tiếp cho <input type="date">: value là chuỗi ISO yyyy-mm-dd,
 * onChange nhận object có `target.value` (ISO hoặc '' khi xoá) → `(e) => setX(e.target.value)` dùng được nguyên.
 */
type NativeProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'defaultValue'>

interface DateInputProps extends NativeProps {
  value: string | null | undefined
  onChange: (e: { target: { value: string } }) => void
}

function toDisplay(iso: string | null | undefined) {
  if (!iso) return ''
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

function toISO(display: string): string | null {
  const m = display.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return null
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3])
  if (y < 1900 || mo < 1 || mo > 12 || d < 1) return null
  const last = new Date(y, mo, 0).getDate()
  if (d > last) return null
  return `${m[3]}-${m[2]}-${m[1]}`
}

export default function DateInput({
  value, onChange, className, placeholder = 'dd/mm/yyyy', min, max, disabled, style, onBlur, ...rest
}: DateInputProps) {
  const [text, setText] = useState(() => toDisplay(value))
  const pickerRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setText(toDisplay(value)) }, [value])

  const emit = (v: string) => { if (v !== (value || '')) onChange({ target: { value: v } }) }

  const inRange = (iso: string) =>
    (!min || iso >= String(min)) && (!max || iso <= String(max))

  // Gõ tay dd/mm/yyyy — tự chèn dấu /
  const handleText = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 8)
    let v = digits
    if (digits.length > 2) v = digits.slice(0, 2) + '/' + digits.slice(2)
    if (digits.length > 4) v = digits.slice(0, 2) + '/' + digits.slice(2, 4) + '/' + digits.slice(4)
    setText(v)
    if (!v) { emit(''); return }
    const iso = toISO(v)
    if (iso && inRange(iso)) emit(iso)
  }

  // Rời ô khi chưa gõ xong / ngày sai → trả về giá trị đang có
  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setText(toDisplay(value))
    onBlur?.(e)
  }

  const openPicker = () => {
    const el = pickerRef.current
    if (!el || disabled) return
    try {
      if (typeof el.showPicker === 'function') { el.showPicker(); return }
    } catch { /* trình duyệt cũ */ }
    el.focus()
    el.click()
  }

  const fullWidth = /\bw-full\b/.test(className || '')

  return (
    <span className={`relative ${fullWidth ? 'block w-full' : 'inline-block'}`}>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        maxLength={10}
        disabled={disabled}
        onChange={handleText}
        onBlur={handleBlur}
        className={className}
        style={{ ...style, paddingRight: 30 }}
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={openPicker}
        disabled={disabled}
        title="Chọn ngày"
        className="absolute right-1.5 inset-y-0 my-auto h-6 w-6 flex items-center justify-center text-slate-400 hover:text-[#c8773a] disabled:opacity-40"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>
      {/* Lịch gốc của trình duyệt, ẩn — chỉ dùng để chọn ngày */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={value || ''}
        min={min}
        max={max}
        onChange={(e) => { if (e.target.value) emit(e.target.value) }}
        className="absolute right-0 bottom-0 w-0 h-0 opacity-0 pointer-events-none"
      />
    </span>
  )
}
