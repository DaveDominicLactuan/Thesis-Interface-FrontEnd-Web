import { Component } from '@angular/core';
import { Firestore, collection, collectionData } from '@angular/fire/firestore';
import { Observable, tap } from 'rxjs';
import { Timestamp } from 'firebase/firestore';

type UserProfile = {
  id?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  engineeringID?: string;
  role?: string;
  createdAt?: Timestamp | Date | string | null;
  status?: boolean | string;
};

type PendingAccount = {
  id?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  createdAt?: Timestamp | Date | string | null;
  status?: boolean | string;
};

type SessionImage = {
  id?: string;
  name?: string;
  createdAt?: Timestamp | Date | string | null;
  createdBy?: string;
  userId?: string;
  type?: 'engineer' | 'user';
  imageUrl?: string;
  imageUrls?: string[];
  images?: string[];
  originalUrl?: string;
};

type SessionImageAsset = {
  id?: string;
  sessionId?: string;
  createdAt?: Timestamp | Date | string | null;
  fileName?: string;
  filename?: string;
  name?: string;
  originalName?: string;
  imageUrl?: string;
  imageUrls?: string[];
  images?: string[];
  originalUrl?: string;
};

@Component({
  selector: 'app-user-dashboard-page',
  standalone: false,
  templateUrl: './user-dashboard-page.html',
  styleUrl: './user-dashboard-page.scss',
})
export class UserDashboardPage {
  activePanel: 'network' | 'accounts' | 'pending' | 'chat' | 'sessions' = 'network';
  activeSessionFilter: 'all' | 'engineer' | 'user' = 'all';
  requestedTimePlaceholder = 'Date and Time';
  userProfiles$: Observable<UserProfile[]>;
  pendingAccounts$: Observable<PendingAccount[]>;
  sessionImages$: Observable<SessionImage[]>;
  sessionAssets$: Observable<SessionImageAsset[]>;
  selectedSession: SessionImage | null = null;
  selectedPendingAccount: PendingAccount | null = null;

  // Demo chat messages for Messenger-like chat
  chatMessages = [
    { text: 'omg, this is amazing', fromMe: false },
    { text: 'perfect! ✅', fromMe: false },
    { text: 'Wow, this is really epic', fromMe: false },
    { text: 'How are you?', fromMe: true },
    { text: 'just ideas for next time', fromMe: false },
    { text: 'I\'ll be there in 2 mins ⏰', fromMe: false },
    { text: 'woohoooo', fromMe: true },
    { text: 'Haha oh man', fromMe: true },
    { text: 'Haha that\'s terrifying 😂', fromMe: true },
  ];

  constructor(private firestore: Firestore) {
    const usersRef = collection(this.firestore, 'users');
    this.userProfiles$ = (collectionData(usersRef, { idField: 'id' }) as Observable<UserProfile[]>).pipe(
      tap({
        next: (users) => {
          console.log('[DashboardPage] users collection loaded:', users);
          if (!users.length) {
            console.warn('[DashboardPage] users collection is empty.');
          }
        },
        error: (err) => {
          console.error('[DashboardPage] users collection load failed:', err);
        }
      })
    );

    const pendingRef = collection(this.firestore, 'pendingAccounts');
    this.pendingAccounts$ = (collectionData(pendingRef, { idField: 'id' }) as Observable<PendingAccount[]>).pipe(
      tap({
        next: (pending) => {
          console.log('[DashboardPage] pendingAccounts collection loaded:', pending);
          if (!pending.length) {
            console.warn('[DashboardPage] pendingAccounts collection is empty.');
          }
        },
        error: (err) => {
          console.error('[DashboardPage] pendingAccounts collection load failed:', err);
        }
      })
    );

    const sessionsRef = collection(this.firestore, 'sessionsImages');
    this.sessionImages$ = (collectionData(sessionsRef, { idField: 'id' }) as Observable<SessionImage[]>).pipe(
      tap({
        next: (sessions) => {
          console.log('[DashboardPage] sessionsImages collection loaded:', sessions);
          if (!sessions.length) {
            console.warn('[DashboardPage] sessionsImages collection is empty.');
          }
        },
        error: (err) => {
          console.error('[DashboardPage] sessionsImages collection load failed:', err);
        }
      })
    );

    const assetsRef = collection(this.firestore, 'images');
    this.sessionAssets$ = (collectionData(assetsRef, { idField: 'id' }) as Observable<SessionImageAsset[]>).pipe(
      tap({
        next: (assets) => {
          console.log('[DashboardPage] images collection loaded:', assets);
          if (!assets.length) {
            console.warn('[DashboardPage] images collection is empty.');
          }
        },
        error: (err) => {
          console.error('[DashboardPage] images collection load failed:', err);
        }
      })
    );
  }

  getFullName(profile: UserProfile) {
    const firstName = profile.firstName?.trim() || '';
    const lastName = profile.lastName?.trim() || '';
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || 'Firstname And lastname';
  }

  formatCreatedAt(value: Timestamp | Date | string | null | undefined) {
    if (!value) {
      return this.requestedTimePlaceholder;
    }

    if (value instanceof Date) {
      return value.toLocaleString();
    }

    if (value instanceof Timestamp) {
      return value.toDate().toLocaleString();
    }

    if (typeof value === 'string') {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toLocaleString();
      }
      return value;
    }

    return this.requestedTimePlaceholder;
  }

  getSessionAvatarImage(session: SessionImage) {
    const direct = session.imageUrl || session.originalUrl;
    if (direct) {
      return `url('${direct}')`;
    }

    if (session.imageUrls && session.imageUrls.length > 0) {
      return `url('${session.imageUrls[0]}')`;
    }

    if (session.images && session.images.length > 0) {
      return `url('${session.images[0]}')`;
    }

    return '';
  }

  getSessionName(session: SessionImage) {
    return session.name || 'Session Name';
  }

  getSessionCreatedAt(session: SessionImage) {
    return this.formatCreatedAt(session.createdAt || null);
  }

  getSessionCreatedBy(session: SessionImage) {
    return session.createdBy || '(insert email)';
  }

  setSelectedSession(session: SessionImage) {
    this.selectedSession = session;
  }

  clearSelectedSession() {
    this.selectedSession = null;
  }

  setSelectedPendingAccount(profile: PendingAccount) {
    this.selectedPendingAccount = profile;
  }

  clearSelectedPendingAccount() {
    this.selectedPendingAccount = null;
  }

  finalizePendingAccount() {
    if (this.selectedPendingAccount) {
      console.log('[DashboardPage] finalize pending account:', this.selectedPendingAccount);
    }
    this.clearSelectedPendingAccount();
  }

  selectedSessionImages(images: SessionImageAsset[]) {
    const sessionId = this.selectedSession?.id;
    if (!sessionId) {
      return [];
    }

    return images.filter((image) => image.sessionId === sessionId);
  }

  getImageUrl(image: SessionImageAsset) {
    const direct = image.imageUrl || image.originalUrl;
    if (direct) {
      return `url('${direct}')`;
    }

    if (image.imageUrls && image.imageUrls.length > 0) {
      return `url('${image.imageUrls[0]}')`;
    }

    if (image.images && image.images.length > 0) {
      return `url('${image.images[0]}')`;
    }

    return '';
  }

  getImageFileName(image: SessionImageAsset) {
    return image.fileName || image.filename || image.name || image.originalName || 'Img file name';
  }

  setPanel(panel: 'network' | 'accounts' | 'pending' | 'chat' | 'sessions') {
    this.activePanel = panel;
    if (panel !== 'sessions') {
      this.clearSelectedSession();
    }
    if (panel !== 'pending') {
      this.clearSelectedPendingAccount();
    }
  }

  setSessionFilter(filter: 'all' | 'engineer' | 'user') {
    this.activeSessionFilter = filter;
    this.activePanel = 'sessions';
    this.clearSelectedSession();
    this.clearSelectedPendingAccount();
  }

  filteredSessions(sessions: SessionImage[]) {
    if (this.activeSessionFilter === 'all') {
      return sessions;
    }

    return sessions.filter((session) => session.type === this.activeSessionFilter);
  }

  get sessionHeaderTitle() {
    switch (this.activeSessionFilter) {
      case 'engineer':
        return 'Engineer Sessions';
      case 'user':
        return 'User Sessions';
      default:
        return 'All Sessions';
    }
  }

  get sessionPillLabel() {
    return 'Sessions';
  }

  get panelTitle() {
    switch (this.activePanel) {
      case 'network':
        return 'Network';
      case 'pending':
        return 'Pending Accounts';
      case 'sessions':
        return 'Sessions';
      default:
        return 'Accounts';
    }
  }

  get panelSubtitle() {
    switch (this.activePanel) {
      case 'network':
        return 'Map and Engineer Connection';
      case 'pending':
        return 'Pending Accounts';
      case 'sessions':
        return 'Session Catalog';
      default:
        return 'Engineer Accounts';
    }
  }

  get panelPillLabel() {
    if (this.activePanel === 'network') {
      return 'Network';
    }

    if (this.activePanel === 'sessions') {
      return this.sessionPillLabel;
    }

    return this.activePanel === 'pending' ? 'Pending' : 'Accounts';
  }

  get panelHeaderTitle() {
    if (this.activePanel === 'network') {
      return 'Map Area';
    }

    if (this.activePanel === 'sessions') {
      return this.sessionHeaderTitle;
    }

    return this.activePanel === 'pending' ? 'Pending Accounts' : 'Engineer Accounts';
  }

}
