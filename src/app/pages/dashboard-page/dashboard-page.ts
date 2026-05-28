import { Component, OnInit, OnDestroy, ChangeDetectorRef, Inject, Injector, runInInjectionContext, ViewChild, ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Firestore, collection, collectionData, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { Observable, map, of, tap, from, switchMap, catchError, firstValueFrom, BehaviorSubject, Subscription } from 'rxjs';
import { Timestamp } from 'firebase/firestore';
import { Auth3Service } from '../../services/auth3';
import { ImageStorage, StoredImage } from '../../services/image-storage';
import { DashboardMapCoordinates } from '../../components/dashboard-leaflet-map/dashboard-leaflet-map';
import { ChatService, Chat, Message, TypingState } from '../../services/chat.service';

type UserProfile = {
  id?: string;
  userID?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  engineeringID?: string;
  role?: string;
  isAdmin?: boolean | string;
  createdAt?: Timestamp | Date | string | null;
  status?: boolean | string;
  isSoftDeleted?: boolean;
  softDeletedAt?: Timestamp | Date | string | null;
  softDeletedBy?: string;
};

type PendingAccount = {
  id?: string;
  userID?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  engineerId?: string;
  prcNumber?: string;
  phoneNumber?: string;
  officeAddress?: string;
  location?: string;
  officeLocation?: { latitude: number | null; longitude: number | null };
  role?: string;
  accountType?: string;
  createdAt?: Timestamp | Date | string | null;
  status?: boolean | string;
};

type PendingOfficeLocation = {
  id?: string;
  userID?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  engineerId?: string;
  prcNumber?: string;
  phoneNumber?: string;
  officeAddress?: string;
  location?: string;
  role?: string;
  accountType?: string;
  officeLocation?: {
    latitude: number | null;
    longitude: number | null;
  };
  // Legacy/alternate flattened coordinates that may appear on pending marker docs
  latitude?: number | null;
  longitude?: number | null;
  status?: string;
  createdAt?: Timestamp | Date | string | null;
};

type SessionImage = {
  id?: string;
  name?: string;
  imageKeys?: string[];
  createdAt?: Timestamp | Date | string | null;
  createdBy?: string;
  userId?: string;
  type?: 'engineer' | 'user';
  imageUrl?: string;
  imageUrls?: string[];
  images?: string[];
  originalUrl?: string;
  notes?: string;
  engineerCheckedSession?: boolean;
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
  storagePath?: string;
  storageUrl?: string;
  originalS3Url?: string;
  originalS3Key?: string;
  withBoxesStoragePath?: string;
  withBoxesStorageUrl?: string;
  withBoxesS3Url?: string;
  withBoxesS3Key?: string;
  original?: string | null;
  withBoxes?: string | null;
  prediction?: { type?: string; shape?: string; severity?: string } | null;
  correctedPrediction?: { type?: string; shape?: string; severity?: string } | null;
  rawPrediction?: { type?: string; shape?: string; severity?: string } | null;
  statusMessage?: string;
  notes?: string;
  engineerCheckedSession?: boolean;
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

type SessionOverviewMetric = 'shape' | 'type' | 'severity';

type SessionOverviewPredictionSource = 'raw' | 'corrected';

type SessionOverviewBreakdownItem = {
  label: string;
  count: number;
  percent: number;
  color: string;
};

@Component({
  selector: 'app-dashboard-page',
  standalone: false,
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.scss',
})
export class DashboardPage implements OnInit, OnDestroy {
  activePanel: 'accounts' | 'softDeletedAccounts' | 'pending' | 'sessions' | 'sessionImage' | 'officeLocation' | 'network' | 'allSessionImages' | 'chat' = 'accounts';
  activeSessionFilter: 'all' | 'engineer' | 'user' = 'all';
  requestedTimePlaceholder = 'Date and Time';
  isOfficeAdmin = false;
  currentUserId: string | null = null;
  isLoggedIn = false;
  userProfile: any = null;
  private latestUserProfiles: UserProfile[] = [];
  isUsersCollectionLoading = true;
  isSessionsCollectionLoading = true;
  userProfiles$: Observable<UserProfile[]>;
  activeUserProfiles$: Observable<UserProfile[]> = of([]);
  softDeletedUserProfiles$: Observable<UserProfile[]> = of([]);
  pendingAccounts$: Observable<PendingAccount[]>;
  sessionImages$!: Observable<SessionImage[]>;
  sessionAssets$!: Observable<SessionImageAsset[]>;
  userGalleryImages$: Observable<StoredImage[]> = of([]);
  officeMarkers$: Observable<UserOfficeLocationMarker[]> = of([]);
  isOfficeMarkersLoading = true;
  selectedSessionForImages: SessionImage | null = null;
  selectedSessionNotes = '';
  selectedSessionImage: SessionImageAsset | null = null;
  selectedSessionImages: SessionImageAsset[] = [];
  sessionImageDisplayMode: 'original' | 'withBoxes' = 'original';
  inspectionGalleryVisible = true;
  inspectionDropdownType = 'Horizontal';
  inspectionDropdownShape = 'Straight';
  inspectionDropdownSeverity = 'Minor';
  inspectionNotesExpanded = false;
  inspectionNotesText = '';
  readonly inspectionNotesMaxLength = 500;
  inspectionEngineerLookedSession = false;
  inspectionFormDisabled = true; // Set to true to disable textarea and engineer-session-toggle
  isSessionOverviewModalOpen = false;
  sessionOverviewMetric: SessionOverviewMetric = 'type';
  sessionOverviewPredictionSource: SessionOverviewPredictionSource = 'raw';
  readonly inspectionTypeOptions = ['Horizontal', 'Vertical', 'Diagonal', 'Network'];
  readonly inspectionShapeOptions = ['Straight', 'Curved', 'Jagged'];
  readonly inspectionSeverityOptions = ['Minor', 'Moderate', 'Severe'];
  isSessionPanelLoadingModalOpen = false;
  sessionPanelLoadingMessage = 'Loading session images...';
  selectedPendingAccount: PendingAccount | null = null;
  selectedAccountProfile: UserProfile | null = null;
  selectedAccountProfileUserId: string | null = null;
  showAccountProfileModal = false;
  accountProfileAdvancedOptionsOpen = false;
  isEditingProfile = false;
  accountEditForm = {
    firstName: '',
    lastName: '',
    email: '',
    engineeringID: '',
    role: ''
  };
  isSavingAccountProfile = false;
  softDeletedAccountDeletionStats = {
    userProfileRecords: 1,
    sessionRecords: 0,
    chatRecords: 0,
    locationRecords: 0,
    isLoading: false,
  };
  showPendingProfileModal = false;
  pendingProfileAdvancedOptionsOpen = false;
  selectedPendingAccountOfficeMarkers$: Observable<PendingOfficeLocation[]> = of([]);
  showRejectPendingConfirmModal = false;
  rejectPendingConfirmToggle = false;
  isRejectingPendingAccount = false;
  isFinalizingPendingAccount = false;
  pendingAccountFinalizationProgress = 0;
  pendingAccountFinalizationMessage = 'Initializing...';
  pendingAccountFinalizationStep: 'initializing' | 'registering' | 'migrating' | 'deleting-pending' | 'finalizing' | 'complete' = 'initializing';
  showAddOfficeModal = false;
  // Custom alert modal shown in place of browser alert
  showCustomAlert = false;
  customAlertMessage = '';
  showAddOfficeMapModal = false;
  // Location account modal for office markers
  showLocationAccountModal = false;
  selectedLocationAccountMarker: UserOfficeLocationMarker | null = null;
  isDeletingLocation = false;
  showHardDeletePrompt = false;
  hardDeleteConfirmed = false;
  hardDeleteTarget: UserProfile | null = null;
  isDeletingProfile = false;
  isHardDeletingProfile = false;
  hardDeleteProgress = 0;
  hardDeleteMessage = 'Initializing deletion...';
  hardDeleteStep: 'initializing' | 'deleting-locations' | 'deleting-sessions' | 'deleting-images' | 'deleting-account' | 'complete' = 'initializing';
  selectedOfficeUserId: string | null = null;
  selectedUserOfficeMarkers$: Observable<UserOfficeLocationMarker[]> = of([]);
  newOfficeForm = {
    locationName: '',
    address: '',
    contactInfo: '',
    availableTime: '',
    email: '',
    unavailableTime: ''
  };
  selectedOfficeCoordinates: DashboardMapCoordinates | null = null;
  showFilterModal = false;
  filters = {
    accountName: '',
    accountId: '',
    type: '',
    dateFrom: '',
    dateTo: ''
  };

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

  // Session management state
  currentSort: 'time-newest' | 'time-oldest' | 'images-most' | 'images-least' = 'time-newest';
  isSortOverlayOpen = false;
  sessionSearchTerm = '';
  isSessionFilterOverlayOpen = false;
  isSessionUserFilterOverlayOpen = false;
  sessionFilters = {
    createdBy: '',
    dateFrom: '',
    dateTo: '',
    userId: '',
    engineerCheckedSession: 'all' as 'all' | 'checked' | 'unchecked',
    notes: 'all' as 'all' | 'with-notes' | 'without-notes',
  };
  selectedSessionFilterUser: UserProfile | null = null;
  openSessionMenuId: string | null = null;
  sessionDeleteStatus: 'idle' | 'loading' | 'error' = 'idle';
  sessionDeleteErrorMessage = '';
  private sessionMenuElement: HTMLElement | null = null;
  private sessionMenuAnchorElement: HTMLElement | null = null;
  private sessionMenuCleanupFns: Array<() => void> = [];
  private readonly sessionMenuOffset = 10;
  private readonly sessionMenuMinViewportMargin = 12;
  private readonly sessionMenuWidth = 310;
  openChatMenuId: string | null = null;
  showChatDeleteConfirmModal = false;
  chatDeleteTarget: Chat | null = null;
  isDeletingChat = false;
  chatDeleteErrorMessage = '';
  userRole = 'user';
  isUserReadOnly = true;

  // Gallery image viewer modal state
  showGalleryImageModal = false;
  selectedGalleryImage: StoredImage | null = null;
  selectedGalleryImagePair: { original: StoredImage | null; withboxes: StoredImage | null } = { original: null, withboxes: null };
  galleryAllImages: StoredImage[] = [];
  galleryImageIsFavorite = false;

  // Gallery search and filter state
  gallerySearchTerm = '';
  isGallerySortOverlayOpen = false;
  isGalleryFilterOverlayOpen = false;
  isGalleryUserFilterOverlayOpen = false;
  gallerySortType: 'filename-az' | 'filename-za' | 'date-newest' | 'date-oldest' = 'date-newest';
  galleryImageDisplayMode: 'original' | 'withboxes' = 'original';
  galleryFilters = {
    filename: '',
    sessionId: '',
    userId: '',
    dateFrom: '',
    dateTo: ''
  };
  selectedGalleryFilterUser: UserProfile | null = null;
  isLoadingGalleryImages = false;

  // --- Chat Properties (Admin Monitoring) ---
  searchPlaceholder = 'Search messages';
  searchActive = false;
  showChatOverviewModal = false;
  chatOverviewParticipants: Array<{ id: string; name: string }> = [];
  chats: Chat[] = [];
  chatsSub?: Subscription;
  messages: Message[] = [];
  messagesSub?: Subscription;
  presenceSub?: Subscription;
  typingSub?: Subscription;
  currentChatId: string | null = null;
  currentChatParticipants: string[] = [];
  activeChat: { id?: string; name?: string; } | null = null;
  messageText = '';
  activeChatPresence: any = null;
  isOtherUserTyping = false;
  private typingDebounceTimeoutId?: ReturnType<typeof setTimeout>;
  private readonly typingDebounceMs = 220;
  private searchTerm$ = new BehaviorSubject<string>('');

  @ViewChild('messagesContainer') private messagesContainer?: ElementRef<HTMLElement>;

  originalDelteS3Key = false;
  withBoxesDelteS3Key = false;

  constructor(
    private firestore: Firestore,
    public auth3: Auth3Service,
    private imageStorage: ImageStorage,
    private cdr: ChangeDetectorRef,
    private chatService: ChatService,
    @Inject(DOCUMENT) private document: Document,
    private injector: Injector
  ) {
    const usersRef = collection(this.firestore, 'users');
    this.userProfiles$ = (collectionData(usersRef, { idField: 'id' }) as Observable<UserProfile[]>).pipe(
      tap({
        next: (users) => {
          this.isUsersCollectionLoading = false;
          this.latestUserProfiles = users || [];
          console.log('[DashboardPage] users collection loaded:', users);
          if (!users.length) {
            console.warn('[DashboardPage] users collection is empty.');
          }
        },
        error: (err) => {
          this.isUsersCollectionLoading = false;
          console.error('[DashboardPage] users collection load failed:', err);
        }
      })
    );
    this.activeUserProfiles$ = this.userProfiles$.pipe(
      map((users) => this.sortProfilesByCreatedAt((users || []).filter((user) => !user.isSoftDeleted)))
    );
    this.softDeletedUserProfiles$ = this.userProfiles$.pipe(
      map((users) => this.sortProfilesByCreatedAt((users || []).filter((user) => user.isSoftDeleted)))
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

    this.initializeSessionStreams();
  }

  private runInFirestoreContext<T>(operation: () => T): T {
    return runInInjectionContext(this.injector, operation);
  }

  private initializeSessionStreams(): void {
    // Load all sessions from global collection (admin view of all sessions)
    const sessionsRef = collection(this.firestore, 'sessionsImages');
    this.sessionImages$ = (collectionData(sessionsRef, { idField: 'id' }) as Observable<SessionImage[]>).pipe(
      tap({
        next: (sessions) => {
          this.isSessionsCollectionLoading = false;
          console.log('[DashboardPage] sessionsImages collection loaded:', sessions);
          if (!sessions.length) {
            console.warn('[DashboardPage] sessionsImages collection is empty.');
          }
        },
        error: (err) => {
          this.isSessionsCollectionLoading = false;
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

  ngOnInit() {
    // Load user profile from session storage first
    this.loadUserProfileFromSession();

    // If session profile not available, fetch from auth service
    if (!this.userProfile) {
      this.auth3.getUserProfile().then(profile => {
        this.userProfile = profile;
        console.log('[DashboardPage] User profile loaded from auth service:', this.userProfile);
        // Save to session storage for next load
        this.saveUserProfileToSession(this.userProfile);
      }).catch(e => {
        this.userProfile = null;
        console.error('[DashboardPage] Error loading user profile:', e);
      });
    }

    this.currentUserId = this.auth3.getCurrentUser()?.uid ?? null;
    this.isLoggedIn = !!this.currentUserId;
    console.log('[DashboardPage] isLoggedIn:', this.isLoggedIn);
    console.log('[DashboardPage] Current User ID:', this.currentUserId);
    this.loadCurrentUserOfficeMarkers();

    // Load all chats for admin monitoring
    this.loadAllChats();
  }

  ngOnDestroy(): void {
    this.closeSessionCardMenu();
    this.closeAccountProfileModal();
    // Clean up chat subscriptions
    this.chatsSub?.unsubscribe();
    this.messagesSub?.unsubscribe();
    this.presenceSub?.unsubscribe();
    this.typingSub?.unsubscribe();
    if (this.typingDebounceTimeoutId) {
      clearTimeout(this.typingDebounceTimeoutId);
    }
  }

  private async isCurrentUserAdmin(): Promise<boolean> {
    try {
      const userProfile = await this.auth3.getUserProfile();
      const role = (userProfile?.role || '').toString().trim().toLowerCase();
      return userProfile?.isAdmin === true || userProfile?.isAdmin === 'true' || role === 'admin' || role === 'administrator';
    } catch (error) {
      console.warn('[DashboardPage] Failed to check admin status:', error);
      return false;
    }
  }

  /**
   * Load user profile from session storage
   */
  loadUserProfileFromSession(): void {
    try {
      const profileData = sessionStorage.getItem('userProfile');
      const userId = sessionStorage.getItem('userId');
      
      if (profileData && userId) {
        this.userProfile = JSON.parse(profileData);
        this.currentUserId = userId;
        console.log('[DashboardPage] User profile loaded from session storage:', {
          userProfile: this.userProfile,
          userId: this.currentUserId
        });
      }
    } catch (e) {
      console.warn('[DashboardPage] Failed to load user profile from session storage:', e);
      this.userProfile = null;
      this.currentUserId = null;
    }
  }

  /**
   * Save user profile to session storage
   * @param profile User profile object
   */
  saveUserProfileToSession(profile: any): void {
    try {
      sessionStorage.setItem('userProfile', JSON.stringify(profile));
      console.log('[DashboardPage] User profile saved to session storage:', profile);
    } catch (e) {
      console.warn('[DashboardPage] Failed to save user profile to session storage:', e);
    }
  }

  get isOfficeFormComplete(): boolean {
    return [
      this.newOfficeForm.locationName,
      this.newOfficeForm.address,
      this.newOfficeForm.contactInfo,
      this.newOfficeForm.availableTime,
    ].every((value) => value.trim().length > 0);
  }

  get canSubmitOfficeForm(): boolean {
    const currentUserId = this.currentUserId ?? this.auth3.getCurrentUser()?.uid ?? null;
    const hasValidOwner = this.isOfficeAdmin
      ? !!(this.selectedOfficeUserId || currentUserId)
      : !!currentUserId;

    return this.isOfficeFormComplete && hasValidOwner;
  }

  getFullName(profile: UserProfile | any) {
    const firstName = profile?.firstName?.trim() || '';
    const lastName = profile?.lastName?.trim() || '';
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || 'Firstname And lastname';
  }

  getProfileInitials(profile: UserProfile | any): string {
    const firstName = profile?.firstName?.trim()?.[0] || '';
    const lastName = profile?.lastName?.trim()?.[0] || '';
    const emailInitial = profile?.email?.trim()?.[0] || '';
    const initials = `${firstName}${lastName}`.trim() || emailInitial;
    return initials.toUpperCase() || 'NA';
  }

  getDeletedAtTime(profile: any): Timestamp | Date | string | null | undefined {
    return profile?.softDeletedAt || profile?.createdAt;
  }

  getProfileDisplayRole(profile: UserProfile | null | undefined): string {
    if (!profile) {
      return 'User';
    }

    const role = profile.role?.trim();
    if (role) {
      return role;
    }

    return profile.isAdmin ? 'Administrator' : 'User';
  }

  /**
   * Toggle edit mode for account profile
   */
  toggleAccountProfileEditMode(): void {
    if (this.isEditingProfile) {
      this.isEditingProfile = false;
      return;
    }
    
    this.isEditingProfile = true;
    // Initialize form with current values
    this.accountEditForm = {
      firstName: this.selectedAccountProfile?.firstName || '',
      lastName: this.selectedAccountProfile?.lastName || '',
      email: this.selectedAccountProfile?.email || '',
      engineeringID: this.selectedAccountProfile?.engineeringID || '',
      role: this.selectedAccountProfile?.role || 'user'
    };
  }

  /**
   * Cancel profile edit mode
   */
  cancelAccountProfileEdit(): void {
    this.isEditingProfile = false;
    this.accountEditForm = {
      firstName: '',
      lastName: '',
      email: '',
      engineeringID: '',
      role: ''
    };
  }

  /**
   * Save account profile changes to Firestore
   */
  async saveAccountProfileChanges(): Promise<void> {
    if (!this.selectedAccountProfile?.userID && !this.selectedAccountProfile?.id) {
      console.error('[DashboardPage] No user ID found for profile update');
      return;
    }

    this.isSavingAccountProfile = true;
    try {
      const userId = this.selectedAccountProfile.userID || this.selectedAccountProfile.id;
      if (!userId) {
        console.error('[DashboardPage] User ID is not defined');
        return;
      }
      
      const updatePayload: any = {
        firstName: this.accountEditForm.firstName,
        lastName: this.accountEditForm.lastName,
        email: this.accountEditForm.email,
        role: this.accountEditForm.role
      };

      // Only include engineeringID if the role is engineer
      if (this.accountEditForm.role === 'engineer') {
        updatePayload.engineeringID = this.accountEditForm.engineeringID;
      }

      await updateDoc(doc(this.firestore, 'users', userId), updatePayload);
      
      // Update local reference
      if (this.selectedAccountProfile) {
        this.selectedAccountProfile.firstName = this.accountEditForm.firstName;
        this.selectedAccountProfile.lastName = this.accountEditForm.lastName;
        this.selectedAccountProfile.email = this.accountEditForm.email;
        this.selectedAccountProfile.role = this.accountEditForm.role;
        if (this.accountEditForm.role === 'engineer') {
          this.selectedAccountProfile.engineeringID = this.accountEditForm.engineeringID;
        }
      }
      
      console.log('[DashboardPage] Profile updated successfully');
      this.isEditingProfile = false;
      this.isSavingAccountProfile = false;
    } catch (err) {
      console.error('[DashboardPage] Failed to save profile changes:', err);
      this.isSavingAccountProfile = false;
    }
  }

  /**
   * Toggle admin status for account
   */
  async toggleAccountAdminStatus(event: any): Promise<void> {
    if (!this.selectedAccountProfile?.userID && !this.selectedAccountProfile?.id) {
      console.error('[DashboardPage] No user ID found for admin status update');
      return;
    }

    try {
      const userId = this.selectedAccountProfile.userID || this.selectedAccountProfile.id;
      if (!userId) {
        console.error('[DashboardPage] User ID is not defined');
        return;
      }
      
      const newAdminStatus = event.target.checked;
      
      await updateDoc(doc(this.firestore, 'users', userId), {
        isAdmin: newAdminStatus
      });
      
      // Update local reference
      if (this.selectedAccountProfile) {
        this.selectedAccountProfile.isAdmin = newAdminStatus;
      }
      
      console.log('[DashboardPage] Admin status updated successfully');
    } catch (err) {
      console.error('[DashboardPage] Failed to update admin status:', err);
    }
  }

  openAccountProfile(profile: UserProfile): void {
    this.selectedAccountProfile = profile;
    this.selectedAccountProfileUserId = profile.userID || profile.id || null;
    this.accountProfileAdvancedOptionsOpen = false;
    this.showAccountProfileModal = true;

    if (this.activePanel === 'softDeletedAccounts') {
      this.hardDeleteTarget = profile;
      this.hardDeleteConfirmed = false;
      void this.loadSoftDeletedAccountDeletionStats(profile);
      return;
    }

    this.softDeletedAccountDeletionStats = {
      userProfileRecords: 1,
      sessionRecords: 0,
      chatRecords: 0,
      locationRecords: 0,
      isLoading: false,
    };
  }

  closeAccountProfileModal(): void {
    this.showAccountProfileModal = false;
    this.accountProfileAdvancedOptionsOpen = false;
    this.selectedAccountProfile = null;
    this.selectedAccountProfileUserId = null;
    this.hardDeleteTarget = null;
    this.hardDeleteConfirmed = false;
    this.softDeletedAccountDeletionStats = {
      userProfileRecords: 1,
      sessionRecords: 0,
      chatRecords: 0,
      locationRecords: 0,
      isLoading: false,
    };
  }

  private resolveSoftDeletedAccountDocumentId(profile: UserProfile | null | undefined): string | null {
    if (!profile) {
      return null;
    }

    return profile.userID || profile.id || null;
  }

  private async loadSoftDeletedAccountDeletionStats(profile: UserProfile): Promise<void> {
    const userId = this.resolveSoftDeletedAccountDocumentId(profile);
    this.softDeletedAccountDeletionStats = {
      userProfileRecords: 1,
      sessionRecords: 0,
      chatRecords: 0,
      locationRecords: 0,
      isLoading: true,
    };

    if (!userId) {
      this.softDeletedAccountDeletionStats = {
        userProfileRecords: 1,
        sessionRecords: 0,
        chatRecords: 0,
        locationRecords: 0,
        isLoading: false,
      };
      return;
    }

    try {
      const [sessionSnapshot, chatSnapshot, locationSnapshot] = await Promise.all([
        getDocs(query(collection(this.firestore, 'sessionsImages'), where('userId', '==', userId))),
        getDocs(query(collection(this.firestore, 'chats'), where('participants', 'array-contains', userId))),
        getDocs(query(collection(this.firestore, 'userOfficeLocationMarker'), where('userID', '==', userId))),
      ]);

      this.softDeletedAccountDeletionStats = {
        userProfileRecords: 1,
        sessionRecords: sessionSnapshot.size,
        chatRecords: chatSnapshot.size,
        locationRecords: locationSnapshot.size,
        isLoading: false,
      };
    } catch (error) {
      console.error('[DashboardPage] Failed to load soft-deleted account deletion stats:', error);
      this.softDeletedAccountDeletionStats = {
        userProfileRecords: 1,
        sessionRecords: 0,
        chatRecords: 0,
        locationRecords: 0,
        isLoading: false,
      };
    }
  }

  openPendingProfileModal(profile: PendingAccount): void {
    this.selectedPendingAccount = profile;
    this.pendingProfileAdvancedOptionsOpen = false;
    this.showPendingProfileModal = true;
    this.loadSelectedPendingAccountOfficeMarkers();
  }

  closePendingProfileModal(): void {
    this.showPendingProfileModal = false;
    this.pendingProfileAdvancedOptionsOpen = false;
    this.closeRejectPendingConfirmModal();
    this.selectedPendingAccount = null;
    this.selectedPendingAccountOfficeMarkers$ = of([]);
  }

  openRejectPendingConfirmModal(): void {
    if (!this.selectedPendingAccount || this.isFinalizingPendingAccount || this.isRejectingPendingAccount) {
      return;
    }

    this.showRejectPendingConfirmModal = true;
    this.rejectPendingConfirmToggle = false;
  }

  closeRejectPendingConfirmModal(): void {
    this.showRejectPendingConfirmModal = false;
    this.rejectPendingConfirmToggle = false;
  }

  private resolvePendingAccountDocumentId(account: PendingAccount | null): string | null {
    if (!account) {
      return null;
    }

    if (account.id) {
      return account.id;
    }

    const normalizedEmail = (account.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      return null;
    }

    return normalizedEmail.replace(/[^a-z0-9]/g, '_');
  }

  private resolvePendingAccountUserId(account: PendingAccount | null): string | null {
    if (!account) {
      return null;
    }

    const pendingUserId = (account.userID || account.id || '').trim();
    if (pendingUserId) {
      return pendingUserId;
    }

    const normalizedEmail = (account.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      return null;
    }

    return normalizedEmail.replace(/[^a-z0-9]/g, '_');
  }

  async rejectPendingAccount(): Promise<void> {
    this.openRejectPendingConfirmModal();
  }

  async confirmRejectPendingAccount(): Promise<void> {
    if (!this.selectedPendingAccount) {
      return;
    }

    if (!this.rejectPendingConfirmToggle || this.isRejectingPendingAccount) {
      return;
    }

    this.isRejectingPendingAccount = true;

    const pendingUserId = this.resolvePendingAccountUserId(this.selectedPendingAccount);
    const pendingDocId = this.resolvePendingAccountDocumentId(this.selectedPendingAccount) || this.selectedPendingAccount.id || null;
    if (!pendingDocId) {
      alert('Unable to reject this account because its pending document ID is missing.');
      this.isRejectingPendingAccount = false;
      return;
    }

    try {
      // First, attempt to find and delete any pending office location markers for this userID
      const pendingMarkersRef = collection(this.firestore, 'pendingUserOfficeLocationMarker');
      const markerSnapshot = pendingUserId
        ? await getDocs(query(pendingMarkersRef, where('userID', '==', pendingUserId)))
        : { empty: true, docs: [] } as any;

      if (!markerSnapshot.empty) {
        for (const markerDoc of markerSnapshot.docs) {
          try {
            await deleteDoc(markerDoc.ref);
          } catch (err) {
            console.warn('[DashboardPage] Failed to delete pending marker', markerDoc.id, err);
          }
        }
      }

      // Delete the pending account document itself
      await deleteDoc(doc(this.firestore, 'pendingAccounts', pendingDocId));

      alert('Pending registration has been rejected and associated markers removed.');
      this.closeRejectPendingConfirmModal();
      this.closePendingProfileModal();
    } catch (error) {
      console.error('[DashboardPage] Failed to reject and delete pending account:', error);
      alert('Failed to reject the pending account. Please try again.');
    } finally {
      this.isRejectingPendingAccount = false;
    }
  }

  async deletePendingAccount(): Promise<void> {
    if (!this.selectedPendingAccount) {
      return;
    }

    const shouldDelete = window.confirm('Delete this pending account and all related pending location markers?');
    if (!shouldDelete) {
      return;
    }

    const pendingDocId = this.resolvePendingAccountDocumentId(this.selectedPendingAccount);
    const pendingUserId = this.resolvePendingAccountUserId(this.selectedPendingAccount);
    if (!pendingDocId) {
      alert('Unable to delete this account because its pending document ID is missing.');
      return;
    }

    try {
      const pendingMarkersRef = collection(this.firestore, 'pendingUserOfficeLocationMarker');
      const markerSnapshot = pendingUserId
        ? await getDocs(query(pendingMarkersRef, where('userID', '==', pendingUserId)))
        : { empty: true, docs: [] } as any;

      for (const markerDoc of markerSnapshot.docs) {
        await deleteDoc(markerDoc.ref);
      }

      await deleteDoc(doc(this.firestore, 'pendingAccounts', pendingDocId));
      alert('Pending account deleted successfully.');
      this.closePendingProfileModal();
    } catch (error) {
      console.error('[DashboardPage] Failed to delete pending account:', error);
      alert('Failed to delete the pending account. Please try again.');
    }
  }

  togglePendingProfileAdvancedOptions(event?: Event): void {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.pendingProfileAdvancedOptionsOpen = !this.pendingProfileAdvancedOptionsOpen;
  }

  private loadSelectedPendingAccountOfficeMarkers(): void {
    const pendingUserId = this.resolvePendingAccountUserId(this.selectedPendingAccount);

    if (!pendingUserId) {
      this.selectedPendingAccountOfficeMarkers$ = of([]);
      return;
    }

    // Query for pending office locations associated with this pending account
    const pendingMarkersRef = collection(this.firestore, 'pendingUserOfficeLocationMarker');
    const q = query(pendingMarkersRef, where('userID', '==', pendingUserId));

    this.selectedPendingAccountOfficeMarkers$ = collectionData(q, { idField: 'id' }).pipe(
      map((docs: any[]) => docs.map((doc: any) => ({
        id: doc['id'],
        userID: doc['userID'] || '',
        email: doc['email'] || '',
        firstName: doc['firstName'] || '',
        lastName: doc['lastName'] || '',
        engineerId: doc['engineerId'] || '',
        phoneNumber: doc['phoneNumber'] || '',
        officeAddress: doc['officeAddress'] || '',
        accountType: doc['accountType'] || '',
        officeLocation: {
          latitude: doc['officeLocation']?.latitude ?? doc['latitude'] ?? null,
          longitude: doc['officeLocation']?.longitude ?? doc['longitude'] ?? null,
        },
        status: doc['status'] || '',
        createdAt: doc['createdAt'] || null,
      } as PendingOfficeLocation))),
      catchError((err) => {
        console.error('[DashboardPage] Failed to load pending office markers:', err);
        return of([]);
      })
    );
  }

  // --- Location Account Modal Methods ---
  openLocationAccountModal(marker: UserOfficeLocationMarker, event?: Event): void {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    console.log('[OfficePanel] openLocationAccountModal marker:', marker);
    this.selectedLocationAccountMarker = marker;
    this.showLocationAccountModal = true;
    try {
      this.cdr.detectChanges();
    } catch (e) {
      // detectChanges may throw if change detection is already running; ignore safe fallback
    }
  }

  closeLocationAccountModal(): void {
    this.showLocationAccountModal = false;
    this.selectedLocationAccountMarker = null;
  }

  async deleteLocationAccount(marker?: UserOfficeLocationMarker): Promise<void> {
    const target = marker || this.selectedLocationAccountMarker;
    if (!target || !target.id) {
      console.warn('[OfficePanel] No marker selected for deletion.');
      this.closeLocationAccountModal();
      return;
    }

    this.isDeletingLocation = true;
    try {
      await deleteDoc(doc(this.firestore, 'userOfficeLocationMarker', target.id));
      console.log('[OfficePanel] Deleted office marker:', target.id);
      this.closeLocationAccountModal();
      this.loadCurrentUserOfficeMarkers();
    } catch (err) {
      console.error('[OfficePanel] Failed to delete office marker:', err);
    } finally {
      this.isDeletingLocation = false;
    }
  }

  private resolveSelectedAccountProfileUser(): UserProfile | null {
    const userId = this.selectedAccountProfileUserId || this.selectedAccountProfile?.userID || this.selectedAccountProfile?.id || null;
    if (!userId) {
      return this.selectedAccountProfile;
    }

    return this.latestUserProfiles.find((user) => (user.id || user.userID) === userId) || this.selectedAccountProfile || null;
  }

  openSessionsFromSelectedAccountProfile(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    const selectedUser = this.resolveSelectedAccountProfileUser();
    const userId = this.selectedAccountProfileUserId || selectedUser?.id || selectedUser?.userID || null;

    if (selectedUser) {
      this.selectedSessionFilterUser = selectedUser;
      this.sessionFilters.userId = userId || '';

      this.selectedGalleryFilterUser = selectedUser;
      this.galleryFilters.userId = userId || '';

      this.selectedOfficeUserId = userId;
    }

    this.setPanel('sessions');
  }

  openOfficeLocationFromSelectedAccountProfile(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    const selectedUser = this.resolveSelectedAccountProfileUser();
    const userId = this.selectedAccountProfileUserId || selectedUser?.id || selectedUser?.userID || null;

    if (userId) {
      this.selectedOfficeUserId = userId;
    }

    this.setPanel('officeLocation');
  }

  toggleAccountProfileAdvancedOptions(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.accountProfileAdvancedOptionsOpen = !this.accountProfileAdvancedOptionsOpen;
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

  private resolveTimestampToMillis(timestamp: Timestamp | Date | string | number | null | undefined): number {
    if (!timestamp) {
      return 0;
    }

    if (timestamp instanceof Timestamp) {
      return timestamp.toMillis();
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

  private sortProfilesByCreatedAt(users: UserProfile[]): UserProfile[] {
    return [...users].sort(
      (a, b) => this.resolveTimestampToMillis(b.createdAt) - this.resolveTimestampToMillis(a.createdAt)
    );
  }

  private getProfileDocumentId(profile: UserProfile): string | null {
    return profile.id || profile.userID || null;
  }

  async softDeleteProfile(profile: UserProfile | any, event?: Event): Promise<void> {
    if (event) {
      event.stopPropagation();
    }

    const profileId = this.getProfileDocumentId(profile);
    if (!profileId) {
      console.warn('[DashboardPage] Soft delete blocked: profile id is missing.');
      return;
    }

    try {
      await updateDoc(doc(this.firestore, 'users', profileId), {
        isSoftDeleted: true,
        softDeletedAt: serverTimestamp(),
        softDeletedBy: this.currentUserId ?? 'unknown',
        status: 'soft-deleted',
      });
      console.log('[DashboardPage] Soft deleted profile:', profileId);
    } catch (error) {
      console.error('[DashboardPage] Soft delete failed:', error);
    }
  }

  async recoverSoftDeletedProfile(profile: UserProfile | any, event?: Event): Promise<void> {
    if (event) {
      event.stopPropagation();
    }

    const profileId = this.getProfileDocumentId(profile);
    if (!profileId) {
      console.warn('[DashboardPage] Recovery blocked: profile id is missing.');
      return;
    }

    try {
      await updateDoc(doc(this.firestore, 'users', profileId), {
        isSoftDeleted: false,
        softDeletedAt: null,
        softDeletedBy: null,
        status: 'active',
      });
      console.log('[DashboardPage] Recovered soft deleted profile:', profileId);
    } catch (error) {
      console.error('[DashboardPage] Recover soft deleted profile failed:', error);
    }
  }

  openHardDeletePrompt(profile: UserProfile | any, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }

    this.hardDeleteTarget = profile;
    this.hardDeleteConfirmed = false;
    this.showHardDeletePrompt = true;
  }

  closeHardDeletePrompt(): void {
    this.showHardDeletePrompt = false;
    this.hardDeleteConfirmed = false;
    this.hardDeleteTarget = null;
    this.isDeletingProfile = false;
  }

  async confirmHardDeleteProfile(): Promise<void> {
    if (!this.hardDeleteTarget || !this.hardDeleteConfirmed || this.isDeletingProfile) {
      return;
    }

    const profileId = this.getProfileDocumentId(this.hardDeleteTarget);
    if (!profileId) {
      console.warn('[DashboardPage] Hard delete blocked: profile id is missing.');
      this.closeHardDeletePrompt();
      return;
    }

    this.isDeletingProfile = true;
    this.isHardDeletingProfile = true;
    this.hardDeleteProgress = 0;
    this.hardDeleteMessage = 'Initializing deletion...';
    this.hardDeleteStep = 'initializing';
    console.log('[DashboardPage] Process start');

    try {
      // Step 1: Delete userOfficeLocationMarker collection documents
      this.hardDeleteStep = 'deleting-locations';
      this.hardDeleteMessage = 'Deleting user office locations...';
      this.hardDeleteProgress = 10;
      await this.deleteCollectionDocumentsByUserId('userOfficeLocationMarker', profileId);

      // Step 2: Delete sessionsImages collection documents
      this.hardDeleteStep = 'deleting-sessions';
      this.hardDeleteMessage = 'Deleting user sessions...';
      this.hardDeleteProgress = 30;
      await this.deleteCollectionDocumentsByUserId('sessionsImages', profileId);

      // Step 3: Delete chats that include this user as a participant
      this.hardDeleteStep = 'deleting-images';
      this.hardDeleteMessage = 'Deleting user chats...';
      this.hardDeleteProgress = 45;
      await this.deleteChatsByParticipantUserId(profileId);

      // Step 4: Delete images collection documents
      this.hardDeleteStep = 'deleting-images';
      this.hardDeleteMessage = 'Deleting user images...';
      this.hardDeleteProgress = 50;
      await this.deleteCollectionDocumentsByUserId('images', profileId);

      // Step 5: Delete users collection document
      this.hardDeleteStep = 'deleting-account';
      this.hardDeleteMessage = 'Deleting user account & information...';
      this.hardDeleteProgress = 70;
      await this.deleteUserDocument(profileId);

      // Delete officeLocations document
      this.hardDeleteProgress = 85;
      await deleteDoc(doc(this.firestore, 'officeLocations', profileId));

      const currentAuthUser = this.auth3.getCurrentUser();
      if (currentAuthUser?.uid === profileId) {
        try {
          this.hardDeleteProgress = 90;
          await currentAuthUser.delete();
          console.log('[DashboardPage] Deleted matching Firebase Auth user for current account:', profileId);
        } catch (authError) {
          console.warn('[DashboardPage] Auth delete for current user failed (may require recent login):', authError);
        }
      } else {
        console.warn('[DashboardPage] Firebase Auth users other than current user require backend/admin privileges to hard delete.');
      }

      // Step 5: Completion
      this.hardDeleteStep = 'complete';
      this.hardDeleteMessage = 'Deletion completed successfully!';
      this.hardDeleteProgress = 100;
      console.log('[DashboardPage] Hard deleted user profile from Firestore:', profileId);

      // Close modals after a short delay to show completion
      setTimeout(() => {
        this.closeHardDeletePrompt();
        this.closeAccountProfileModal();
        this.isHardDeletingProfile = false;
        this.isDeletingProfile = false;
      }, 1500);
    } catch (error) {
      console.error('[DashboardPage] Hard delete failed:', error);
      this.isDeletingProfile = false;
      this.isHardDeletingProfile = false;
    }
  }

  private async deleteCollectionDocumentsByUserId(collectionName: string, userId: string): Promise<void> {
    console.log(`[DashboardPage] Starting deletion process for collection: ${collectionName}, userId: ${userId}`);

    // Query documents before deletion
    const collectionRef = collection(this.firestore, collectionName);
    const queryBeforeDelete = query(collectionRef, where('userId', '==', userId));
    const snapshotBefore = await getDocs(queryBeforeDelete);

    // Log documents before deletion
    console.log(`[DashboardPage] Documents in "${collectionName}" collection before deletion:`, snapshotBefore.docs.map(doc => ({ id: doc.id, ...doc.data() })));

    // Delete all documents
    if (!snapshotBefore.empty) {
      const batch = writeBatch(this.firestore);
      snapshotBefore.docs.forEach((doc) => {
        batch.delete(doc.ref);
      });
      await batch.commit();
      console.log(`[DashboardPage] Deleted ${snapshotBefore.docs.length} document(s) from "${collectionName}" collection`);
    } else {
      console.log(`[DashboardPage] No documents found in "${collectionName}" collection for userId: ${userId}`);
    }

    // Query documents after deletion to verify
    const queryAfterDelete = query(collectionRef, where('userId', '==', userId));
    const snapshotAfter = await getDocs(queryAfterDelete);

    // Log documents after deletion
    console.log(`[DashboardPage] Documents in "${collectionName}" collection after deletion:`, snapshotAfter.docs.map(doc => ({ id: doc.id, ...doc.data() })));

    if (snapshotAfter.empty) {
      console.log(`[DashboardPage] ✓ Deletion verified: No documents remaining in "${collectionName}" collection for userId: ${userId}`);
    } else {
      console.warn(`[DashboardPage] ✗ Deletion verification failed: ${snapshotAfter.docs.length} document(s) still exist in "${collectionName}" collection`);
    }
  }

  private async deleteChatsByParticipantUserId(userId: string): Promise<void> {
    console.log(`[DashboardPage] Starting deletion process for collection: chats, participant userId: ${userId}`);

    const chatsRef = collection(this.firestore, 'chats');
    const chatsQuery = query(chatsRef, where('participants', 'array-contains', userId));
    const chatsSnapshot = await getDocs(chatsQuery);

    console.log(
      '[DashboardPage] Chat documents before deletion:',
      chatsSnapshot.docs.map((chatDoc) => ({ id: chatDoc.id, ...chatDoc.data() }))
    );

    if (chatsSnapshot.empty) {
      console.log(`[DashboardPage] No chat documents found for participant userId: ${userId}`);
      return;
    }

    const chatIds = chatsSnapshot.docs.map((chatDoc) => chatDoc.id).filter(Boolean);
    for (const chatId of chatIds) {
      await this.chatService.deleteChat(chatId);
      console.log(`[DashboardPage] Deleted chat document and subcollections for chatId: ${chatId}`);
    }

    const verificationSnapshot = await getDocs(chatsQuery);
    console.log(
      '[DashboardPage] Chat documents after deletion:',
      verificationSnapshot.docs.map((chatDoc) => ({ id: chatDoc.id, ...chatDoc.data() }))
    );

    if (verificationSnapshot.empty) {
      console.log(`[DashboardPage] ✓ Deletion verified: No chat documents remaining for participant userId: ${userId}`);
    } else {
      console.warn(
        `[DashboardPage] ✗ Deletion verification failed: ${verificationSnapshot.docs.length} chat document(s) still exist for participant userId: ${userId}`
      );
    }
  }

  private async deleteUserDocument(userId: string): Promise<void> {
    console.log(`[DashboardPage] Starting deletion process for collection: users, userId: ${userId}`);

    // Query documents before deletion
    const usersRef = collection(this.firestore, 'users');
    const queryBeforeDelete = query(usersRef, where('userID', '==', userId));
    const snapshotBefore = await getDocs(queryBeforeDelete);

    // Log documents before deletion
    console.log(`[DashboardPage] Documents in "users" collection before deletion:`, snapshotBefore.docs.map(doc => ({ id: doc.id, ...doc.data() })));

    // Delete the specific user document by ID
    try {
      await deleteDoc(doc(this.firestore, 'users', userId));
      console.log(`[DashboardPage] Deleted user document with ID: ${userId}`);
    } catch (error) {
      console.error(`[DashboardPage] Error deleting user document:`, error);
    }

    // Query documents after deletion to verify
    const queryAfterDelete = query(usersRef, where('userID', '==', userId));
    const snapshotAfter = await getDocs(queryAfterDelete);

    // Log documents after deletion
    console.log(`[DashboardPage] Documents in "users" collection after deletion:`, snapshotAfter.docs.map(doc => ({ id: doc.id, ...doc.data() })));

    if (snapshotAfter.empty) {
      console.log(`[DashboardPage] ✓ Deletion verified: No documents remaining in "users" collection for userId: ${userId}`);
    } else {
      console.warn(`[DashboardPage] ✗ Deletion verification failed: ${snapshotAfter.docs.length} document(s) still exist in "users" collection`);
    }
  }

  private async deleteUserOfficeMarkers(userId: string): Promise<void> {
    const markersRef = collection(this.firestore, 'userOfficeLocationMarker');
    const markerQuery = query(markersRef, where('userID', '==', userId));
    const markerSnapshot = await getDocs(markerQuery);
    if (markerSnapshot.empty) {
      return;
    }

    const batch = writeBatch(this.firestore);
    markerSnapshot.docs.forEach((markerDoc) => {
      batch.delete(markerDoc.ref);
    });
    await batch.commit();
  }

  openAddOfficeModal(): void {
    const role = (this.userProfile?.role || '').toString().trim().toLowerCase();
    this.isOfficeAdmin = this.userProfile?.isAdmin === true || this.userProfile?.isAdmin === 'true' || role === 'admin' || role === 'administrator';

    if (!this.isOfficeAdmin) {
      this.selectedOfficeUserId = this.currentUserId;
    }
    this.showAddOfficeModal = true;
  }

  closeAddOfficeModal(): void {
    this.showAddOfficeModal = false;
    this.showAddOfficeMapModal = false;
    this.selectedOfficeUserId = null;
    this.selectedUserOfficeMarkers$ = of([]);
    this.newOfficeForm = {
      locationName: '',
      address: '',
      contactInfo: '',
      availableTime: '',
      email: '',
      unavailableTime: ''
    };
    this.selectedOfficeCoordinates = null;
  }

  openAddOfficeMapModal(): void {
    this.showAddOfficeMapModal = true;
  }

  closeAddOfficeMapModal(): void {
    this.showAddOfficeMapModal = false;
  }

  onOfficeLocationSelected(coords: DashboardMapCoordinates): void {
    this.selectedOfficeCoordinates = coords;
    console.log('[OfficePanel] Location selected - latitude:', coords.latitude, 'longitude:', coords.longitude);
  }

  selectOfficeUser(userId: string | undefined): void {
    if (!userId) {
      return;
    }

    if (this.selectedOfficeUserId === userId) {
      this.selectedOfficeUserId = null;
      this.selectedUserOfficeMarkers$ = of([]);
      this.newOfficeForm.email = '';
      return;
    }

    const currentUserId = this.currentUserId ?? this.auth3.getCurrentUser()?.uid ?? null;
    if (!this.isOfficeAdmin && currentUserId !== userId) {
      console.warn('[OfficePanel] Non-admin users can only select their own account.');
      return;
    }

    this.selectedOfficeUserId = userId;

    const selectedUser = this.latestUserProfiles.find((user) => (user.id || user.userID) === userId) || null;
    this.newOfficeForm.email = selectedUser?.email?.trim() || '';
    
    // Load office markers for the selected user
    this.loadSelectedUserOfficeMarkers(userId);
  }

  private loadSelectedUserOfficeMarkers(userId: string): void {
    const officeMarkersRef = collection(this.firestore, 'userOfficeLocationMarker');
    const userMarkersQuery = query(officeMarkersRef, where('userID', '==', userId));

    this.selectedUserOfficeMarkers$ = (collectionData(userMarkersQuery, { idField: 'id' }) as Observable<UserOfficeLocationMarker[]>).pipe(
      map((markers) => [...(markers || [])].sort(
        (a, b) => this.resolveTimestampToMillis(b.createdAt) - this.resolveTimestampToMillis(a.createdAt)
      )),
      tap({
        next: (markers) => {
          console.log(`[AddOfficeModal] Loaded ${markers.length} office markers for user ${userId}:`, markers);
        },
        error: (err) => {
          console.error(`[AddOfficeModal] Failed to load office markers for user ${userId}:`, err);
        }
      }),
      catchError((err) => {
        console.error(`[AddOfficeModal] Error querying office markers:`, err);
        return of([]);
      })
    );
  }

  officeSelectableUsers(users: UserProfile[]): UserProfile[] {
    if (this.isOfficeAdmin) {
      return users;
    }

    const currentUserId = this.currentUserId;
    if (!currentUserId) {
      return [];
    }

    return users.filter((user) => user.id === currentUserId);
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

  private loadCurrentUserOfficeMarkers(): void {
    const officeMarkersRef = collection(this.firestore, 'userOfficeLocationMarker');

    this.isOfficeMarkersLoading = true;
    
    this.officeMarkers$ = from(this.isCurrentUserAdmin()).pipe(
      switchMap((isAdmin) => {
        this.isOfficeAdmin = isAdmin;
        this.currentUserId = this.auth3.getCurrentUser()?.uid ?? null;
        if (!isAdmin) {
          this.selectedOfficeUserId = this.currentUserId;
        }

        return (collectionData(officeMarkersRef, { idField: 'id' }) as Observable<UserOfficeLocationMarker[]>).pipe(
          map((markers) => [...(markers || [])].sort(
            (a, b) => this.resolveTimestampToMillis(b.createdAt) - this.resolveTimestampToMillis(a.createdAt)
          )),
          tap({
            next: (markers) => {
              console.log('[OfficePanel] userOfficeLocationMarker loaded:', markers, 'isAdmin:', isAdmin);
              this.isOfficeMarkersLoading = false;
            },
            error: (err) => {
              console.error('[OfficePanel] userOfficeLocationMarker load failed:', err);
              this.isOfficeMarkersLoading = false;
            }
          })
        );
      })
    );
  }

  async confirmAddOffice(event?: Event): Promise<void> {
    if (event) event.preventDefault();
    if (!this.isOfficeFormComplete) {
      console.warn('[OfficePanel] Confirm blocked: location name, address, contact info, and available time are required.');
      return;
    }

    const isAdmin = this.isOfficeAdmin || await this.isCurrentUserAdmin();
    this.isOfficeAdmin = isAdmin;
    const currentUserId = this.currentUserId ?? this.auth3.getCurrentUser()?.uid ?? null;
    const selectedOwnerId = this.selectedOfficeUserId || currentUserId;
    const ownerUserId = isAdmin ? selectedOwnerId : currentUserId;

    if (!ownerUserId) {
      console.warn('[OfficePanel] Confirm blocked: no valid user selected.');
      return;
    }

    const payload: UserOfficeLocationMarkerPayload = {
      userID: ownerUserId,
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
      this.loadCurrentUserOfficeMarkers();
    } catch (error) {
      const code = (error as any)?.code || '';
      if (code.includes('permission-denied') && currentUserId && ownerUserId !== currentUserId) {
        try {
          const fallbackPayload: UserOfficeLocationMarkerPayload = {
            ...payload,
            userID: currentUserId,
          };
          await this.addUserOfficeLocationMarker(fallbackPayload);
          console.warn('[OfficePanel] Selected account write was denied by Firestore rules. Saved under current signed-in user instead.');
          this.closeAddOfficeModal();
          this.loadCurrentUserOfficeMarkers();
          return;
        } catch (fallbackError) {
          console.error('[OfficePanel] Fallback save also failed:', fallbackError);
        }
      }
      console.error('[OfficePanel] Failed to save office location marker:', error);
    }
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

  getSessionUserDisplayName(session: SessionImage, maxLength = 22): string {
    const userId = session.userId?.trim();
    if (!userId) {
      return 'Unknown user';
    }

    const matchedUser = this.latestUserProfiles.find((user) => (user.id || user.userID) === userId) || null;
    const displayName = matchedUser ? (this.getFullName(matchedUser) || userId) : userId;
    if (!maxLength || displayName.length <= maxLength) {
      return displayName;
    }

    return `${displayName.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
  }

  toggleSessionCardMenu(session: SessionImage, event: Event): void {
    event.stopPropagation();
    const sessionId = session.id || null;
    if (!sessionId) {
      console.log('[DashboardPage] session menu toggle triggered (missing session id):', session);
      return;
    }

    if (this.openSessionMenuId === sessionId) {
      this.closeSessionCardMenu();
      return;
    }

    const anchorElement = event.currentTarget as HTMLElement | null;
    this.openSessionMenuId = sessionId;
    this.renderSessionCardMenu(session, anchorElement);
    console.log('[DashboardPage] session menu triggered:', sessionId);
  }

  isSessionCardMenuOpen(session: SessionImage): boolean {
    return !!session.id && this.openSessionMenuId === session.id;
  }

  async onSessionCardMenuAction(action: 'open' | 'delete' | 'info', session: SessionImage, event: Event): Promise<void> {
    event.stopPropagation();
    if (action === 'open') {
      this.viewSessionImages(session);
    }
    if (action === 'delete') {
      console.log('[DashboardPage] the session to delete sessionId:', session.id, 'and sessionName:', session.name);
      this.openSessionDeleteProgress();
      const deleteSucceeded = await this.logSessionAndAssociatedImagesForDelete(session);
      if (deleteSucceeded) {
        this.closeSessionDeleteProgress();
      }
    }
    console.log(`[DashboardPage] session menu action triggered: ${action}`, {
      sessionId: session.id || null,
      sessionName: session.name || 'Session Name'
    });
    this.closeSessionCardMenu();
  }

  private async logSessionAndAssociatedImagesForDelete(session: SessionImage): Promise<boolean> {
    // step 1.1
    console.log('[DashboardPage] delete action full session object:', session);
    let sessionDeleteSucceeded = false;
    let sessionDeleteHadError = false;
    const registerSessionDeleteError = (message: string, details?: unknown): void => {
      sessionDeleteHadError = true;
      if (!this.sessionDeleteErrorMessage) {
        this.sessionDeleteErrorMessage = message;
      }
      console.error(message, details);
    };


    const imageKeys = (session.imageKeys || []).filter((key): key is string => typeof key === 'string' && key.trim().length > 0);

    let foundByKey: SessionImageAsset[] = [];

    if (!imageKeys.length) {
      console.warn('[DashboardPage] delete action: no imageKeys found on session object. Skipping image/S3 cleanup and deleting the session only.', {
        sessionId: session.id || null,
        sessionName: session.name || null,
      });
    } else {
      try {
        const directDocResults = await Promise.all(
          imageKeys.map(async (imageKey) => {
            const userId = session.userId;
            if (!userId) {
              console.warn('[DashboardPage] delete action: session.userId is missing, cannot query images collection');
              return null;
            }

            const byDocIdSnapshot = await this.runInFirestoreContext(() =>
              getDoc(doc(this.firestore, 'users', userId, 'images', imageKey))
            );
            if (byDocIdSnapshot.exists()) {
              return { id: byDocIdSnapshot.id, ...byDocIdSnapshot.data() } as SessionImageAsset;
            }

            const byFilenameSnapshot = await this.runInFirestoreContext(() =>
              getDocs(query(collection(this.firestore, 'users', userId, 'images'), where('filename', '==', imageKey)))
            );
            if (!byFilenameSnapshot.empty) {
              const firstDoc = byFilenameSnapshot.docs[0];
              return { id: firstDoc.id, ...firstDoc.data() } as SessionImageAsset;
            }

            return null;
          })
        );

        foundByKey = directDocResults.filter((item): item is SessionImageAsset => !!item);
      } catch (error) {
        console.error('[DashboardPage] delete action: failed to fetch images from images collection:', error);
      }
    }

    if (imageKeys.length && foundByKey.length > 0) {
        console.log('[DashboardPage] delete action image objects from images collection (matched by imageKeys):', foundByKey);
        const extractedS3KeysCollection: Array<{
          imageId: string | null;
          filename: string | null;
          resolvedOriginalS3: { key: string | null; source: string | null };
          resolvedWithBoxesS3: { key: string | null; source: string | null };
          extractedS3: {
            originalS3: string | null;
            withBoxesS3: string | null;
          };
        }> = [];

          const logExtractedS3State = (
            extractedS3Value: { originalS3: string | null; withBoxesS3: string | null } | null
          ): void => {
            console.log('[DashboardPage] delete action extractedS3 value:', extractedS3Value);
            console.log('[DashboardPage] delete action extractedS3KeysCollection:', extractedS3KeysCollection);
          };

        for (const image of foundByKey) {
          const resolvedOriginalS3 = this.resolveSessionAssetS3Key(image, 'original');
          const resolvedWithBoxesS3 = this.resolveSessionAssetS3Key(image, 'withBoxes');
          const extractedS3 = {
            originalS3: resolvedOriginalS3.key,
            withBoxesS3: resolvedWithBoxesS3.key,
          };

          console.log('[DashboardPage] delete action resolved S3 key candidates for image:', {
            imageId: image.id || null,
            filename: image.filename || image.fileName || image.name || null,
            original: {
              stored: image.originalS3Key || null,
              url: image.originalS3Url || image.originalUrl || image.storageUrl || null,
              storagePath: image.storagePath || null,
              resolved: resolvedOriginalS3,
            },
            withBoxes: {
              stored: image.withBoxesS3Key || null,
              url: image.withBoxesS3Url || image.imageUrl || null,
              storagePath: image.withBoxesStoragePath || null,
              resolved: resolvedWithBoxesS3,
            },
          });

          extractedS3KeysCollection.push({
            imageId: image.id || null,
            filename: image.filename || image.fileName || image.name || null,
            resolvedOriginalS3,
            resolvedWithBoxesS3,
            extractedS3,
          });

          logExtractedS3State(extractedS3);
        }

        // step 1.3 - confirm S3 objects before deleting them

        for (const extractedS3KeyItem of extractedS3KeysCollection) {
          const { filename, extractedS3, resolvedOriginalS3, resolvedWithBoxesS3 } = extractedS3KeyItem;
          const confirmedS3Keys: string[] = [];

          console.log('[DashboardPage] delete action processing image asset:', {
            filename,
            imageId: extractedS3KeyItem.imageId,
            resolvedOriginalS3,
            resolvedWithBoxesS3,
          });

          if (extractedS3.originalS3) {
            try {
              console.log('[DashboardPage] delete action originalS3 normalized key before fetch:', {
                filename,
                key: extractedS3.originalS3,
                source: resolvedOriginalS3.source,
              });
              const originalResult = await this.imageStorage.fetchSpecificImage(extractedS3.originalS3);
              console.log('[DashboardPage] delete action originalS3 fetch confirmed:', {
                filename,
                key: extractedS3.originalS3,
                source: resolvedOriginalS3.source,
                result: originalResult,
              });
              confirmedS3Keys.push(extractedS3.originalS3);
            } catch (error) {
              registerSessionDeleteError('[DashboardPage] delete action originalS3 fetch failed.', {
                filename,
                key: extractedS3.originalS3,
                source: resolvedOriginalS3.source,
                error,
              });
              console.error('[DashboardPage] delete action originalS3 fetch failed:', {
                filename,
                key: extractedS3.originalS3,
                source: resolvedOriginalS3.source,
                error,
              });
            }
          } else {
            console.warn('[DashboardPage] delete action originalS3 missing after resolution:', {
              filename,
              resolvedOriginalS3,
            });
          }

          if (extractedS3.withBoxesS3) {
            try {
              console.log('[DashboardPage] delete action withBoxesS3 normalized key before fetch:', {
                filename,
                key: extractedS3.withBoxesS3,
                source: resolvedWithBoxesS3.source,
              });
              const withBoxesResult = await this.imageStorage.fetchSpecificImage(extractedS3.withBoxesS3);
              console.log('[DashboardPage] delete action withBoxesS3 fetch confirmed:', {
                filename,
                key: extractedS3.withBoxesS3,
                source: resolvedWithBoxesS3.source,
                result: withBoxesResult,
              });
              confirmedS3Keys.push(extractedS3.withBoxesS3);
            } catch (error) {
              registerSessionDeleteError('[DashboardPage] delete action withBoxesS3 fetch failed.', {
                filename,
                key: extractedS3.withBoxesS3,
                source: resolvedWithBoxesS3.source,
                error,
              });
              console.error('[DashboardPage] delete action withBoxesS3 fetch failed:', {
                filename,
                key: extractedS3.withBoxesS3,
                source: resolvedWithBoxesS3.source,
                error,
              });
            }
          } else {
            console.warn('[DashboardPage] delete action withBoxesS3 missing after resolution:', {
              filename,
              resolvedWithBoxesS3,
            });
          }

          // step 1.4 - delete confirmed S3 objects and log the result
          for (const confirmedS3Key of confirmedS3Keys) {
            try {
              console.log('[DashboardPage] delete action normalized key before S3 delete:', {
                filename,
                key: confirmedS3Key,
              });
              const deleteResult = await this.imageStorage.deleteS3Object(confirmedS3Key);
              if (deleteResult) {
                console.log('[DashboardPage] delete action S3 delete success:', {
                  filename,
                  key: confirmedS3Key,
                });
              } else {
                console.warn('[DashboardPage] delete action S3 delete failed:', {
                  filename,
                  key: confirmedS3Key,
                });
                registerSessionDeleteError('[DashboardPage] delete action S3 delete failed.', {
                  filename,
                  key: confirmedS3Key,
                });
              }
            } catch (error) {
                registerSessionDeleteError('[DashboardPage] delete action S3 delete error.', {
                  filename,
                  key: confirmedS3Key,
                  error,
                });
              console.error('[DashboardPage] delete action S3 delete error:', {
                filename,
                key: confirmedS3Key,
                error,
              });
            }
          }

          // step 1.5 - delete the related image document in Firestore and log the result
          if (extractedS3KeyItem.imageId) {
            try {
              console.log('[DashboardPage] delete action image document id before Firestore delete:', {
                filename,
                imageId: extractedS3KeyItem.imageId,
              });
              const userId = session.userId;
              const imageId = extractedS3KeyItem.imageId;
              if (userId && imageId) {
                await this.runInFirestoreContext(() =>
                  deleteDoc(doc(this.firestore, 'users', userId, 'images', imageId))
                );
              }
              console.log('[DashboardPage] delete action Firestore image document deleted:', {
                imageId: extractedS3KeyItem.imageId,
                filename,
              });
            } catch (error) {
              registerSessionDeleteError('[DashboardPage] delete action Firestore image document delete failed.', {
                imageId: extractedS3KeyItem.imageId,
                filename,
                error,
              });
              console.error('[DashboardPage] delete action Firestore image document delete failed:', {
                imageId: extractedS3KeyItem.imageId,
                filename,
                error,
              });
            }
          } else {
            console.warn('[DashboardPage] delete action: image document id missing, Firestore delete skipped:', { filename });
          }

        }

        console.log('[DashboardPage] delete action extracted S3 keys collection:', extractedS3KeysCollection);
      } else if (imageKeys.length) {
        console.warn('[DashboardPage] delete action: no images matched from images collection using imageKeys.', {
          sessionId: session.id || null,
          imageKeys,
        });
      }

    // step 1.6 - delete the session document in Firestore and log the result
    if (session.id) {
      try {
        const sessionId = session.id;
        console.log('[DashboardPage] delete action session document id before Firestore delete:', {
          sessionId,
          sessionName: session.name || null,
        });
        await this.runInFirestoreContext(() => deleteDoc(doc(this.firestore, 'sessionsImages', sessionId)));
        sessionDeleteSucceeded = true;
        console.log('[DashboardPage] delete action Firestore session document deleted:', {
          sessionId,
          sessionName: session.name || null,
        });
      } catch (error) {
        registerSessionDeleteError('[DashboardPage] delete action Firestore session document delete failed.', {
          sessionId: session.id,
          sessionName: session.name || null,
          error,
        });
        console.error('[DashboardPage] delete action Firestore session document delete failed:', {
          sessionId: session.id,
          sessionName: session.name || null,
          error,
        });
      }
    } else {
      console.warn('[DashboardPage] delete action: session id missing, Firestore session delete skipped.');
    }

    if (sessionDeleteSucceeded) {
      this.refreshSessionGridAfterDelete();
      if (sessionDeleteHadError) {
        this.sessionDeleteStatus = 'error';
        if (!this.sessionDeleteErrorMessage) {
          this.sessionDeleteErrorMessage = 'Deletion finished with errors. Check the console for details.';
        }
        return false;
      }

      return true;
    } else {
      this.sessionDeleteStatus = 'error';
      if (!this.sessionDeleteErrorMessage) {
        this.sessionDeleteErrorMessage = 'Deletion failed. Check the console for details.';
      }
      console.warn('[DashboardPage] session grid refresh skipped because session document delete did not succeed.', {
        sessionId: session.id || null,
        sessionName: session.name || null,
      });
      return false;
    }

   


  }

  private openSessionDeleteProgress(): void {
    this.sessionDeleteErrorMessage = '';
    this.sessionDeleteStatus = 'loading';
  }

  closeSessionDeleteProgress(): void {
    this.sessionDeleteStatus = 'idle';
    this.sessionDeleteErrorMessage = '';
  }

  private refreshSessionGridAfterDelete(): void {
    this.clearSelectedSessionForImages();
    this.initializeSessionStreams();
    this.cdr.detectChanges();
    console.log('[DashboardPage] session grid and assets re-fetched after delete action.');
  }

  private closeSessionCardMenu(): void {
    this.openSessionMenuId = null;
    this.sessionMenuAnchorElement = null;

    this.sessionMenuCleanupFns.forEach((cleanupFn) => cleanupFn());
    this.sessionMenuCleanupFns = [];

    if (this.sessionMenuElement) {
      this.sessionMenuElement.remove();
      this.sessionMenuElement = null;
    }
  }

  private resolveSessionAssetS3Key(
    image: SessionImageAsset,
    variant: 'original' | 'withBoxes'
  ): { key: string | null; source: string | null } {
    const candidates = variant === 'original'
      ? [
          { source: 'originalS3Key', value: image.originalS3Key },
          { source: 'originalS3Url', value: image.originalS3Url },
          { source: 'storagePath', value: image.storagePath },
          { source: 'storageUrl', value: image.storageUrl },
          { source: 'originalUrl', value: image.originalUrl },
          { source: 'filename', value: image.filename },
          { source: 'fileName', value: image.fileName },
          { source: 'name', value: image.name },
        ]
      : [
          { source: 'withBoxesS3Key', value: image.withBoxesS3Key },
          { source: 'withBoxesS3Url', value: image.withBoxesS3Url },
          { source: 'withBoxesStoragePath', value: image.withBoxesStoragePath },
          { source: 'withBoxesStorageUrl', value: image.withBoxesStorageUrl },
          { source: 'imageUrl', value: image.imageUrl },
          { source: 'originalUrl', value: image.originalUrl },
          { source: 'filename', value: image.filename },
          { source: 'fileName', value: image.fileName },
          { source: 'name', value: image.name },
        ];

    for (const candidate of candidates) {
      const normalized = this.normalizeS3KeyCandidate(candidate.value);
      if (normalized) {
        return { key: normalized, source: candidate.source };
      }
    }

    return { key: null, source: null };
  }

  private normalizeS3KeyCandidate(value?: string | null): string | null {
    if (typeof value !== 'string') {
      return null;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    try {
      if (/^https?:\/\//i.test(trimmed)) {
        const parsed = new URL(trimmed);
        return decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      }

      return decodeURIComponent(trimmed.replace(/^\/+/, ''));
    } catch (error) {
      console.warn('[DashboardPage] delete action could not normalize S3 key candidate:', {
        value: trimmed,
        error,
      });
      return trimmed.replace(/^\/+/, '');
    }
  }

  handleSessionsGridScroll(): void {
    if (this.openSessionMenuId) {
      this.closeSessionCardMenu();
    }
  }

  private renderSessionCardMenu(session: SessionImage, anchorElement: HTMLElement | null): void {
    this.closeSessionCardMenu();

    if (!session.id || !anchorElement) {
      return;
    }

    this.openSessionMenuId = session.id;
    this.sessionMenuAnchorElement = anchorElement;

    const menuElement = this.document.createElement('div');
    menuElement.className = 'session-card__menu-popup-floating';
    menuElement.setAttribute('role', 'menu');
    menuElement.setAttribute('aria-label', 'Session options');

    Object.assign(menuElement.style, {
      position: 'fixed',
      width: `${this.sessionMenuWidth}px`,
      background: '#f2f2f2',
      border: '1px solid #232323',
      borderRadius: '14px',
      boxShadow: '0 16px 30px rgba(0, 0, 0, 0.18)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      zIndex: '2200',
      visibility: 'hidden'
    });

    const createMenuOption = (
      action: 'open' | 'delete' | 'info',
      label: string,
      iconMarkup: string,
      hasDivider: boolean
    ): HTMLButtonElement => {
      const optionButton = this.document.createElement('button');
      optionButton.type = 'button';
      optionButton.className = 'session-card__menu-option-floating';
      optionButton.innerHTML = `${iconMarkup}<span>${label}</span>`;

      Object.assign(optionButton.style, {
        border: 'none',
        background: 'transparent',
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        padding: '18px 20px',
        fontSize: '20px',
        fontWeight: '500',
        color: '#101010',
        cursor: 'pointer',
        textAlign: 'left',
        fontFamily: 'inherit',
        lineHeight: '1.15'
      });

      if (hasDivider) {
        optionButton.style.borderBottom = '1px solid #232323';
      }

      const optionContent = optionButton.querySelector('span');
      if (optionContent instanceof HTMLElement) {
        optionContent.style.fontSize = '20px';
      }

      const onOptionClick = (clickEvent: Event): void => {
        this.onSessionCardMenuAction(action, session, clickEvent);
      };
      const onOptionMouseEnter = (): void => {
        optionButton.style.background = '#e6e6e6';
      };
      const onOptionMouseLeave = (): void => {
        optionButton.style.background = 'transparent';
      };

      optionButton.addEventListener('click', onOptionClick);
      optionButton.addEventListener('mouseenter', onOptionMouseEnter);
      optionButton.addEventListener('mouseleave', onOptionMouseLeave);

      this.sessionMenuCleanupFns.push(() => optionButton.removeEventListener('click', onOptionClick));
      this.sessionMenuCleanupFns.push(() => optionButton.removeEventListener('mouseenter', onOptionMouseEnter));
      this.sessionMenuCleanupFns.push(() => optionButton.removeEventListener('mouseleave', onOptionMouseLeave));

      return optionButton;
    };

    menuElement.appendChild(
      createMenuOption(
        'open',
        'Open',
'<img src="/images/share-icon.png" alt="Open" width="28" height="28" aria-hidden="true" />',        true
      )
    );

    menuElement.appendChild(
      createMenuOption(
        'delete',
        'Delete',
        '<img src="/images/trash-icon.png" alt="Delete" width="28" height="28" aria-hidden="true" />',
        true
      )
    );

    menuElement.appendChild(
      createMenuOption(
        'info',
        'Info',
        '<img src="/images/info-icon.png" alt="Info" width="28" height="28" aria-hidden="true" />',
        false
      )
    );

    this.document.body.appendChild(menuElement);
    this.sessionMenuElement = menuElement;
    this.positionSessionCardMenu();

    const onDocumentMouseDown = (mouseEvent: MouseEvent): void => {
      const targetNode = mouseEvent.target as Node | null;
      if (!targetNode || !this.sessionMenuElement) {
        return;
      }

      const clickedInsideMenu = this.sessionMenuElement.contains(targetNode);
      const clickedAnchor = !!this.sessionMenuAnchorElement && this.sessionMenuAnchorElement.contains(targetNode);
      if (!clickedInsideMenu && !clickedAnchor) {
        this.closeSessionCardMenu();
      }
    };

    const onWindowResize = (): void => {
      this.positionSessionCardMenu();
    };

    this.document.addEventListener('mousedown', onDocumentMouseDown);
    window.addEventListener('resize', onWindowResize);

    this.sessionMenuCleanupFns.push(() => this.document.removeEventListener('mousedown', onDocumentMouseDown));
    this.sessionMenuCleanupFns.push(() => window.removeEventListener('resize', onWindowResize));
  }

  private positionSessionCardMenu(): void {
    if (!this.sessionMenuElement || !this.sessionMenuAnchorElement) {
      return;
    }

    const anchorRect = this.sessionMenuAnchorElement.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const menuWidth = this.sessionMenuWidth;
    const menuHeight = this.sessionMenuElement.offsetHeight;

    let left = anchorRect.right - menuWidth;
    left = Math.max(this.sessionMenuMinViewportMargin, left);
    left = Math.min(left, viewportWidth - menuWidth - this.sessionMenuMinViewportMargin);

    let top = anchorRect.bottom + this.sessionMenuOffset;
    if (top + menuHeight > viewportHeight - this.sessionMenuMinViewportMargin) {
      top = anchorRect.top - menuHeight - this.sessionMenuOffset;
    }
    top = Math.max(this.sessionMenuMinViewportMargin, top);

    this.sessionMenuElement.style.left = `${left}px`;
    this.sessionMenuElement.style.top = `${top}px`;
    this.sessionMenuElement.style.visibility = 'visible';
  }

  setSelectedPendingAccount(profile: PendingAccount | any) {
    this.selectedPendingAccount = profile;
  }

  clearSelectedPendingAccount() {
    this.selectedPendingAccount = null;
  }

  private async resolveExistingUserIdByEmail(email: string): Promise<string | null> {
    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      return null;
    }

    const fromCache = this.latestUserProfiles.find(
      (profile) => (profile.email || '').trim().toLowerCase() === normalizedEmail
    );
    if (fromCache) {
      return fromCache.userID || fromCache.id || null;
    }

    const usersRef = collection(this.firestore, 'users');
    const variants = Array.from(new Set([email.trim(), normalizedEmail])).filter((value) => !!value);

    for (const variant of variants) {
      const emailQuery = query(usersRef, where('email', '==', variant));
      const emailSnapshot = await getDocs(emailQuery);
      if (!emailSnapshot.empty) {
        const profileDoc = emailSnapshot.docs[0];
        const profileData = profileDoc.data() as UserProfile;
        return profileData.userID || profileDoc.id || null;
      }
    }

    return null;
  }

  async finalizePendingAccount(): Promise<void> {
    if (!this.selectedPendingAccount) {
      console.warn('[DashboardPage] ❌ No pending account selected');
      return;
    }

    this.isFinalizingPendingAccount = true;
    this.pendingAccountFinalizationProgress = 0;
    this.pendingAccountFinalizationMessage = 'Initializing...';
    this.pendingAccountFinalizationStep = 'initializing';
    const pendingAccountId = this.selectedPendingAccount.id;
    const pendingAccountUserId = this.resolvePendingAccountUserId(this.selectedPendingAccount);
    
    if (!pendingAccountId) {
      console.error('[DashboardPage] ❌ Pending account ID is missing');
      this.isFinalizingPendingAccount = false;
      return;
    }

    if (!pendingAccountUserId) {
      console.error('[DashboardPage] ❌ Pending account userID is missing');
      this.isFinalizingPendingAccount = false;
      return;
    }

    console.log('[DashboardPage] 🔄 Starting pending account finalization process for:', pendingAccountId);

    // Step 1: Query for pending office locations
    const pendingMarkersRef = collection(this.firestore, 'pendingUserOfficeLocationMarker');
    const q = query(pendingMarkersRef, where('userID', '==', pendingAccountUserId));

    try {
      this.pendingAccountFinalizationStep = 'initializing';
      this.pendingAccountFinalizationProgress = 10;
      this.pendingAccountFinalizationMessage = 'Querying pending office markers...';
      
      const snapshot = await getDocs(q);
      console.log('[DashboardPage] ✅ Step 1: Queried pending office locations');
      console.log('[DashboardPage]    Found', snapshot.size, 'pending markers');

      const pendingMarkers: Array<{ data: PendingOfficeLocation; docId: string }> = [];
      const pendingAccountSnapshot = this.selectedPendingAccount;

      snapshot.forEach((markerDoc) => {
        const markerData: any = markerDoc.data();
        // Normalize latitude/longitude from possible shapes (officeLocation, location, top-level fields)
        const rawLat = markerData?.officeLocation?.latitude ?? markerData?.location?.latitude ?? markerData?.latitude ?? markerData?.lat ?? null;
        const rawLng = markerData?.officeLocation?.longitude ?? markerData?.location?.longitude ?? markerData?.longitude ?? markerData?.lng ?? markerData?.lon ?? null;
        const parsedLat = rawLat === null || rawLat === undefined ? null : Number(rawLat);
        const parsedLng = rawLng === null || rawLng === undefined ? null : Number(rawLng);
        const finalLat = Number.isFinite(parsedLat) ? parsedLat : null;
        const finalLng = Number.isFinite(parsedLng) ? parsedLng : null;

        pendingMarkers.push({
          docId: markerDoc.id,
          data: {
            email: markerData['email'] || pendingAccountSnapshot?.email || '',
            firstName: markerData['firstName'] || pendingAccountSnapshot?.firstName || '',
            lastName: markerData['lastName'] || pendingAccountSnapshot?.lastName || '',
            engineerId: markerData['engineerId'] || pendingAccountSnapshot?.engineerId || '',
            phoneNumber: markerData['phoneNumber'] || pendingAccountSnapshot?.phoneNumber || '',
            officeAddress: markerData['officeAddress'] || pendingAccountSnapshot?.officeAddress || '',
            role: markerData['role'] || pendingAccountSnapshot?.role || pendingAccountSnapshot?.accountType || '',
            accountType: markerData['accountType'] || pendingAccountSnapshot?.accountType || '',
            officeLocation: {
              latitude: finalLat,
              longitude: finalLng,
            },
            // Also include legacy top-level numeric lat/lng for compatibility
            latitude: finalLat,
            longitude: finalLng,
            status: markerData['status'] || 'pending',
            userID: markerData['userID'] || pendingAccountUserId,
          }
        });
      });

      console.log('[DashboardPage]    Pending markers data:', pendingMarkers.map((marker) => marker.data));
      let pendingMarkerDocsForCleanup = snapshot.docs;

      // Step 2: Register pending account as a real user.
      // If auth reports email-in-use, recover by resolving existing user profile by email.
      this.pendingAccountFinalizationStep = 'registering';
      this.pendingAccountFinalizationProgress = 25;
      this.pendingAccountFinalizationMessage = 'Registering user account...';
      
      console.log('[DashboardPage] 🔄 Step 2: Registering pending account as new user...');
      const firstName = pendingAccountSnapshot?.firstName || '';
      const lastName = pendingAccountSnapshot?.lastName || '';
      const email = (pendingAccountSnapshot?.email || '').trim();
      const engineeringID = pendingAccountSnapshot?.engineerId || '';
      const role = (pendingAccountSnapshot?.role || pendingAccountSnapshot?.accountType || pendingMarkers[0]?.data.role || pendingMarkers[0]?.data.accountType || '')
        .toString()
        .trim()
        .toLowerCase() || (engineeringID ? 'engineer' : 'user');
      const registrationPassword = pendingAccountSnapshot?.password || '';
      const pendingOfficeLocation = pendingMarkers[0]?.data.officeLocation || pendingAccountSnapshot?.officeLocation || null;
      const normalizedOfficeLatitude = Number(pendingOfficeLocation?.latitude);
      const normalizedOfficeLongitude = Number(pendingOfficeLocation?.longitude);
      const hasValidOfficeCoordinates = Number.isFinite(normalizedOfficeLatitude) && Number.isFinite(normalizedOfficeLongitude);
      const officePayload = pendingOfficeLocation && hasValidOfficeCoordinates
        ? {
            email,
            firstName,
            lastName,
            phoneNumber: pendingAccountSnapshot?.phoneNumber || pendingMarkers[0]?.data.phoneNumber || '',
            officeAddress: pendingAccountSnapshot?.officeAddress || pendingMarkers[0]?.data.officeAddress || '',
            latitude: normalizedOfficeLatitude,
            longitude: normalizedOfficeLongitude,
            accountType: pendingAccountSnapshot?.role || pendingAccountSnapshot?.accountType || pendingMarkers[0]?.data.role || pendingMarkers[0]?.data.accountType || role,
          }
        : null;

      if (!registrationPassword) {
        throw new Error('Pending account password is missing. Recreate the pending account with a saved password before finalizing.');
      }

      let finalUserId: string | null = null;
      let userCreatedDuringFinalize = false;

      try {
        const userCredential = await this.auth3.register(
          email,
          registrationPassword,
          firstName,
          lastName,
          engineeringID,
          role,
          officePayload,
        );
        finalUserId = userCredential.user.uid;
        userCreatedDuringFinalize = true;
        console.log('[DashboardPage] ✅ Step 2: User registered successfully');
      } catch (registerErr: unknown) {
        const registerMessage = registerErr instanceof Error ? registerErr.message : String(registerErr);
        const loweredMessage = registerMessage.toLowerCase();
        const isEmailCollision = loweredMessage.includes('already in use') || loweredMessage.includes('email-already-in-use');

        if (!isEmailCollision) {
          throw registerErr;
        }

        console.warn('[DashboardPage] ⚠️ Step 2: Email already exists, attempting profile recovery:', email);
        finalUserId = await this.resolveExistingUserIdByEmail(email);
        if (!finalUserId) {
          throw new Error(
            'Email already exists in Firebase Authentication, but no matching profile was found in users. Please create/restore the user profile document before finalizing this pending account.'
          );
        }

        console.log('[DashboardPage] ✅ Step 2: Reused existing user profile for email:', email);
      }

      if (!finalUserId) {
        throw new Error('Unable to resolve target user account for pending account finalization.');
      }

      console.log('[DashboardPage]    Target User ID:', finalUserId);
      console.log('[DashboardPage]    Email:', email);
      console.log('[DashboardPage]    Name:', firstName, lastName);

      // Ensure the office location is written for the finalized user even when
      // the account already existed and register() only returned the resolved uid.
      if (officePayload) {
        await this.auth3.saveOfficeLocation(finalUserId, officePayload);

        const officeLocationDoc = await getDoc(doc(this.firestore, 'officeLocations', finalUserId));
        if (!officeLocationDoc.exists()) {
          throw new Error('The officeLocations document was not created for the finalized account.');
        }

        for (const markerDoc of snapshot.docs) {
          try {
            await deleteDoc(markerDoc.ref);
            console.log('[DashboardPage]    ✓ Deleted consumed pending marker after officeLocations creation:', markerDoc.id);
          } catch (deleteError) {
            console.warn('[DashboardPage]    ⚠ Failed to delete consumed pending marker after officeLocations creation:', markerDoc.id, deleteError);
          }
        }

        pendingMarkerDocsForCleanup = [];
      }

      // Step 3: Migrate pending office markers to userOfficeLocationMarker collection
      this.pendingAccountFinalizationStep = 'migrating';
      this.pendingAccountFinalizationProgress = 50;
      this.pendingAccountFinalizationMessage = 'Migrating office location markers...';
      
      console.log('[DashboardPage] 🔄 Step 3: Migrating pending office markers...');
      const migratedMarkerIds: string[] = [];

      for (const markerEntry of pendingMarkers) {
        const officeMarkerPayloadBase: Partial<UserOfficeLocationMarkerPayload> = {
          locationName: `${markerEntry.data.firstName || ''} ${markerEntry.data.lastName || ''}`.trim() || markerEntry.data.officeAddress || 'Pending engineer office',
          address: markerEntry.data.officeAddress || '',
          contactInfo: markerEntry.data.phoneNumber || markerEntry.data.email || '',
          availableTime: '',
          email: markerEntry.data.email || email,
          unavailableTime: '',
          latitude: markerEntry.data.officeLocation?.latitude ?? null,
          longitude: markerEntry.data.officeLocation?.longitude ?? null,
        };

        const markerDocId = `${finalUserId}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

        try {
          // Try to create marker owned by the finalized user (requires admin or write-as-user permissions)
          await setDoc(doc(this.firestore, 'userOfficeLocationMarker', markerDocId), {
            userID: finalUserId,
            locationName: officeMarkerPayloadBase.locationName,
            address: officeMarkerPayloadBase.address,
            contactInfo: officeMarkerPayloadBase.contactInfo,
            availableTime: officeMarkerPayloadBase.availableTime,
            email: officeMarkerPayloadBase.email,
            unavailableTime: officeMarkerPayloadBase.unavailableTime,
            officeLocation: {
              latitude: officeMarkerPayloadBase.latitude,
              longitude: officeMarkerPayloadBase.longitude,
            },
            // Maintain compatibility with pending marker shape and other consumers
            location: {
              latitude: officeMarkerPayloadBase.latitude,
              longitude: officeMarkerPayloadBase.longitude,
            },
            latitude: officeMarkerPayloadBase.latitude,
            longitude: officeMarkerPayloadBase.longitude,
            createdAt: serverTimestamp(),
          });

          migratedMarkerIds.push(markerDocId);
          console.log('[DashboardPage]    ✓ Marker migrated:', markerDocId, '-', officeMarkerPayloadBase.locationName);
        } catch (writeErr: unknown) {
          const writeMsg = writeErr instanceof Error ? writeErr.message : String(writeErr);
          console.warn('[DashboardPage]    ⚠ Failed to write marker as target user, attempting safe fallback:', writeMsg);

          // Fallback: if we don't have admin privileges, save the marker under the current signed-in user
          // and record `migratedForUserID` so it can be reconciled server-side by an admin or cloud function later.
          try {
            const currentUid = this.auth3.getCurrentUser()?.uid ?? null;
            const fallbackPayload: any = {
              userID: currentUid || finalUserId,
              locationName: officeMarkerPayloadBase.locationName,
              address: officeMarkerPayloadBase.address,
              contactInfo: officeMarkerPayloadBase.contactInfo,
              availableTime: officeMarkerPayloadBase.availableTime,
              email: officeMarkerPayloadBase.email,
              unavailableTime: officeMarkerPayloadBase.unavailableTime,
              officeLocation: {
                latitude: officeMarkerPayloadBase.latitude,
                longitude: officeMarkerPayloadBase.longitude,
              },
              location: {
                latitude: officeMarkerPayloadBase.latitude,
                longitude: officeMarkerPayloadBase.longitude,
              },
              latitude: officeMarkerPayloadBase.latitude,
              longitude: officeMarkerPayloadBase.longitude,
              // Track original intended owner for later reconciliation
              migratedForUserID: finalUserId,
              createdAt: serverTimestamp(),
            };

            await setDoc(doc(this.firestore, 'userOfficeLocationMarker', markerDocId), fallbackPayload);
            migratedMarkerIds.push(markerDocId);
            console.log('[DashboardPage]    ✓ Fallback marker saved:', markerDocId, '-', fallbackPayload.locationName, 'as user:', fallbackPayload.userID);
          } catch (fallbackErr) {
            console.error('[DashboardPage]    ✖ Fallback save also failed for marker:', markerDocId, fallbackErr);
            // Continue with other markers but log the failure
          }
        }
      }

      console.log('[DashboardPage] ✅ Step 3: All office markers migrated successfully');
      console.log('[DashboardPage]    Total migrated:', migratedMarkerIds.length);

      // Step 4: Delete pending office markers from pendingOfficeLocation collection
      this.pendingAccountFinalizationStep = 'deleting-pending';
      this.pendingAccountFinalizationProgress = 75;
      this.pendingAccountFinalizationMessage = 'Cleaning up pending records...';
      
      console.log('[DashboardPage] 🔄 Step 4: Deleting pending office location markers...');
      let deletedMarkerCount = 0;
      let markerCleanupHadError = false;

      for (const markerDoc of pendingMarkerDocsForCleanup) {
        try {
          await deleteDoc(markerDoc.ref);
          deletedMarkerCount++;
          console.log('[DashboardPage]    ✓ Deleted pending marker:', markerDoc.id);
        } catch (deleteError) {
          markerCleanupHadError = true;
          console.warn('[DashboardPage]    ⚠ Failed to delete pending marker:', markerDoc.id, deleteError);
        }
      }

      console.log('[DashboardPage] ✅ Step 4: All pending markers deleted');
      console.log('[DashboardPage]    Total deleted:', deletedMarkerCount);
      if (markerCleanupHadError) {
        console.warn('[DashboardPage]    Some pending markers could not be deleted, continuing with account cleanup.');
      }

      // Step 5: Delete the pending account from pendingAccounts collection
      this.pendingAccountFinalizationStep = 'finalizing';
      this.pendingAccountFinalizationProgress = 90;
      this.pendingAccountFinalizationMessage = 'Finalizing account...';
      
      console.log('[DashboardPage] 🔄 Step 5: Deleting pending account...');
      const pendingAccountDocId = pendingAccountSnapshot?.id || pendingAccountUserId || (pendingAccountSnapshot?.email || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (pendingAccountDocId) {
        await deleteDoc(doc(this.firestore, 'pendingAccounts', pendingAccountDocId));
        console.log('[DashboardPage] ✅ Step 5: Pending account deleted');
        console.log('[DashboardPage]    Pending Account ID:', pendingAccountDocId);
      }

      this.pendingAccountFinalizationStep = 'complete';
      this.pendingAccountFinalizationProgress = 100;
      this.pendingAccountFinalizationMessage = 'Complete!';

      const finalUserProfileSnapshot = await getDoc(doc(this.firestore, 'users', finalUserId));
      console.log('[DashboardPage] ✅ Final user profile snapshot:', finalUserProfileSnapshot.exists()
        ? { id: finalUserProfileSnapshot.id, ...finalUserProfileSnapshot.data() }
        : null);
      
      console.log('[DashboardPage] ✅ FINALIZATION COMPLETE - All steps succeeded!');
      console.log('[DashboardPage] === SUMMARY ===');
      console.log('[DashboardPage]    ✓ User Target:', finalUserId);
      console.log('[DashboardPage]    ✓ User Created During Finalize:', userCreatedDuringFinalize);
      console.log('[DashboardPage]    ✓ Office Markers Migrated:', migratedMarkerIds.length);
      console.log('[DashboardPage]    ✓ Pending Markers Deleted:', deletedMarkerCount);
      console.log('[DashboardPage]    ✓ Pending Account Deleted');

      // Wait a moment for the UI to show completion, then close
      await new Promise(resolve => setTimeout(resolve, 800));
      this.closePendingProfileModal();
      // Show custom styled confirmation modal instead of native alert
      this.customAlertMessage = userCreatedDuringFinalize
        ? 'Pending account finalized and user registered successfully!'
        : 'Pending account finalized using existing account. Pending records were cleaned up successfully.';
      this.showCustomAlert = true;
    } catch (err: unknown) {
      console.error('[DashboardPage] ❌ ERROR during finalization:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[DashboardPage]    Error details:', errMsg);
      alert(`❌ Error finalizing account: ${errMsg || 'Unknown error'}`);
    } finally {
      this.isFinalizingPendingAccount = false;
    }
  }

  // Custom alert controls
  closeCustomAlert(): void {
    this.showCustomAlert = false;
    this.customAlertMessage = '';
  }

  confirmCustomAlert(): void {
    // Close the alert; keep this small in case later we want to wire a callback
    this.closeCustomAlert();
  }
  

  /**
   * Fetch session images from Firestore collection(users/{userId}/images)
   * matching imageKey/filename criteria
   */
  private async fetchSessionImagesFromFirestore(session: SessionImage): Promise<void> {
    try {
      const imageKeys = (session.imageKeys || [])
        .map((key) => key.trim())
        .filter((key) => !!key);

      if (!imageKeys.length) {
        console.log('[DashboardPage] No imageKeys found on session, returning empty images', { sessionId: session.id });
        this.selectedSessionImages = [];
        return;
      }

      console.log('[DashboardPage] Searching in-memory sessionAssets for session images:', {
        sessionId: session.id,
        imageKeysRequested: imageKeys,
      });

      // Read the currently-loaded in-memory session assets from the observable
      const images: SessionImageAsset[] = this.sessionAssets$ ? await firstValueFrom(this.sessionAssets$) : [];
      const imageKeySet = new Set(imageKeys);

      // Find matches by filename/fileName
      const matchedImages = (images || []).filter((image) => {
        const filename = (image.filename || image.fileName || '').trim();
        return !!filename && imageKeySet.has(filename);
      });

      // Log per-key matches
      const perKeyMatches: Record<string, string[]> = {};
      for (const key of imageKeys) {
        perKeyMatches[key] = matchedImages
          .filter((m) => ((m.filename || m.fileName || '').trim()) === key)
          .map((m) => m.id || m.filename || m.fileName || 'unknown');
      }

      console.log('[DashboardPage] In-memory search complete:', {
        sessionId: session.id,
        imageKeysRequested: imageKeys.length,
        imageKeysMatched: matchedImages.length,
        perKeyMatches,
      });

      // Ensure we produce exactly one (ordered) image entry per imageKey in the session
      const imagesOrderedByKey = imageKeys.map((key) => {
        const found = matchedImages.find((m) => ((m.filename || m.fileName || '').trim()) === key);
        if (found) return found;
        // Placeholder minimal object when an asset for the key isn't available in memory
        return { filename: key, fileName: key, id: undefined } as SessionImageAsset;
      });

      const hydratedImages = await Promise.all(
        imagesOrderedByKey.map(async (image) => {
          // If this is a placeholder (no id and no URLs), return a minimal object
          const imageIdentifier = image.id || image.filename || image.fileName || 'unknown-image';

          const original = image.id ? await this.checkAndFetchS3Variant(image, 'original', imageIdentifier) : null;

          // Do NOT fetch the withBoxes variant from S3 when loading session images.
          // Use any existing in-doc `withBoxes` data URL or generate from the `original`+`boxes` below.
          const withBoxes = (image as any).withBoxes || null;

          let finalOriginal = original || (image as any).imageUrl || (image as any).originalUrl || '';
          let finalWithBoxes = withBoxes || '';

          if (image.id) {
            try {
              const prediction = (image as any).prediction || (image as any).rawPrediction || undefined;
              const boxes = (image as any).boxes || (prediction && Array.isArray(prediction.boxes) ? prediction.boxes : undefined);
              const maskW = (prediction && (prediction.maskWidth || prediction.maskW)) || 128;
              const maskH = (prediction && (prediction.maskHeight || prediction.maskH)) || 128;

              if (boxes && Array.isArray(boxes) && boxes.length > 0) {
                console.log('[DashboardPage] boxes found for image', imageIdentifier, boxes);
                const needsGeneration = !finalWithBoxes || !finalWithBoxes.startsWith('data:');
                if (needsGeneration && finalOriginal) {
                  try {
                    const boxesToDraw = boxes.map((b: any) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));

                    // Ensure we have a data URL to draw on. If finalOriginal is not a data URL,
                    // try to convert/fetch it into a data URL before drawing.
                    let sourceForDrawing = finalOriginal;
                    if (!sourceForDrawing.startsWith('data:')) {
                      try {
                        const ensured = await this.ensureDataUrl(sourceForDrawing, imageIdentifier);
                        if (ensured) {
                          sourceForDrawing = ensured;
                        } else {
                          console.warn('[DashboardPage] Unable to convert original image to data URL for drawing, skipping generation for', imageIdentifier);
                          finalWithBoxes = finalOriginal;
                        }
                      } catch (ensureErr) {
                        console.warn('[DashboardPage] ensureDataUrl failed for', imageIdentifier, ensureErr);
                        finalWithBoxes = finalOriginal;
                      }
                    }

                    if (sourceForDrawing && sourceForDrawing.startsWith('data:')) {
                      const drawn = await this.drawBoxesOnImage(sourceForDrawing, boxesToDraw, maskW, maskH);
                      if (drawn) {
                        try { finalWithBoxes = await this.shrinkDataUrlToBytes(drawn, this.imageStorage ? this.imageStorage['FIRESTORE_DOC_MAX_BYTES'] || 900000 : 900000, 4000); } catch { finalWithBoxes = drawn; }
                        (image as any).boxes = boxesToDraw;
                        console.log('[DashboardPage] drawBoxesOnImage succeeded for', imageIdentifier);

                        try {
                          if (session.userId && image.id && typeof this.imageStorage.uploadSessionImageWithBoxes === 'function') {
                            const filenameForUpload = image.filename || image.fileName || image.name || image.id;
                            const uploadRes = await this.imageStorage.uploadSessionImageWithBoxes(finalWithBoxes, session.id || '', filenameForUpload);
                            if (uploadRes && uploadRes.s3Key) {
                              try {
                                await updateDoc(doc(this.firestore, 'users', session.userId, 'images', image.id), {
                                  withBoxesS3Key: uploadRes.s3Key,
                                  withBoxesS3Url: uploadRes.url || null,
                                });
                                console.log('[DashboardPage] uploaded withBoxes and updated Firestore for', imageIdentifier, uploadRes);
                              } catch (udErr) {
                                console.warn('[DashboardPage] Failed to update Firestore image doc with withBoxes S3 info', udErr);
                              }
                            }
                          }
                        } catch (upErr) {
                          console.warn('[DashboardPage] uploadSessionImageWithBoxes failed', upErr);
                        }
                      }
                    }
                  } catch (err) {
                    console.warn('[DashboardPage] drawBoxesOnImage failed for', imageIdentifier, err);
                    finalWithBoxes = finalOriginal;
                  }
                }
              } else {
                if (!finalWithBoxes) finalWithBoxes = finalOriginal;
              }
            } catch (err) {
              console.warn('[DashboardPage] Error while generating withBoxes for', imageIdentifier, err);
              if (!finalWithBoxes) finalWithBoxes = finalOriginal;
            }
          } else {
            // placeholder without id — keep fields minimal
            finalOriginal = finalOriginal || '';
            finalWithBoxes = finalWithBoxes || '';
          }

          return {
            ...(image || {}),
            original: finalOriginal,
            withBoxes: finalWithBoxes,
            imageUrl: finalOriginal || (image as any).imageUrl || (image as any).originalUrl || '',
          } as SessionImageAsset;
        })
      );

      this.selectedSessionImages = hydratedImages;
    } catch (error) {
      console.error('[DashboardPage] ❌ Error searching in-memory session images:', error);
      this.selectedSessionImages = [];
    }
  }

  private async checkAndFetchS3Variant(
    image: SessionImageAsset,
    variant: 'original' | 'withBoxes',
    imageIdentifier: string
  ): Promise<string | null> {
    const key = variant === 'original'
      ? (image.originalS3Key || '').trim()
      : (image.withBoxesS3Key || '').trim();

    if (!key) {
      console.log(`[DashboardPage] [S3:${variant}] Skipping image ${imageIdentifier}: key is missing.`);
      return null;
    }

    console.log(`[DashboardPage] [S3:${variant}] Checking image ${imageIdentifier} with key:`, key);

    try {
      await this.imageStorage.fetchSpecificImage(key);
      console.log(`[DashboardPage] [S3:${variant}] Found image ${imageIdentifier} in S3.`);
    } catch (error) {
      console.warn(`[DashboardPage] [S3:${variant}] Not found, skipping image ${imageIdentifier}.`, error);
      return null;
    }

    const fetchedDataUrl = await this.imageStorage.fetchS3ObjectAsDataUrl(key);
    if (fetchedDataUrl) {
      console.log(`[DashboardPage] [S3:${variant}] Fetched and stored image ${imageIdentifier}.`);
      return fetchedDataUrl;
    }

    console.warn(`[DashboardPage] [S3:${variant}] Found key but failed to fetch image ${imageIdentifier}.`);
    return null;
  }

  /**
   * Draw bounding boxes on the supplied Base64 image and return a new Base64 image.
   * Boxes are expected in mask coordinates; maskW/maskH indicate mask resolution so boxes
   * can be scaled to the image natural size.
   */
  async drawBoxesOnImage(Base64: string, boxes: { x: number; y: number; w: number; h: number }[], maskW = 128, maskH = 128): Promise<string> {
    const img = new Image();
    img.src = Base64;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;

    return new Promise((resolve) => {
      img.onload = () => {
        const imgW = img.naturalWidth || img.width || 1280;
        const imgH = img.naturalHeight || img.height || 720;
        canvas.width = imgW;
        canvas.height = imgH;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        ctx.lineWidth = Math.max(2, Math.round(Math.max(canvas.width, canvas.height) / 400));
        ctx.strokeStyle = 'red';

        const scaleX = maskW > 0 ? canvas.width / maskW : 1;
        const scaleY = maskH > 0 ? canvas.height / maskH : 1;

        boxes.forEach(b => {
          const x = Math.round(b.x * scaleX);
          const y = Math.round(b.y * scaleY);
          const w = Math.round(b.w * scaleX);
          const h = Math.round(b.h * scaleY);
          ctx.strokeRect(x, y, w, h);
        });

        resolve(canvas.toDataURL('image/png'));
      };
      if (img.complete && img.naturalWidth) img.onload!(null as any);
    });
  }

  // Ensure a given URL or data URL is returned as a data URL string. Returns null if conversion fails.
  private async ensureDataUrl(src: string, imageIdentifier?: string): Promise<string | null> {
    if (!src) return null;
    if (src.startsWith('data:')) return src;

    try {
      const resp = await fetch(src);
      if (!resp.ok) {
        console.warn('[DashboardPage] ensureDataUrl fetch failed for', imageIdentifier || src, resp.status);
        return null;
      }
      const blob = await resp.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = (e) => {
          console.warn('[DashboardPage] FileReader failed converting blob to data URL for', imageIdentifier || src, e);
          resolve(null);
        };
        reader.readAsDataURL(blob);
      });
    } catch (err) {
      console.warn('[DashboardPage] ensureDataUrl error for', imageIdentifier || src, err);
      return null;
    }
  }

  // Reduce data URL size to stay under Firestore document limits.
  private async shrinkDataUrlToBytes(dataUrl: string, maxBytes: number, timeoutMs: number = 4000): Promise<string> {
    try {
      const estimateBytes = (url: string) => {
        const commaIdx = url.indexOf(',');
        if (commaIdx === -1) return url.length;
        const b64 = url.slice(commaIdx + 1);
        const padding = (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
        return Math.floor((b64.length * 3) / 4) - padding;
      };

      if (!dataUrl || estimateBytes(dataUrl) <= maxBytes) return dataUrl;

      const img = new Image();
      const loadStart = Date.now();
      img.src = dataUrl;
      const loadResult = await Promise.race([
        new Promise<'loaded' | 'error'>(resolve => {
          img.onload = () => resolve('loaded');
          img.onerror = () => resolve('error');
        }),
        new Promise<'timeout'>(resolve => setTimeout(() => resolve('timeout'), timeoutMs))
      ]);

      if (loadResult !== 'loaded') {
        console.warn('[DashboardPage] shrinkDataUrlToBytes image load failed or timed out:', loadResult);
        return dataUrl;
      }

      let scale = 1;
      let quality = 0.92;
      const minQuality = 0.5;
      const scaleStep = 0.85;
      const maxLoops = 8;

      for (let i = 0; i < maxLoops; i += 1) {
        if (Date.now() - loadStart > timeoutMs) {
          console.warn('[DashboardPage] shrinkDataUrlToBytes timeout while resizing');
          return dataUrl;
        }
        const canvas = document.createElement('canvas');
        const w = Math.max(1, Math.floor((img.naturalWidth || img.width) * scale));
        const h = Math.max(1, Math.floor((img.naturalHeight || img.height) * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, w, h);

        const candidate = canvas.toDataURL('image/jpeg', quality);
        if (estimateBytes(candidate) <= maxBytes) return candidate;

        if (quality > minQuality) {
          quality = Math.max(minQuality, quality - 0.12);
        } else {
          scale = scale * scaleStep;
        }
      }
    } catch (e) {
      console.warn('[DashboardPage] shrinkDataUrlToBytes failed', e);
    }
    return dataUrl;
  }

  getSelectedSessionImagesByImageKeys(images: SessionImageAsset[]): SessionImageAsset[] {
    const imageKeys = (this.selectedSessionForImages?.imageKeys || [])
      .map((key) => key.trim())
      .filter((key) => !!key);

    if (!imageKeys.length) {
      return [];
    }

    const imageKeySet = new Set(imageKeys);
    return (images || []).filter((image) => {
      const filename = (image.filename || image.fileName || '').trim();
      return !!filename && imageKeySet.has(filename);
    });
  }

  clearSelectedSessionForImages(): void {
    this.selectedSessionForImages = null;
    this.selectedSessionImage = null;
    this.sessionImageDisplayMode = 'original';
    this.closeSessionCardMenu();
  }

  async viewSessionImages(session: SessionImage): Promise<void> {
    this.isSessionPanelLoadingModalOpen = true;
    this.sessionPanelLoadingMessage = 'Loading session images...';
    this.selectedSessionForImages = session;
    this.selectedSessionNotes = session.notes?.trim() || '';
    this.inspectionEngineerLookedSession = !!session.engineerCheckedSession;
    this.selectedSessionImage = null;
    this.sessionImageDisplayMode = 'original';
    this.selectedSessionImages = [];
    this.closeSessionCardMenu();
    console.log('[DashboardPage] Selected session object:', session);

    try {
      await this.fetchSessionImagesFromFirestore(session);
      if (this.selectedSessionImages.length > 0) {
        this.selectSessionImageForMetadata(this.selectedSessionImages[0]);
      }
      this.setPanel('sessionImage');
    } catch (error) {
      console.error('[DashboardPage] Failed while opening session image panel:', error);
    } finally {
      this.isSessionPanelLoadingModalOpen = false;
      this.sessionPanelLoadingMessage = 'Loading session images...';
      this.cdr.markForCheck();
    }
  }

  async deleteSelectedSessionFromViewer(event?: Event): Promise<void> {
    event?.stopPropagation();

    const session = this.selectedSessionForImages;
    if (!session) {
      console.warn('[DashboardPage] delete session button clicked without an active session.');
      return;
    }

    this.openSessionDeleteProgress();
    const deleteSucceeded = await this.logSessionAndAssociatedImagesForDelete(session);
    if (deleteSucceeded) {
      this.closeSessionDeleteProgress();
    }

    this.backToSessions();
  }

  selectSessionImageForMetadata(image: SessionImageAsset): void {
    this.selectedSessionImage = image;
    this.hydrateInspectionFormFromImage(image);
    console.log('[DashboardPage] Selected image for metadata:', image);
  }

  backToSessions(): void {
    this.closeSessionOverviewModal();
    this.selectedSessionImage = null;
    this.selectedSessionForImages = null;
    this.selectedSessionNotes = '';
    this.inspectionNotesExpanded = false;
    this.inspectionNotesText = '';
    this.sessionImageDisplayMode = 'original';
    this.setPanel('sessions');
  }

  onInspectionGalleryToggleChange(checked: boolean): void {
    const mode = checked ? 'withBoxes' : 'original';
    this.setSessionImageDisplayMode(mode);

    // Force new object references so Angular updates bound `src` attributes immediately
    if (this.selectedSessionImage) {
      this.selectedSessionImage = { ...this.selectedSessionImage } as SessionImageAsset;
    } else if (this.selectedSessionImages && this.selectedSessionImages.length > 0) {
      this.selectedSessionImages = this.selectedSessionImages.map(i => ({ ...i }));
    }

    // Trigger change detection to ensure both main image and gallery thumbnails update
    this.cdr.detectChanges();
  }

  onInspectionGalleryVisibilityToggleChange(checked: boolean): void {
    this.inspectionGalleryVisible = checked;
  }

  openSessionOverviewModal(): void {
    if (!this.selectedSessionForImages || this.selectedSessionImages.length === 0) {
      return;
    }
    this.sessionOverviewMetric = 'type';
    this.sessionOverviewPredictionSource = 'raw';
    this.isSessionOverviewModalOpen = true;
  }

  closeSessionOverviewModal(): void {
    this.isSessionOverviewModalOpen = false;
  }

  setSessionOverviewMetric(metric: SessionOverviewMetric): void {
    this.sessionOverviewMetric = metric;
  }

  setSessionOverviewPredictionSource(source: SessionOverviewPredictionSource): void {
    this.sessionOverviewPredictionSource = source;
  }

  getSessionOverviewDateLabel(): string {
    const source = this.selectedSessionForImages?.createdAt;
    const millis = this.resolveTimestampToMillis(source);

    if (!Number.isFinite(millis) || millis <= 0) {
      return 'Date and Time';
    }

    const date = new Date(millis);
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(date);
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }).format(date);

    return `${dateLabel} | ${timeLabel}`;
  }

  getSessionOverviewTotalImages(): number {
    return this.selectedSessionImages.length;
  }

  getSessionOverviewFailedImages(): number {
    return this.selectedSessionImages.filter((image) => this.isFailedSessionImage(image)).length;
  }

  getSessionOverviewUniqueCount(metric: SessionOverviewMetric): number {
    let count = 0;

    this.selectedSessionImages.forEach((image) => {
      const prediction = this.getSessionOverviewPrediction(image);
      const value = this.normalizePredictionMetricValue(metric, prediction?.[metric]);
      if (value !== 'Unknown') {
        count += 1;
      }
    });

    return count;
  }

  getSessionOverviewBreakdown(): SessionOverviewBreakdownItem[] {
    const metric = this.sessionOverviewMetric;
    const counts = new Map<string, number>();

    this.selectedSessionImages.forEach((image) => {
      const prediction = this.getSessionOverviewPrediction(image);
      const value = this.normalizePredictionMetricValue(metric, prediction?.[metric]);

      if (value === 'Unknown') {
        return;
      }

      counts.set(value, (counts.get(value) || 0) + 1);
    });

    const total = this.selectedSessionImages.length;
    const palette = this.getSessionOverviewPalette(metric);

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([label, count], index) => ({
        label,
        count,
        percent: total > 0 ? Math.round((count / total) * 100) : 0,
        color: palette[index % palette.length],
      }));
  }

  getSessionOverviewChartStyle(): string {
    const breakdown = this.getSessionOverviewBreakdown();

    if (!breakdown.length) {
      return 'conic-gradient(#f3f4f6 0deg 360deg)';
    }

    const total = breakdown.reduce((sum, item) => sum + item.count, 0);
    if (!total) {
      return 'conic-gradient(#f3f4f6 0deg 360deg)';
    }

    let currentDegree = 0;
    const slices = breakdown.map((item) => {
      const nextDegree = currentDegree + (item.count / total) * 360;
      const segment = `${item.color} ${currentDegree.toFixed(2)}deg ${nextDegree.toFixed(2)}deg`;
      currentDegree = nextDegree;
      return segment;
    });

    return `conic-gradient(${slices.join(', ')})`;
  }

  getSessionOverviewMetricLabel(metric: SessionOverviewMetric): string {
    if (metric === 'type') {
      return 'Type';
    }

    if (metric === 'shape') {
      return 'Shape';
    }

    return 'Severity';
  }

  getSessionOverviewSourceLabel(source: SessionOverviewPredictionSource): string {
    return source === 'corrected' ? 'Corrected' : 'Raw';
  }

  private getSessionOverviewPrediction(
    image: SessionImageAsset | null | undefined
  ): { type?: string; shape?: string; severity?: string } | null {
    if (!image) {
      return null;
    }

    return this.sessionOverviewPredictionSource === 'corrected'
      ? image.correctedPrediction || image.prediction || null
      : image.prediction || null;
  }

  private getActiveInspectionPrediction(
    image: SessionImageAsset | null | undefined
  ): { type?: string; shape?: string; severity?: string } | null {
    if (!image) {
      return null;
    }

    if (image.engineerCheckedSession) {
      return image.correctedPrediction || null;
    }

    return image.prediction || null;
  }

  private isFailedSessionImage(image: SessionImageAsset | null | undefined): boolean {
    const statusMessage = image?.statusMessage?.trim().toLowerCase();

    if (!statusMessage) {
      return false;
    }

    return statusMessage.includes('prediction failed') || statusMessage.includes('no prediction');
  }

  private normalizePredictionMetricValue(metric: SessionOverviewMetric, value: string | undefined): string {
    if (!value || !value.trim()) {
      return 'Unknown';
    }

    const options = metric === 'type'
      ? this.inspectionTypeOptions
      : metric === 'shape'
        ? this.inspectionShapeOptions
        : this.inspectionSeverityOptions;

    const normalized = value.trim().toLowerCase();
    const matched = options.find((option) => option.toLowerCase() === normalized);
    if (matched) {
      return matched;
    }

    return value.trim();
  }

  private getSessionOverviewPalette(metric: SessionOverviewMetric): string[] {
    if (metric === 'shape') {
      return ['#ff8d3a', '#ffb26b', '#ffd2a7', '#ffe7d1'];
    }

    if (metric === 'severity') {
      return ['#ff6d1f', '#ff9448', '#ffbd7b', '#ffdcbc'];
    }

    return ['#ff7a18', '#ff9c39', '#ffbf72', '#ffe0bc'];
  }

  getInspectionGalleryImageUrl(image: SessionImageAsset): string | null {
    if (this.sessionImageDisplayMode === 'withBoxes') {
      return image.withBoxes || image.original || image.imageUrl || image.originalUrl || null;
    }
    return image.original || image.imageUrl || image.originalUrl || image.withBoxes || null;
  }

  getInspectionSelectedImageTitle(): string {
    const sessionName = this.selectedSessionForImages?.name?.trim();

    if (sessionName) {
      return this.getShortInspectionImageTitle(sessionName);
    }

    const fileName = this.selectedSessionImage ? this.getImageFileName(this.selectedSessionImage) : '';
    return this.getShortInspectionImageTitle(fileName);
  }

  onInspectionMetadataChange(): void {
    if (!this.selectedSessionImage) {
      return;
    }

    this.selectedSessionImage.correctedPrediction = {
      type: this.inspectionDropdownType,
      shape: this.inspectionDropdownShape,
      severity: this.inspectionDropdownSeverity,
    };
    this.selectedSessionImage.notes = this.inspectionNotesText;
    this.selectedSessionImage.engineerCheckedSession = this.inspectionEngineerLookedSession;
  }

  private hydrateInspectionFormFromImage(image: SessionImageAsset): void {
    const prediction = this.getActiveInspectionPrediction(image);

    this.inspectionDropdownType = this.getInspectionOptionValue(
      prediction?.type,
      this.inspectionTypeOptions,
      this.inspectionTypeOptions[0]
    );
    this.inspectionDropdownShape = this.getInspectionOptionValue(
      prediction?.shape,
      this.inspectionShapeOptions,
      this.inspectionShapeOptions[0]
    );
    this.inspectionDropdownSeverity = this.getInspectionOptionValue(
      prediction?.severity,
      this.inspectionSeverityOptions,
      this.inspectionSeverityOptions[0]
    );
    this.inspectionNotesText = image.notes?.trim() || this.selectedSessionNotes;
    this.inspectionEngineerLookedSession =
      this.selectedSessionForImages?.engineerCheckedSession ?? !!image.engineerCheckedSession;
  }

  private getInspectionOptionValue(value: string | undefined, options: string[], fallback: string): string {
    if (!value) {
      return fallback;
    }

    const normalizedValue = value.trim().toLowerCase();
    const matchedOption = options.find((option) => option.toLowerCase() === normalizedValue);
    return matchedOption || fallback;
  }

  private getShortInspectionImageTitle(fullTitle: string): string {
    if (!fullTitle) {
      return 'No image selected';
    }
    // Clean known metadata tokens and leading separators
    const cleaned = fullTitle
      .replace(/userID:[^\s]+/gi, '')
      .replace(/sessionId:[^\s]+/gi, '')
      .replace(/img\d+/gi, '')
      .replace(/^[_\-\s]+/, '')
      .trim();

    const result = cleaned || fullTitle;

    // Truncate to a reasonable display length
    const MAX_LEN = 40;
    if (result.length <= MAX_LEN) return result;

    // Try to preserve file extension when possible
    const lastDot = result.lastIndexOf('.');
    if (lastDot > 0 && lastDot > result.length - 6) {
      const namePart = result.slice(0, lastDot);
      const ext = result.slice(lastDot);
      const allowed = MAX_LEN - ext.length - 1; // 1 for ellipsis
      return namePart.slice(0, Math.max(0, allowed)) + '…' + ext;
    }

    return result.slice(0, MAX_LEN - 1) + '…';
  }

  setSessionImageDisplayMode(mode: 'original' | 'withBoxes'): void {
    if (mode === 'withBoxes' && !this.hasWithBoxesImageForActiveSelection()) {
      return;
    }
    this.sessionImageDisplayMode = mode;
    // Trigger change detection to update all image displays (main viewer + gallery thumbnails)
    this.cdr.detectChanges();
  }

  getSessionImageDisplayModeLabel(): string {
    return this.sessionImageDisplayMode === 'original' ? 'Original' : 'With Boxes';
  }

  getSessionImageDisplayUrl(image: SessionImageAsset | null | undefined): string | null {
    if (!image) {
      return null;
    }

    if (this.sessionImageDisplayMode === 'withBoxes') {
      return image.withBoxes || image.original || image.imageUrl || image.originalUrl || null;
    }

    return image.original || image.imageUrl || image.originalUrl || image.withBoxes || null;
  }

  hasWithBoxesImageForActiveSelection(): boolean {
    const image = this.selectedSessionImage || this.selectedSessionImages[0];
    return !!image?.withBoxes;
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

  setPanel(panel: 'accounts' | 'softDeletedAccounts' | 'pending' | 'sessions' | 'sessionImage' | 'officeLocation' | 'network' | 'allSessionImages' | 'chat') {
    const previousPanel = this.activePanel;
    this.activePanel = panel;

    if (previousPanel !== panel) {
      this.closeFilterModal();
      this.filters.accountName = '';
    }

    if (panel !== 'accounts') {
      this.closeAccountProfileModal();
    }
    if (panel !== 'sessions' && panel !== 'sessionImage') {
      this.clearSelectedSessionForImages();
    }
    if (panel !== 'sessionImage') {
      this.selectedSessionImage = null;
      this.closeSessionOverviewModal();
    }
    if (panel !== 'pending') {
      this.clearSelectedPendingAccount();
    }
    if (panel !== 'officeLocation') {
      this.closeAddOfficeModal();
    }
    if (panel !== 'softDeletedAccounts') {
      this.closeHardDeletePrompt();
    }
    if (panel === 'allSessionImages') {
      this.loadUserGalleryImages();
    }
    // When opening the chat panel, ensure chats are loaded for admin monitoring
    if (panel === 'chat') {
      try {
        this.loadAllChats();
      } catch (e) {
        console.warn('[DashboardPage] loadAllChats failed', e);
      }
    }
  }

  setSessionFilter(filter: 'all' | 'engineer' | 'user') {
    this.activeSessionFilter = filter;
    this.activePanel = 'sessions';
    this.closeAccountProfileModal();
    this.clearSelectedSessionForImages();
    this.clearSelectedPendingAccount();
  }

  filteredSessions(sessions: SessionImage[]) {
    if (this.activeSessionFilter === 'all') {
      return sessions;
    }

    return sessions.filter((session) => session.type === this.activeSessionFilter);
  }

  // Session search and filter methods
  onSessionSearchChange(value: string): void {
    this.sessionSearchTerm = value;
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
      dateTo: '',
      userId: '',
      engineerCheckedSession: 'all',
      notes: 'all',
    };
    this.selectedSessionFilterUser = null;
    this.sessionSearchTerm = '';
  }

  showSortOverlay(): void {
    this.isSortOverlayOpen = true;
  }

  closeSortOverlay(): void {
    this.isSortOverlayOpen = false;
  }

  sortSessions(sortType: 'time-newest' | 'time-oldest' | 'images-most' | 'images-least'): void {
    this.currentSort = sortType;
  }

  /**
   * Open session user filter overlay
   */
  openSessionUserFilterOverlay(): void {
    this.isSessionUserFilterOverlayOpen = true;
  }

  /**
   * Close session user filter overlay
   */
  closeSessionUserFilterOverlay(): void {
    this.isSessionUserFilterOverlayOpen = false;
  }

  /**
   * Select a user to filter sessions by
   */
  selectSessionFilterUser(user: UserProfile): void {
    this.selectedSessionFilterUser = user;
    this.sessionFilters.userId = user.id || '';
    this.closeSessionUserFilterOverlay();
  }

  /**
   * Clear the session user filter
   */
  clearSessionUserFilter(): void {
    this.selectedSessionFilterUser = null;
    this.sessionFilters.userId = '';
  }

  /**
   * Get selected user filter label for button
   */
  getSessionUserFilterLabel(): string {
    if (!this.selectedSessionFilterUser) {
      return 'Filter by User';
    }
    const firstName = this.selectedSessionFilterUser.firstName || '';
    const lastName = this.selectedSessionFilterUser.lastName || '';
    const name = `${firstName} ${lastName}`.trim();
    return name || 'User';
  }

  getFilteredAndSearchedSessions(sessions: SessionImage[]): SessionImage[] {
    const searchTerm = this.sessionSearchTerm.trim().toLowerCase();

    const filteredSessions = sessions.filter((session) => {
      const matchedUser = session.userId
        ? this.latestUserProfiles.find((user) => (user.id || user.userID) === session.userId)
        : null;

      const searchableText = [
        session.name,
        session.createdBy,
        session.userId,
        matchedUser ? this.getFullName(matchedUser) : null,
        matchedUser?.email,
      ]
        .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
        .join(' ')
        .toLowerCase();

      const searchMatch = !searchTerm || searchableText.includes(searchTerm);

      // Filter by creator
      const createdByMatch = !this.sessionFilters.createdBy ||
        session.createdBy?.toLowerCase().includes(this.sessionFilters.createdBy.toLowerCase());

      // Filter by userId
      const userIdMatch = !this.sessionFilters.userId ||
        (session.userId && session.userId.includes(this.sessionFilters.userId));

      const engineerCheckedValue = this.sessionFilters.engineerCheckedSession;
      const engineerCheckedMatch =
        engineerCheckedValue === 'all' ||
        (engineerCheckedValue === 'checked' ? !!session.engineerCheckedSession : !session.engineerCheckedSession);

      const sessionNotes = session.notes?.trim() || '';
      const notesMatch =
        this.sessionFilters.notes === 'all' ||
        (this.sessionFilters.notes === 'with-notes' ? sessionNotes.length > 0 : sessionNotes.length === 0);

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

      return searchMatch && createdByMatch && userIdMatch && engineerCheckedMatch && notesMatch && dateMatch;
    });

    return filteredSessions.sort((a, b) => this.compareSessionsForSort(a, b));
  }

  getSortedAndFilteredSessions(sessions: SessionImage[]): SessionImage[] {
    return this.getFilteredAndSearchedSessions(sessions);
  }

  getSessionSortLabel(): string {
    switch (this.currentSort) {
      case 'time-oldest':
        return 'Oldest First';
      case 'images-most':
        return 'Most Images';
      case 'images-least':
        return 'Least Images';
      default:
        return 'Most Recent';
    }
  }

  private compareSessionsForSort(a: SessionImage, b: SessionImage): number {
    switch (this.currentSort) {
      case 'time-oldest':
        return this.resolveTimestampToMillis(a.createdAt) - this.resolveTimestampToMillis(b.createdAt);
      case 'images-most':
        return this.getSessionImageCount(b) - this.getSessionImageCount(a);
      case 'images-least':
        return this.getSessionImageCount(a) - this.getSessionImageCount(b);
      case 'time-newest':
      default:
        return this.resolveTimestampToMillis(b.createdAt) - this.resolveTimestampToMillis(a.createdAt);
    }
  }

  private getSessionImageCount(session: SessionImage): number {
    return session.imageKeys?.length || session.imageUrls?.length || session.images?.length || 0;
  }

  async openChatWithUserFromMap(engineer: Partial<UserProfile>): Promise<void> {
    // This is an admin dashboard without chat functionality
    // Log the interaction or perform other admin-related actions
    console.log('[DashboardPage] Engineer selected from map:', engineer);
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
      case 'softDeletedAccounts':
        return 'Soft Deleted Accounts';
      case 'pending':
        return 'Pending Accounts';
      case 'sessions':
        return 'Sessions';
      case 'sessionImage':
        return 'Session Images';
      case 'officeLocation':
        return 'Office';
      default:
        return 'Accounts';
    }
  }

  get panelSubtitle() {
    switch (this.activePanel) {
      case 'softDeletedAccounts':
        return 'Recoverable User Accounts';
      case 'pending':
        return 'Pending Accounts';
      case 'sessions':
        return 'Session Catalog';
      case 'sessionImage':
        return 'Session Image Objects';
      case 'officeLocation':
        return 'Location and Office Directory';
      default:
        return 'Engineer Accounts';
    }
  }

  get panelPillLabel() {
    if (this.activePanel === 'sessions') {
      return this.sessionPillLabel;
    }

    if (this.activePanel === 'sessionImage') {
      return 'Session Images';
    }

    if (this.activePanel === 'officeLocation') {
      return 'Office';
    }

    if (this.activePanel === 'softDeletedAccounts') {
      return 'Archived';
    }

    if (this.activePanel === 'allSessionImages') {
      return 'Gallery';
    }

    return this.activePanel === 'pending' ? 'Pending' : 'Accounts';
  }

  get panelHeaderTitle() {
    if (this.activePanel === 'sessions') {
      return this.sessionHeaderTitle;
    }

    if (this.activePanel === 'sessionImage') {
      return 'Session Images';
    }

    if (this.activePanel === 'officeLocation') {
      return 'Office Locations';
    }

    if (this.activePanel === 'softDeletedAccounts') {
      return 'Soft Deleted Accounts';
    }

    if (this.activePanel === 'allSessionImages') {
      return 'All Session Images';
    }

    return this.activePanel === 'pending' ? 'Pending Accounts' : 'Accounts';
  }

  openFilterModal(): void {
    this.showFilterModal = true;
  }

  closeFilterModal(): void {
    this.showFilterModal = false;
  }

  resetFilters(): void {
    this.filters = {
      accountName: '',
      accountId: '',
      type: '',
      dateFrom: '',
      dateTo: ''
    };
  }

  applyFilters(accounts: (UserProfile | PendingAccount)[] | null): (UserProfile | PendingAccount)[] {
    if (!accounts) return [];

    return accounts.filter((account) => {
      // Filter by account name (full name)
      if (this.filters.accountName) {
        const searchTerm = this.filters.accountName.toLowerCase();
        const fullName = this.getFullName(account as UserProfile).toLowerCase();
        const email = ((account as UserProfile).email || '').toLowerCase();

        if (!fullName.includes(searchTerm) && !email.includes(searchTerm)) {
          return false;
        }
      }

      // Filter by account ID
      if (this.filters.accountId) {
        const userId = ((account as UserProfile).id || (account as UserProfile).userID || '').toLowerCase();
        if (!userId.includes(this.filters.accountId.toLowerCase())) {
          return false;
        }
      }

      // Filter by type (role)
      if (this.filters.type) {
        const role = ((account as UserProfile).role || '').toLowerCase();
        if (role !== this.filters.type.toLowerCase()) {
          return false;
        }
      }

      // Filter by date range
      if (this.filters.dateFrom || this.filters.dateTo) {
        const createdAtTime = this.resolveTimestampToMillis(
          (account as UserProfile).createdAt || (account as UserProfile).softDeletedAt || (account as PendingAccount).createdAt
        );
        
        if (this.filters.dateFrom) {
          const fromTime = new Date(this.filters.dateFrom).getTime();
          if (createdAtTime < fromTime) {
            return false;
          }
        }

        if (this.filters.dateTo) {
          const toTime = new Date(this.filters.dateTo).getTime();
          if (createdAtTime > toTime) {
            return false;
          }
        }
      }

      return true;
    });
  }

  // --- Map Bottom Sheet Methods ---
  toggleMapBottomSheet(): void {
    this.isMapBottomSheetActive = !this.isMapBottomSheetActive;
  }

  onMapSheetDragStart(event: MouseEvent | TouchEvent): void {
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
    try {
      // Simulated download process
      for (let i = 0; i <= 100; i += 10) {
        this.offlineDownloadProgressPct = i;
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      this.offlineDownloadStatusText = 'Download complete!';
    } catch (error) {
      this.offlineDownloadStatusText = 'Download failed.';
      console.error('[NetworkPanel] Offline download error:', error);
    } finally {
      this.offlineDownloadInProgress = false;
    }
  }

  async clearOfflineMapCache(): Promise<void> {
    this.downloadedOfflineAreas = [];
    this.offlineDownloadStatusText = 'Offline cache cleared.';
    console.log('[NetworkPanel] Offline map cache cleared.');
  }

  getMapBootstrapToneIcon(): string {
    switch (this.mapBootstrapStatusTone) {
      case 'loading':
        return '⏳';
      case 'success':
        return '✓';
      case 'offline':
        return '✖';
      case 'warning':
        return '⚠';
      default:
        return '?';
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
   * Note: Dashboard is an admin interface, so this logs/displays the interaction
   */
  onMapChatInitiated(event: { engineer: any; markerData: any }): void {
    console.log('[DashboardPage] Chat initiated from map (admin dashboard - display only):', event);
    
    if (!event.engineer || !event.engineer.id) {
      console.warn('[DashboardPage] Invalid engineer data for chat');
      return;
    }

    // Display engineer info in map bottom sheet (already active from component)
    this.selectedMapEngineer = event.engineer;

    // Log the interaction for admin purposes
    const engineerName = `${event.engineer.firstName || ''} ${event.engineer.lastName || ''}`.trim() || event.engineer.email || 'Engineer';
    const engineerEmail = event.engineer.email;
    const location = event.markerData?.payload?.address || event.markerData?.address;
    const distance = event.markerData?.distanceFromCenterMeters;

    console.log('[DashboardPage] Engineer interaction recorded:', {
      engineerId: event.engineer.id,
      engineerName,
      engineerEmail,
      location,
      distance,
      timestamp: new Date().toISOString()
    });

    // For admin monitoring, open the chat view with this engineer (reuse existing logic)
    try {
      // attempt to open or create a chat with the engineer
      this.openChatWithUser(event.engineer as any).catch((e) => {
        console.warn('[DashboardPage] openChatWithUser failed', e);
      });
    } catch (e) {
      console.warn('[DashboardPage] Could not open chat from map initiation', e);
    }
  }

  /**
   * Load all user gallery images from S3
   * Images with 'user' prefix are fetched and displayed in a gallery
   */
  private async loadUserGalleryImages(): Promise<void> {
    try {
      this.isLoadingGalleryImages = true;
      console.log('[DashboardPage] Loading user gallery images...');
      const userImages = await this.imageStorage.fetchAllUserImagesFromS3(
        (current, total) => {
          console.log(`[DashboardPage] Fetching user images: ${current}/${total}`);
        }
      );
      
      console.log('[DashboardPage] Loaded', userImages.length, 'user gallery images');
      
      // Log each S3 image with its details
      console.log('[DashboardPage] S3 Images:');
      userImages.forEach((image, index) => {
        console.log(`[${index + 1}] Image Name: ${image.filename}`, {
          filename: image.filename,
          imageUrl: image.original,
          sessionId: image.sessionId,
          userId: image.userId,
          timestamp: image.timestamp,
          hasPrediction: image.hasPrediction
        });
      });
      
      this.userGalleryImages$ = of(userImages);
      this.isLoadingGalleryImages = false;
    } catch (error) {
      console.error('[DashboardPage] Error loading user gallery images:', error);
      this.userGalleryImages$ = of([]);
      this.isLoadingGalleryImages = false;
    }
  }

  /**
   * Extract base filename by removing version suffix (_original, _withBoxes, and timestamp)
   */
  private getBaseFilename(filename: string): string {
    // Remove _original[timestamp].jpg or _withBoxes[timestamp].jpg patterns
    // Handle case-insensitive matching
    const lowerFilename = filename.toLowerCase();
    
    // Match _original followed by digits and .jpg
    let match = filename.match(/_original\d+\.jpg$/i);
    if (match) {
      return filename.substring(0, filename.length - match[0].length);
    }
    
    // Match _withboxes followed by digits and .jpg (case-insensitive)
    match = filename.match(/_withboxes\d+\.jpg$/i);
    if (match) {
      return filename.substring(0, filename.length - match[0].length);
    }
    
    return filename;
  }

  /**
   * Find paired image (original or withboxes counterpart)
   */
  private findPairedImage(image: StoredImage, allImages: StoredImage[]): StoredImage | null {
    const baseFilename = this.getBaseFilename(image.filename);
    const lowerImageFilename = image.filename.toLowerCase();
    const isOriginal = lowerImageFilename.includes('_original');
    
    console.log('[findPairedImage] Looking for pair:');
    console.log('  Current:', image.filename);
    console.log('  Base:', baseFilename);
    console.log('  Is Original:', isOriginal);
    console.log('  Searching in:', allImages.length, 'images');

    const pair = allImages.find((img) => {
      const imgBase = this.getBaseFilename(img.filename);
      const lowerImgFilename = img.filename.toLowerCase();
      const matches = imgBase === baseFilename;
      const hasOppositeType = isOriginal ? lowerImgFilename.includes('_withboxes') : lowerImgFilename.includes('_original');
      
      if (matches && hasOppositeType) {
        console.log('[findPairedImage] ✓ FOUND:', img.filename);
        return true;
      }
      
      return false;
    });
    
    if (!pair) {
      console.log('[findPairedImage] ✗ NOT FOUND - no matching image with opposite type');
    }
    
    return pair || null;
  }

  /**
   * Open the gallery image viewer modal
   */
  openGalleryImageModal(image: StoredImage, allImages: StoredImage[], event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    
    const isOriginal = image.filename.toLowerCase().includes('_original');
    const pairedImage = this.findPairedImage(image, allImages);
    
    // Store all images for later use in toggle
    this.galleryAllImages = allImages;
    
    this.selectedGalleryImage = image;
    this.selectedGalleryImagePair = {
      original: isOriginal ? image : pairedImage,
      withboxes: isOriginal ? pairedImage : image
    };
    this.galleryImageDisplayMode = 'original';
    this.galleryImageIsFavorite = false;
    this.showGalleryImageModal = true;
    
    console.log('[DashboardPage] Gallery image modal opened:', {
      baseFilename: this.getBaseFilename(image.filename),
      original: this.selectedGalleryImagePair.original?.filename,
      originalUrl: this.selectedGalleryImagePair.original?.original,
      withboxes: this.selectedGalleryImagePair.withboxes?.filename,
      withboxesUrl: this.selectedGalleryImagePair.withboxes?.original
    });
  }

  /**
   * Close the gallery image viewer modal
   */
  closeGalleryImageModal(): void {
    this.showGalleryImageModal = false;
    this.selectedGalleryImage = null;
    this.selectedGalleryImagePair = { original: null, withboxes: null };
    this.galleryAllImages = [];
    this.galleryImageIsFavorite = false;
  }

  /**
   * Toggle favorite status for the selected gallery image
   */
  toggleGalleryImageFavorite(): void {
    if (this.selectedGalleryImage) {
      this.galleryImageIsFavorite = !this.galleryImageIsFavorite;
      console.log('[DashboardPage] Image favorite toggled:', {
        filename: this.selectedGalleryImage.filename,
        isFavorite: this.galleryImageIsFavorite
      });
    }
  }

  /**
   * Get the current gallery image URL for display
   * Getter ensures the binding is reactive and re-evaluates on each change
   */
  getGalleryImageUrl(): string {
    const url = this.selectedGalleryImage?.original || '';
    console.log('[DashboardPage] getGalleryImageUrl() called - returning:', url?.substring(0, 80));
    return url;
  }

  /**
   * Toggle between original and withboxes display mode
   */
  toggleGalleryImageDisplayMode(): void {
    // Switch mode first
    const newMode = this.galleryImageDisplayMode === 'original' ? 'withboxes' : 'original';
    this.galleryImageDisplayMode = newMode;
    
    console.log('\n=== TOGGLE START ===');
    console.log('[DashboardPage] Toggling gallery image mode to:', newMode);
    console.log('[DashboardPage] Current pair state:');
    console.log('  - original:', this.selectedGalleryImagePair.original?.filename);
    console.log('    URL:', this.selectedGalleryImagePair.original?.original?.substring(0, 80) || 'NULL');
    console.log('  - withboxes:', this.selectedGalleryImagePair.withboxes?.filename);
    console.log('    URL:', this.selectedGalleryImagePair.withboxes?.original?.substring(0, 80) || 'NULL');
    console.log('[DashboardPage] Currently displaying:', this.selectedGalleryImage?.filename);
    console.log('[DashboardPage] Currently displaying URL:', this.selectedGalleryImage?.original?.substring(0, 80) || 'NULL');
    console.log('[DashboardPage] Gallery all images count:', this.galleryAllImages?.length || 0);

    // Determine which image to display
    let nextImage: StoredImage | null = null;

    if (newMode === 'withboxes') {
      // Try to use stored withboxes image
      if (this.selectedGalleryImagePair.withboxes) {
        nextImage = this.selectedGalleryImagePair.withboxes;
        console.log('[DashboardPage] ✓ Using stored withboxes image');
      } else if (this.selectedGalleryImage && this.galleryAllImages.length > 0) {
        // Fallback: search for paired image again
        console.log('[DashboardPage] ⚠ No stored withboxes, searching for pair in', this.galleryAllImages.length, 'images');
        nextImage = this.findPairedImage(this.selectedGalleryImage, this.galleryAllImages);
        if (nextImage) {
          this.selectedGalleryImagePair.withboxes = nextImage;
          console.log('[DashboardPage] ✓ Found withboxes pair:', nextImage.filename);
          console.log('[DashboardPage]   URL:', nextImage.original?.substring(0, 80));
        } else {
          console.warn('[DashboardPage] ✗ No withboxes pair found for:', this.selectedGalleryImage.filename);
        }
      }
    } else {
      // Original mode
      if (this.selectedGalleryImagePair.original) {
        nextImage = this.selectedGalleryImagePair.original;
        console.log('[DashboardPage] ✓ Using stored original image');
      } else if (this.selectedGalleryImage && this.galleryAllImages.length > 0) {
        // Fallback: search for paired image again
        console.log('[DashboardPage] ⚠ No stored original, searching for pair in', this.galleryAllImages.length, 'images');
        nextImage = this.findPairedImage(this.selectedGalleryImage, this.galleryAllImages);
        if (nextImage) {
          this.selectedGalleryImagePair.original = nextImage;
          console.log('[DashboardPage] ✓ Found original pair:', nextImage.filename);
          console.log('[DashboardPage]   URL:', nextImage.original?.substring(0, 80));
        } else {
          console.log('[DashboardPage] ⚠ No pair found, keeping current image');
          nextImage = this.selectedGalleryImage;
        }
      }
    }

    // Update the displayed image
    if (nextImage && nextImage.original) {
      const oldUrl = this.selectedGalleryImage?.original?.substring(0, 80);
      const newUrl = nextImage.original.substring(0, 80);
      
      console.log('[DashboardPage] URL CHANGE:');
      console.log('  FROM:', oldUrl);
      console.log('  TO:  ', newUrl);
      
      this.selectedGalleryImage = nextImage;
      // Force Angular to detect the change and re-render
      this.cdr.markForCheck();
      
      console.log('[DashboardPage] ✓ Image updated, new getGalleryImageUrl():', this.getGalleryImageUrl().substring(0, 80));
    } else {
      console.error('[DashboardPage] ✗ FAILED - nextImage is null or has no URL:', nextImage);
    }
    console.log('=== TOGGLE END ===\n');
  }

  /**
   * Update gallery search term
   */
  onGallerySearchChange(value: string): void {
    this.gallerySearchTerm = value;
  }

  /**
   * Open gallery sort overlay
   */
  openGallerySortOverlay(): void {
    this.isGallerySortOverlayOpen = true;
  }

  /**
   * Close gallery sort overlay
   */
  closeGallerySortOverlay(): void {
    this.isGallerySortOverlayOpen = false;
  }

  /**
   * Update gallery sort type
   */
  sortGalleryImages(sortType: 'filename-az' | 'filename-za' | 'date-newest' | 'date-oldest'): void {
    this.gallerySortType = sortType;
  }

  /**
   * Open gallery filter overlay
   */
  openGalleryFilterOverlay(): void {
    this.isGalleryFilterOverlayOpen = true;
  }

  /**
   * Close gallery filter overlay
   */
  closeGalleryFilterOverlay(): void {
    this.isGalleryFilterOverlayOpen = false;
  }

  /**
   * Reset gallery filters
   */
  resetGalleryFilters(): void {
    this.galleryFilters = {
      filename: '',
      sessionId: '',
      userId: '',
      dateFrom: '',
      dateTo: ''
    };
  }

  /**
   * Open gallery user filter overlay
   */
  openGalleryUserFilterOverlay(): void {
    this.isGalleryUserFilterOverlayOpen = true;
  }

  /**
   * Close gallery user filter overlay
   */
  closeGalleryUserFilterOverlay(): void {
    this.isGalleryUserFilterOverlayOpen = false;
  }

  /**
   * Select a user to filter gallery by
   */
  selectGalleryFilterUser(user: UserProfile): void {
    this.selectedGalleryFilterUser = user;
    this.galleryFilters.userId = user.id || '';
    this.closeGalleryUserFilterOverlay();
  }

  /**
   * Clear the user filter
   */
  clearGalleryUserFilter(): void {
    this.selectedGalleryFilterUser = null;
    this.galleryFilters.userId = '';
  }

  /**
   * Get selected user filter label for button
   */
  getGalleryUserFilterLabel(): string {
    if (!this.selectedGalleryFilterUser) {
      return 'Filter by User';
    }
    const firstName = this.selectedGalleryFilterUser.firstName || '';
    const lastName = this.selectedGalleryFilterUser.lastName || '';
    const name = `${firstName} ${lastName}`.trim();
    return name || 'User';
  }

  /**
   * Apply filtering and sorting to gallery images, deduplicating by base filename
   */
  getFilteredAndSortedGalleryImages(images: StoredImage[]): StoredImage[] {
    let filtered = images.filter((image) => {
      const matchesSearch = !this.gallerySearchTerm || 
        image.filename.toLowerCase().includes(this.gallerySearchTerm.toLowerCase()) ||
        (image.sessionId && image.sessionId.toLowerCase().includes(this.gallerySearchTerm.toLowerCase())) ||
        (image.userId && image.userId.toLowerCase().includes(this.gallerySearchTerm.toLowerCase()));

      const matchesFilters = 
        (!this.galleryFilters.filename || image.filename.toLowerCase().includes(this.galleryFilters.filename.toLowerCase())) &&
        (!this.galleryFilters.sessionId || (image.sessionId && image.sessionId.includes(this.galleryFilters.sessionId))) &&
        (!this.galleryFilters.userId || (image.userId && image.userId.includes(this.galleryFilters.userId)));

      return matchesSearch && matchesFilters;
    });

    // Deduplicate by base filename - keep only original or first occurrence
    const seenBasenames = new Set<string>();
    const deduplicated = filtered.filter((image) => {
      const baseFilename = this.getBaseFilename(image.filename);
      if (seenBasenames.has(baseFilename)) {
        return false;
      }
      seenBasenames.add(baseFilename);
      return true;
    });

    // Apply sorting
    deduplicated.sort((a, b) => {
      switch (this.gallerySortType) {
        case 'filename-az':
          return a.filename.localeCompare(b.filename);
        case 'filename-za':
          return b.filename.localeCompare(a.filename);
        case 'date-newest':
          return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
        case 'date-oldest':
          return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
        default:
          return 0;
      }
    });

    return deduplicated;
  }

  // ==================== Chat Methods (Admin Monitoring) ====================

  /**
   * Load ALL chats from the system (admin monitoring view)
   * Shows conversations between any users, not just current user
   */
  private loadAllChats(): void {
    try {
      this.chatsSub?.unsubscribe();
    } catch {}

    const currentUid = this.auth3.getCurrentUser()?.uid || '';
    console.log('[DashboardPage] loadAllChats() start', {
      currentUid,
      isLoggedIn: this.isLoggedIn,
      activePanel: this.activePanel,
    });

    // For admin monitoring, we need to get all chats from the collection
    const chatsRef = collection(this.firestore, 'chats');
    this.chatsSub = (collectionData(chatsRef, { idField: 'chatId' }) as Observable<Chat[]>).subscribe(
      (rawChats) => {
        console.log('[DashboardPage] All chats loaded (admin monitoring):', rawChats);

        this.hydrateChatsForDisplay(rawChats || [], currentUid)
          .then((hydratedChats) => {
            this.chats = hydratedChats;
            console.log('[DashboardPage] Chats hydrated successfully:', this.chats);
            this.cdr.markForCheck();
          })
          .catch((error) => {
            console.warn('[DashboardPage] Failed to hydrate chat previews:', error);
            this.chats = (rawChats || []).map((chat) => ({
              ...chat,
              chatId: this.resolveChatId(chat) || chat.chatId || (chat as any).id,
              name: chat.name || chat.chatId,
            }));
            this.cdr.markForCheck();
          });
      },
      (error) => {
        console.error('[DashboardPage] Error loading all chats:', error);
        this.chats = [];
        this.cdr.markForCheck();
      }
    );
  }

  onSearch(value: string) {
    const v = (value || '').toString();
    this.searchTerm$.next(v);
    this.searchActive = !!v.trim();
    this.closeChatMenu();
  }

  onSearchFocus() {
    this.searchActive = true;
    this.closeChatMenu();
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

  openSessionShareModal(): void {
    console.log('[DashboardPage] openSessionShareModal() called from chat main', {
      activeChatId: this.currentChatId,
      activeChatName: this.activeChat?.name || null,
      messagesCount: this.messages.length,
    });
  }

  async openChatOverviewModal(): Promise<void> {
    const chatId = this.currentChatId;
    const participantIds = (this.currentChatParticipants || []).filter(Boolean);

    if (!chatId || participantIds.length === 0) {
      return;
    }

    const resolvedParticipants = await Promise.all(
      participantIds.slice(0, 2).map(async (participantId) => ({
        id: participantId,
        name: await this.resolveUserDisplayNameById(participantId),
      }))
    );

    this.chatOverviewParticipants = resolvedParticipants;
    this.showChatOverviewModal = true;
    this.cdr.markForCheck();
  }

  closeChatOverviewModal(): void {
    this.showChatOverviewModal = false;
  }

  toggleChatMenu(chat: Chat, event: Event): void {
    event.stopPropagation();

    const chatId = this.resolveChatId(chat);
    if (!chatId) {
      return;
    }

    this.openChatMenuId = this.openChatMenuId === chatId ? null : chatId;
  }

  closeChatMenu(): void {
    this.openChatMenuId = null;
  }

  openChatDeleteConfirmModal(chat: Chat, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }

    const chatId = this.resolveChatId(chat);
    if (!chatId) {
      return;
    }

    this.closeChatMenu();
    this.chatDeleteTarget = chat;
    this.chatDeleteErrorMessage = '';
    this.showChatDeleteConfirmModal = true;
  }

  closeChatDeleteConfirmModal(): void {
    if (this.isDeletingChat) {
      return;
    }

    this.showChatDeleteConfirmModal = false;
    this.chatDeleteTarget = null;
    this.chatDeleteErrorMessage = '';
  }

  get filteredChatsForSidebar(): Chat[] {
    const term = (this.searchTerm$.value || '').trim().toLowerCase();

    if (!term) {
      return this.chats;
    }

    return this.chats.filter((chat) => {
      const chatId = this.resolveChatId(chat) || '';
      const chatName = (chat.name || '').toLowerCase();
      const participantIds = (chat.participants || []).join(' ').toLowerCase();
      const participantNames = (chat.participants || [])
        .map((participantId) => {
          const user = this.latestUserProfiles.find((profile) => (profile.id || profile.userID) === participantId) || null;
          return user ? `${user.firstName || ''} ${user.lastName || ''}`.trim().toLowerCase() : '';
        })
        .filter(Boolean)
        .join(' ');

      return [chatId.toLowerCase(), chatName, participantIds, participantNames].some((value) => value.includes(term));
    });
  }

  async confirmChatDelete(): Promise<void> {
    const chat = this.chatDeleteTarget;
    const chatId = this.resolveChatId(chat);

    if (!chatId || !chat) {
      this.closeChatDeleteConfirmModal();
      return;
    }

    this.isDeletingChat = true;
    this.chatDeleteErrorMessage = '';

    try {
      await this.chatService.deleteChat(chatId);

      if (this.currentChatId === chatId) {
        this.messagesSub?.unsubscribe();
        this.presenceSub?.unsubscribe();
        this.typingSub?.unsubscribe();
        this.currentChatId = null;
        this.currentChatParticipants = [];
        this.activeChat = null;
        this.messages = [];
        this.activeChatPresence = null;
        this.isOtherUserTyping = false;
      }

      this.chatDeleteTarget = null;
      this.showChatDeleteConfirmModal = false;
      this.closeChatMenu();
      this.cdr.markForCheck();
    } catch (error) {
      console.error('[DashboardPage] confirmChatDelete() failed', { chatId, error });
      this.chatDeleteErrorMessage = 'Unable to delete the chat right now. Please try again.';
    } finally {
      this.isDeletingChat = false;
    }
  }

  get chatOverviewTotalMessages(): number {
    return this.messages.length;
  }

  onChatSidebarItemSelect(chat: Chat, trigger: 'click' | 'enter' | 'space' = 'click'): void {
    this.closeChatMenu();
    const resolvedChatId = this.resolveChatId(chat);
    console.log('[DashboardPage] chat-sidebar__item selected', {
      trigger,
      resolvedChatId,
      chatId: chat?.chatId || null,
      fallbackId: (chat as any)?.id || null,
      chatName: chat?.name || null,
      participants: chat?.participants || [],
      currentActivePanel: this.activePanel,
      previousCurrentChatId: this.currentChatId,
    });

    void this.openChatFromList(chat);
  }

  async openChatFromList(chat: Chat) {
    const chatId = this.resolveChatId(chat);
    if (!chatId) {
      console.warn('[DashboardPage] openChatFromList() aborted: chat has no chatId/id', chat);
      return;
    }

    this.closeChatMenu();

    const currentUid = this.auth3.getCurrentUser()?.uid || '';
    const uid = currentUid;
    console.log('[DashboardPage] openChatFromList() selected', {
      chatId,
      currentUid,
      chatName: chat?.name,
      participants: chat?.participants,
      currentActivePanel: this.activePanel,
    });

    this.currentChatId = chatId;
    this.currentChatParticipants = [...(chat.participants || [])];
    this.activeChat = { id: chatId, name: chat.name || chatId };
    this.messages = [];
    this.isOtherUserTyping = false;

    // ensure chat panel is visible when opening a conversation
    try { this.setPanel('chat'); } catch (e) {}

    if (this.messagesSub) this.messagesSub.unsubscribe();
    if (this.presenceSub) this.presenceSub.unsubscribe();
    if (this.typingSub) this.typingSub.unsubscribe();

    this.messagesSub = this.chatService.getMessages(chatId).subscribe(async (msgs) => {
      console.log('[DashboardPage] messages stream update', {
        chatId,
        messageCount: msgs?.length || 0,
        firstMessageId: msgs?.[0]?.id || null,
        firstMessageSender: msgs?.[0]?.senderId || null,
      });
      this.messages = msgs || [];
      // scroll and mark as read for incoming messages
      setTimeout(() => this.scrollToBottom(), 50);
      if (chatId && uid) {
        const unread = this.messages.filter((msg) => !msg.isRead && msg.senderId !== uid && !!msg.id);
        for (const msg of unread) {
          try {
            await this.chatService.markMessageAsRead(chatId, msg.id!);
          } catch (e) {
            console.warn('[DashboardPage] markMessageAsRead failed', e);
          }
        }
      }
    }, (error) => {
      console.error('[DashboardPage] messages stream error', {
        chatId,
        error,
      });
    });

    console.log('[DashboardPage] messages subscription attached', {
      chatId,
      uid,
    });

    if (chatId && uid) {
      this.subscribeToTypingState(chatId, uid);
    }

    // observe presence of other participant
    const other = (chat.participants || []).find((p) => p !== uid) || null;
    if (other) {
      this.presenceSub = this.chatService.observeUserPresence(other).subscribe((p) => {
        this.activeChatPresence = p || null;
        this.cdr.markForCheck();
      });

      try {
        const userDoc = await getDoc(doc(this.firestore, 'users', other));
        const data = userDoc.exists() ? (userDoc.data() as any) : null;
        const resolvedName = data ? `${data.firstName || ''} ${data.lastName || ''}`.trim() : '';
        this.activeChat = { id: other, name: resolvedName || chat.name || other };
      } catch (e) {
        this.activeChat = { id: other, name: chat.name || other };
      }
    }

    this.cdr.markForCheck();
  }

  deleteChat(chat: Chat, event?: Event): void {
    this.openChatDeleteConfirmModal(chat, event);
  }

  async openChatWithUser(user: UserProfile) {
    const currentUid = this.auth3.getCurrentUser()?.uid || '';
    if (!currentUid) return;
    if (!user?.id) {
      console.warn('[DashboardPage] cannot start chat: user has no id', user);
      return;
    }

    const chat = await this.chatService.createOrEnsureChat(currentUid, user.id || '');
    this.currentChatParticipants = [...(chat.participants || [currentUid, user.id || ''])];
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

  private async hydrateChatsForDisplay(rawChats: Chat[], currentUid: string): Promise<Chat[]> {
    const hydratedChats = await Promise.all(
      (rawChats || []).map(async (chat) => {
        const resolvedChatId = this.resolveChatId(chat) || '';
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
          chatId: resolvedChatId,
          name: chatName || resolvedChatId || chat.chatId,
        };
      })
    );

    return hydratedChats.sort(
      (a, b) => this.resolveTimestampToMillis(b.timestamp) - this.resolveTimestampToMillis(a.timestamp)
    );
  }

  private resolveChatId(chat: Chat | null | undefined): string | null {
    const chatId = chat?.chatId || (chat as any)?.id;
    if (!chatId || typeof chatId !== 'string') {
      return null;
    }

    return chatId;
  }

  private subscribeToTypingState(chatId: string, currentUid: string): void {
    try {
      this.typingSub?.unsubscribe();
    } catch {}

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

  private composeUserDisplayName(user: Partial<UserProfile> | null | undefined): string {
    if (!user) {
      return '';
    }

    const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
    return fullName || user.email || '';
  }

  private async resolveUserDisplayNameById(userId: string): Promise<string> {
    const cachedUser = this.latestUserProfiles.find((user) => (user.id || user.userID) === userId) || null;
    if (cachedUser) {
      return this.getFullName(cachedUser);
    }

    try {
      const userDoc = await getDoc(doc(this.firestore, 'users', userId));
      if (!userDoc.exists()) {
        return userId || 'Unknown user';
      }

      const userData = userDoc.data() as UserProfile;
      return this.getFullName(userData) || userData.email || userId || 'Unknown user';
    } catch (error) {
      console.warn('[DashboardPage] Unable to resolve user name for chat overview', { userId, error });
      return userId || 'Unknown user';
    }
  }
}
