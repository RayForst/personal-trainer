'use client'

import { useTerminalDataChanged } from '@/lib/terminal-events'

import React, { useEffect, useState, useCallback } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { LogOut, Menu, Settings, X } from 'lucide-react'
import UiSettingsPanel from './UiSettingsPanel'
import { syncThemeColorMeta } from '@/lib/ui-settings'

const MONTH_NAMES = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']

/* Разделы терминала персонажа: тело / цели / знания */
const NAV_ITEMS = [
  { path: '/state', label: 'Тело' },
  { path: '/goals', label: 'Цели' },
  { path: '/programs', label: 'Программы' },
  { path: '/knowledges', label: 'Знания' },
]

interface HeaderStats {
  workoutsCount: number
  daysSinceLastWorkout: number | null
  currentWeight: number | null
  currentBodyFat: number | null
}

export default function Header() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [stats, setStats] = useState<HeaderStats | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Инкремент = перезапросить сводку (после записей ассистента)
  const [statsVersion, setStatsVersion] = useState(0)

  const monthParam = searchParams.get('month')
  const yearParam = searchParams.get('year')
  const now = new Date()
  const currentMonth = monthParam != null ? parseInt(monthParam, 10) : now.getMonth() + 1
  const currentYear = yearParam != null ? parseInt(yearParam, 10) : now.getFullYear()

  const statsMonth = currentMonth
  const statsYear = currentYear

  useEffect(() => {
    let cancelled = false
    const url = `/api/stats?month=${statsMonth}&year=${statsYear}`
    fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setStats(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [statsMonth, statsYear, statsVersion])

  useTerminalDataChanged(() => setStatsVersion((v) => v + 1))

  // Цвет окна/статус-бара — под палитру, выбранную на этом устройстве
  useEffect(() => {
    syncThemeColorMeta()
  }, [])

  // Закрываем мобильное меню при переходе на другую страницу
  useEffect(() => {
    setMenuOpen(false)
  }, [pathname])

  const setMonthYear = useCallback(
    (month: number, year: number) => {
      const params = new URLSearchParams(searchParams.toString())
      params.set('month', String(month))
      params.set('year', String(year))
      router.push(`${pathname}?${params.toString()}`)
    },
    [pathname, router, searchParams],
  )

  const navWithMonth = (path: string) => {
    const params = new URLSearchParams()
    params.set('month', String(currentMonth))
    params.set('year', String(currentYear))
    router.push(`${path}?${params.toString()}`)
  }

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
      router.push('/login')
      router.refresh()
    } catch (error) {
      console.error('Logout error:', error)
      router.push('/login')
    }
  }

  // Шапки нет только на странице входа; на экране ассистента (/) она та же, что везде
  if (pathname === '/login') {
    return null
  }

  const navBtn =
    'px-3 xl:px-5 py-2 bg-transparent border border-gray-200 rounded-md text-sm font-medium uppercase tracking-wider text-gray-600 cursor-pointer transition-all duration-200 hover:bg-gray-50 hover:border-gray-300'
  const navBtnMobile =
    'w-full text-left px-4 py-3 bg-transparent border border-gray-200 rounded-md text-[15px] font-medium uppercase tracking-wider text-gray-700 cursor-pointer transition-all duration-200 hover:bg-gray-50 hover:border-gray-300'
  const navBtnActive =
    'border-green-600 text-green-600 bg-green-50 hover:bg-green-100 hover:border-green-600 hover:text-green-600'

  // Вложенные страницы (/programs/<id>) подсвечивают свой раздел
  const isActive = (path: string) =>
    pathname === path || (path !== '/' && pathname.startsWith(`${path}/`))
  const activeNav = NAV_ITEMS.find((item) => isActive(item.path))

  // Блоки статистики — переиспользуются в десктопной шапке и в мобильном меню.
  // inline: «подпись значение» в одну строку (десктопная шапка), иначе столбиком.
  const renderStatBlocks = (inline = false) => {
    if (!stats) return null
    const block = inline
      ? 'flex items-baseline gap-1.5 whitespace-nowrap'
      : 'flex flex-col items-center gap-0.5'
    return (
      <>
        <div className={block}>
          <span className="text-[11px] text-gray-500 font-medium">Тренировок:</span>
          <span className="text-[15px] font-bold text-gray-800">{stats.workoutsCount}</span>
        </div>
        {/* В строке шапки на узком десктопе не помещается — показываем с xl */}
        <div className={inline ? `hidden xl:flex ${block.replace('flex ', '')}` : block}>
          <span className="text-[11px] text-gray-500 font-medium">Последняя тренировка:</span>
          <span className="text-[15px] font-bold text-gray-800">
            {stats.daysSinceLastWorkout === null
              ? '—'
              : stats.daysSinceLastWorkout === 0
                ? 'сегодня'
                : stats.daysSinceLastWorkout === 1
                  ? 'вчера'
                  : `${stats.daysSinceLastWorkout} дн. назад`}
          </span>
        </div>
        <div className={block}>
          {/* На узком десктопе (lg) подпись короче — иначе значение не влезает рядом с кнопками */}
          <span className="text-[11px] text-gray-500 font-medium">
            {inline ? (
              <>
                <span className="xl:hidden">Вес:</span>
                <span className="hidden xl:inline">Текущий вес:</span>
              </>
            ) : (
              'Текущий вес:'
            )}
          </span>
          <span className="text-[15px] font-bold text-gray-800">
            {stats.currentWeight != null ? stats.currentWeight : '—'}
            {' кг'}
            {stats.currentBodyFat != null ? ` (${stats.currentBodyFat}%)` : ''}
          </span>
        </div>
      </>
    )
  }

  return (
    <header className="fixed top-0 left-0 right-0 h-[var(--header-height)] bg-white border-b border-gray-200 z-[1000] shadow-sm">
      <div className="max-w-full mx-auto h-full flex items-center justify-between gap-2 px-4 lg:px-6">
        {/* Левая часть: бургер (моб.) + десктопная навигация */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="lg:hidden p-2 rounded border border-gray-300 bg-transparent text-gray-600 cursor-pointer transition-all duration-200 hover:bg-gray-100 hover:border-gray-400"
            aria-label="Меню"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="w-5 h-5" strokeWidth={2} /> : <Menu className="w-5 h-5" strokeWidth={2} />}
          </button>
          {activeNav && (
            <span className="lg:hidden text-sm font-semibold text-gray-800 truncate max-w-[40vw]">
              {activeNav.label}
            </span>
          )}
          <nav className="hidden lg:flex gap-2">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.path}
                onClick={() => navWithMonth(item.path)}
                className={`${navBtn} ${isActive(item.path) ? navBtnActive : ''}`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Выбор месяца/года (всегда) + статистика (десктоп): на мобиле по центру,
            на десктопе прижато вправо, к кнопке выхода */}
        <div className="flex items-center gap-3 lg:gap-6 flex-1 justify-center lg:justify-end min-w-0">
          <div className="flex items-center shrink-0">
            {/* Один скромный селект «Июл 2026» вместо двух с рамками */}
            <select
              value={`${currentYear}-${currentMonth}`}
              onChange={(e) => {
                const [y, m] = e.target.value.split('-').map(Number)
                setMonthYear(m, y)
              }}
              className="select-ghost"
              aria-label="Месяц и год"
            >
              {(() => {
                const years = Array.from({ length: 4 }, (_, i) => now.getFullYear() - 2 + i)
                if (!years.includes(currentYear)) years.push(currentYear)
                years.sort((a, b) => a - b)
                return years.flatMap((y) =>
                  MONTH_NAMES.map((name, i) => (
                    <option key={`${y}-${i + 1}`} value={`${y}-${i + 1}`}>
                      {name} {y}
                    </option>
                  )),
                )
              })()}
            </select>
          </div>
          {stats && (
            <div className="hidden lg:flex items-center gap-5 min-w-0 overflow-hidden">
              {renderStatBlocks(true)}
            </div>
          )}
        </div>

        {/* Правая часть: настройки интерфейса (десктоп; на мобиле — в меню) + выход */}
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => setSettingsOpen(true)}
            className="hidden lg:block p-2 rounded border border-gray-300 bg-transparent text-gray-600 cursor-pointer transition-all duration-200 hover:bg-gray-100 hover:border-gray-400"
            title="Настройки интерфейса"
            aria-label="Настройки интерфейса"
          >
            <Settings className="w-5 h-5" strokeWidth={2} />
          </button>
          <button
            onClick={handleLogout}
            className="p-2 rounded border border-gray-300 bg-transparent text-gray-600 cursor-pointer transition-all duration-200 hover:bg-gray-100 hover:border-gray-400"
            title="Выйти"
          >
            <LogOut className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Мобильное выпадающее меню */}
      {menuOpen && (
        <>
          <div
            className="lg:hidden fixed left-0 right-0 bottom-0 top-[var(--header-height)] bg-black/20"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="lg:hidden absolute top-full left-0 right-0 bg-white border-b border-gray-200 shadow-md max-h-[calc(100vh-var(--header-height))] overflow-y-auto">
            <nav className="flex flex-col gap-2 p-4">
              <div className="px-1 pb-1 text-[11px] tracking-[0.25em] text-gray-500">
                {'// ТЕРМИНАЛ ОПЕРАТОРА'}
              </div>
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.path}
                  onClick={() => {
                    navWithMonth(item.path)
                    setMenuOpen(false)
                  }}
                  className={`${navBtnMobile} ${isActive(item.path) ? navBtnActive : ''}`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <div className="px-4 pb-4">
              <button
                onClick={() => {
                  setMenuOpen(false)
                  setSettingsOpen(true)
                }}
                className={`${navBtnMobile} flex items-center gap-3`}
              >
                <Settings className="w-5 h-5 shrink-0" strokeWidth={2} />
                Настройки интерфейса
              </button>
            </div>
            {stats && (
              <div className="p-4 border-t border-gray-100">
                <div className="mb-3 text-[11px] tracking-[0.25em] text-gray-500">
                  {'// СВОДКА ОПЕРАТОРА'}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4">{renderStatBlocks()}</div>
              </div>
            )}
          </div>
        </>
      )}
      {settingsOpen && <UiSettingsPanel onClose={() => setSettingsOpen(false)} />}
    </header>
  )
}
