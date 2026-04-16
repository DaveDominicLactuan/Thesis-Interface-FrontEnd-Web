import { Component, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { Firestore, collection, collectionData, doc, getDoc, setDoc, serverTimestamp, query, where, getDocs, deleteDoc } from '@angular/fire/firestore';
import { Observable, tap, BehaviorSubject, combineLatest, map, Subscription, of, switchMap } from 'rxjs';
import { ChatService, Chat, Message, TypingState } from '../../services/chat.service';
import { Auth3Service } from '../../services/auth3';
import { ImageStorage } from '../../services/image-storage';
import { Timestamp } from 'firebase/firestore';
import { RegistrationMapCoordinates } from '../../components/registration-leaflet-map/registration-leaflet-map';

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

type UserOfficeLocationMarkerPayload = {
  userID: string;
  locationName: string;
  address: string;
  contactInfo: string;
  availableTime: string;
  email: string;
  unavailableTime: string;
  latitude: number | null;
  longitude: number | null;
};

type UserOfficeLocationMarker = UserOfficeLocationMarkerPayload & {
  id?: string;
  markerId?: string;
  createdAt?: Timestamp | Date | string | null;
};

@Component({
  selector: 'app-user-dashboard-page',
  standalone: false,
  templateUrl: './user-dashboard-page.html',
  styleUrl: './user-dashboard-page.scss',
})
export class UserDashboardPage {
  activePanel: 'network' | 'accounts' | 'pending' | 'chat' | 'unread' | 'sessions' | 'map' | 'officeLocation' | 'sessionImage' = 'network';
  activeSessionFilter: 'all' | 'engineer' | 'user' = 'all';
  requestedTimePlaceholder = 'Date and Time';
  userProfiles$: Observable<UserProfile[]>;
  pendingAccounts$: Observable<PendingAccount[]>;
  sessionImages$: Observable<SessionImage[]>;
  sessionAssets$: Observable<SessionImageAsset[]>;
  officeMarkers$: Observable<UserOfficeLocationMarker[]> = of([]);
  // engineers-only streams and search state
  engineers$: Observable<UserProfile[]>;
  filteredEngineers$: Observable<UserProfile[]>;
  private searchTerm$ = new BehaviorSubject<string>('');
  private sessionImages = new BehaviorSubject<SessionImage[]>([]);

  // --- Map Bottom Sheet State ---
  isMapBottomSheetActive = false;
  mapSheetViewMode: 'detail' | 'list' = 'detail';
  mapSheetAggregatedEngineers: any[] = [];
  selectedMapEngineer: any = null;

  // --- Map Bootstrap Status ---
  mapBootstrapStatusVisible = false;
  mapBootstrapStatusText = '';
  mapBootstrapStatusTone: 'loading' | 'success' | 'offline' | 'warning' = 'loading';

  // --- Radius Selection Overlay ---
  isRadiusSelectionOverlayOpen = false;
  showAdvancedOptions = false;
  readonly markerRadiusOptions = [
    { label: '500m', value: 440 },
    { label: '1km', value: 880 },
    { label: '1.5km', value: 1320 },
    { label: '2km', value: 1760 },
    { label: '2.5km', value: 2200 }
  ];
  selectedRadiusHalfSideMeters = 1760; // 2km default

  // --- Offline Map Properties ---
  offlineModeEnabled = false;
  offlineDownloadInProgress = false;
  offlineDownloadProgressPct = 0;
  offlineDownloadStatusText = 'No offline download started.';
  offlineMinZoom = 13;
  offlineMaxZoom = 17;
  offlineMaxTilesPerDownload = 1600;
  offlineAreaName = '';
  downloadedOfflineAreas: any[] = [];
  searchPlaceholder = 'Search messages';
  placeholderUsers: UserProfile[] = [
    { firstName: 'Florencio', lastName: 'Dorrance', email: 'florencio@example.com', role: 'engineer' },
    { firstName: 'Elmer', lastName: 'Laverty', email: 'elmer@example.com', role: 'engineer' },
    { firstName: 'Titus', lastName: 'Kitamura', email: 'titus@example.com', role: 'engineer' }
  ];
  selectedSession: SessionImage | null = null;
  selectedPendingAccount: PendingAccount | null = null;
  // whether the search UI is active (changes layout to show search results)
  searchActive = false;
  // chat state
  chats: Chat[] = [];
  chatsSub?: Subscription;
  messages: Message[] = [];
  messagesSub?: Subscription;
  presenceSub?: Subscription;
  typingSub?: Subscription;
  currentChatId: string | null = null;
  activeChat: { id?: string; name?: string; } | null = null;
  messageText = '';
  activeChatPresence: any = null;
  isOtherUserTyping = false;
  private typingDebounceTimeoutId?: ReturnType<typeof setTimeout>;
  private readonly typingDebounceMs = 220;
  userProfile: any = null;
  currentUserId: string | null = null;

  // Session image viewing state
  selectedSessionImage: SessionImageAsset | null = null;

  // Session Image Collection State (for sessionImage panel)
  sessionImageCollection: Array<{
    session: any;
    images: SessionImageAsset[];
  }> = [];
  isSessionImageCollectionLoading = false;
  sessionImageCollectionError: string | null = null;

  // Add office modal state
  showAddOfficeModal = false;
  newOfficeForm = {
    locationName: '',
    address: '',
    contactInfo: '',
    availableTime: '',
    email: '',
    unavailableTime: '' // optional field for future use
  };
  selectedOfficeCoordinates: RegistrationMapCoordinates | null = null;

  // Session management state
  sessions: any[] = [];
  currentSort: 'time-newest' | 'time-oldest' | 'images-most' | 'images-least' = 'time-newest';
  isSortOverlayOpen = false;
  sessionSearchTerm = '';
  isSessionFilterOverlayOpen = false;
  sessionFilters = {
    createdBy: '',
    dateFrom: '',
    dateTo: ''
  };

  // Session share modal state
  showSessionShareModal = false;
  selectedSessionToShare: SessionImage | null = null;
  sessionShareSearchTerm = '';
  shareModalSort: 'time-newest' | 'time-oldest' | 'images-most' | 'images-least' = 'time-newest';

  // Session copy confirmation modal state
  isSessionCopyConfirmationOpen = false;
  isSessionCopyInProgress = false;
  isSessionCopied = false;
  sessionCopyProgress = 0;
  sessionCopyStatusText = 'Initializing...';
  sessionCopyError: string | null = null;

  get isOfficeFormComplete(): boolean {
    return [
      this.newOfficeForm.locationName,
      this.newOfficeForm.address,
      this.newOfficeForm.contactInfo,
      this.newOfficeForm.availableTime,
      this.newOfficeForm.unavailableTime,
    ].every((value) => value.trim().length > 0);
  }

  openAddOfficeModal(): void {
    this.showAddOfficeModal = true;
  }

  closeAddOfficeModal(): void {
    this.showAddOfficeModal = false;
    this.newOfficeForm = { locationName: '', address: '', contactInfo: '', availableTime: '', email: '', unavailableTime: '' };
    this.selectedOfficeCoordinates = null;
  }

  onOfficeLocationSelected(coords: RegistrationMapCoordinates): void {
    this.selectedOfficeCoordinates = coords;
    console.log('[OfficePanel] Location selected — latitude:', coords.latitude, 'longitude:', coords.longitude);
  }

  private async addUserOfficeLocationMarker(payload: UserOfficeLocationMarkerPayload): Promise<void> {
    const markerDocRef = doc(collection(this.firestore, 'userOfficeLocationMarker'));
    const markerPayload = {
      ...payload,
      markerId: markerDocRef.id,
      createdAt: serverTimestamp(),
    };

    await setDoc(markerDocRef, markerPayload);
  }

  private loadCurrentUserOfficeMarkers(userID: string): void {
    const officeMarkersRef = collection(this.firestore, 'userOfficeLocationMarker');
    const officeMarkersQuery = query(officeMarkersRef, where('userID', '==', userID));

    this.officeMarkers$ = (collectionData(officeMarkersQuery, { idField: 'id' }) as Observable<UserOfficeLocationMarker[]>).pipe(
      map((markers) => [...(markers || [])].sort(
        (a, b) => this.resolveTimestampToMillis(b.createdAt) - this.resolveTimestampToMillis(a.createdAt)
      )),
      tap({
        next: (markers) => {
          console.log('[OfficePanel] userOfficeLocationMarker loaded for user:', userID, markers);
        },
        error: (err) => {
          console.error('[OfficePanel] userOfficeLocationMarker load failed:', err);
        }
      })
    );
  }

  async confirmAddOffice(event?: Event): Promise<void> {
    if (event) event.preventDefault();
    if (!this.isOfficeFormComplete) {
      console.warn('[OfficePanel] Confirm blocked: location name, address, contact info, and available time are required.');
      return;
    }

    const currentUser = this.auth3.getCurrentUser();
    const userID = currentUser?.uid;
    if (!userID) {
      console.warn('[OfficePanel] Confirm blocked: no authenticated user.');
      return;
    }

    const payload: UserOfficeLocationMarkerPayload = {
      userID: userID,
      locationName: this.newOfficeForm.locationName.trim(),
      address: this.newOfficeForm.address.trim(),
      contactInfo: this.newOfficeForm.contactInfo.trim(),
      availableTime: this.newOfficeForm.availableTime.trim(),
      email: this.newOfficeForm.email.trim(),
      unavailableTime: this.newOfficeForm.unavailableTime.trim(),
      latitude: this.selectedOfficeCoordinates?.latitude ?? null,
      longitude: this.selectedOfficeCoordinates?.longitude ?? null,
    };
    console.log('[OfficePanel] Office form values:', payload);

    try {
      await this.addUserOfficeLocationMarker(payload);
      console.log('[OfficePanel] Office location marker saved in collection: userOfficeLocationMarker');
      this.closeAddOfficeModal();
      this.showAddOfficeModal = false;
    } catch (error) {
      console.error('[OfficePanel] Failed to save office location marker:', error);
    }

  }

  // --- Session Share Modal Methods ---
  openSessionShareModal(): void {
    this.showSessionShareModal = true;
    this.selectedSessionToShare = null;
    this.sessionShareSearchTerm = '';
    this.shareModalSort = 'time-newest';
  }

  closeSessionShareModal(): void {
    this.showSessionShareModal = false;
    this.selectedSessionToShare = null;
    this.sessionShareSearchTerm = '';
  }

  selectSessionForShare(session: SessionImage): void {
    this.selectedSessionToShare = session;
  }

  async sendSessionToChat(event?: Event): Promise<void> {
    if (event) event.preventDefault();
    if (!this.selectedSessionToShare || !this.activeChat) {
      console.warn('No session selected or no active chat');
      return;
    }

    // Open confirmation modal instead of sending directly
    this.openSessionCopyConfirmation();
  }

  // Session copy confirmation modal methods
  openSessionCopyConfirmation(): void {
    this.isSessionCopyConfirmationOpen = true;
    this.isSessionCopyInProgress = false;
    this.isSessionCopied = false;
    this.sessionCopyProgress = 0;
    this.sessionCopyStatusText = 'Ready to copy';
    this.sessionCopyError = null;
  }

  closeSessionCopyConfirmation(): void {
    this.isSessionCopyConfirmationOpen = false;
    this.isSessionCopyInProgress = false;
    this.isSessionCopied = false;
    this.sessionCopyProgress = 0;
    this.sessionCopyStatusText = 'Initializing...';
    this.sessionCopyError = null;
  }

  async confirmSessionCopy(): Promise<void> {
    if (!this.selectedSessionToShare || !this.currentUserId) {
      console.error('[SessionCopy] Missing session or user ID');
      this.sessionCopyError = 'Missing session or user information';
      return;
    }

    try {
      this.isSessionCopyInProgress = true;
      this.sessionCopyError = null;

      // Copy the session for current user
      const copiedSession = await this.imageStorage.copySessionForUser(
        this.selectedSessionToShare,
        this.currentUserId,
        (current: number, total: number, status: string) => {
          this.sessionCopyProgress = Math.round((current / total) * 100);
          this.sessionCopyStatusText = status;
        }
      );

      console.log('[SessionCopy] Session copied successfully:', copiedSession);
      
      this.isSessionCopyInProgress = false;
      this.isSessionCopied = true;
      this.sessionCopyStatusText = 'Session ready to share!';

      // Auto-send after a short delay
      setTimeout(() => {
        this.sendSessionToChatAfterCopy(copiedSession);
      }, 500);
    } catch (error) {
      console.error('[SessionCopy] Error copying session:', error);
      this.isSessionCopyInProgress = false;
      this.sessionCopyError = error instanceof Error ? error.message : 'Failed to copy session';
    }
  }

  private async sendSessionToChatAfterCopy(copiedSession: any): Promise<void> {
    if (!this.activeChat) {
      console.warn('[SessionCopy] No active chat');
      return;
    }

    try {
      const sessionMessage = {
        type: 'session',
        sessionId: copiedSession.id,
        sessionName: copiedSession.name,
        sessionCreatedAt: copiedSession.created,
        text: `Shared session: ${copiedSession.name}`
      };

      // Send the message through the chat service
      await this.sendMessage();
      this.closeSessionCopyConfirmation();
      this.closeSessionShareModal();
      console.log('[SessionCopy] Session sent to chat:', sessionMessage);
    } catch (error) {
      console.error('[SessionCopy] Failed to send session to chat:', error);
      this.sessionCopyError = 'Session copied but failed to send to chat';
    }
  }

  getFilteredShareSessions(): SessionImage[] {
    let filtered = [...this.sessions];

    // Apply search filter
    if (this.sessionShareSearchTerm.trim()) {
      const term = this.sessionShareSearchTerm.toLowerCase();
      filtered = filtered.filter(
        session => (session.name || '').toLowerCase().includes(term)
      );
    }

    // Apply sort
    switch (this.shareModalSort) {
      case 'time-newest':
        filtered.sort((a, b) => {
          const timeA = this.resolveTimestampToMillis(a.createdAt);
          const timeB = this.resolveTimestampToMillis(b.createdAt);
          return timeB - timeA;
        });
        break;
      case 'time-oldest':
        filtered.sort((a, b) => {
          const timeA = this.resolveTimestampToMillis(a.createdAt);
          const timeB = this.resolveTimestampToMillis(b.createdAt);
          return timeA - timeB;
        });
        break;
      case 'images-most':
        filtered.sort((a, b) => (b.imageUrls?.length || 0) - (a.imageUrls?.length || 0));
        break;
      case 'images-least':
        filtered.sort((a, b) => (a.imageUrls?.length || 0) - (b.imageUrls?.length || 0));
        break;
    }

    return filtered;
  }

  // --- Map Bottom Sheet Methods ---
  toggleMapBottomSheet(): void {
    this.isMapBottomSheetActive = !this.isMapBottomSheetActive;
  }

  onMapSheetDragStart(event: MouseEvent | TouchEvent): void {
    // Drag handling logic for map bottom sheet
    event.preventDefault();
  }

  openMapMarkerBottomSheet(markerData: any): void {
    this.selectedMapEngineer = markerData;
    this.isMapBottomSheetActive = true;
    this.mapSheetViewMode = 'detail';
  }

  openChatFromMapSheet(event: MouseEvent): void {
    event.preventDefault();
    if (this.selectedMapEngineer) {
      this.openChatWithUserFromMap(this.selectedMapEngineer);
    }
  }

  openMapSheetEngineerDetail(engineer: any, event?: Event): void {
    if (event) event.preventDefault();
    this.selectedMapEngineer = engineer;
    this.mapSheetViewMode = 'detail';
  }

  backToMapSheetList(event?: Event): void {
    if (event) event.preventDefault();
    this.mapSheetViewMode = 'list';
  }

  getMapSheetEngineerName(engineer: any): string {
    return engineer?.firstName && engineer?.lastName
      ? `${engineer.firstName} ${engineer.lastName}`
      : engineer?.name || 'Unknown';
  }

  getMapSheetEngineerSubtitle(engineer: any): string {
    return engineer?.address || engineer?.markerPayload?.address || 'Office Address';
  }

  getMapSheetEngineerDistanceLabel(engineer: any): string {
    if (engineer?.distanceFromCenterMeters !== undefined) {
      const meters = engineer.distanceFromCenterMeters;
      if (meters < 1000) {
        return `${Math.round(meters)}m`;
      }
      return `${(meters / 1000).toFixed(1)}km`;
    }
    return '★ 4.0 · Office Address';
  }

  getMapSheetEngineerInitials(engineer: any): string {
    const name = this.getMapSheetEngineerName(engineer);
    return name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
  }

  // --- Radius Selection Methods ---
  openRadiusSelectionOverlay(): void {
    this.isRadiusSelectionOverlayOpen = true;
  }

  closeRadiusSelectionOverlay(): void {
    this.isRadiusSelectionOverlayOpen = false;
  }

  confirmRadiusSelection(): void {
    this.isRadiusSelectionOverlayOpen = false;
    console.log('[NetworkPanel] Radius selection confirmed:', this.selectedRadiusHalfSideMeters);
  }

  // --- Offline Mode Methods ---
  toggleOfflineMode(): void {
    this.offlineModeEnabled = !this.offlineModeEnabled;
    console.log('[NetworkPanel] Offline mode toggled:', this.offlineModeEnabled);
  }

  async downloadVisibleMapAreaOffline(): Promise<void> {
    this.offlineDownloadInProgress = true;
    this.offlineDownloadStatusText = 'Starting download...';
    console.log('[NetworkPanel] Downloading visible map area offline...');
    try {
      // Placeholder for actual download logic
      await new Promise(resolve => setTimeout(resolve, 1000));
      this.offlineDownloadStatusText = 'Download completed.';
      this.offlineDownloadProgressPct = 100;
    } catch (error) {
      console.error('[NetworkPanel] Offline download failed:', error);
      this.offlineDownloadStatusText = 'Download failed.';
    } finally {
      this.offlineDownloadInProgress = false;
    }
  }

  async clearOfflineMapCache(): Promise<void> {
    console.log('[NetworkPanel] Clearing offline map cache...');
    this.downloadedOfflineAreas = [];
    this.offlineDownloadStatusText = 'Cache cleared.';
  }

  getMapBootstrapToneIcon(): string {
    switch (this.mapBootstrapStatusTone) {
      case 'loading':
        return 'hourglass';
      case 'success':
        return 'checkmark-circle';
      case 'offline':
        return 'cloud-offline';
      case 'warning':
        return 'warning';
      default:
        return 'help-circle';
    }
  }

  onMapEngineerSelected(engineer: any): void {
    this.selectedMapEngineer = engineer;
    this.mapSheetAggregatedEngineers = [engineer];
    this.isMapBottomSheetActive = true;
    this.mapSheetViewMode = 'detail';
    this.mapBootstrapStatusVisible = true;
    this.mapBootstrapStatusText = 'Loaded 1 local marker(s).';
    this.mapBootstrapStatusTone = 'success';
  }

  /**
   * Handle chat initiation from map - triggered when user clicks "Chat" button on engineer
   */
  onMapChatInitiated(event: { engineer: any; markerData: any }): void {
    console.log('[UserDashboardPage] Chat initiated from map:', event);
    
    if (!event.engineer || !event.engineer.id) {
      console.warn('[UserDashboardPage] Invalid engineer data for chat');
      return;
    }

    // Use existing chat infrastructure
    void this.openChatWithUser({
      id: event.engineer.id,
      firstName: event.engineer.firstName,
      lastName: event.engineer.lastName,
      email: event.engineer.email,
      role: 'engineer'
    });

    // Switch to chat panel
    this.setPanel('chat');

    // Close the map sheet
    this.isMapBottomSheetActive = false;

    console.log('[UserDashboardPage] Chat initialized with engineer:', {
      engineerName: `${event.engineer.firstName || ''} ${event.engineer.lastName || ''}`.trim(),
      location: event.markerData?.payload?.address,
      distance: event.markerData?.distanceFromCenterMeters
    });
  }

  /**
   * Subscribe to messages for active chat
   */
  private subscribeToMessages(): void {
    if (!this.currentChatId) {
      console.warn('[UserDashboardPage] No chat ID for subscription');
      return;
    }

    try {
      this.messagesSub?.unsubscribe();
    } catch {}

    this.messagesSub = this.chatService.getMessages(this.currentChatId).subscribe(
      (msgs) => {
        this.messages = msgs || [];
        console.log('[UserDashboardPage] Messages loaded:', this.messages.length);
      },
      (error) => {
        console.error('[UserDashboardPage] Error loading messages:', error);
        this.messages = [];
      }
    );
  }

  @ViewChild('messagesContainer') private messagesContainer?: ElementRef<HTMLElement>;

  constructor(private firestore: Firestore, private chatService: ChatService, public auth3: Auth3Service, private imageStorage: ImageStorage) {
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

    // Session images observable from BehaviorSubject
    this.sessionImages$ = this.sessionImages.asObservable().pipe(
      tap({
        next: (sessions) => {
          console.log('[DashboardPage] sessionImages$ updated:', sessions);
        },
        error: (err) => {
          console.error('[DashboardPage] sessionImages$ error:', err);
        }
      })
    );

    // Initialize with empty observable - will be set up in ngOnInit with user-scoped path
    this.sessionAssets$ = of([]);

    // derive engineers-only stream and filtered view based on search term
    this.engineers$ = this.userProfiles$.pipe(
      map((users) => (users || []).filter((u) => (u.role || '').toString().toLowerCase() === 'engineer'))
    );

    this.filteredEngineers$ = combineLatest([this.engineers$, this.searchTerm$]).pipe(
      map(([engineers, term]) => {
        const q = (term || '').trim().toLowerCase();
        if (!q) {
          return (engineers && engineers.length) ? engineers : this.placeholderUsers;
        }

        return (engineers || []).filter((u) => {
          const fn = (u.firstName || '').toLowerCase();
          const ln = (u.lastName || '').toLowerCase();
          const em = (u.email || '').toLowerCase();
          const full = `${fn} ${ln}`.trim();
          return full.includes(q) || fn.includes(q) || ln.includes(q) || em.includes(q);
        });
      })
    );

  }

  async ngOnInit() {
    try {
      this.userProfile = await this.auth3.getUserProfile();
      console.log('[DashboardPage] User profile loaded:', this.userProfile);
    } catch (e) {
      this.userProfile = null;
      console.error(' Error [DashboardPage] User profile loaded:', this.userProfile);
    }

    const currentUser = this.auth3.getCurrentUser();
    if (!currentUser) return;

    // Store current user ID for session image filtering
    this.currentUserId = currentUser.uid;
    console.log('[DashboardPage] Current User Profile:', this.userProfile);
    console.log('[DashboardPage] Current User ID:', this.currentUserId);

    // Set up user-scoped images observable from user's subcollection
    const imagesRef = collection(this.firestore, 'users', currentUser.uid, 'images');
    this.sessionAssets$ = (collectionData(imagesRef, { idField: 'id' }) as Observable<SessionImageAsset[]>).pipe(
      tap({
        next: (assets) => {
          console.log('[DashboardPage] user images collection loaded:', assets);
          if (!assets.length) {
            console.warn('[DashboardPage] user images collection is empty.');
          }
        },
        error: (err) => {
          console.error('[DashboardPage] user images collection load failed:', err);
        }
      })
    );

    this.loadCurrentUserOfficeMarkers(currentUser.uid);
    this.loadUserChats(currentUser.uid);
    await this.loadSessions();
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

  private composeUserDisplayName(user: Partial<UserProfile> | null | undefined): string {
    if (!user) {
      return '';
    }

    const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
    return fullName || user.email || '';
  }

  private resolveTimestampToMillis(timestamp: any): number {
    if (!timestamp) {
      return 0;
    }

    if (typeof timestamp?.toMillis === 'function') {
      return timestamp.toMillis();
    }

    if (typeof timestamp?.seconds === 'number') {
      return timestamp.seconds * 1000;
    }

    if (timestamp instanceof Date) {
      return timestamp.getTime();
    }

    if (typeof timestamp === 'number') {
      return timestamp;
    }

    if (typeof timestamp === 'string') {
      const parsed = new Date(timestamp).getTime();
      return Number.isNaN(parsed) ? 0 : parsed;
    }

    return 0;
  }

  private async hydrateChatsForDisplay(rawChats: Chat[], currentUid: string): Promise<Chat[]> {
    const hydratedChats = await Promise.all(
      (rawChats || []).map(async (chat) => {
        const otherUserId = (chat.participants || []).find((participantId) => participantId !== currentUid) || '';
        let chatName = (chat.name || '').trim();

        if (!chatName && otherUserId) {
          try {
            const otherParticipant = await this.chatService.getOtherParticipant(chat.chatId, currentUid);
            chatName = this.composeUserDisplayName(otherParticipant) || otherParticipant?.name || otherUserId;
          } catch {
            chatName = otherUserId;
          }
        }

        return {
          ...chat,
          name: chatName || chat.chatId,
        };
      })
    );

    return hydratedChats.sort(
      (a, b) => this.resolveTimestampToMillis(b.timestamp) - this.resolveTimestampToMillis(a.timestamp)
    );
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

  // Session search and filter methods
  onSessionSearchChange(value: string): void {
    this.sessionSearchTerm = value.toLowerCase();
  }

  openSessionFilterOverlay(): void {
    this.isSessionFilterOverlayOpen = true;
  }

  closeSessionFilterOverlay(): void {
    this.isSessionFilterOverlayOpen = false;
  }

  resetSessionFilters(): void {
    this.sessionFilters = {
      createdBy: '',
      dateFrom: '',
      dateTo: ''
    };
    this.sessionSearchTerm = '';
  }

  getFilteredAndSearchedSessions(sessions: SessionImage[]): SessionImage[] {
    return sessions.filter((session) => {
      // Search by name or created by
      const searchMatch = !this.sessionSearchTerm || 
        (session.name?.toLowerCase().includes(this.sessionSearchTerm)) ||
        (session.createdBy?.toLowerCase().includes(this.sessionSearchTerm));

      // Filter by creator
      const createdByMatch = !this.sessionFilters.createdBy ||
        session.createdBy?.toLowerCase().includes(this.sessionFilters.createdBy.toLowerCase());

      // Filter by date range
      let dateMatch = true;
      if (this.sessionFilters.dateFrom || this.sessionFilters.dateTo) {
        const sessionDate = session.createdAt instanceof Date 
          ? session.createdAt 
          : new Date(session.createdAt as string);
        
        if (this.sessionFilters.dateFrom) {
          const fromDate = new Date(this.sessionFilters.dateFrom);
          dateMatch = dateMatch && sessionDate >= fromDate;
        }
        
        if (this.sessionFilters.dateTo) {
          const toDate = new Date(this.sessionFilters.dateTo);
          dateMatch = dateMatch && sessionDate <= toDate;
        }
      }

      return searchMatch && createdByMatch && dateMatch;
    });
  }

  onSearch(value: string) {
    const v = (value || '').toString();
    this.searchTerm$.next(v);
    this.searchActive = !!v.trim();
  }

  onSearchFocus() {
    this.searchActive = true;
  }

  onMessageDraftChange(value: string): void {
    const draft = (value || '').toString();
    this.messageText = draft;
    const hasDraft = draft.trim().length > 0;

    if (this.typingDebounceTimeoutId) {
      clearTimeout(this.typingDebounceTimeoutId);
    }

    this.typingDebounceTimeoutId = setTimeout(() => {
      this.updateTypingState(hasDraft).catch((error) => {
        console.warn('[DashboardPage] Debounced typing update failed:', error);
      });
    }, hasDraft ? this.typingDebounceMs : 0);
  }

  onMessageInputBlur(): void {
    this.updateTypingState(false).catch((error) => {
      console.warn('[DashboardPage] Failed to clear typing state on blur:', error);
    });
  }

  isMessageDelivered(message: Message): boolean {
    return Boolean(message?.deliveredAt || message?.timestamp);
  }

  getMessageStatusLabel(message: Message): 'Sent' | 'Delivered' | 'Read' {
    if (message?.isRead) {
      return 'Read';
    }

    if (this.isMessageDelivered(message)) {
      return 'Delivered';
    }

    return 'Sent';
  }

  closeChatView() {
    // If search is active, clear it and return to default sidebar layout.
    if (this.searchActive) {
      this.searchTerm$.next('');
      this.searchActive = false;
      return;
    }

    // otherwise close the chat panel
    this.setPanel('network');
  }

  private loadUserChats(currentUid?: string) {
    const uid = currentUid || this.auth3.getCurrentUser()?.uid || null;
    if (!uid) return;

    try { this.chatsSub?.unsubscribe(); } catch {}

    this.chatsSub = this.chatService.getUserChats(uid).subscribe((rawChats) => {
      this.hydrateChatsForDisplay(rawChats || [], uid)
        .then((hydratedChats) => {
          this.chats = hydratedChats;
        })
        .catch((error) => {
          console.warn('[DashboardPage] failed to hydrate chat previews:', error);
          this.chats = (rawChats || []).map((chat) => ({
            ...chat,
            name: chat.name || chat.chatId,
          }));
        });
    });
  }

  async openChatFromList(chat: Chat) {
    if (!chat || !chat.chatId) return;
    this.currentChatId = chat.chatId;

    // attempt to resolve other participant for display
    const uid = this.auth3.getCurrentUser()?.uid || '';
    const other = (chat.participants || []).find((p) => p !== uid) || null;
    if (other) {
      try {
        const userDoc = await getDoc(doc(this.firestore, 'users', other));
        const data = userDoc.exists() ? (userDoc.data() as any) : null;
        const resolvedName = data ? `${data.firstName || ''} ${data.lastName || ''}`.trim() : '';
        this.activeChat = { id: other, name: resolvedName || chat.name || other };
      } catch (e) {
        this.activeChat = { id: other, name: chat.name || other };
      }
    }

    if (this.messagesSub) this.messagesSub.unsubscribe();
    if (this.presenceSub) this.presenceSub.unsubscribe();
    if (this.typingSub) this.typingSub.unsubscribe();
    this.isOtherUserTyping = false;

    this.messagesSub = this.chatService.getMessages(this.currentChatId).subscribe(async (msgs) => {
      this.messages = msgs || [];
      // scroll and mark as read for incoming messages
      setTimeout(() => this.scrollToBottom(), 50);
      const uid = this.auth3.getCurrentUser()?.uid || '';
      if (this.currentChatId && uid) {
        const unread = this.messages.filter((msg) => !msg.isRead && msg.senderId !== uid && !!msg.id);
        for (const msg of unread) {
          try {
            await this.chatService.markMessageAsRead(this.currentChatId, msg.id!);
          } catch (e) {
            console.warn('[DashboardPage] markMessageAsRead failed', e);
          }
        }
      }
    });

    if (this.currentChatId && uid) {
      this.subscribeToTypingState(this.currentChatId, uid);
    }

    // observe presence of other participant
    if (other) {
      this.presenceSub = this.chatService.observeUserPresence(other).subscribe((p) => {
        this.activeChatPresence = p || null;
      });
    }
  }

  async openChatWithUser(user: UserProfile) {
    const currentUid = this.auth3.getCurrentUser()?.uid || '';
    if (!currentUid) return;
    if (!user?.id) {
      console.warn('[DashboardPage] cannot start chat: user has no id', user);
      return;
    }

    const chat = await this.chatService.createOrEnsureChat(currentUid, user.id || '');
    await this.openChatFromList(chat);
    this.activeChat = { id: user.id, name: this.getFullName(user) };
    // observe presence for this user
    if (user.id) {
      if (this.presenceSub) this.presenceSub.unsubscribe();
      this.presenceSub = this.chatService.observeUserPresence(user.id).subscribe((p) => {
        this.activeChatPresence = p || null;
      });
    }
    // set self presence online
    const self = this.auth3.getCurrentUser()?.uid || '';
    if (self) this.chatService.setUserPresence(self, true).catch(() => {});
  }

  async openChatWithUserFromMap(engineer: Partial<UserProfile>): Promise<void> {
    if (!engineer?.id) {
      console.warn('[DashboardPage] cannot open chat from map: selected engineer has no id', engineer);
      return;
    }

    this.setPanel('chat');
    this.searchTerm$.next('');
    this.searchActive = false;

    await this.openChatWithUser({
      id: engineer.id,
      firstName: engineer.firstName,
      lastName: engineer.lastName,
      email: engineer.email,
      role: 'engineer'
    });
  }

  async sendMessage(event?: Event) {
    if (event) event.preventDefault();
    const text = (this.messageText || '').trim();
    if (!text || !this.currentChatId) return;
    const senderId = this.auth3.getCurrentUser()?.uid || '';
    if (!senderId) return;
    try {
      if (this.typingDebounceTimeoutId) {
        clearTimeout(this.typingDebounceTimeoutId);
        this.typingDebounceTimeoutId = undefined;
      }
      await this.updateTypingState(false);
      await this.chatService.sendMessage(this.currentChatId, { senderId, text });
      this.messageText = '';
      setTimeout(() => this.scrollToBottom(), 50);
    } catch (e) {
      console.error('[DashboardPage] sendMessage failed', e);
    }
  }

  private subscribeToTypingState(chatId: string, currentUid: string): void {
    try { this.typingSub?.unsubscribe(); } catch {}

    this.typingSub = this.chatService.observeTyping(chatId).subscribe((typingStates: TypingState[]) => {
      this.isOtherUserTyping = (typingStates || []).some(
        (state) => state.userId !== currentUid && state.isTyping
      );
    });
  }

  private async updateTypingState(isTyping: boolean): Promise<void> {
    const chatId = this.currentChatId;
    const currentUid = this.auth3.getCurrentUser()?.uid || '';
    if (!chatId || !currentUid) return;

    try {
      await this.chatService.setTypingState(chatId, currentUid, isTyping);
    } catch (error) {
      console.warn('[DashboardPage] Unable to update typing state:', error);
    }
  }

  private async resetTypingStateForCurrentUser(): Promise<void> {
    if (this.typingDebounceTimeoutId) {
      clearTimeout(this.typingDebounceTimeoutId);
      this.typingDebounceTimeoutId = undefined;
    }

    await this.updateTypingState(false);
    this.isOtherUserTyping = false;
  }

  ngOnDestroy(): void {
    try { this.chatsSub?.unsubscribe(); } catch {}
    try { this.messagesSub?.unsubscribe(); } catch {}
    try { this.presenceSub?.unsubscribe(); } catch {}
    this.resetTypingStateForCurrentUser().catch(() => {});
    try { this.typingSub?.unsubscribe(); } catch {}
    this.typingSub = undefined;
    if (this.typingDebounceTimeoutId) {
      clearTimeout(this.typingDebounceTimeoutId);
      this.typingDebounceTimeoutId = undefined;
    }
    // set self offline
    try {
      const self = this.auth3.getCurrentUser()?.uid || '';
      if (self) this.chatService.setUserPresence(self, false).catch(() => {});
    } catch {}
  }

  private scrollToBottom() {
    try {
      const el = this.messagesContainer?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    } catch (e) {
      // ignore
    }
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

  setPanel(panel: 'network' | 'accounts' | 'pending' | 'chat' | 'unread' | 'sessions' | 'map' | 'officeLocation' | 'sessionImage') {
    this.activePanel = panel;
    if (panel !== 'chat') {
      this.activeChat = null; // Clear active chat when switching panels
    }
    if (panel !== 'sessions' && panel !== 'sessionImage') {
      this.clearSelectedSession();
    }
    if (panel !== 'sessionImage') {
      this.selectedSessionImage = null;
    }
    if (panel !== 'pending') {
      this.clearSelectedPendingAccount();
    }
    
    // Load session images when switching to sessionImage panel
    if (panel === 'sessionImage') {
      this.loadAllSessionImagesWithS3();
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

  // ==================== Session Management Methods ====================

  /**
   * Load sessions from Firestore for the current user
   */
  async loadSessions(): Promise<void> {
    try {
      const currentUser = this.auth3.getCurrentUser();
      if (!currentUser) return;

      const userId = currentUser.uid;
      
      // Query sessions from user's subcollection
      const sessionsRef = collection(this.firestore, 'users', userId, 'sessions');
      const querySnapshot = await getDocs(sessionsRef);
      const sessions: any[] = [];

      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data() as any;
        
        sessions.push({
          id: docSnap.id,
          name: data['name'] || `Session ${docSnap.id.substring(0, 8)}`,
          created: data['created'] ? (data['created'] instanceof Timestamp ? data['created'].toDate() : new Date(data['created'])) : new Date(),
          userId: data['userId'] || userId,
          createdBy: data['createdBy'] || 'Unknown',
          type: data['type'] || 'user',
          imageKeys: data['imageKeys'] || [],
        });
      });

      this.sessions = sessions;
      this.sessionImages.next(sessions); // Update the BehaviorSubject
      this.sortSessions(this.currentSort);
      console.log('[DashboardPage] Sessions loaded successfully:', this.sessions);
    } catch (error) {
      console.error('[DashboardPage] loadSessions error:', error);
    }
  }

  /**
   * Get image count for a session
   */
  getSessionImageCount(session: any): number {
    return session.imageKeys?.length || 0;
  }

  /**
   * Sort sessions based on criteria
   */
  sortSessions(sortType: 'time-newest' | 'time-oldest' | 'images-most' | 'images-least'): void {
    this.currentSort = sortType;

    switch (sortType) {
      case 'time-newest':
        this.sessions.sort((a, b) => {
          const dateA = a.created instanceof Date ? a.created.getTime() : new Date(a.created).getTime();
          const dateB = b.created instanceof Date ? b.created.getTime() : new Date(b.created).getTime();
          return dateB - dateA;
        });
        break;
      case 'time-oldest':
        this.sessions.sort((a, b) => {
          const dateA = a.created instanceof Date ? a.created.getTime() : new Date(a.created).getTime();
          const dateB = b.created instanceof Date ? b.created.getTime() : new Date(b.created).getTime();
          return dateA - dateB;
        });
        break;
      case 'images-most':
        this.sessions.sort((a, b) => (b.imageKeys?.length || 0) - (a.imageKeys?.length || 0));
        break;
      case 'images-least':
        this.sessions.sort((a, b) => (a.imageKeys?.length || 0) - (b.imageKeys?.length || 0));
        break;
    }
  }

  /**
   * Show sort overlay
   */
  showSortOverlay(): void {
    this.isSortOverlayOpen = true;
  }

  /**
   * Close sort overlay
   */
  closeSortOverlay(): void {
    this.isSortOverlayOpen = false;
  }

  /**
   * Delete a session
   */
  async deleteSession(session: any): Promise<void> {
    try {
      const currentUser = this.auth3.getCurrentUser();
      if (!currentUser) return;

      const userId = currentUser.uid;
      
      // Delete from user's sessions subcollection
      const sessionRef = doc(this.firestore, 'users', userId, 'sessions', session.id);
      await deleteDoc(sessionRef);

      // Remove from local list
      const index = this.sessions.findIndex((s) => s.id === session.id);
      if (index !== -1) {
        this.sessions.splice(index, 1);
      }

      console.log('[DashboardPage] Session deleted:', session.id);
    } catch (error) {
      console.error('[DashboardPage] Failed to delete session:', error);
    }
  }

  /**
   * Load session images as assets
   */
  async loadSessionImages(sessionId: string): Promise<SessionImageAsset[]> {
    try {
      const currentUser = this.auth3.getCurrentUser();
      if (!currentUser) return [];

      // Query images from root images collection where sessionId matches
      const imagesRef = collection(this.firestore, 'images');
      const q = query(
        imagesRef,
        where('sessionId', '==', sessionId)
      );

      const querySnapshot = await getDocs(q);
      const images: SessionImageAsset[] = [];

      querySnapshot.forEach((docSnap) => {
        images.push({
          id: docSnap.id,
          ...docSnap.data(),
        } as SessionImageAsset);
      });

      return images;
    } catch (error) {
      console.error('[DashboardPage] Failed to load session images:', error);
      return [];
    }
  }

  /**
   * Load all sessions with their images and S3 data for the current user
   * Organizes sessions and their related images from Firestore and S3
   */
  async loadAllSessionImagesWithS3(): Promise<void> {
    try {
      this.isSessionImageCollectionLoading = true;
      this.sessionImageCollectionError = null;
      this.sessionImageCollection = [];

      const currentUser = this.auth3.getCurrentUser();
      if (!currentUser) {
        this.sessionImageCollectionError = 'No authenticated user found';
        console.error('[loadAllSessionImagesWithS3] No user authenticated');
        return;
      }

      const userId = currentUser.uid;
      console.log('[loadAllSessionImagesWithS3] Loading sessions for user:', userId);

      // Load all sessions for current user from subcollection
      const sessionsRef = collection(this.firestore, 'users', userId, 'sessions');
      const sessionsSnapshot = await getDocs(sessionsRef);

      if (sessionsSnapshot.empty) {
        console.log('[loadAllSessionImagesWithS3] No sessions found for user');
        this.isSessionImageCollectionLoading = false;
        return;
      }

      console.log('[loadAllSessionImagesWithS3] Found', sessionsSnapshot.docs.length, 'sessions');

      // For each session, fetch its images from root sessionsImages collection
      for (const sessionDoc of sessionsSnapshot.docs) {
        const session = {
          id: sessionDoc.id,
          ...sessionDoc.data(),
        };

        console.log('[loadAllSessionImagesWithS3] Processing session:', session.id);

        // Fetch images for this session from root-level sessionsImages collection
        const sessionImages: SessionImageAsset[] = [];

        // Query images by sessionId from root sessionsImages collection
        const sessionsImagesRef = collection(this.firestore, 'sessionsImages');
        const imageQuery = query(
          sessionsImagesRef,
          where('sessionId', '==', session.id),
          where('userId', '==', userId)
        );
        const imagesSnapshot = await getDocs(imageQuery);

        console.log('[loadAllSessionImagesWithS3] Found', imagesSnapshot.docs.length, 'images for session:', session.id);

        // Process each image and fetch S3 data
        for (let i = 0; i < imagesSnapshot.docs.length; i++) {
          const imageDoc = imagesSnapshot.docs[i];
          const imageData = imageDoc.data() as any;

          // Fetch S3 image if originalS3Key is available
          let imageUrl: string | null = '';
          if (imageData.originalS3Key) {
            try {
              imageUrl = await this.imageStorage.fetchS3ObjectAsDataUrl(imageData.originalS3Key);
              console.log('[loadAllSessionImagesWithS3] Fetched S3 image:', imageData.originalS3Key);
            } catch (error) {
              console.error('[loadAllSessionImagesWithS3] Error fetching S3 image:', error);
            }
          }

          const sessionImageAsset: SessionImageAsset = {
            id: imageDoc.id,
            sessionId: session.id,
            fileName: imageData.filename || imageData.fileName || '',
            filename: imageData.filename || imageData.fileName || '',
            name: imageData.name || imageData.originalName || 'Image',
            originalName: imageData.originalName || '',
            imageUrl: imageUrl,
            imageUrls: imageUrl ? [imageUrl] : [],
            originalUrl: imageData.originalS3Url || '',
            ...imageData,
          };

          sessionImages.push(sessionImageAsset);
        }

        // Add to collection
        this.sessionImageCollection.push({
          session: session,
          images: sessionImages,
        });
      }

      console.log('[loadAllSessionImagesWithS3] Loaded', this.sessionImageCollection.length, 'sessions with images');
      this.isSessionImageCollectionLoading = false;
    } catch (error) {
      console.error('[loadAllSessionImagesWithS3] Error:', error);
      this.sessionImageCollectionError = 'Failed to load session images';
      this.isSessionImageCollectionLoading = false;
    }
  }

  /**
   * Navigate to session image view
   */
  viewSessionImages(session: SessionImage): void {
    if (!session.id) return;
    this.selectedSessionImage = null; // Reset selected image
    this.setPanel('sessionImage');
    console.log('[DashboardPage] Viewing images for session:', session.id);
  }

  /**
   * Get images for the selected session filtered by userId
   */
  getSessionImagesForViewing(sessionAssets: SessionImageAsset[]): SessionImageAsset[] {
    if (!this.selectedSession?.id || !this.currentUserId) return [];
    
    const userId = this.currentUserId; // Non-null assertion for use in filter
    
    return sessionAssets.filter((image) => {
      // Filter by sessionId
      if (image.sessionId !== this.selectedSession?.id) return false;
      
      // Filter by userId - check if filename contains the userId
      const filename = image.fileName || image.filename || image.name || '';
      const hasUserIdMatch = filename.includes(`userId:${userId}`) || filename.includes(userId);
      
      console.log('[DashboardPage] Image filename:', filename, 'Has userId match:', hasUserIdMatch);
      return hasUserIdMatch;
    });
  }

  /**
   * Select an image to view its metadata
   */
  selectSessionImageForMetadata(image: SessionImageAsset): void {
    this.selectedSessionImage = image;
    console.log('[DashboardPage] Selected image for metadata:', image);
  }

  /**
   * Get display title for a session
   */
  getSessionCollectionTitle(session: any): string {
    return session?.name || 'Untitled Session';
  }

  /**
   * Get display date for a session
   */
  getSessionCollectionDate(session: any): string {
    if (!session?.created) return 'Unknown Date';
    const date = new Date(session.created);
    return date.toLocaleDateString();
  }

  /**
   * Get session creator info
   */
  getSessionCollectionCreator(session: any): string {
    return session?.createdBy || session?.userId || 'Unknown';
  }

  /**
   * Get image count for a session in the collection
   */
  getSessionCollectionImageCount(images: SessionImageAsset[]): number {
    return images?.length || 0;
  }

  /**
   * Go back from session image view
   */
  backToSessions(): void {
    this.selectedSessionImage = null;
    this.setPanel('sessions');
  }

}

