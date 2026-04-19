import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  collection,
  getDocs,
  addDoc,
  deleteDoc,
  doc,
  updateDoc,
} from 'firebase/firestore'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { db, storage } from '../lib/firebase'
import LogoImg from '../components/LogoImg'
import './AdminPage.css'

const SECOND_PASSWORD = 'admin123'

function cropToSquare(srcFile, canvasEl, callback) {
  const img = new Image()
  const url = URL.createObjectURL(srcFile)
  img.onload = () => {
    const size = Math.min(img.width, img.height)
    const sx = (img.width - size) / 2
    const sy = (img.height - size) / 2
    const canvas = canvasEl
    canvas.width = canvas.height = 600
    canvas.getContext('2d').drawImage(img, sx, sy, size, size, 0, 0, 600, 600)
    URL.revokeObjectURL(url)
    canvas.toBlob((blob) => callback(blob), 'image/jpeg', 0.92)
  }
  img.src = url
}

function ListItemThumb({ url }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed) {
    return <div className="item-thumb item-thumb--empty" aria-hidden />
  }
  return (
    <img
      className="item-thumb"
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

/** "M/D HH:MM" 형태의 문자열 → Date (미래면 작년으로 보정) */
function parseHistoryTime(timeStr) {
  if (!timeStr) return null
  const [datePart, timePart = '0:0'] = timeStr.split(' ')
  const [m, d] = datePart.split('/').map(Number)
  const [hh, mm] = timePart.split(':').map(Number)
  if (!m || !d) return null
  const now = new Date()
  let dt = new Date(now.getFullYear(), m - 1, d, hh || 0, mm || 0)
  if (dt.getTime() - now.getTime() > 24 * 60 * 60 * 1000) {
    dt = new Date(now.getFullYear() - 1, m - 1, d, hh || 0, mm || 0)
  }
  return dt
}

function isInPeriod(dt, period) {
  if (period === 'all') return true
  if (!dt) return false
  const now = new Date()
  if (period === 'today') {
    return (
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate()
    )
  }
  const diff = now.getTime() - dt.getTime()
  const day = 86400000
  if (period === '7d') return diff <= 7 * day
  if (period === '30d') return diff <= 30 * day
  return true
}

export default function AdminPage() {
  const cropCanvasRef = useRef(null)
  const itemImageInputRef = useRef(null)
  const editImageInputRef = useRef(null)

  const [settingsDocId, setSettingsDocId] = useState(null)
  const [categories, setCategories] = useState([])

  const [newItemFile, setNewItemFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [itemName, setItemName] = useState('')
  const [itemPrice, setItemPrice] = useState('')
  const [itemQty, setItemQty] = useState('')
  const [itemCategory, setItemCategory] = useState('')

  const [items, setItems] = useState([])

  const [studentName, setStudentName] = useState('')
  const [students, setStudents] = useState([])
  const [selectedStudent, setSelectedStudent] = useState(null)

  const [newCatName, setNewCatName] = useState('')

  const [newPwInput, setNewPwInput] = useState('')
  const [newPwConfirm, setNewPwConfirm] = useState('')
  const [pwMsg, setPwMsg] = useState('')

  const [historyRaw, setHistoryRaw] = useState([])
  const [rankPeriod, setRankPeriod] = useState('all')
  const [rankCategory, setRankCategory] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editId, setEditId] = useState(null)
  const [editName, setEditName] = useState('')
  const [editPrice, setEditPrice] = useState('')
  const [editQty, setEditQty] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [editPreviewUrl, setEditPreviewUrl] = useState('')
  const [editFile, setEditFile] = useState(null)
  const [currentUrl, setCurrentUrl] = useState('')

  // 2차 비밀번호 확인 모달
  const [verifyState, setVerifyState] = useState(null) // { label, action }
  const [verifyInput, setVerifyInput] = useState('')
  const [verifyError, setVerifyError] = useState('')

  const loadSettings = useCallback(async () => {
    const snap = await getDocs(collection(db, 'settings'))
    if (!snap.empty) {
      const d = snap.docs[0]
      setSettingsDocId(d.id)
      const data = d.data()
      setCategories(data.categories || ['간식', '혜택', '문구'])
    } else {
      const ref2 = await addDoc(collection(db, 'settings'), {
        categories: ['간식', '혜택', '문구'],
        adminPassword: '1234',
      })
      setSettingsDocId(ref2.id)
      setCategories(['간식', '혜택', '문구'])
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
    const next = []
    snap.forEach((d) => next.push({ id: d.id, ...d.data() }))
    next.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'))
    setStudents(next)
  }, [])

  const loadHistory = useCallback(async () => {
    const snap = await getDocs(collection(db, 'history'))
    const raw = []
    snap.forEach((d) => raw.push({ id: d.id, ...d.data() }))
    setHistoryRaw(raw)
  }, [])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  useEffect(() => {
    loadItems()
    loadStudents()
    loadHistory()
  }, [loadItems, loadStudents, loadHistory])

  // 결제 내역 그룹화 (주문자 + 시간 기준, 최신순)
  const historyGroups = useMemo(() => {
    const groups = {}
    historyRaw.forEach((h) => {
      const key = `${h.buyer}__${h.time || ''}`
      if (!groups[key]) {
        groups[key] = {
          key,
          buyer: h.buyer,
          time: h.time || '',
          items: [],
          grandTotal: 0,
          docIds: [],
        }
      }
      groups[key].items.push({
        name: h.item,
        qty: h.qty,
        subtotal: h.total || 0,
      })
      groups[key].grandTotal += h.total || 0
      groups[key].docIds.push(h.id)
    })
    return Object.values(groups).sort((a, b) => b.time.localeCompare(a.time))
  }, [historyRaw])

  // 상품 이름 → 카테고리 맵 (인기 상품 필터용)
  const categoryByItemName = useMemo(() => {
    const m = {}
    items.forEach((i) => {
      m[i.name] = i.category || ''
    })
    return m
  }, [items])

  // 필터 적용된 인기 상품 TOP 5
  const rankList = useMemo(() => {
    const counts = {}
    historyRaw.forEach((h) => {
      const dt = parseHistoryTime(h.time)
      if (!isInPeriod(dt, rankPeriod)) return
      if (rankCategory) {
        const cat = categoryByItemName[h.item] || '미분류'
        if (cat !== rankCategory) return
      }
      counts[h.item] = (counts[h.item] || 0) + (h.qty || 0)
    })
    const sorted = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
    const max = sorted[0]?.[1] || 1
    return sorted.map(([name, cnt]) => ({
      name,
      cnt,
      pct: Math.round((cnt / max) * 100),
    }))
  }, [historyRaw, rankPeriod, rankCategory, categoryByItemName])

  // 선택된 학생의 구매 요약
  const studentDetail = useMemo(() => {
    if (!selectedStudent) return null
    const mine = historyRaw.filter((h) => h.buyer === selectedStudent)
    if (mine.length === 0) {
      return { items: [], grandTotal: 0, orderCount: 0 }
    }
    const byItem = {}
    let grand = 0
    const orderKeys = new Set()
    mine.forEach((h) => {
      if (!byItem[h.item]) byItem[h.item] = { name: h.item, qty: 0, total: 0 }
      byItem[h.item].qty += h.qty || 0
      byItem[h.item].total += h.total || 0
      grand += h.total || 0
      orderKeys.add(h.time || '')
    })
    return {
      items: Object.values(byItem).sort((a, b) => b.qty - a.qty),
      grandTotal: grand,
      orderCount: orderKeys.size,
    }
  }, [historyRaw, selectedStudent])

  const saveCategories = async (nextCats) => {
    if (settingsDocId) {
      await updateDoc(doc(db, 'settings', settingsDocId), {
        categories: nextCats,
      })
    }
  }

  const addCategory = async () => {
    const name = newCatName.trim()
    if (!name) {
      window.alert('카테고리 이름을 입력하세요.')
      return
    }
    if (categories.includes(name)) {
      window.alert('이미 있는 카테고리입니다.')
      return
    }
    const next = [...categories, name]
    setCategories(next)
    await saveCategories(next)
    setNewCatName('')
  }

  const deleteCategory = async (idx) => {
    if (!window.confirm(`"${categories[idx]}" 카테고리를 삭제하시겠습니까?`)) {
      return
    }
    const next = categories.filter((_, i) => i !== idx)
    setCategories(next)
    await saveCategories(next)
  }

  // 2차 비밀번호 요청
  const requirePassword = (label, action) => {
    setVerifyState({ label, action })
    setVerifyInput('')
    setVerifyError('')
  }

  const cancelVerify = () => {
    setVerifyState(null)
    setVerifyInput('')
    setVerifyError('')
  }

  const submitVerify = async () => {
    if (verifyInput !== SECOND_PASSWORD) {
      setVerifyError('비밀번호가 일치하지 않습니다.')
      return
    }
    const action = verifyState?.action
    setVerifyState(null)
    setVerifyInput('')
    setVerifyError('')
    if (typeof action === 'function') {
      await action()
    }
  }

  const doSavePassword = async () => {
    if (!newPwInput) {
      setPwMsg('비밀번호를 입력해주세요.')
      return
    }
    if (newPwInput !== newPwConfirm) {
      setPwMsg('비밀번호가 일치하지 않습니다.')
      return
    }
    if (settingsDocId) {
      await updateDoc(doc(db, 'settings', settingsDocId), {
        adminPassword: newPwInput,
      })
      setPwMsg('비밀번호가 변경되었습니다.')
      setNewPwInput('')
      setNewPwConfirm('')
      window.setTimeout(() => setPwMsg(''), 3000)
    }
  }

  const savePassword = () => {
    if (!newPwInput) {
      setPwMsg('비밀번호를 입력해주세요.')
      return
    }
    if (newPwInput !== newPwConfirm) {
      setPwMsg('비밀번호가 일치하지 않습니다.')
      return
    }
    requirePassword('관리자 비밀번호 변경', doSavePassword)
  }

  const clearNewImage = (e) => {
    e.stopPropagation()
    setNewItemFile(null)
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl('')
    if (itemImageInputRef.current) itemImageInputRef.current.value = ''
  }

  const onPickItemImage = (e) => {
    const raw = e.target.files?.[0]
    if (!raw || !cropCanvasRef.current) return
    cropToSquare(raw, cropCanvasRef.current, (blob) => {
      const file = new File([blob], raw.name, { type: 'image/jpeg' })
      setNewItemFile(file)
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewUrl(URL.createObjectURL(file))
    })
  }

  const addItem = async () => {
    const name = itemName.trim()
    if (!name) {
      window.alert('상품명을 입력하세요.')
      return
    }
    let url = ''
    if (newItemFile) {
      const r = ref(storage, `items/${Date.now()}`)
      await uploadBytes(r, newItemFile)
      url = await getDownloadURL(r)
    }
    await addDoc(collection(db, 'items'), {
      name,
      price: Number(itemPrice),
      qty: Number(itemQty),
      category: itemCategory,
      url,
    })
    setNewItemFile(null)
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl('')
    setItemName('')
    setItemPrice('')
    setItemQty('')
    setItemCategory('')
    if (itemImageInputRef.current) itemImageInputRef.current.value = ''
    loadItems()
  }

  const deleteItem = async (id) => {
    if (!window.confirm('삭제하시겠습니까?')) return
    await deleteDoc(doc(db, 'items', id))
    loadItems()
  }

  const openEdit = (row) => {
    setEditId(row.id)
    setEditFile(null)
    setCurrentUrl(row.url || '')
    setEditName(row.name)
    setEditPrice(String(row.price))
    setEditQty(String(row.qty))
    setEditCategory(row.category || '')
    setEditPreviewUrl(row.url || '')
    setModalOpen(true)
  }

  const onPickEditImage = (e) => {
    const raw = e.target.files?.[0]
    if (!raw || !cropCanvasRef.current) return
    cropToSquare(raw, cropCanvasRef.current, (blob) => {
      const file = new File([blob], raw.name, { type: 'image/jpeg' })
      setEditFile(file)
      setEditPreviewUrl(URL.createObjectURL(file))
    })
  }

  const removeEditImage = () => {
    setCurrentUrl('')
    setEditPreviewUrl('')
  }

  const saveEdit = async () => {
    let url = currentUrl
    if (editFile) {
      const r = ref(storage, `items/${Date.now()}`)
      await uploadBytes(r, editFile)
      url = await getDownloadURL(r)
    }
    await updateDoc(doc(db, 'items', editId), {
      name: editName,
      price: Number(editPrice),
      qty: Number(editQty),
      category: editCategory,
      url,
    })
    setModalOpen(false)
    loadItems()
  }

  const addStudent = async () => {
    const name = studentName.trim()
    if (!name) {
      window.alert('학생 이름을 입력하세요.')
      return
    }
    await addDoc(collection(db, 'students'), { name })
    setStudentName('')
    loadStudents()
  }

  const doDeleteStudent = async (id, name) => {
    await deleteDoc(doc(db, 'students', id))
    if (selectedStudent === name) setSelectedStudent(null)
    loadStudents()
  }

  const deleteStudent = (id, name) => {
    if (!window.confirm(`"${name}" 학생을 삭제하시겠습니까?`)) return
    requirePassword(`학생 삭제 (${name})`, () => doDeleteStudent(id, name))
  }

  const doDeleteHistoryGroup = async (g) => {
    for (const id of g.docIds) {
      await deleteDoc(doc(db, 'history', id))
    }
    loadHistory()
  }

  const deleteHistoryGroup = (g) => {
    if (
      !window.confirm(
        `${g.buyer}님의 ${g.time || '결제 내역'} 을(를) 삭제하시겠습니까?`,
      )
    ) {
      return
    }
    requirePassword('결제 내역 삭제', () => doDeleteHistoryGroup(g))
  }

  const toggleStudentDetail = (name) => {
    setSelectedStudent((prev) => (prev === name ? null : name))
  }

  const resetRankFilter = () => {
    setRankPeriod('all')
    setRankCategory('')
  }

  const medals = ['gold', 'silver', 'bronze']

  return (
    <div className="admin-body">
      <canvas ref={cropCanvasRef} className="hidden-canvas" aria-hidden />
      <header className="admin-header">
        <LogoImg className="admin-header-logo" alt="로고" />
        <h1>관리자 페이지</h1>
        <Link to="/">← 키오스크로</Link>
      </header>

      <div className="container">

        <div className="card form-card">
          <h2>➕ 상품 추가</h2>
          <div className="form-body">
            <div
              className="img-upload-area"
              role="button"
              tabIndex={0}
              onClick={() => itemImageInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ')
                  itemImageInputRef.current?.click()
              }}
            >
              <input
                ref={itemImageInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={onPickItemImage}
              />
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt=""
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    borderRadius: 10,
                  }}
                />
              ) : (
                <div className="img-placeholder">
                  <span className="img-placeholder-icon" aria-hidden />
                  <span
                    style={{
                      fontSize: 12,
                      color: '#94a3b8',
                      marginTop: 4,
                      textAlign: 'center',
                    }}
                  >
                    클릭하여 이미지 선택
                    <br />
                    <span style={{ fontSize: 10 }}>(자동 1:1 크롭)</span>
                  </span>
                </div>
              )}
              {previewUrl && (
                <button
                  type="button"
                  className="img-clear-btn"
                  onClick={clearNewImage}
                >
                  ×
                </button>
              )}
            </div>
            <div className="form-fields">
              <div className="field-group">
                <label className="field-label" htmlFor="admin-item-name">
                  상품명
                </label>
                <input
                  id="admin-item-name"
                  type="text"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="ex) 초코우유"
                />
              </div>
              <div className="field-row">
                <div className="field-group">
                  <label className="field-label" htmlFor="admin-item-price">
                    가격 (시미)
                  </label>
                  <input
                    id="admin-item-price"
                    type="number"
                    value={itemPrice}
                    onChange={(e) => setItemPrice(e.target.value)}
                    placeholder="500"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="admin-item-qty">
                    수량
                  </label>
                  <input
                    id="admin-item-qty"
                    type="number"
                    value={itemQty}
                    onChange={(e) => setItemQty(e.target.value)}
                    placeholder="10"
                  />
                </div>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="admin-item-cat">
                  카테고리
                </label>
                <select
                  id="admin-item-cat"
                  className="field-select"
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value)}
                >
                  <option value="">카테고리 선택</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="add-btn full-btn"
                onClick={addItem}
              >
                + 상품 추가
              </button>
            </div>
          </div>
        </div>

        <div className="card item-list-card">
          <h2>📦 상품 목록</h2>
          <div className="list-wrap">
            {items.map((row) => (
              <div key={row.id} className="list-item">
                <ListItemThumb url={row.url} />
                <div className="item-info item-info--row">
                  <div className="item-name">{row.name}</div>
                  <div className="item-meta-row">
                    <span>
                      {(Number(row.price) || 0).toLocaleString()}시미
                    </span>
                    <span>재고 {row.qty ?? 0}개</span>
                    <span>{row.category || '미분류'}</span>
                  </div>
                </div>
                <div className="btn-group">
                  <button
                    type="button"
                    className="btn btn-blue"
                    onClick={() => openEdit(row)}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="btn btn-red"
                    onClick={() => deleteItem(row.id)}
                  >
                    삭제
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card student-card">
          <h2>🎓 학생 관리</h2>
          <p className="helper">
            학생 이름을 클릭하면 구매 내역을 볼 수 있습니다.
          </p>
          <div className="student-row">
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addStudent()
              }}
              placeholder="학생 이름 (엔터로 추가)"
            />
            <button type="button" className="add-btn" onClick={addStudent}>
              + 추가
            </button>
          </div>
          <div className="list-wrap">
            {students.map((s) => {
              const isOpen = selectedStudent === s.name
              return (
                <div key={s.id}>
                  <div
                    className={`list-item list-item--compact student-item${
                      isOpen ? ' student-item--open' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="student-name-btn"
                      onClick={() => toggleStudentDetail(s.name)}
                    >
                      <span className="student-arrow">
                        {isOpen ? '▾' : '▸'}
                      </span>
                      <span className="item-name">{s.name}</span>
                    </button>
                    <div className="btn-group">
                      <button
                        type="button"
                        className="btn btn-red"
                        onClick={() => deleteStudent(s.id, s.name)}
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                  {isOpen && studentDetail && (
                    <div className="student-detail">
                      <div className="student-summary">
                        <span>
                          총 주문 <strong>{studentDetail.orderCount}</strong>건
                        </span>
                        <span>
                          총액{' '}
                          <strong>
                            {studentDetail.grandTotal.toLocaleString()}시미
                          </strong>
                        </span>
                      </div>
                      {studentDetail.items.length === 0 ? (
                        <p className="helper" style={{ margin: 0 }}>
                          구매 내역이 없습니다.
                        </p>
                      ) : (
                        <div className="student-detail-list">
                          {studentDetail.items.map((it) => (
                            <div key={it.name} className="student-detail-row">
                              <span className="sd-name">{it.name}</span>
                              <span className="sd-qty">× {it.qty}</span>
                              <span className="sd-total">
                                {it.total.toLocaleString()}시미
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div className="card category-card">
          <h2>🏷 카테고리 관리</h2>
          <p className="helper">
            카테고리를 추가하거나 삭제하면 키오스크 탭에 바로 반영됩니다.
          </p>
          <div className="cat-input-row">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addCategory()
              }}
              placeholder="새 카테고리 이름 (엔터로 추가)"
            />
            <button type="button" className="add-btn" onClick={addCategory}>
              + 추가
            </button>
          </div>
          <div className="cat-tag-wrap">
            {categories.map((cat, i) => (
              <div key={cat} className="cat-tag">
                {cat}
                <button
                  type="button"
                  className="cat-del"
                  onClick={() => deleteCategory(i)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="card pw-setting-card">
          <h2>🔑 관리자 비밀번호</h2>
          <p className="helper">
            키오스크 관리자 버튼의 비밀번호를 변경합니다. 기본값: 1234
          </p>
          <div className="pw-row">
            <input
              type="password"
              value={newPwInput}
              onChange={(e) => setNewPwInput(e.target.value)}
              placeholder="새 비밀번호 입력"
            />
            <input
              type="password"
              value={newPwConfirm}
              onChange={(e) => setNewPwConfirm(e.target.value)}
              placeholder="비밀번호 확인"
            />
            <button
              type="button"
              className="add-btn pw-save-btn"
              onClick={savePassword}
            >
              변경 저장
            </button>
          </div>
          {pwMsg && (
            <p
              style={{
                fontSize: 12,
                marginTop: 8,
                color: pwMsg.includes('변경되었습니다')
                  ? '#10b981'
                  : '#ef4444',
              }}
            >
              {pwMsg}
            </p>
          )}
        </div>

        <div className="card history-card">
          <h2>💳 결제 내역</h2>
          {historyGroups.length === 0 ? (
            <p className="helper" style={{ margin: 0 }}>
              결제 내역이 없습니다.
            </p>
          ) : (
            <div className="list-wrap receipts">
              {historyGroups.map((g) => (
                <div key={g.key} className="receipt">
                  <div className="receipt-header">
                    <div className="receipt-buyer">주문자 {g.buyer}</div>
                    <div className="receipt-header-right">
                      <span className="receipt-time">{g.time}</span>
                      <button
                        type="button"
                        className="btn btn-red receipt-del-btn"
                        onClick={() => deleteHistoryGroup(g)}
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                  <div className="receipt-body">
                    {g.items.map((it, idx) => (
                      <div
                        key={`${it.name}-${idx}`}
                        className="receipt-row"
                      >
                        <div className="receipt-row-left">
                          <span className="item-name">{it.name}</span>
                          <span className="item-qty">× {it.qty}</span>
                        </div>
                        <div className="item-price">
                          {it.subtotal > 0
                            ? `${it.subtotal.toLocaleString()}시미`
                            : '-'}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="receipt-footer">
                    <div className="total-label">합계</div>
                    <div className="total-val">
                      {g.grandTotal > 0
                        ? `${g.grandTotal.toLocaleString()}시미`
                        : '금액 정보 없음'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card rank-card">
          <h2>📊 인기 상품 TOP 5</h2>
          <div className="rank-filter-row">
            <div className="rank-filter-group">
              <label className="field-label">기간</label>
              <div className="period-btns">
                {[
                  { v: 'all', t: '전체' },
                  { v: 'today', t: '오늘' },
                  { v: '7d', t: '7일' },
                  { v: '30d', t: '30일' },
                ].map((p) => (
                  <button
                    key={p.v}
                    type="button"
                    className={`period-btn${
                      rankPeriod === p.v ? ' active' : ''
                    }`}
                    onClick={() => setRankPeriod(p.v)}
                  >
                    {p.t}
                  </button>
                ))}
              </div>
            </div>
            <div className="rank-filter-group">
              <label className="field-label" htmlFor="rank-cat">
                카테고리
              </label>
              <select
                id="rank-cat"
                className="field-select"
                value={rankCategory}
                onChange={(e) => setRankCategory(e.target.value)}
              >
                <option value="">전체</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="미분류">미분류</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-gray rank-reset-btn"
              onClick={resetRankFilter}
            >
              초기화
            </button>
          </div>
          <div className="analysis-list">
            {rankList.length === 0 ? (
              <p className="helper" style={{ margin: 0 }}>
                조건에 맞는 내역이 없습니다.
              </p>
            ) : (
              rankList.map((r, i) => (
                <div key={r.name} className="rank-item">
                  <div className={`rank-num ${medals[i] || ''}`}>{i + 1}</div>
                  <div className="rank-bar-wrap">
                    <div className="rank-label">{r.name}</div>
                    <div className="rank-bar-bg">
                      <div
                        className="rank-bar"
                        style={{ width: `${r.pct}%` }}
                      />
                    </div>
                  </div>
                  <div className="rank-cnt">{r.cnt}개</div>
                </div>
              ))
            )}
          </div>
        </div>

      </div>

      {/* 상품 수정 모달 */}
      <div
        className={`modal ${modalOpen ? 'open' : ''}`}
        role="presentation"
      >
        <div
          className="modal-box"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <h3>상품 수정</h3>
          {editPreviewUrl ? (
            <img className="edit-preview" src={editPreviewUrl} alt="" />
          ) : (
            <div className="edit-preview" />
          )}
          <div className="modal-file-row">
            <input
              ref={editImageInputRef}
              type="file"
              accept="image/*"
              onChange={onPickEditImage}
            />
            <button
              type="button"
              className="btn btn-gray"
              onClick={removeEditImage}
            >
              이미지 삭제
            </button>
          </div>
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="상품명"
          />
          <input
            type="number"
            value={editPrice}
            onChange={(e) => setEditPrice(e.target.value)}
            placeholder="가격 (시미)"
          />
          <input
            type="number"
            value={editQty}
            onChange={(e) => setEditQty(e.target.value)}
            placeholder="수량"
          />
          <select
            className="field-select"
            value={editCategory}
            onChange={(e) => setEditCategory(e.target.value)}
            style={{ marginBottom: 8 }}
          >
            <option value="">카테고리 선택</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-blue"
              onClick={saveEdit}
            >
              저장
            </button>
            <button
              type="button"
              className="btn btn-gray"
              onClick={() => setModalOpen(false)}
            >
              닫기
            </button>
          </div>
        </div>
      </div>

      {/* 2차 비밀번호 모달 */}
      <div
        className={`modal ${verifyState ? 'open' : ''}`}
        role="presentation"
      >
        <div
          className="modal-box verify-modal-box"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          <h3>🔐 2차 비밀번호 확인</h3>
          <p className="helper">
            {verifyState?.label
              ? `'${verifyState.label}' 실행을 위해 교사 비밀번호를 입력하세요.`
              : '교사 비밀번호를 입력하세요.'}
          </p>
          <input
            type="password"
            value={verifyInput}
            onChange={(e) => {
              setVerifyInput(e.target.value)
              if (verifyError) setVerifyError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitVerify()
            }}
            placeholder="교사 비밀번호"
            autoFocus={!!verifyState}
          />
          {verifyError && (
            <p style={{ fontSize: 12, color: '#ef4444', marginTop: 4 }}>
              {verifyError}
            </p>
          )}
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-blue"
              onClick={submitVerify}
            >
              확인
            </button>
            <button
              type="button"
              className="btn btn-gray"
              onClick={cancelVerify}
            >
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
