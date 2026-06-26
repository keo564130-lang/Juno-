import React, { useState, useEffect } from 'react';
import { db, type Post, generateUUID } from '../db/db';
import { getLocalSession } from '../db/supabaseClient';
import { runSync } from '../db/syncEngine';
import { Send, Image, Clock, Check, AlertCircle } from 'lucide-react';

export const FeedTab: React.FC = () => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [newPostContent, setNewPostContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [showImageInput, setShowImageInput] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);

  useEffect(() => {
    // Load session
    const session = getLocalSession();
    setCurrentUser(session);

    // Live query posts from Dexie DB
    const loadPosts = async () => {
      const allPosts = await db.posts.orderBy('created_at').reverse().toArray();
      setPosts(allPosts);
    };

    loadPosts();

    // Setup polling local DB for updates every second (in case changes come from sync engine or WebRTC)
    const interval = setInterval(loadPosts, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPostContent.trim() || !currentUser) return;

    const newPost: Post = {
      id: generateUUID(),
      author_id: currentUser.id,
      author_name: currentUser.username,
      content: newPostContent,
      image_url: imageUrl || undefined,
      created_at: new Date().toISOString(),
      sync_status: 'pending',
    };

    // 1. Save locally to Dexie
    await db.posts.put(newPost);

    // 2. Add to outbox queue for sync
    await db.outbox.put({
      type: 'create_post',
      payload: newPost,
      created_at: Date.now(),
    });

    // Reset form
    setNewPostContent('');
    setImageUrl('');
    setShowImageInput(false);

    // Trigger sync engine
    runSync();
  };

  return (
    <div className="scrollable">
      {/* Create Post Card */}
      {currentUser ? (
        <form onSubmit={handleCreatePost} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: 'var(--accent-light)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 'bold',
                fontSize: '16px',
              }}
            >
              {currentUser.username[0].toUpperCase()}
            </div>
            <textarea
              placeholder="Что у вас нового?"
              value={newPostContent}
              onChange={(e) => setNewPostContent(e.target.value)}
              rows={2}
              style={{ resize: 'none', border: 'none', padding: '8px 0', fontSize: '16px' }}
            />
          </div>

          {showImageInput && (
            <input
              type="text"
              placeholder="Вставьте ссылку на изображение (URL)"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              style={{ padding: '8px 12px', fontSize: '13px' }}
            />
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
            <button
              type="button"
              onClick={() => setShowImageInput(!showImageInput)}
              style={{
                background: 'none',
                color: showImageInput ? 'var(--accent)' : 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '14px',
              }}
            >
              <Image size={18} />
              <span>Картинка</span>
            </button>

            <button type="submit" disabled={!newPostContent.trim()} className="btn-primary" style={{ padding: '8px 16px', borderRadius: '20px' }}>
              <Send size={16} />
              <span>Опубликовать</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="card" style={{ textAlign: 'center', padding: '24px', color: 'var(--text-secondary)' }}>
          <AlertCircle size={32} style={{ margin: '0 auto 8px', color: 'var(--accent)' }} />
          <p>Пожалуйста, войдите в профиль во вкладке «Другое», чтобы писать посты.</p>
        </div>
      )}

      {/* Feed List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {posts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-tertiary)' }}>
            <p>Здесь пока ничего нет. Напишите первый пост!</p>
          </div>
        ) : (
          posts.map((post) => (
            <div key={post.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--border)',
                      color: 'var(--text-primary)',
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
                    <div style={{ fontWeight: '600', fontSize: '15px' }}>{post.author_name}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      {new Date(post.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{' '}
                      {new Date(post.created_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}
                    </div>
                  </div>
                </div>

                {/* Sync status */}
                <div>
                  {post.sync_status === 'pending' ? (
                    <span title="Ожидает отправки" style={{ color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                      <Clock size={14} />
                      <span style={{ display: 'none' }}>В очереди</span>
                    </span>
                  ) : (
                    <span title="Синхронизировано" style={{ color: 'var(--success)' }}>
                      <Check size={14} />
                    </span>
                  )}
                </div>
              </div>

              {/* Content */}
              <div style={{ fontSize: '15px', whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>
                {post.content}
              </div>

              {/* Image */}
              {post.image_url && (
                <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)', maxHeight: '300px' }}>
                  <img
                    src={post.image_url}
                    alt="Post attachment"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={(e) => {
                      // Fallback if image fails to load (offline or broken url)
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
