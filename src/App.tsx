import { useState, useEffect } from 'react';
import { FeedTab } from './components/FeedTab';
import { MessengerTab } from './components/MessengerTab';
import { SettingsTab } from './components/SettingsTab';
import { startSyncEngine } from './db/syncEngine';
import {
  Rss,
  MessageSquare,
  MoreHorizontal,
  Sun,
  Moon,
  Wifi,
  WifiOff
} from 'lucide-react';

type Tab = 'feed' | 'messenger' | 'settings';

function App() {
  const [activeTab, setActiveTab] = useState<Tab>('feed');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isOnline, setIsOnline] = useState(navigator.onLine);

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

    // 3. Network status listeners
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

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'feed':
        return <FeedTab />;
      case 'messenger':
        return <MessengerTab />;
      case 'settings':
        return <SettingsTab />;
      default:
        return <FeedTab />;
    }
  };

  const getTabTitle = () => {
    switch (activeTab) {
      case 'feed':
        return 'Главная';
      case 'messenger':
        return 'Сообщения';
      case 'settings':
        return 'Другое';
      default:
        return 'Antigravity';
    }
  };

  return (
    <div className="app-container">
      {/* Tab Area */}
      <div className="tab-content">
        
        {/* Header */}
        <header className="app-header">
          <h1 className="app-title">
            <span>{getTabTitle()}</span>
          </h1>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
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

        {/* Navigation Bar (Mobile / Responsive Bottom Bar) */}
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

      </div>
    </div>
  );
}

export default App;
