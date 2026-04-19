import { useState } from 'react'

const LOGO_SRC = ['/logo.png', '/logo.svg']

/**
 * public/logo.png 가 있으면 사용하고, 없으면 public/logo.svg 로 대체합니다.
 */
export default function LogoImg({ className, alt = '' }) {
  const [idx, setIdx] = useState(0)

  return (
    <img
      className={className}
      alt={alt}
      src={LOGO_SRC[idx]}
      onError={(e) => {
        setIdx((i) => {
          const next = i + 1
          if (next < LOGO_SRC.length) return next
          e.currentTarget.onerror = null
          return i
        })
      }}
    />
  )
}
