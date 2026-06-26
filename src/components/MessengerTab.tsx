import React, { useState, useEffect, useRef } from 'react';
import { db, type Chat, type Message, type Profile, generateUUID } from '../db/db';
import { getLocalSession } from '../db/supabaseClient';
import { runSync } from '../db/syncEngine';
import {
  MessageSquare,
  Send,
  Clock,
  Check,
  Plus,
  ArrowLeft,
  Users,
  Radio,
  Search,
  UserPlus
} from 'lucide-react';

interface MessengerTabProps {
  activeChatId: string | null;
  setActiveChatId: (id: string | null) => void;
}

export const MessengerTab: React.FC<MessengerTabProps> = ({ activeChatId, setActiveChatId }) => {
  const [chats, setChats] = useState<Chat[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessageText, setNewMessageText] = useState('');
  
  // Navigation mode: 'chats' or 'contacts'
  const [sidebarMode, setSidebarMode] = useState<'chats' | 'contacts'>('chats');
  const [searchQuery, setSearchQuery] = useState('');

  // Chat creation state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newChatName, setNewChatName] = useState('');
  const [newChatType, setNewChatType] = useState<'direct' | 'group' | 'channel'>('direct');
  
  const [currentUser, setCurrentUser] = useState<any>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Load session
    const session = getLocalSession();
    setCurrentUser(session);

    // Live query chats
    const loadChats = async () => {
      const allChats = await db.chats.orderBy('created_at').reverse().toArray();
      setChats(allChats);
    };

    // Live query contacts (profiles) excluding current user
    const loadProfiles = async () => {
      const allProfiles = await db.profiles.toArray();
      setProfiles(allProfiles.filter(p => p.id !== session?.id));
    };

    loadChats();
    loadProfiles();

    const interval = setInterval(() => {
      loadChats();
      loadProfiles();
    }, 1500);

    return () => clearInterval(interval);
  }, []);

  // Query messages when activeChatId changes
  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }

    const loadMessages = async () => {
      const chatMessages = await db.messages
        .where('chat_id')
        .equals(activeChatId)
        .sortBy('created_at');
      setMessages(chatMessages);
    };

    loadMessages();
    const msgInterval = setInterval(loadMessages, 1000);
    return () => clearInterval(msgInterval);
  }, [activeChatId]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleCreateChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatName.trim()) return;

    const newChat: Chat = {
      id: generateUUID(),
      name: newChatName.trim(),
      type: newChatType,
      created_at: new Date().toISOString(),
    };

    // 1. Save locally
    await db.chats.put(newChat);

    // 2. Add to outbox queue
    await db.outbox.put({
      type: 'create_chat',
      payload: newChat,
      created_at: Date.now(),
    });

    // 3. Create a welcoming system message locally
    const systemMsg: Message = {
      id: generateUUID(),
      chat_id: newChat.id,
      sender_id: 'system',
      sender_name: 'Система',
      content: `Чат создан. Тип: ${newChatType === 'direct' ? 'Личный диалог' : newChatType === 'group' ? 'Групповой чат' : 'Канал'}`,
      created_at: new Date().toISOString(),
      sync_status: 'synced',
    };
    await db.messages.put(systemMsg);

    setNewChatName('');
    setShowCreateModal(false);
    setActiveChatId(newChat.id);

    // Trigger sync
    runSync();
  };

  // Start chat with a contact from list
  const handleStartContactChat = async (contact: Profile) => {
    // Check if direct chat already exists with this name (simplification)
    const existing = chats.find(c => c.name === contact.username && c.type === 'direct');
    
    if (existing) {
      setActiveChatId(existing.id);
      setSidebarMode('chats');
      setSearchQuery('');
      return;
    }

    // Otherwise create a new direct chat
    const newChatId = generateUUID();
    const newChat: Chat = {
      id: newChatId,
      name: contact.username,
      type: 'direct',
      created_at: new Date().toISOString(),
    };

    await db.chats.put(newChat);
    await db.outbox.put({
      type: 'create_chat',
      payload: newChat,
      created_at: Date.now(),
    });

    const startMsg: Message = {
      id: generateUUID(),
      chat_id: newChatId,
      sender_id: 'system',
      sender_name: 'Система',
      content: `Начат диалог с пользователем ${contact.username}`,
      created_at: new Date().toISOString(),
      sync_status: 'synced',
    };
    await db.messages.put(startMsg);

    setActiveChatId(newChatId);
    setSidebarMode('chats');
    setSearchQuery('');
    
    runSync();
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessageText.trim() || !activeChatId || !currentUser) return;

    const newMsg: Message = {
      id: generateUUID(),
      chat_id: activeChatId,
      sender_id: currentUser.id,
      sender_name: currentUser.username,
      content: newMessageText.trim(),
      created_at: new Date().toISOString(),
      sync_status: 'pending',
    };

    // 1. Save message locally
    await db.messages.put(newMsg);

    // 2. Add message to sync outbox queue
    await db.outbox.put({
      type: 'send_message',
      payload: newMsg,
      created_at: Date.now(),
    });

    setNewMessageText('');
    
    // Trigger sync
    runSync();
  };

  const activeChat = chats.find(c => c.id === activeChatId);

  // Render chat icon based on type
  const getChatIcon = (type: Chat['type']) => {
    switch (type) {
      case 'group':
        return <Users size={18} style={{ color: 'var(--accent)' }} />;
      case 'channel':
        return <Radio size={18} style={{ color: 'var(--warning)' }} />;
      default:
        return <MessageSquare size={18} style={{ color: 'var(--accent)' }} />;
    }
  };

  // Filter sidebar items
  const filteredChats = chats.filter(chat =>
    chat.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredContacts = profiles.filter(profile =>
    profile.username.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', position: 'relative' }}>
      
      {/* Sidebar List */}
      <div
        className={`chats-sidebar-desktop ${activeChatId ? 'hidden-mobile' : ''}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          borderRight: '1px solid var(--border)',
          backgroundColor: 'var(--bg-secondary)',
          height: '100%',
        }}
      >
        <div style={{ padding: '16px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ fontSize: '20px', margin: 0, fontWeight: '800', color: 'var(--text-primary)' }}>Сообщения</h2>
            <button
              onClick={() => setShowCreateModal(true)}
              style={{
                width: '32px',
                height: '32px',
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
          </div>

          {/* Sub-tab Switcher: Chats vs Contacts */}
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
            <button
              onClick={() => { setSidebarMode('chats'); setSearchQuery(''); }}
              style={{
                flex: 1, padding: '6px', background: 'none', fontSize: '13px', fontWeight: 'bold',
                color: sidebarMode === 'chats' ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: sidebarMode === 'chats' ? '2px solid var(--accent)' : 'none',
              }}
            >
              Диалоги ({chats.length})
            </button>
            <button
              onClick={() => { setSidebarMode('contacts'); setSearchQuery(''); }}
              style={{
                flex: 1, padding: '6px', background: 'none', fontSize: '13px', fontWeight: 'bold',
                color: sidebarMode === 'contacts' ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: sidebarMode === 'contacts' ? '2px solid var(--accent)' : 'none',
              }}
            >
              Контакты ({profiles.length})
            </button>
          </div>

          {/* Search bar */}
          <div className="search-container" style={{ marginBottom: 0, padding: '6px 12px' }}>
            <Search size={16} style={{ color: 'var(--text-secondary)' }} />
            <input
              type="text"
              placeholder={sidebarMode === 'chats' ? "Поиск чатов и каналов..." : "Поиск по контактам..."}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="search-input"
              style={{ fontSize: '13px' }}
            />
          </div>
        </div>

        {/* List Content */}
        <div style={{ flex: 1, overflowY: 'auto' }} className="chats-list">
          {sidebarMode === 'chats' ? (
            /* Chats List */
            filteredChats.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-tertiary)' }}>
                <p>{searchQuery ? 'Чаты не найдены.' : 'Нет активных переписок.'}</p>
                {!searchQuery && (
                  <button
                    onClick={() => setSidebarMode('contacts')}
                    className="btn-secondary"
                    style={{ marginTop: '12px', padding: '6px 12px', fontSize: '12px' }}
                  >
                    Открыть Контакты
                  </button>
                )}
              </div>
            ) : (
              filteredChats.map(chat => (
                <div
                  key={chat.id}
                  onClick={() => setActiveChatId(chat.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '14px 16px',
                    borderBottom: '1px solid var(--border)',
                    cursor: 'pointer',
                    backgroundColor: activeChatId === chat.id ? 'var(--accent-light)' : 'transparent',
                    transition: 'var(--transition)',
                  }}
                >
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--bg-tertiary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {getChatIcon(chat.type)}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: '700', fontSize: '15px', color: 'var(--text-primary)' }}>{chat.name}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                      {chat.type === 'direct' ? 'личный чат' : chat.type === 'group' ? 'групповой чат' : 'канал'}
                    </div>
                  </div>
                </div>
              ))
            )
          ) : (
            /* Contacts List */
            filteredContacts.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-tertiary)' }}>
                <p>{searchQuery ? 'Контакты не найдены.' : 'Список контактов пуст.'}</p>
              </div>
            ) : (
              filteredContacts.map(profile => (
                <div
                  key={profile.id}
                  onClick={() => handleStartContactChat(profile)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '14px 16px',
                    borderBottom: '1px solid var(--border)',
                    cursor: 'pointer',
                    transition: 'var(--transition)',
                  }}
                  className="contact-item"
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--accent-light)',
                      color: 'var(--accent)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                    }}
                  >
                    {profile.username[0].toUpperCase()}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: '700', fontSize: '15px', color: 'var(--text-primary)' }}>{profile.username}</div>
                  </div>
                  <UserPlus size={16} style={{ color: 'var(--text-secondary)' }} />
                </div>
              ))
            )
          )}
        </div>
      </div>

      {/* Chat Room */}
      {activeChatId && activeChat ? (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%', backgroundColor: 'var(--bg-primary)' }}>
          {/* Header */}
          <div
            style={{
              height: '60px',
              padding: '0 16px',
              borderBottom: '1px solid var(--border)',
              backgroundColor: 'var(--bg-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <button
              onClick={() => { setActiveChatId(null); setSearchQuery(''); }}
              style={{ background: 'none', color: 'var(--text-primary)', display: 'flex', alignItems: 'center' }}
            >
              <ArrowLeft size={20} />
            </button>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'var(--accent-light)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {getChatIcon(activeChat.type)}
            </div>
            <div>
              <div style={{ fontWeight: '700', fontSize: '15px', color: 'var(--text-primary)' }}>{activeChat.name}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                {activeChat.type === 'channel' ? 'Канал вещания' : 'Активный диалог'}
              </div>
            </div>
          </div>

          {/* Messages list */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }} className="messages-list">
            {messages.map(msg => {
              const isMe = msg.sender_id === currentUser.id;
              const isSystem = msg.sender_id === 'system';

              if (isSystem) {
                return (
                  <div key={msg.id} style={{ alignSelf: 'center', backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)', padding: '4px 12px', borderRadius: '12px', fontSize: '11px', border: '1px solid var(--border)' }}>
                    {msg.content}
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: isMe ? 'flex-end' : 'flex-start',
                    maxWidth: '75%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isMe ? 'flex-end' : 'flex-start',
                  }}
                >
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '2px', paddingInline: '4px' }}>
                    {msg.sender_name}
                  </div>
                  <div
                    className="message-bubble"
                    style={{
                      backgroundColor: isMe ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: isMe ? '#ffffff' : 'var(--text-primary)',
                      borderRadius: isMe ? '16px 16px 2px 16px' : '16px 16px 16px 2px',
                      border: isMe ? 'none' : '1px solid var(--border)',
                    }}
                  >
                    <div>{msg.content}</div>
                    
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '4px', fontSize: '9px', opacity: 0.75, marginTop: '2px' }}>
                      <span>
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {isMe && (
                        <span>
                          {msg.sync_status === 'pending' ? <Clock size={10} /> : <Check size={10} />}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={messageEndRef} />
          </div>

          {/* Footer input */}
          <form
            onSubmit={handleSendMessage}
            style={{
              padding: '12px 16px',
              borderTop: '1px solid var(--border)',
              backgroundColor: 'var(--bg-secondary)',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              paddingBottom: 'calc(26px + var(--safe-bottom))',
            }}
          >
            <input
              type="text"
              placeholder={activeChat.type === 'channel' ? 'Написать в канал...' : 'Написать сообщение...'}
              value={newMessageText}
              onChange={(e) => setNewMessageText(e.target.value)}
              style={{ flex: 1, padding: '10px 16px', borderRadius: '24px' }}
            />
            <button
              type="submit"
              disabled={!newMessageText.trim()}
              className="btn-primary"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Send size={18} style={{ transform: 'translateX(1px)' }} />
            </button>
          </form>
        </div>
      ) : (
        // Desktop placeholder
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-primary)' }} className="chat-placeholder-desktop">
          <div style={{ textAlign: 'center' }}>
            <MessageSquare size={48} style={{ color: 'var(--text-tertiary)', marginBottom: '12px', opacity: 0.6 }} />
            <p style={{ color: 'var(--text-secondary)', fontSize: '15px' }}>Выберите чат или откройте список контактов, чтобы начать диалог.</p>
          </div>
        </div>
      )}

      {/* Create Chat Modal */}
      {showCreateModal && (
        <div className="modal-overlay">
          <form
            onSubmit={handleCreateChat}
            className="modal-content"
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <h3 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-primary)' }}>Создать диалог</h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600' }}>Название чата / канала</label>
              <input
                type="text"
                placeholder="Введите название..."
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600' }}>Тип диалога</label>
              <select
                value={newChatType}
                onChange={(e) => setNewChatType(e.target.value as any)}
              >
                <option value="direct">Личный (1-на-1)</option>
                <option value="group">Групповой чат</option>
                <option value="channel">Канал вещания</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowCreateModal(false)}
              >
                Отмена
              </button>
              <button
                type="submit"
                className="btn-primary"
              >
                Создать
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
