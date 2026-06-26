import React, { useState, useEffect } from 'react';
import { db, type Post } from '../db/db';
import { Clock, Check, Search, Rss } from 'lucide-react';

export const FeedTab: React.FC = () => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    // Live query posts from Dexie DB
    const loadPosts = async () => {
      const allPosts = await db.posts.orderBy('created_at').reverse().toArray();
      setPosts(allPosts);
    };

    loadPosts();

    // Setup polling local DB for updates every second
    const interval = setInterval(loadPosts, 1000);
    return () => clearInterval(interval);
  }, []);

  // Filter posts based on search query
  const filteredPosts = posts.filter(post => 
    post.content.toLowerCase().includes(searchQuery.toLowerCase()) ||
    post.author_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="scrollable">
      
      {/* Search Bar */}
      <div className="search-container">
        <Search size={18} style={{ color: 'var(--text-secondary)' }} />
        <input
          type="text"
          placeholder="Поиск постов и публикаций..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="search-input"
        />
      </div>

      {/* Feed List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {filteredPosts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-tertiary)' }}>
            <Rss size={36} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
            <p>{searchQuery ? 'Ничего не найдено по вашему запросу.' : 'Лента пуста. Создайте первый пост с помощью кнопки (+)'}</p>
          </div>
        ) : (
          filteredPosts.map((post) => (
            <div key={post.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
                    {post.author_name[0].toUpperCase()}
                  </div>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '15px', color: 'var(--text-primary)' }}>{post.author_name}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      {new Date(post.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{' '}
                      {new Date(post.created_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}
                    </div>
                  </div>
                </div>

                {/* Sync status */}
                <div>
                  {post.sync_status === 'pending' ? (
                    <span title="В очереди на отправку" style={{ color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                      <Clock size={14} />
                    </span>
                  ) : (
                    <span title="Сохранено на сервере" style={{ color: 'var(--success)' }}>
                      <Check size={14} />
                    </span>
                  )}
                </div>
              </div>

              {/* Content */}
              <div style={{ fontSize: '15px', whiteSpace: 'pre-wrap', color: 'var(--text-primary)', lineHeight: '1.5' }}>
                {post.content}
              </div>

              {/* Image */}
              {post.image_url && (
                <div style={{ borderRadius: '14px', overflow: 'hidden', border: '1px solid var(--border)', maxHeight: '320px' }}>
                  <img
                    src={post.image_url}
                    alt="Вложение к посту"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = 'https://placehold.co/600x400?text=Изображение+недоступно';
                    }}
                  />
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
