import React, { useState, useEffect } from 'react';
import { db, generateUUID } from '../db/db';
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
  const [p2pState, setP2pState] = useState('Disconnected');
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
    
    // Override navigator.onLine behavior programmatically for our app
    if (val) {
      // Simulate going offline by triggering offline event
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
      id: generateUUID(),
      username: username.trim(),
      isOnline: false,
    };

    saveLocalSession(guestSession);
    setCurrentUser(guestSession);
    
    // Write profile to Dexie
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

      // Offline fallback register if offline or mock mode
      if (isMockMode || !navigator.onLine || isSimulatedOffline) {
        const localSession = {
          id: generateUUID(),
          username: username.trim(),
          email: email.trim(),
          isOnline: false,
        };

        saveLocalSession(localSession);
        setCurrentUser(localSession);
        
        await db.profiles.put({
          id: localSession.id,
          username: localSession.username,
          updated_at: Date.now(),
        });

        // Enqueue profile update in outbox
        await db.outbox.put({
          type: 'update_profile',
          payload: { id: localSession.id, username: localSession.username, updated_at: Date.now() },
          created_at: Date.now(),
        });

        return;
      }

      // Online logic (simulated for clean UX or if using Supabase client)
      // Supabase email signup would go here, we make a local account and register sync
      const remoteId = generateUUID();
      const onlineSession = {
        id: remoteId,
        username: username.trim(),
        email: email.trim(),
        isOnline: true,
      };

      saveLocalSession(onlineSession);
      setCurrentUser(onlineSession);

      await db.profiles.put({
        id: remoteId,
        username: username.trim(),
        updated_at: Date.now(),
      });

      await db.outbox.put({
        type: 'update_profile',
        payload: { id: remoteId, username: username.trim(), updated_at: Date.now() },
        created_at: Date.now(),
      });

      runSync();
    } else {
      // Login mode
      if (!email.trim() || !password.trim()) {
        setAuthError('Введите логин и пароль');
        return;
      }

      // Find user locally first (to support login offline)
      const localProfile = await db.profiles.filter(p => p.username.toLowerCase() === email.toLowerCase()).first();
      
      const loggedId = localProfile ? localProfile.id : generateUUID();
      const loginSession = {
        id: loggedId,
        username: localProfile ? localProfile.username : email.split('@')[0],
        email: email.includes('@') ? email : undefined,
        isOnline: !isSimulatedOffline && navigator.onLine,
      };

      saveLocalSession(loginSession);
      setCurrentUser(loginSession);
      
      if (!localProfile) {
        await db.profiles.put({
          id: loggedId,
          username: loginSession.username,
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
        setAuthError('Неверный формат QR-кода авторизации');
      }
    } catch (e) {
      setAuthError('Ошибка парсинга QR-кода');
    }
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
    setP2pState('Waiting for SDP Offer...');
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
      setP2pState('Offer applied. Scan Answer QR code on Host device.');
    } catch (e) {
      setP2pState('Error reading SDP offer.');
    }
  };

  const submitHostAnswer = async () => {
    if (!sdpToInput || !p2pSession) return;
    try {
      await p2pSession.receiveAnswer(sdpToInput);
      setSdpToInput('');
      setP2pState('Answer applied. Connecting...');
    } catch (e) {
      setP2pState('Error reading SDP answer.');
    }
  };

  const cancelP2p = () => {
    p2pSession?.disconnect();
    setP2pSession(null);
    setSdpOffer('');
    setSdpAnswer('');
    setSdpToInput('');
    setActiveP2pMode('none');
    setP2pState('Disconnected');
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
            <h2 style={{ fontSize: '18px', fontWeight: '700', margin: 0 }}>Мой профиль</h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              {currentUser ? `Вход выполнен как: @${currentUser.username}` : 'Требуется авторизация'}
            </p>
          </div>
        </div>

        {currentUser ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ padding: '12px', backgroundColor: 'var(--bg-primary)', borderRadius: '12px', fontSize: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Имя:</span>
                <span style={{ fontWeight: '600' }}>{currentUser.username}</span>
              </div>
              {currentUser.email && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Email:</span>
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
                QR-Авторизация
              </button>
              <button
                className="btn-primary"
                onClick={handleLogout}
                style={{ backgroundColor: 'var(--danger)', flex: 1, padding: '8px 12px', fontSize: '13px', borderRadius: '10px' }}
              >
                <LogOut size={16} style={{ marginRight: '6px' }} />
                Выйти
              </button>
            </div>

            {showQrAuthCode && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', marginTop: '12px', padding: '16px', border: '1px dashed var(--border)', borderRadius: '12px' }}>
                <p style={{ fontSize: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Отсканируйте этот код с другого устройства, чтобы войти в этот аккаунт.
                </p>
                <QRCodeSVG
                  value={JSON.stringify({ action: 'login', id: currentUser.id, username: currentUser.username })}
                  size={160}
                />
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
                  flex: 1,
                  padding: '8px',
                  background: 'none',
                  color: authMode === 'login' ? 'var(--accent)' : 'var(--text-secondary)',
                  borderBottom: authMode === 'login' ? '2px solid var(--accent)' : 'none',
                  fontWeight: authMode === 'login' ? 'bold' : 'normal',
                }}
              >
                Вход
              </button>
              <button
                onClick={() => setAuthMode('register')}
                style={{
                  flex: 1,
                  padding: '8px',
                  background: 'none',
                  color: authMode === 'register' ? 'var(--accent)' : 'var(--text-secondary)',
                  borderBottom: authMode === 'register' ? '2px solid var(--accent)' : 'none',
                  fontWeight: authMode === 'register' ? 'bold' : 'normal',
                }}
              >
                Регистрация
              </button>
              <button
                onClick={() => setAuthMode('guest')}
                style={{
                  flex: 1,
                  padding: '8px',
                  background: 'none',
                  color: authMode === 'guest' ? 'var(--accent)' : 'var(--text-secondary)',
                  borderBottom: authMode === 'guest' ? '2px solid var(--accent)' : 'none',
                  fontWeight: authMode === 'guest' ? 'bold' : 'normal',
                }}
              >
                Офлайн Гость
              </button>
            </div>

            {authError && (
              <div style={{ color: 'var(--danger)', fontSize: '13px', padding: '8px 12px', backgroundColor: 'rgba(255, 59, 48, 0.1)', borderRadius: '8px', marginBottom: '12px' }}>
                {authError}
              </div>
            )}

            {authMode === 'guest' ? (
              <form onSubmit={handleGuestLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Вход без интернета. Создается локальный профиль. Вы сможете создавать посты и писать сообщения локально, а затем синхронизировать их.
                </p>
                <input
                  type="text"
                  placeholder="Ваш никнейм (например, Ivan)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
                <button type="submit" className="btn-primary">
                  Начать пользоваться офлайн
                </button>
              </form>
            ) : (
              <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {authMode === 'register' && (
                  <input
                    type="text"
                    placeholder="Имя пользователя (Никнейм)"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                )}
                <input
                  type="text"
                  placeholder={authMode === 'register' ? 'Электронная почта' : 'Email или Никнейм'}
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

                {/* QR Scan Login helper */}
                {authMode === 'login' && (
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px', marginTop: '4px' }}>
                    <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '8px', textAlign: 'center' }}>
                      Или вставьте код QR-авторизации с другого устройства:
                    </p>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="text"
                        placeholder="Вставьте JSON-код QR-авторизации..."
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
          <h2 style={{ fontSize: '17px', fontWeight: '700', margin: 0 }}>Настройки сети</h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Supabase status */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', fontSize: '13px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Database size={16} />
              База Supabase:
            </span>
            <span style={{ fontWeight: 'bold', color: isMockMode ? 'var(--warning)' : 'var(--success)' }}>
              {isMockMode ? 'Локальный режим (Mock)' : 'Подключено к серверу'}
            </span>
          </div>

          {/* Simulated Offline Toggle */}
          <label style={{ display: 'flex', alignItems: 'center', justifySelf: 'space-between', padding: '10px', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', cursor: 'pointer' }}>
            <span style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
              {isSimulatedOffline ? <WifiOff size={16} style={{ color: 'var(--danger)' }} /> : <Wifi size={16} style={{ color: 'var(--success)' }} />}
              Имитировать офлайн (Выключить интернет):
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
          <h2 style={{ fontSize: '17px', fontWeight: '700', margin: 0 }}>Mesh-сети (Локальный P2P Синг)</h2>
        </div>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
          Синхронизируйте посты и сообщения напрямую с устройством соседа без подключения к интернету через WebRTC.
        </p>

        {activeP2pMode === 'none' ? (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button className="btn-primary" onClick={startP2pHost} style={{ flex: 1, fontSize: '13px', padding: '10px' }}>
              Быть Хостом
            </button>
            <button className="btn-secondary" onClick={startP2pClient} style={{ flex: 1, fontSize: '13px', padding: '10px' }}>
              Быть Клиентом
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px', border: '1px dashed var(--border)', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', fontWeight: 'bold' }}>
                Роль: {activeP2pMode === 'host' ? 'Хост (Устройство А)' : 'Клиент (Устройство Б)'}
              </span>
              <button onClick={cancelP2p} style={{ background: 'none', color: 'var(--danger)', fontSize: '13px' }}>
                Отмена
              </button>
            </div>

            <div style={{ fontSize: '12px', padding: '6px 10px', backgroundColor: 'var(--bg-primary)', borderRadius: '8px', color: 'var(--accent)', fontWeight: 'bold' }}>
              Статус: {p2pState}
            </div>

            {p2pLog && (
              <div style={{ fontSize: '12px', padding: '6px 10px', backgroundColor: 'rgba(52,199,89,0.1)', color: 'var(--success)', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle size={14} />
                {p2pLog}
              </div>
            )}

            {/* Host Section */}
            {activeP2pMode === 'host' && sdpOffer && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <p style={{ fontSize: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Шаг 1: Пусть другое устройство отсканирует этот QR-код (или вставит скопированный токен).
                </p>
                <QRCodeSVG value={sdpOffer} size={200} />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(sdpOffer);
                    alert('Токен скопирован в буфер обмена!');
                  }}
                  style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Copy size={12} />
                  Копировать Offer токен
                </button>

                <div style={{ borderTop: '1px solid var(--border)', width: '100%', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Шаг 2: Вставьте Answer токен со второго устройства:
                  </p>
                  <textarea
                    placeholder="Вставьте Answer токен здесь..."
                    rows={2}
                    value={sdpToInput}
                    onChange={(e) => setSdpToInput(e.target.value)}
                    style={{ fontSize: '12px' }}
                  />
                  <button type="button" className="btn-primary" onClick={submitHostAnswer} style={{ padding: '8px 12px', fontSize: '13px' }}>
                    Применить и Соединить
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
                      Шаг 1: Вставьте Offer токен с Хост-устройства (отсканированный или скопированный):
                    </p>
                    <textarea
                      placeholder="Вставьте Offer токен сюда..."
                      rows={2}
                      value={sdpToInput}
                      onChange={(e) => setSdpToInput(e.target.value)}
                      style={{ fontSize: '12px' }}
                    />
                    <button type="button" className="btn-primary" onClick={submitClientOffer} style={{ padding: '8px 12px', fontSize: '13px' }}>
                      Создать ответный Answer токен
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                    <p style={{ fontSize: '12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      Шаг 2: Покажите этот Answer QR-код хосту (или скопируйте его токен).
                    </p>
                    <QRCodeSVG value={sdpAnswer} size={200} />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        navigator.clipboard.writeText(sdpAnswer);
                        alert('Токен скопирован в буфер обмена!');
                      }}
                      style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Copy size={12} />
                      Копировать Answer токен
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
