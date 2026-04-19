import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  doc,
} from 'firebase/firestore'
import { db } from '../lib/firebase'
import LogoImg from '../components/LogoImg'
import './KioskPage.css'

function flyAnimation(cardEl, imgSrc, cartTargetEl, onDone) {
  if (!cartTargetEl) {
    onDone()
    return
  }
  const cr = cardEl.getBoundingClientRect()
  const tr = cartTargetEl.getBoundingClientRect()
  const fly = document.createElement(imgSrc ? 'img' : 'div')
  if (imgSrc) {
    fly.src = imgSrc
  } else {
    fly.textContent = '🛍️'
    fly.style.cssText =
      'font-size:30px;display:flex;align-items:center;justify-content:center;background:#f1f5f9;border-radius:10px;'
  }
  fly.className = 'fly-item'
  fly.style.left = `${cr.left + cr.width / 2 - 25}px`
  fly.style.top = `${cr.top + cr.height / 2 - 25}px`
  document.body.appendChild(fly)
  requestAnimationFrame(() => {
    fly.style.transition =
      'left 0.5s cubic-bezier(0.25,0.46,0.45,0.94),top 0.5s cubic-bezier(0.25,0.46,0.45,0.94),opacity 0.5s,transform 0.5s'
    fly.style.left = `${tr.left + tr.width / 2 - 25}px`
    fly.style.top = `${tr.top + 20}px`
    fly.style.opacity = '0'
    fly.style.transform = 'scale(0.3)'
  })
  setTimeout(() => {
    fly.remove()
    onDone()
  }, 520)
}

function ItemThumb({ url }) {
  const [broken, setBroken] = useState(false)
  if (broken || !url) {
    return <div className="no-img">🛍️</div>
  }
  return <img src={url} alt="" onError={() => setBroken(true)} />
}

export default function KioskPage() {
  const navigate = useNavigate()
  const cartListRef = useRef(null)
  const [cart, setCart] = useState([])
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState(['전체'])
  const [currentCategory, setCurrentCategory] = useState('전체')
  const [adminPassword, setAdminPassword] = useState('1234')
  const [studentNames, setStudentNames] = useState([])
  const [buyer, setBuyer] = useState('')
  const [toast, setToast] = useState({ msg: '', show: false })
  const [pwOpen, setPwOpen] = useState(false)
  const [pwValue, setPwValue] = useState('')
  const [pwError, setPwError] = useState(false)
  const [paying, setPaying] = useState(false)

  const showToast = useCallback((msg) => {
    setToast({ msg, show: true })
    window.setTimeout(() => setToast((t) => ({ ...t, show: false })), 2500)
  }, [])

  const loadSettings = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, 'settings'))
      snap.forEach((d) => {
        const data = d.data()
        if (data.categories) {
          setCategories(['전체', ...data.categories])
        }
        if (data.adminPassword) {
          setAdminPassword(data.adminPassword)
        }
      })
    } catch {
      /* ignore */
    }
  }, [])

  const loadItems = useCallback(async () => {
    const snap = await getDocs(collection(db, 'items'))
    const next = []
    snap.forEach((d) => next.push({ id: d.id, ...d.data() }))
    setItems(next)
  }, [])

  const loadStudents = useCallback(async () => {
    const snap = await getDocs(collection(db, 'students'))
    const names = []
    snap.forEach((d) => names.push(d.data().name))
    setStudentNames(names)
  }, [])

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  useEffect(() => {
    void Promise.all([loadItems(), loadStudents()])
  }, [loadItems, loadStudents])

  const filteredItems =
    currentCategory === '전체'
      ? items
      : items.filter((i) => i.category === currentCategory)

  const addToCart = (item, e) => {
    const cardEl = e.currentTarget
    cardEl.style.transform = 'scale(0.95)'
    window.setTimeout(() => {
      cardEl.style.transform = ''
    }, 150)
    const imgEl = cardEl.querySelector('img')
    const imgSrc =
      imgEl && imgEl.complete && imgEl.naturalWidth ? imgEl.src : null
    flyAnimation(cardEl, imgSrc, cartListRef.current, () => {
      setCart((prev) => {
        const f = prev.find((c) => c.id === item.id)
        if (f) {
          return prev.map((c) =>
            c.id === item.id ? { ...c, qty: c.qty + 1 } : c,
          )
        }
        return [
          ...prev,
          {
            id: item.id,
            name: item.name,
            price: item.price,
            qty: 1,
          },
        ]
      })
    })
  }

  const changeQty = (id, delta) => {
    setCart((prev) => {
      const c = prev.find((x) => x.id === id)
      if (!c) return prev
      const nextQty = c.qty + delta
      if (nextQty <= 0) {
        return prev.filter((x) => x.id !== id)
      }
      return prev.map((x) => (x.id === id ? { ...x, qty: nextQty } : x))
    })
  }

  const total = cart.reduce((s, c) => s + c.price * c.qty, 0)

  const pay = async () => {
    if (!buyer) {
      showToast('⚠️ 학생을 선택해주세요!')
      return
    }
    if (cart.length === 0) {
      showToast('⚠️ 상품을 담아주세요!')
      return
    }
    setPaying(true)
    try {
      const now = new Date()
      const time = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      for (const c of cart) {
        await addDoc(collection(db, 'history'), {
          buyer,
          item: c.name,
          qty: c.qty,
          time,
          total: c.price * c.qty,
        })
        const itemData = items.find((i) => i.id === c.id)
        if (itemData) {
          await updateDoc(doc(db, 'items', c.id), {
            qty: Math.max(0, (itemData.qty || 0) - c.qty),
          })
        }
      }
      showToast(`✅ ${buyer}님 결제 완료!`)
      setCart([])
      setBuyer('')
      await loadItems()
    } catch (err) {
      console.error(err)
      showToast('❌ 결제 중 오류가 발생했습니다.')
    } finally {
      setPaying(false)
    }
  }

  const openPw = () => {
    setPwValue('')
    setPwError(false)
    setPwOpen(true)
    window.setTimeout(() => {
      document.getElementById('kiosk-pw-input')?.focus()
    }, 100)
  }

  const confirmPw = () => {
    if (pwValue === adminPassword) {
      setPwOpen(false)
      navigate('/admin')
    } else {
      setPwError(true)
      setPwValue('')
      window.setTimeout(() => setPwError(false), 400)
      showToast('❌ 비밀번호가 틀렸습니다')
    }
  }

  return (
    <div className="kiosk-root">
      <header className="kiosk-header">
        <LogoImg className="header-logo" alt="육사시미 로고" />
        <div className="header-title">육사시미 키오스크</div>
        <button type="button" className="admin-btn" onClick={openPw}>
          관리자 ⚙️
        </button>
      </header>

      <div className="tabs">
        {categories.map((cat) => (
          <button
            type="button"
            key={cat}
            className={`tab ${cat === currentCategory ? 'active' : ''}`}
            onClick={() => {
              setCurrentCategory(cat)
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="main">
        <div className="left">
          {filteredItems.length === 0 ? (
            <div className="empty-grid">
              <span>📭</span>
              상품이 없습니다
            </div>
          ) : (
            filteredItems.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`card ${item.qty <= 0 ? 'out-of-stock' : ''}`}
                onClick={(e) => item.qty > 0 && addToCart(item, e)}
              >
                <div className="card-img-wrap">
                  <div className="qty-badge">재고 {item.qty}</div>
                  <ItemThumb url={item.url} />
                </div>
                <div className="name">{item.name}</div>
                <div className="price">{item.price.toLocaleString()}시미</div>
              </button>
            ))
          )}
        </div>

        <aside className="right">
          <div className="right-header">🧾 주문 내역</div>
          <div className="student-select-wrap">
            <div className="student-select-label">주문자 선택</div>
            <select
              className="student-select"
              value={buyer}
              onChange={(e) => setBuyer(e.target.value)}
            >
              <option value="">-- 학생을 선택하세요 --</option>
              {studentNames.map((name, idx) => (
                <option key={`${name}-${idx}`} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="cart-list" ref={cartListRef}>
            {cart.length === 0 ? (
              <div className="cart-empty">
                <div className="cart-empty-icon">🛒</div>
                <div>상품을 선택해주세요</div>
              </div>
            ) : (
              cart.map((c) => (
                <div key={c.id} className="cart-item">
                  <div className="cart-item-name">{c.name}</div>
                  <div className="qty-controls">
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => changeQty(c.id, -1)}
                    >
                      −
                    </button>
                    <span className="qty-num">{c.qty}</span>
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => changeQty(c.id, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="cart-footer">
            <div className="total-row">
              <div className="total-label">합계</div>
              <div className="total-amount">
                {total.toLocaleString()}시미
              </div>
            </div>
            <button
              type="button"
              className="pay-btn"
              disabled={paying}
              onClick={pay}
            >
              {paying ? '처리 중...' : '결제하기'}
            </button>
          </div>
        </aside>
      </div>

      <div className={`pw-modal ${pwOpen ? 'open' : ''}`} role="presentation">
        <div
          className="pw-box"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <LogoImg className="pw-logo" alt="" />
          <h3>관리자 인증</h3>
          <p>비밀번호를 입력해주세요</p>
          <input
            id="kiosk-pw-input"
            className={`pw-input ${pwError ? 'error' : ''}`}
            type="password"
            maxLength={20}
            placeholder="••••"
            value={pwValue}
            onChange={(e) => setPwValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirmPw()
            }}
          />
          <div className="pw-btn-row">
            <button
              type="button"
              className="pw-cancel"
              onClick={() => setPwOpen(false)}
            >
              취소
            </button>
            <button type="button" className="pw-confirm" onClick={confirmPw}>
              확인
            </button>
          </div>
        </div>
      </div>

      <div className={`toast ${toast.show ? 'show' : ''}`}>{toast.msg}</div>
    </div>
  )
}
