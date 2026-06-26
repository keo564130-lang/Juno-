import { useState, useEffect } from 'react';
import { FeedTab } from './components/FeedTab';
import { MessengerTab } from './components/MessengerTab';
import { SettingsTab } from './components/SettingsTab';
import { db, generateUUID, type Post } from './db/db';
import { getLocalSession, saveLocalSession } from './db/supabaseClient';
import { startSyncEngine, runSync } from './db/syncEngine';
import {
  Rss,
  MessageSquare,
  MoreHorizontal,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  Plus,
  Send,
  Image,
  X,
  Shield,
  Smartphone,
  Info
} from 'lucide-react';

type Tab = 'feed' | 'messenger' | 'settings';

function App() {
  const [activeTab, setActiveTab] = useState<Tab>('feed');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  
  // Post Creator Modal state
  const [showPostModal, setShowPostModal] = useState(false);
  const [postContent, setPostContent] = useState('');
  const [postImageUrl, setPostImageUrl] = useState('');

  // Chat Creator Modal state
  const [showCreateChatModal, setShowCreateChatModal] = useState(false);

  // Welcome Screen Forms State
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'guest'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [qrAuthInput, setQrAuthInput] = useState('');
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    // 1. Sync Engine initialization
    const cleanupSync = startSyncEngine();

    // 2. Load theme
    const savedTheme = localStorage.getItem('antigravity_theme') as 'light' | 'dark';
    if (savedTheme) {
      setTheme(savedTheme);
      if (savedTheme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      setTheme('dark');
      document.documentElement.classList.add('dark');
    }

    // 3. Load active session
    const session = getLocalSession();
    setCurrentUser(session);

    // Detect login token in URL (e.g. from scanned QR code)
    const urlParams = new URLSearchParams(window.location.search);
    const loginToken = urlParams.get('login_token');
    if (loginToken) {
      try {
        const decoded = JSON.parse(atob(loginToken));
        if (decoded.id && decoded.username) {
          saveLocalSession(decoded);
          setCurrentUser(decoded);
          db.profiles.put({
            id: decoded.id,
            username: decoded.username,
            updated_at: Date.now()
          });
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (e) {
        console.error('Failed to parse auto-login token:', e);
      }
    }

    // 4. Network status listeners
    const checkNetwork = () => {
      const simOffline = localStorage.getItem('simulated_offline') === 'true';
      setIsOnline(navigator.onLine && !simOffline);
    };

    window.addEventListener('online', checkNetwork);
    window.addEventListener('offline', checkNetwork);
    
    // Interval check for simulated changes in SettingsTab
    const networkCheckInterval = setInterval(checkNetwork, 1000);

    return () => {
      cleanupSync();
      window.removeEventListener('online', checkNetwork);
      window.removeEventListener('offline', checkNetwork);
      clearInterval(networkCheckInterval);
    };
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    localStorage.setItem('antigravity_theme', nextTheme);
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  // Auth form submissions
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (authMode === 'guest') {
      if (!usernameInput.trim()) {
        setAuthError('Введите никнейм');
        return;
      }
      const session = {
        id: generateUUID(),
        username: usernameInput.trim(),
        isOnline: false,
      };
      saveLocalSession(session);
      setCurrentUser(session);
      await db.profiles.put({
        id: session.id,
        username: session.username,
        updated_at: Date.now()
      });
      return;
    }

    if (authMode === 'register') {
      if (!usernameInput.trim() || !emailInput.trim() || !passwordInput.trim()) {
        setAuthError('Заполните все поля');
        return;
      }
      const newId = generateUUID();
      const session = {
        id: newId,
        username: usernameInput.trim(),
        email: emailInput.trim(),
        isOnline: isOnline,
      };
      saveLocalSession(session);
      setCurrentUser(session);

      await db.profiles.put({
        id: newId,
        username: session.username,
        updated_at: Date.now()
      });

      await db.outbox.put({
        type: 'update_profile',
        payload: { id: newId, username: session.username, updated_at: Date.now() },
        created_at: Date.now(),
      });
      
      runSync();
    } else {
      // Login
      if (!emailInput.trim() || !passwordInput.trim()) {
        setAuthError('Заполните все поля');
        return;
      }
      // Check local profiles
      const profile = await db.profiles.filter(p => p.username.toLowerCase() === emailInput.toLowerCase()).first();
      const session = {
        id: profile ? profile.id : generateUUID(),
        username: profile ? profile.username : emailInput.split('@')[0],
        email: emailInput.includes('@') ? emailInput : undefined,
        isOnline: isOnline,
      };
      saveLocalSession(session);
      setCurrentUser(session);

      if (!profile) {
        await db.profiles.put({
          id: session.id,
          username: session.username,
          updated_at: Date.now()
        });
      }
    }
  };

  // QR login
  const handleQrLogin = () => {
    if (!qrAuthInput.trim()) return;
    try {
      const parsed = JSON.parse(qrAuthInput);
      if (parsed.action === 'login' && parsed.id && parsed.username) {
        const session = {
          id: parsed.id,
          username: parsed.username,
          isOnline: isOnline,
        };
        saveLocalSession(session);
        setCurrentUser(session);
        db.profiles.put({
          id: parsed.id,
          username: parsed.username,
          updated_at: Date.now()
        });
        setQrAuthInput('');
      } else {
        setAuthError('Неверный формат кода');
      }
    } catch (e) {
      setAuthError('Неверный код авторизации');
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postContent.trim() || !currentUser) return;

    const newPost: Post = {
      id: generateUUID(),
      author_id: currentUser.id,
      author_name: currentUser.username,
      content: postContent.trim(),
      image_url: postImageUrl.trim() || undefined,
      created_at: new Date().toISOString(),
      sync_status: 'pending',
    };

    // Save locally
    await db.posts.put(newPost);

    // Save to sync queue
    await db.outbox.put({
      type: 'create_post',
      payload: newPost,
      created_at: Date.now(),
    });

    // Reset
    setPostContent('');
    setPostImageUrl('');
    setShowPostModal(false);

    // Sync
    runSync();
  };

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'feed':
        return <FeedTab />;
      case 'messenger':
        return (
          <MessengerTab 
            activeChatId={activeChatId} 
            setActiveChatId={setActiveChatId} 
            showCreateModal={showCreateChatModal}
            setShowCreateModal={setShowCreateChatModal}
          />
        );
      case 'settings':
        return <SettingsTab />;
      default:
        return <FeedTab />;
    }
  };

  const getTabTitle = () => {
    switch (activeTab) {
      case 'feed':
        return 'Лента';
      case 'messenger':
        return 'Чаты';
      case 'settings':
        return 'Другое';
      default:
        return 'Juno!';
    }
  };

  // Welcome screen if not authenticated
  if (!currentUser) {
    return (
      <div className="modal-overlay" style={{ backgroundColor: 'var(--bg-primary)', padding: '16px' }}>
        <div className="modal-content" style={{ maxWidth: '420px', boxShadow: 'var(--card-shadow)' }}>
          
          <div style={{ textAlign: 'center', marginBottom: '24px' }}>
            <h1 style={{
              fontSize: '28px',
              fontWeight: '900',
              letterSpacing: '-0.8px',
              background: 'linear-gradient(135deg, var(--accent), #8a9a62)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              marginBottom: '6px'
            }}>
              Juno!
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
              Офлайн-первая социальная сеть с поддержкой Mesh-синхронизации
            </p>
          </div>

          {/* Form Tabs Selector */}
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: '20px' }}>
            <button
              onClick={() => { setAuthMode('login'); setAuthError(''); }}
              style={{
                flex: 1, padding: '10px', background: 'none',
                color: authMode === 'login' ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: authMode === 'login' ? '2px solid var(--accent)' : 'none',
              }}
            >
              Вход
            </button>
            <button
              onClick={() => { setAuthMode('register'); setAuthError(''); }}
              style={{
                flex: 1, padding: '10px', background: 'none',
                color: authMode === 'register' ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: authMode === 'register' ? '2px solid var(--accent)' : 'none',
              }}
            >
              Регистрация
            </button>
            <button
              onClick={() => { setAuthMode('guest'); setAuthError(''); }}
              style={{
                flex: 1, padding: '10px', background: 'none',
                color: authMode === 'guest' ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: authMode === 'guest' ? '2px solid var(--accent)' : 'none',
              }}
            >
              Офлайн Гость
            </button>
          </div>

          {authError && (
            <div style={{ color: 'var(--danger)', fontSize: '13px', padding: '10px 14px', backgroundColor: 'rgba(178, 59, 59, 0.1)', borderRadius: '10px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Info size={16} />
              <span>{authError}</span>
            </div>
          )}

          {authMode === 'guest' ? (
            <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                Вход без интернета. Будет создан локальный профиль. Вы сможете создавать посты и писать сообщения офлайн, а при подключении — синхронизировать их.
              </p>
              <input
                type="text"
                placeholder="Имя / Никнейм"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                required
              />
              <button type="submit" className="btn-primary" style={{ padding: '12px' }}>
                Войти офлайн
              </button>
            </form>
          ) : (
            <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {authMode === 'register' && (
                <input
                  type="text"
                  placeholder="Имя пользователя (Никнейм)"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  required
                />
              )}
              <input
                type="text"
                placeholder={authMode === 'register' ? 'Электронная почта (Email)' : 'Имя или Email'}
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                required
              />
              <input
                type="password"
                placeholder="Пароль"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required
              />
              <button type="submit" className="btn-primary" style={{ padding: '12px' }}>
                {authMode === 'register' ? 'Создать аккаунт' : 'Войти'}
              </button>

              {authMode === 'login' && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '16px', marginTop: '4px' }}>
                  <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '8px', textAlign: 'center' }}>
                    Быстрый вход по ссылке/коду с другого устройства:
                  </p>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      placeholder="Вставьте токен кода авторизации..."
                      value={qrAuthInput}
                      onChange={(e) => setQrAuthInput(e.target.value)}
                      style={{ fontSize: '12px', padding: '10px 14px' }}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleQrLogin}
                      style={{ padding: '10px 14px', fontSize: '13px' }}
                    >
                      Вход
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}

          {/* Footnotes */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'center', marginTop: '24px', color: 'var(--text-tertiary)', fontSize: '11px' }}>
            <Shield size={12} />
            <span>Шифрование данных локально</span>
            <span>•</span>
            <Smartphone size={12} />
            <span>P2P Mesh Sync</span>
          </div>

        </div>
      </div>
    );
  }

  const showBottomNav = activeTab !== 'messenger' || !activeChatId;

  // Active Authenticated App View
  return (
    <div className="app-container">
      <div className="tab-content">
        
        {/* Header */}
        <header className="app-header">
          <h1 className="app-title">
            <span>{getTabTitle()}</span>
          </h1>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {/* Action button inside header */}
            {activeTab === 'feed' && (
              <button
                onClick={() => setShowPostModal(true)}
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--accent-light)',
                  color: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Написать пост"
              >
                <Plus size={18} />
              </button>
            )}

            {activeTab === 'messenger' && !activeChatId && (
              <button
                onClick={() => setShowCreateChatModal(true)}
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--accent-light)',
                  color: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Создать группу/канал"
              >
                <Plus size={18} />
              </button>
            )}

            {/* Online Indicator */}
            {isOnline ? (
              <span className="status-badge online">
                <Wifi size={12} />
                В сети
              </span>
            ) : (
              <span className="status-badge offline">
                <WifiOff size={12} />
                Офлайн
              </span>
            )}

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              style={{
                background: 'none',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '6px',
                borderRadius: '50%',
                backgroundColor: 'var(--bg-tertiary)',
                border: '1px solid var(--border)'
              }}
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>
        </header>

        {/* Content Container */}
        {renderActiveTab()}

        {/* Floating Action Button (FAB) for Feed */}
        {activeTab === 'feed' && (
          <button className="fab-btn" onClick={() => setShowPostModal(true)}>
            <Plus size={26} />
          </button>
        )}

        {/* Navigation Bar (Mobile / Responsive Bottom Bar) */}
        {showBottomNav && (
          <nav className="nav-container">
            <button
              className={`nav-item ${activeTab === 'feed' ? 'active' : ''}`}
              onClick={() => setActiveTab('feed')}
            >
              <Rss size={20} />
              <span>Главная</span>
            </button>
            
            <button
              className={`nav-item ${activeTab === 'messenger' ? 'active' : ''}`}
              onClick={() => setActiveTab('messenger')}
            >
              <MessageSquare size={20} />
              <span>Чаты</span>
            </button>
            
            <button
              className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <MoreHorizontal size={20} />
              <span>Другое</span>
            </button>
          </nav>
        )}

        {/* Create Post Modal */}
        {showPostModal && (
          <div className="modal-overlay">
            <div className="modal-content">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ fontSize: '18px', fontWeight: '800' }}>Новая публикация</h3>
                <button onClick={() => setShowPostModal(false)} style={{ background: 'none', color: 'var(--text-secondary)' }}>
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleCreatePost} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--accent-light)',
                      color: 'var(--accent)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                      fontSize: '14px',
                    }}
                  >
                    {currentUser.username[0].toUpperCase()}
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '15px' }}>{currentUser.username}</span>
                </div>

                <textarea
                  placeholder="Расскажите что-нибудь интересное..."
                  value={postContent}
                  onChange={(e) => setPostContent(e.target.value)}
                  rows={4}
                  required
                  style={{ fontSize: '15px' }}
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Image size={14} />
                    Ссылка на изображение
                  </label>
                  <input
                    type="text"
                    placeholder="Вставьте ссылку на картинку (URL)..."
                    value={postImageUrl}
                    onChange={(e) => setPostImageUrl(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
                  <button type="button" className="btn-secondary" onClick={() => setShowPostModal(false)}>
                    Отмена
                  </button>
                  <button type="submit" className="btn-primary" disabled={!postContent.trim()}>
                    <Send size={16} />
                    Опубликовать
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default App;
