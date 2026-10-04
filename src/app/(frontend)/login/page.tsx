'use client'

import React, { useCallback, useEffect, useState } from 'react'
import VaultDoor, { VaultDoorArt } from './VaultDoor'
import './login.css'

/** Boot-последовательность показываем раз за сессию вкладки — не бесить при повторах */
const BOOT_SEEN_KEY = 'terminal-boot-seen'

export default function LoginPage() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  // 'pending' → ещё не знаем, показывать ли boot (до гидратации форма СКРЫТА,
  //             иначе она мелькает на первой секунде под прозрачным оверлеем);
  // 'boot' → печатается загрузка; 'ready' → форма; 'open' → дверь открывается
  const [phase, setPhase] = useState<'pending' | 'boot' | 'ready' | 'open'>('pending')

  useEffect(() => {
    let seen = false
    try {
      seen = !!sessionStorage.getItem(BOOT_SEEN_KEY)
    } catch {
      /* приватный режим и т.п. — просто покажем boot */
    }
    setPhase(seen ? 'ready' : 'boot')
  }, [])

  const finishBoot = useCallback(() => {
    try {
      sessionStorage.setItem(BOOT_SEEN_KEY, '1')
    } catch {}
    setPhase('ready')
  }, [])

  const enterTerminal = useCallback(() => {
    // Жёсткий переход: кука уже стоит, полная перезагрузка гарантированно
    // прогонит серверный редирект / → /state и снимет оверлей двери
    window.location.assign('/')
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsLoading(true)

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, password }),
      })

      const data = await response.json()

      if (response.ok) {
        // Доступ разрешён — открываем гермодверь, редирект по окончании анимации
        setPhase('open')
      } else {
        setError(data.error || 'Ошибка при авторизации')
        setIsLoading(false)
      }
    } catch (error) {
      console.error('Login error:', error)
      setError('Ошибка при подключении к серверу')
      setIsLoading(false)
    }
  }

  return (
    <div
      className={`login-container is-${phase}`}
    >
      {phase === 'boot' && <VaultDoor phase="boot" onDone={finishBoot} onSkip={finishBoot} />}
      {phase === 'open' && <VaultDoor phase="open" onDone={enterTerminal} />}

      {/* Гермодверь как фон формы — тихо дышит, пока оператор логинится */}
      {(phase === 'ready' || phase === 'open') && (
        <div className="login-backdrop" aria-hidden="true">
          <VaultDoorArt />
        </div>
      )}

      <div className="login-box">
        <p className="login-banner">RobCo Industries (TM) Termlink Protocol</p>
        <h1>Личный терминал</h1>
        <p className="login-subtitle">
          Идентификация оператора<span className="login-cursor">█</span>
        </p>
        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group flex flex-col gap-2">
            <label htmlFor="username">Имя пользователя</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
              disabled={isLoading}
            />
          </div>
          <div className="form-group flex flex-col gap-2">
            <label htmlFor="password">Пароль</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              disabled={isLoading}
            />
          </div>
          {error && <div className="error-message">{error}</div>}
          <button type="submit" className="login-button" disabled={isLoading}>
            {isLoading ? 'Проверка допуска…' : 'Войти'}
          </button>
        </form>
      </div>
    </div>
  )
}
