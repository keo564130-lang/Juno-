import React, { useState, useEffect } from 'react';
import { db } from '../db/db';
import { getLocalSession, saveLocalSession, clearLocalSession, isMockMode } from '../db/supabaseClient';
import { runSync } from '../db/syncEngine';
import { P2PSyncSession } from '../db/webrtcSync';
import { QRCodeSVG } from 'qrcode.react';
import {
  User,
  Settings,
  Wifi,
  WifiOff,
  Database,
  QrCode,
  Smartphone,
  LogOut,
  CheckCircle,
  Copy
} from 'lucide-react';

export const SettingsTab: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<any>(null);
  
  // Auth Form State
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'guest'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  // App Network Simulation State
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);

  // WebRTC P2P Sync State
  const [p2pSession, setP2pSession] = useState<P2PSyncSession | null>(null);
  const [p2pState, setP2pState] = useState('Отключено');
  const [p2pLog, setP2pLog] = useState('');
  const [sdpOffer, setSdpOffer] = useState('');
  const [sdpAnswer, setSdpAnswer] = useState('');
  const [sdpToInput, setSdpToInput] = useState('');
  const [activeP2pMode, setActiveP2pMode] = useState<'none' | 'host' | 'client'>('none');

  // QR Auth Mode state
  const [showQrAuthCode, setShowQrAuthCode] = useState(false);
  const [qrAuthScannedText, setQrAuthScannedText] = useState('');

  useEffect(() => {
    setCurrentUser(getLocalSession());

    // Read offline simulation setting
    const sim = localStorage.getItem('simulated_offline') === 'true';
    setIsSimulatedOffline(sim);
  }, []);

  // Handle Simulation Offline Toggle
  const handleToggleOffline = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.checked;
    setIsSimulatedOffline(val);
    localStorage.setItem('simulated_offline', String(val));
    
    // Trigger offline/online events for SyncEngine
    if (val) {
      window.dispatchEvent(new Event('offline'));
    } else {
      window.dispatchEvent(new Event('online'));
      runSync();
    }
  };

  // Auth: Guest Login (Offline First)
  const handleGuestLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;

    const guestSession = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(),
      username: username.trim(),
      isOnline: false,
    };

    saveLocalSession(guestSession);
    setCurrentUser(guestSession);
    
    db.profiles.put({
      id: guestSession.id,
      username: guestSession.username,
      updated_at: Date.now(),
    });

    setAuthError('');
  };

  // Auth: Online Login / Register
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (authMode === 'register') {
      if (!username.trim() || !email.trim() || !password.trim()) {
        setAuthError('Заполните все поля');
        return;
      }

      const localId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString();
      const session = {
        id: localId,
        username: username.trim(),
        email: email.trim(),
        isOnline: !isSimulatedOffline && navigator.onLine,
      };

      saveLocalSession(session);
      setCurrentUser(session);
      
      await db.profiles.put({
        id: localId,
        username: username.trim(),
        updated_at: Date.now(),
      });

      await db.outbox.put({
        type: 'update_profile',
        payload: { id: localId, username: username.trim(), updated_at: Date.now() },
        created_at: Date.now(),
      });

      runSync();
    } else {
      // Login mode
      if (!email.trim() || !password.trim()) {
        setAuthError('Введите логин и пароль');
        return;
      }

      const localProfile = await db.profiles.filter(p => p.username.toLowerCase() === email.toLowerCase()).first();
      const session = {
        id: localProfile ? localProfile.id : (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString()),
        username: localProfile ? localProfile.username : email.split('@')[0],
        email: email.includes('@') ? email : undefined,
        isOnline: !isSimulatedOffline && navigator.onLine,
      };

      saveLocalSession(session);
      setCurrentUser(session);
      
      if (!localProfile) {
        await db.profiles.put({
          id: session.id,
          username: session.username,
          updated_at: Date.now(),
        });
      }
    }
  };

  const handleLogout = () => {
    clearLocalSession();
    setCurrentUser(null);
  };

  // QR Authentication Login
  const handleQrLogin = () => {
    if (!qrAuthScannedText.trim()) return;
    try {
      const parsed = JSON.parse(qrAuthScannedText);
      if (parsed.action === 'login' && parsed.id && parsed.username) {
        const session = {
          id: parsed.id,
          username: parsed.username,
          isOnline: navigator.onLine && !isSimulatedOffline,
        };
        saveLocalSession(session);
        setCurrentUser(session);
        
        db.profiles.put({
          id: parsed.id,
          username: parsed.username,
          updated_at: Date.now(),
        });

        setQrAuthScannedText('');
        setAuthError('');
      } else {
        setAuthError('Неверный формат кода');
      }
    } catch (e) {
      setAuthError('Неверный код авторизации');
    }
  };

  // WebRTC translation state mapper
  const translateP2pState = (state: string) => {
    if (state.includes('Gathering')) return 'Создание кода подключения...';
    if (state.includes('Scan this QR code')) return 'Код создан. Покажите его Устройству Б';
    if (state.includes('Processing')) return 'Обработка данных...';
    if (state.includes('Accepted')) return 'Код принят. Покажите ответный код Устройству А';
    if (state.includes('Connecting')) return 'Соединение...';
    if (state.includes('Connected')) return 'Подключено! Обмен данными...';
    if (state.includes('Disconnected')) return 'Отключено';
    return state;
  };

  const translateP2pLog = (log: string) => {
    if (log.includes('Synchronized')) {
      return log
        .replace('Synchronized:', 'Синхронизировано:')
        .replace('posts', 'новостей')
        .replace('messages', 'сообщений');
    }
    return log;
  };

  // WebRTC P2P Sync operations
  const startP2pHost = async () => {
    setActiveP2pMode('host');
    const session = new P2PSyncSession(
      (state) => setP2pState(state),
      (log) => setP2pLog(log)
    );
    setP2pSession(session);
    const offer = await session.initiateConnection();
    setSdpOffer(offer);
  };

  const startP2pClient = () => {
    setActiveP2pMode('client');
    setP2pState('Ожидание кода от Устройства А...');
    const session = new P2PSyncSession(
      (state) => setP2pState(state),
      (log) => setP2pLog(log)
    );
    setP2pSession(session);
  };

  const submitClientOffer = async () => {
    if (!sdpToInput || !p2pSession) return;
    try {
      const answer = await p2pSession.receiveOffer(sdpToInput);
      setSdpAnswer(answer);
      setSdpToInput('');
      setP2pState('Код принят. Сканируйте ответный код на Устройстве А.');
    } catch (e) {
      setP2pState('Ошибка чтения кода приглашения.');
    }
  };

  const submitHostAnswer = async () => {
    if (!sdpToInput || !p2pSession) return;
    try {
      await p2pSession.receiveAnswer(sdpToInput);
      setSdpToInput('');
      setP2pState('Соединение...');
    } catch (e) {
      setP2pState('Ошибка чтения ответного кода.');
    }
  };

  const cancelP2p = () => {
    p2pSession?.disconnect();
    setP2pSession(null);
    setSdpOffer('');
    setSdpAnswer('');
    setSdpToInput('');
    setActiveP2pMode('none');
    setP2pState('Отключено');
  };

  return (
    <div className="scrollable" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      
      {/* 1. Profile Status / Login Card */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              backgroundColor: 'var(--accent-light)',
              color: 'var(--accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <User size={24} />
          </div>
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: '800', margin: 0 }}>Мой профиль</h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              {currentUser ? `Вы вошли как: @${currentUser.username}` : 'Вход не выполнен'}
            </p>
          </div>
        </div>

        {currentUser ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ padding: '12px', backgroundColor: 'var(--bg-primary)', borderRadius: '12px', fontSize: '14px', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Имя в сети:</span>
                <span style={{ fontWeight: '700' }}>{currentUser.username}</span>
              </div>
              {currentUser.email && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Почта:</span>
                  <span>{currentUser.email}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>ID профиля:</span>
                <code style={{ fontSize: '11px' }}>{currentUser.id.slice(0, 8)}...</code>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                className="btn-secondary"
                onClick={() => setShowQrAuthCode(!showQrAuthCode)}
                style={{ flex: 1, padding: '8px 12px', fontSize: '13px', borderRadius: '10px' }}
              >
                <QrCode size={16} style={{ marginRight: '6px' }} />
                Код входа
              </button>
              <button
                className="btn-primary"
                onClick={handleLogout}
                style={{ backgroundColor: 'var(--danger)', flex: 1, padding: '8px 12px', fontSize: '13px', borderRadius: '10px', boxShadow: 'none' }}
              >
                <LogOut size={16} style={{ marginRight: '6px' }} />
                Выйти
              </button>
            </div>

            {showQrAuthCode && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', marginTop: '12px', padding: '16px', border: '1px dashed var(--border)', borderRadius: '12px' }}>
                <p style={{ fontSize: '12px', textAlign: 'center', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                  Отсканируйте код камерой телефона для мгновенного входа на другом устройстве, или скопируйте текстовый токен ниже:
                </p>
                <QRCodeSVG
                  value={`${window.location.origin}/?login_token=${btoa(JSON.stringify({ id: currentUser.id, username: currentUser.username }))}`}
                  size={160}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    const token = btoa(JSON.stringify({ action: 'login', id: currentUser.id, username: currentUser.username }));
                    navigator.clipboard.writeText(token);
                    alert('Токен авторизации скопирован!');
                  }}
                  style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Copy size={12} />
                  Копировать текстовый токен
                </button>
              </div>
            )}
          </div>
        ) : (
          <div>
            {/* Login tabs selector */}
            <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: '16px' }}>
              <button
                onClick={() => setAuthMode('login')}
                style={{
                  flex: 1, padding: '8px', background: 'none',
                  color: authMode === 'login' ? 'var(--accent)' : 'var(--text-secondary)',
                  borderBottom: authMode === 'login' ? '2px solid var(--accent)' : 'none',
                }}
              >
                Войти
              </button>
              <button
                onClick={() => setAuthMode('register')}
                style={{
                  flex: 1, padding: '8px', background: 'none',
                  color: authMode === 'register' ? 'var(--accent)' : 'var(--text-secondary)',
                  borderBottom: authMode === 'register' ? '2px solid var(--accent)' : 'none',
                }}
              >
                Регистрация
              </button>
              <button
                onClick={() => setAuthMode('guest')}
                style={{
                  flex: 1, padding: '8px', background: 'none',
                  color: authMode === 'guest' ? 'var(--accent)' : 'var(--text-secondary)',
                  borderBottom: authMode === 'guest' ? '2px solid var(--accent)' : 'none',
                }}
              >
                Гость (Офлайн)
              </button>
            </div>

            {authError && (
              <div style={{ color: 'var(--danger)', fontSize: '13px', padding: '8px 12px', backgroundColor: 'rgba(178, 59, 59, 0.1)', borderRadius: '8px', marginBottom: '12px' }}>
                {authError}
              </div>
            )}

            {authMode === 'guest' ? (
              <form onSubmit={handleGuestLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                  Создает локальный профиль без интернета. Вы сможете пользоваться всеми функциями локально.
                </p>
                <input
                  type="text"
                  placeholder="Ваше имя (например, Алексей)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
                <button type="submit" className="btn-primary">
                  Начать работу офлайн
                </button>
              </form>
            ) : (
              <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {authMode === 'register' && (
                  <input
                    type="text"
                    placeholder="Придумайте никнейм"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                )}
                <input
                  type="text"
                  placeholder={authMode === 'register' ? 'Почта (Email)' : 'Имя или Почта'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <input
                  type="password"
                  placeholder="Пароль"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button type="submit" className="btn-primary">
                  {authMode === 'register' ? 'Зарегистрироваться' : 'Войти'}
                </button>

                {authMode === 'login' && (
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px', marginTop: '4px' }}>
                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '8px', textAlign: 'center' }}>
                      Вставьте код авторизации с телефона:
                    </p>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="text"
                        placeholder="Код авторизации..."
                        value={qrAuthScannedText}
                        onChange={(e) => setQrAuthScannedText(e.target.value)}
                        style={{ padding: '8px 12px', fontSize: '12px' }}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleQrLogin}
                        style={{ padding: '8px 12px', fontSize: '12px' }}
                      >
                        Войти
                      </button>
                    </div>
                  </div>
                )}
              </form>
            )}
          </div>
        )}
      </div>

      {/* 2. Network Simulation Control */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <Settings size={20} style={{ color: 'var(--accent)' }} />
          <h2 style={{ fontSize: '17px', fontWeight: '800', margin: 0 }}>Режим интернета</h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Supabase status */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', fontSize: '13px', border: '1px solid var(--border)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)' }}>
              <Database size={16} />
              Соединение с сервером:
            </span>
            <span style={{ fontWeight: 'bold', color: isMockMode ? 'var(--warning)' : 'var(--success)' }}>
              {isMockMode ? 'Локальный демо-режим' : 'База данных подключена'}
            </span>
          </div>

          {/* Simulated Offline Toggle */}
          <label style={{ display: 'flex', alignItems: 'center', justifySelf: 'space-between', padding: '10px', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', cursor: 'pointer', border: '1px solid var(--border)' }}>
            <span style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
              {isSimulatedOffline ? <WifiOff size={16} style={{ color: 'var(--danger)' }} /> : <Wifi size={16} style={{ color: 'var(--success)' }} />}
              Имитировать отсутствие интернета:
            </span>
            <input
              type="checkbox"
              checked={isSimulatedOffline}
              onChange={handleToggleOffline}
              style={{ width: 'auto', cursor: 'pointer' }}
            />
          </label>
        </div>
      </div>

      {/* 3. P2P Mesh Synchronization Dashboard */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
          <Smartphone size={20} style={{ color: 'var(--accent)' }} />
          <h2 style={{ fontSize: '17px', fontWeight: '800', margin: 0 }}>Связь с соседом (Без интернета)</h2>
        </div>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: '1.4' }}>
          Передавайте посты и сообщения напрямую другому человеку рядом, если у вас обоих нет интернета.
        </p>

        {activeP2pMode === 'none' ? (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button className="btn-primary" onClick={startP2pHost} style={{ flex: 1, fontSize: '13px', padding: '10px', boxShadow: 'none' }}>
              Дать приглашение (Устройство А)
            </button>
            <button className="btn-secondary" onClick={startP2pClient} style={{ flex: 1, fontSize: '13px', padding: '10px' }}>
              Принять приглашение (Устройство Б)
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px', border: '1px dashed var(--border)', borderRadius: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', fontWeight: 'bold' }}>
                Роль: {activeP2pMode === 'host' ? 'Устройство А' : 'Устройство Б'}
              </span>
              <button onClick={cancelP2p} style={{ background: 'none', color: 'var(--danger)', fontSize: '13px' }}>
                Отмена
              </button>
            </div>

            <div style={{ fontSize: '12px', padding: '8px 12px', backgroundColor: 'var(--bg-primary)', borderRadius: '8px', color: 'var(--accent)', fontWeight: 'bold', border: '1px solid var(--border)' }}>
              Статус: {translateP2pState(p2pState)}
            </div>

            {p2pLog && (
              <div style={{ fontSize: '12px', padding: '8px 12px', backgroundColor: 'rgba(85,139,47,0.1)', color: 'var(--success)', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle size={14} />
                {translateP2pLog(p2pLog)}
              </div>
            )}

            {/* Host Section */}
            {activeP2pMode === 'host' && sdpOffer && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <p style={{ fontSize: '12px', textAlign: 'center', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                  Шаг 1: Пусть Устройство Б отсканирует этот код (или вставит скопированный токен).
                </p>
                <QRCodeSVG value={sdpOffer} size={180} />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(sdpOffer);
                    alert('Токен приглашения скопирован в буфер обмена!');
                  }}
                  style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Copy size={12} />
                  Копировать код приглашения
                </button>

                <div style={{ borderTop: '1px solid var(--border)', width: '100%', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Шаг 2: Вставьте ответный код с Устройства Б:
                  </p>
                  <textarea
                    placeholder="Вставьте ответный код сюда..."
                    rows={2}
                    value={sdpToInput}
                    onChange={(e) => setSdpToInput(e.target.value)}
                    style={{ fontSize: '12px' }}
                  />
                  <button type="button" className="btn-primary" onClick={submitHostAnswer} style={{ padding: '8px 12px', fontSize: '13px', boxShadow: 'none' }}>
                    Подтвердить и соединить
                  </button>
                </div>
              </div>
            )}

            {/* Client Section */}
            {activeP2pMode === 'client' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {!sdpAnswer ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      Шаг 1: Вставьте код приглашения с Устройства А:
                    </p>
                    <textarea
                      placeholder="Вставьте код приглашения..."
                      rows={2}
                      value={sdpToInput}
                      onChange={(e) => setSdpToInput(e.target.value)}
                      style={{ fontSize: '12px' }}
                    />
                    <button type="button" className="btn-primary" onClick={submitClientOffer} style={{ padding: '8px 12px', fontSize: '13px', boxShadow: 'none' }}>
                      Создать ответный код
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                    <p style={{ fontSize: '12px', textAlign: 'center', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      Шаг 2: Покажите этот ответный код Устройству А (или скопируйте его).
                    </p>
                    <QRCodeSVG value={sdpAnswer} size={180} />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        navigator.clipboard.writeText(sdpAnswer);
                        alert('Ответный токен скопирован!');
                      }}
                      style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Copy size={12} />
                      Копировать ответный код
                    </button>
                  </div>
                )}
              </div>
            )}

          </div>
        )}
      </div>

    </div>
  );
};
