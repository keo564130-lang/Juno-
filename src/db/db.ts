import Dexie, { type Table } from 'dexie';

export interface Profile {
  id: string;
  username: string;
  avatar_url?: string;
  updated_at: number;
}

export interface Post {
  id: string;
  author_id: string;
  author_name: string;
  content: string;
  image_url?: string;
  created_at: string;
  sync_status: 'synced' | 'pending';
}

export interface Chat {
  id: string;
  name: string;
  type: 'direct' | 'group' | 'channel';
  created_at: string;
}

export interface Message {
  id: string;
  chat_id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  created_at: string;
  sync_status: 'synced' | 'pending';
}

export interface OutboxItem {
  id?: number;
  type: 'create_post' | 'send_message' | 'create_chat' | 'update_profile';
  payload: any;
  created_at: number;
}

class SocialNetworkDB extends Dexie {
  profiles!: Table<Profile>;
  posts!: Table<Post>;
  chats!: Table<Chat>;
  messages!: Table<Message>;
  outbox!: Table<OutboxItem>;

  constructor() {
    super('SocialNetworkDB');
    this.version(1).stores({
      profiles: 'id, username, updated_at',
      posts: 'id, author_id, created_at, sync_status',
      chats: 'id, type, created_at',
      messages: 'id, chat_id, sender_id, created_at, sync_status',
      outbox: '++id, type, created_at'
    });
  }
}

export const db = new SocialNetworkDB();

// Helper to generate UUIDs locally for offline posts/messages
export function generateUUID(): string {
  // Try crypto.randomUUID first, fallback to math.random if not in secure context
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// Pre-populate mock profiles for testing offline contacts list
export async function initMockProfiles() {
  const count = await db.profiles.count();
  if (count === 0) {
    await db.profiles.bulkAdd([
      { id: '11111111-1111-1111-1111-111111111111', username: 'Алексей', updated_at: Date.now() },
      { id: '22222222-2222-2222-2222-222222222222', username: 'Мария', updated_at: Date.now() },
      { id: '33333333-3333-3333-3333-333333333333', username: 'Дмитрий', updated_at: Date.now() },
      { id: '44444444-4444-4444-4444-444444444444', username: 'Елена', updated_at: Date.now() },
      { id: '55555555-5555-5555-5555-555555555555', username: 'Администратор', updated_at: Date.now() },
    ]);
  }
}

// Trigger initialization
initMockProfiles().catch(console.error);

