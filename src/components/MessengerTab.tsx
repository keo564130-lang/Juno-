import React, { useState, useEffect, useRef } from 'react';
import { db, type Chat, type Message, generateUUID } from '../db/db';
import { getLocalSession } from '../db/supabaseClient';
import { runSync } from '../db/syncEngine';
import { MessageSquare, Send, Clock, Check, Plus, ArrowLeft, Users, Radio, AlertCircle } from 'lucide-react';

export const MessengerTab: React.FC = () => {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessageText, setNewMessageText] = useState('');
  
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

    loadChats();
    const chatInterval = setInterval(loadChats, 1500);
    return () => clearInterval(chatInterval);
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

  if (!currentUser) {
    return (
      <div className="scrollable" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div className="card" style={{ textAlign: 'center', padding: '32px', maxWidth: '400px' }}>
          <AlertCircle size={40} style={{ margin: '0 auto 12px', color: 'var(--accent)' }} />
          <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Вход не выполнен</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '16px' }}>
            Пожалуйста, перейдите во вкладку «Другое» и настройте свой профиль, чтобы общаться.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', position: 'relative' }}>
      
      {/* Chats List sidebar - visible if no active chat selected (mobile) or always (desktop) */}
      <div
        style={{
          display: activeChatId ? 'none' : 'flex',
          flexDirection: 'column',
          width: '100%',
          borderRight: '1px solid var(--border)',
          backgroundColor: 'var(--bg-secondary)',
          height: '100%',
        }}
        className="chats-sidebar-desktop" // handled by responsive styling later
      >
        <div style={{ padding: '16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: '18px', margin: 0, fontWeight: '700' }}>Мессенджер</h2>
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
          >
            <Plus size={18} />
          </button>
        </div>

        {/* List */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {chats.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-tertiary)' }}>
              <p>Нет активных диалогов. Создайте чат или канал!</p>
            </div>
          ) : (
            chats.map(chat => (
              <div
                key={chat.id}
                onClick={() => setActiveChatId(chat.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '16px',
                  borderBottom: '1px solid var(--border)',
                  cursor: 'pointer',
                  backgroundColor: activeChatId === chat.id ? 'var(--bg-primary)' : 'transparent',
                  transition: 'var(--transition)',
                }}
              >
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {getChatIcon(chat.type)}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: '600', fontSize: '15px', color: 'var(--text-primary)' }}>{chat.name}</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                    {chat.type === 'direct' ? 'личный диалог' : chat.type === 'group' ? 'группа' : 'канал'}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Chat Room view */}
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
              onClick={() => setActiveChatId(null)}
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
                {activeChat.type === 'channel' ? 'Подписчики' : 'В сети'}
              </div>
            </div>
          </div>

          {/* Messages list */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {messages.map(msg => {
              const isMe = msg.sender_id === currentUser.id;
              const isSystem = msg.sender_id === 'system';

              if (isSystem) {
                return (
                  <div key={msg.id} style={{ alignSelf: 'center', backgroundColor: 'var(--border)', color: 'var(--text-secondary)', padding: '4px 12px', borderRadius: '12px', fontSize: '11px' }}>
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
                    style={{
                      backgroundColor: isMe ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: isMe ? '#ffffff' : 'var(--text-primary)',
                      padding: '10px 14px',
                      borderRadius: isMe ? '16px 16px 2px 16px' : '16px 16px 16px 2px',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                      fontSize: '14px',
                      position: 'relative',
                      wordBreak: 'break-word',
                    }}
                  >
                    {msg.content}
                    
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '4px', marginTop: '4px', fontSize: '9px', opacity: 0.8 }}>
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

          {/* Message input footer */}
          {/* If it's a channel, only the channel creator (or anyone for test purposes, let's allow typing but add a tag) can post */}
          <form
            onSubmit={handleSendMessage}
            style={{
              padding: '12px 16px',
              borderTop: '1px solid var(--border)',
              backgroundColor: 'var(--bg-secondary)',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              paddingBottom: 'calc(12px + var(--safe-bottom))',
            }}
          >
            <input
              type="text"
              placeholder={activeChat.type === 'channel' ? 'Написать сообщение в канал...' : 'Написать сообщение...'}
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
              <Send size={18} />
            </button>
          </form>
        </div>
      ) : (
        // Desktop placeholder
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-primary)' }} className="chat-placeholder-desktop">
          <MessageSquare size={48} style={{ color: 'var(--text-tertiary)', marginBottom: '12px' }} />
          <p style={{ color: 'var(--text-secondary)' }}>Выберите диалог, чтобы начать общение</p>
        </div>
      )}

      {/* Create Chat Modal */}
      {showCreateModal && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onSubmit={handleCreateChat}
            className="card"
            style={{ width: '100%', maxWidth: '360px', display: 'flex', flexDirection: 'column', gap: '16px', backgroundColor: 'var(--bg-secondary)' }}
          >
            <h3 style={{ fontSize: '18px', fontWeight: '700', color: 'var(--text-primary)' }}>Создать диалог</h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600' }}>Название</label>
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
                style={{ padding: '10px 12px' }}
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
                style={{ padding: '8px 16px', fontSize: '14px' }}
              >
                Отмена
              </button>
              <button
                type="submit"
                className="btn-primary"
                style={{ padding: '8px 16px', fontSize: '14px' }}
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
