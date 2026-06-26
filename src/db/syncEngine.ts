import { db } from './db';
import { supabase, isMockMode, getLocalSession } from './supabaseClient';

let syncInProgress = false;

// Trigger outbox upload & pull updates from Supabase
export async function runSync(): Promise<void> {
  if (isMockMode || !supabase) return;
  if (syncInProgress) return;

  // Check if we are online according to browser
  if (!navigator.onLine) {
    console.log('[Sync Engine] Offline. Skipping synchronization.');
    return;
  }

  syncInProgress = true;
  console.log('[Sync Engine] Starting synchronization...');

  try {
    // 1. Sync local offline changes to Supabase (Outbox)
    await syncOutbox();

    // 2. Fetch new changes from Supabase to Local DB
    await pullUpdates();

    console.log('[Sync Engine] Synchronization completed successfully.');
  } catch (error) {
    console.error('[Sync Engine] Synchronization failed:', error);
  } finally {
    syncInProgress = false;
  }
}

// Push local changes to Supabase
async function syncOutbox(): Promise<void> {
  if (isMockMode || !supabase) return;

  const outboxItems = await db.outbox.orderBy('id').toArray();
  if (outboxItems.length === 0) return;

  console.log(`[Sync Engine] Found ${outboxItems.length} items in outbox to sync.`);

  for (const item of outboxItems) {
    try {
      const { type, payload } = item;

      if (type === 'create_post') {
        const { error } = await supabase.from('posts').insert({
          id: payload.id,
          author_id: payload.author_id,
          author_name: payload.author_name,
          content: payload.content,
          image_url: payload.image_url,
          created_at: payload.created_at,
        });

        if (error && error.code !== '23505') throw error;

        // Mark local post as synced
        await db.posts.update(payload.id, { sync_status: 'synced' });
      }

      else if (type === 'send_message') {
        const { error } = await supabase.from('messages').insert({
          id: payload.id,
          chat_id: payload.chat_id,
          sender_id: payload.sender_id,
          sender_name: payload.sender_name,
          content: payload.content,
          created_at: payload.created_at,
        });

        if (error && error.code !== '23505') throw error;

        // Mark local message as synced
        await db.messages.update(payload.id, { sync_status: 'synced' });
      }

      else if (type === 'create_chat') {
        const { error } = await supabase.from('chats').insert({
          id: payload.id,
          name: payload.name,
          type: payload.type,
          created_at: payload.created_at,
        });

        if (error && error.code !== '23505') throw error;
      }

      else if (type === 'update_profile') {
        const { error } = await supabase.from('profiles').upsert({
          id: payload.id,
          username: payload.username,
          avatar_url: payload.avatar_url,
          updated_at: new Date(payload.updated_at).toISOString(),
        });

        if (error && error.code !== '23505') throw error;
      }

      // Delete from outbox on successful sync
      if (item.id !== undefined) {
        await db.outbox.delete(item.id);
      }
    } catch (err) {
      console.error(`[Sync Engine] Error syncing outbox item ${item.id}:`, err);
      // Stop processing outbox if we hit a network or database error to preserve order
      throw err;
    }
  }
}

// Fetch remote changes from Supabase
async function pullUpdates(): Promise<void> {
  if (isMockMode || !supabase) return;

  const session = getLocalSession();
  if (!session) return;

  // 1. Pull profiles
  const { data: remoteProfiles, error: profileErr } = await supabase
    .from('profiles')
    .select('*')
    .limit(100);

  if (!profileErr && remoteProfiles) {
    for (const p of remoteProfiles) {
      await db.profiles.put({
        id: p.id,
        username: p.username,
        avatar_url: p.avatar_url || '',
        updated_at: p.updated_at ? new Date(p.updated_at).getTime() : Date.now(),
      });
    }
  }

  // 2. Pull chats
  const { data: remoteChats, error: chatErr } = await supabase
    .from('chats')
    .select('*')
    .order('created_at', { ascending: false });

  if (!chatErr && remoteChats) {
    for (const c of remoteChats) {
      await db.chats.put({
        id: c.id,
        name: c.name,
        type: c.type,
        created_at: c.created_at,
      });
    }
  }

  // 3. Pull posts
  const { data: remotePosts, error: postErr } = await supabase
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (!postErr && remotePosts) {
    for (const p of remotePosts) {
      await db.posts.put({
        id: p.id,
        author_id: p.author_id,
        author_name: p.author_name,
        content: p.content,
        image_url: p.image_url || '',
        created_at: p.created_at,
        sync_status: 'synced',
      });
    }
  }

  // 4. Pull messages
  const { data: remoteMessages, error: msgErr } = await supabase
    .from('messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (!msgErr && remoteMessages) {
    for (const m of remoteMessages) {
      await db.messages.put({
        id: m.id,
        chat_id: m.chat_id,
        sender_id: m.sender_id,
        sender_name: m.sender_name,
        content: m.content,
        created_at: m.created_at,
        sync_status: 'synced',
      });
    }
  }
}

// Start periodic syncing
export function startSyncEngine(): () => void {
  if (isMockMode) {
    return () => {}; // No-op in mock mode
  }

  // 1. Initial sync
  runSync();

  // 2. Sync on reconnect
  const handleOnline = () => {
    console.log('[Sync Engine] Connection restored. Triggering sync.');
    runSync();
  };

  window.addEventListener('online', handleOnline);

  // 3. Periodic sync timer (every 15 seconds)
  const intervalId = setInterval(() => {
    runSync();
  }, 15000);

  // Return clean-up function
  return () => {
    window.removeEventListener('online', handleOnline);
    clearInterval(intervalId);
  };
}
