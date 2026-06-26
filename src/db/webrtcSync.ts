import { db } from './db';

export interface P2PMessage {
  type: 'HELLO' | 'REQUEST_SYNC' | 'SYNC_DATA' | 'CHAT_MESSAGE';
  payload: any;
}

export class P2PSyncSession {
  private pc: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private onStateChange: (state: string) => void;
  private onSyncComplete: (summary: string) => void;

  constructor(
    onStateChange: (state: string) => void,
    onSyncComplete: (summary: string) => void
  ) {
    this.onStateChange = onStateChange;
    this.onSyncComplete = onSyncComplete;
  }

  // PEER A (Host) - Creates Offer
  async initiateConnection(): Promise<string> {
    this.onStateChange('Gathering local candidates...');

    // No stun servers needed since we're offline in same network
    this.pc = new RTCPeerConnection({
      iceServers: []
    });

    // Create Data Channel
    this.dataChannel = this.pc.createDataChannel('sync-channel');
    this.setupDataChannel(this.dataChannel);

    // Generate Offer
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);

    // Wait for ICE gathering to complete so we bundle all candidates
    return new Promise((resolve) => {
      if (this.pc?.iceGatheringState === 'complete') {
        resolve(JSON.stringify(this.pc.localDescription));
        this.onStateChange('Scan this QR code on Peer B');
      } else {
        const checkGathering = () => {
          if (this.pc?.iceGatheringState === 'complete') {
            this.pc.removeEventListener('icegatheringstatechange', checkGathering);
            resolve(JSON.stringify(this.pc.localDescription));
            this.onStateChange('Scan this QR code on Peer B');
          }
        };
        this.pc?.addEventListener('icegatheringstatechange', checkGathering);
        // Fallback timeout in case gathering hangs
        setTimeout(() => {
          if (this.pc) {
            this.pc.removeEventListener('icegatheringstatechange', checkGathering);
            resolve(JSON.stringify(this.pc.localDescription));
            this.onStateChange('Scan this QR code on Peer B');
          }
        }, 1500);
      }
    });
  }

  // PEER B (Client) - Scans Offer, Creates Answer
  async receiveOffer(offerStr: string): Promise<string> {
    this.onStateChange('Processing offer...');
    this.pc = new RTCPeerConnection({
      iceServers: []
    });

    this.pc.ondatachannel = (event) => {
      this.dataChannel = event.channel;
      this.setupDataChannel(this.dataChannel);
    };

    const offerDescription = new RTCSessionDescription(JSON.parse(offerStr));
    await this.pc.setRemoteDescription(offerDescription);

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);

    // Wait for ICE gathering
    return new Promise((resolve) => {
      if (this.pc?.iceGatheringState === 'complete') {
        resolve(JSON.stringify(this.pc.localDescription));
        this.onStateChange('Offer accepted. Scan Peer B answer on Peer A');
      } else {
        const checkGathering = () => {
          if (this.pc?.iceGatheringState === 'complete') {
            this.pc?.removeEventListener('icegatheringstatechange', checkGathering);
            resolve(JSON.stringify(this.pc.localDescription));
            this.onStateChange('Offer accepted. Scan Peer B answer on Peer A');
          }
        };
        this.pc?.addEventListener('icegatheringstatechange', checkGathering);
        setTimeout(() => {
          if (this.pc) {
            this.pc.removeEventListener('icegatheringstatechange', checkGathering);
            resolve(JSON.stringify(this.pc.localDescription));
            this.onStateChange('Offer accepted. Scan Peer B answer on Peer A');
          }
        }, 1500);
      }
    });
  }

  // PEER A (Host) - Scans Peer B Answer
  async receiveAnswer(answerStr: string): Promise<void> {
    if (!this.pc) return;
    this.onStateChange('Connecting...');
    const answerDescription = new RTCSessionDescription(JSON.parse(answerStr));
    await this.pc.setRemoteDescription(answerDescription);
  }

  // Setup data channel listeners
  private setupDataChannel(channel: RTCDataChannel) {
    channel.onopen = () => {
      this.onStateChange('Connected! Syncing data...');
      this.sendHello();
    };

    channel.onclose = () => {
      this.onStateChange('Disconnected');
    };

    channel.onmessage = (event) => {
      try {
        const msg: P2PMessage = JSON.parse(event.data);
        this.handleMessage(msg);
      } catch (err) {
        console.error('[WebRTC P2P] Error reading message:', err);
      }
    };
  }

  // Send message over WebRTC
  private sendMessage(type: P2PMessage['type'], payload: any) {
    if (this.dataChannel && this.dataChannel.readyState === 'open') {
      this.dataChannel.send(JSON.stringify({ type, payload }));
    }
  }

  // Initial Hello handshakes profiles
  private async sendHello() {
    const sessionData = localStorage.getItem('antigravity_session');
    const profileName = sessionData ? JSON.parse(sessionData).username : 'Anonymous Peer';
    this.sendMessage('HELLO', { username: profileName });
  }

  // Handle incoming messages
  private async handleMessage(msg: P2PMessage) {
    switch (msg.type) {
      case 'HELLO':
        console.log('[WebRTC P2P] Peer Profile:', msg.payload);
        // Step 2: Host or Client initiates sync request
        this.requestSync();
        break;

      case 'REQUEST_SYNC':
        // Peer is asking for data newer than their latest
        await this.sendSyncData(msg.payload);
        break;

      case 'SYNC_DATA':
        // Receive posts/messages and merge into DB
        await this.mergeSyncData(msg.payload);
        break;

      default:
        break;
    }
  }

  // Request database sync by sending latest state
  private async requestSync() {
    // Get latest timestamp of posts and messages
    const latestPost = await db.posts.orderBy('created_at').last();
    const latestMessage = await db.messages.orderBy('created_at').last();

    this.sendMessage('REQUEST_SYNC', {
      lastPostTime: latestPost ? latestPost.created_at : '1970-01-01T00:00:00.000Z',
      lastMessageTime: latestMessage ? latestMessage.created_at : '1970-01-01T00:00:00.000Z',
    });
  }

  // Send items newer than specified timestamps
  private async sendSyncData(lastState: { lastPostTime: string; lastMessageTime: string }) {
    const posts = await db.posts
      .filter((p) => p.created_at > lastState.lastPostTime)
      .toArray();

    const messages = await db.messages
      .filter((m) => m.created_at > lastState.lastMessageTime)
      .toArray();

    const chats = await db.chats.toArray(); // Sync all chat directories

    this.sendMessage('SYNC_DATA', { posts, messages, chats });
  }

  // Merge items into local IndexedDB
  private async mergeSyncData(payload: { posts: any[]; messages: any[]; chats: any[] }) {
    const { posts, messages, chats } = payload;
    let newPostsCount = 0;
    let newMessagesCount = 0;

    // Put chats
    for (const c of chats) {
      await db.chats.put(c);
    }

    // Put posts
    for (const p of posts) {
      const exists = await db.posts.get(p.id);
      if (!exists) {
        await db.posts.put({ ...p, sync_status: 'synced' }); // mark synced to remote or peer
        newPostsCount++;
      }
    }

    // Put messages
    for (const m of messages) {
      const exists = await db.messages.get(m.id);
      if (!exists) {
        await db.messages.put({ ...m, sync_status: 'synced' });
        newMessagesCount++;
      }
    }

    this.onStateChange('Connected');
    this.onSyncComplete(
      `Synchronized: +${newPostsCount} posts, +${newMessagesCount} messages.`
    );
  }

  disconnect() {
    if (this.dataChannel) {
      this.dataChannel.close();
    }
    if (this.pc) {
      this.pc.close();
    }
    this.onStateChange('Disconnected');
  }
}
