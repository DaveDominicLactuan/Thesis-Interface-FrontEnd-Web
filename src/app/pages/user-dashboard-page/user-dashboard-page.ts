import { Component, OnDestroy, ViewChild, ElementRef, ChangeDetectorRef } from '@angular/core';
import { Firestore, collection, collectionData, doc, getDoc, setDoc, serverTimestamp, query, where, getDocs, deleteDoc } from '@angular/fire/firestore';
import { Observable, tap, BehaviorSubject, combineLatest, map, Subscription, of, switchMap } from 'rxjs';
import { ChatService, Chat, Message, TypingState } from '../../services/chat.service';
import { Auth3Service } from '../../services/auth3';
import { ImageStorage, StoredImage } from '../../services/image-storage';
import { Timestamp } from 'firebase/firestore';
import { Router } from '@angular/router';
import { RegistrationMapCoordinates } from '../../components/registration-leaflet-map/registration-leaflet-map';

// NOTE: Capacitor imports commented out - this is a web project, not mobile
// import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
// import { Capacitor } from '@capacitor/core';

// NOTE: CrackDetectionService is in the Ionic mobile project, not available in web dashboard
// The service is called optionally in processDataUrl with runtime type checking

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
  imageKeys?: string[];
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
  // S3 Storage properties
  originalS3Key?: string;
  originalS3Url?: string;
  withBoxesS3Key?: string;
  withBoxesS3Url?: string;
  original?: string | null;
  withBoxes?: string | null;
  prediction?: { type?: string; shape?: string; severity?: string } | null;
  correctedPrediction?: { type?: string; shape?: string; severity?: string } | null;
  rawPrediction?: { type?: string; shape?: string; severity?: string } | null;
  notes?: string;
  engineerCheckedSession?: boolean;
};

type BoundingBox = {
  x: number;
  y: number;
  w: number;
  h: number;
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
  activePanel: 'network' | 'accounts' | 'pending' | 'chat' | 'unread' | 'sessions' | 'map' | 'officeLocation' | 'sessionImage' | 'allSessionImages' | 'startSession' | 'startNewSession' |'reviewSession' = 'network';
  // New review state panel
  // extend activePanel union to include reviewSession at runtime checks
  // (we'll set string 'reviewSession' when transitioning)
  activeSessionFilter: 'all' | 'engineer' | 'user' = 'all';
  requestedTimePlaceholder = 'Date and Time';
  isLoggedIn = false;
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
  isSessionPanelLoadingModalOpen = false;
  sessionPanelLoadingMessage = 'Loading session images...';

  // S3 Image Loading State for session image details
  isS3ImageLoading = false;
  s3LoadingProgressText = 'Loading image from S3...';
  s3ImageDisplayMode: 'original' | 'withBoxes' = 'original';
  s3LoadedImages: { original: string | null; withBoxes: string | null } = { original: null, withBoxes: null };
  s3LoadError: string | null = null;
  inspectionDropdownType = 'Horizontal';
  inspectionDropdownShape = 'Straight';
  inspectionDropdownSeverity = 'Minor';
  inspectionNotesExpanded = false;
  inspectionNotesText = '';
  readonly inspectionNotesMaxLength = 500;
  inspectionEngineerLookedSession = false;
  readonly inspectionTypeOptions = ['Horizontal', 'Vertical', 'Diagonal', 'Network'];
  readonly inspectionShapeOptions = ['Straight', 'Curved', 'Jagged'];
  readonly inspectionSeverityOptions = ['Minor', 'Moderate', 'Severe'];

  // Session Image Collection State (for sessionImage panel)
  sessionImageCollection: Array<{
    session: any;
    images: SessionImageAsset[];
  }> = [];
  isSessionImageCollectionLoading = false;
  sessionImageCollectionError: string | null = null;

  // Gallery image viewer modal state
  userGalleryImages$: Observable<StoredImage[]> = of([]);
  showGalleryImageModal = false;
  selectedGalleryImage: StoredImage | null = null;
  selectedGalleryImagePair: { original: StoredImage | null; withboxes: StoredImage | null } = { original: null, withboxes: null };
  galleryAllImages: StoredImage[] = [];
  galleryImageIsFavorite = false;

  // Gallery search and filter state
  gallerySearchTerm = '';
  isGallerySortOverlayOpen = false;
  isGalleryFilterOverlayOpen = false;
  gallerySortType: 'filename-az' | 'filename-za' | 'date-newest' | 'date-oldest' = 'date-newest';
  galleryImageDisplayMode: 'original' | 'withboxes' = 'original';
  galleryFilters = {
    filename: '',
    sessionId: '',
    userId: '',
    dateFrom: '',
    dateTo: ''
  };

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
  isSessionUserFilterOverlayOpen = false;
  sessionFilters = {
    createdBy: '',
    dateFrom: '',
    dateTo: '',
    userId: ''
  };
  selectedSessionFilterUser: UserProfile | null = null;

  // Session image state shown after continuing from a session card
  selectedSessionForImages: SessionImage | null = null;
  selectedSessionImages: SessionImageAsset[] = [];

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

  // Session Share/Copy State (for confirmAttachmentShareCopy functionality)
  isAttachmentCopyInProgress = false;
  attachmentCopyProgress = 0;
  attachmentCopyStatusText = '';
  isAttachmentDebugDialogOpen = false;
  selectedAttachmentForDebug: any = null;
  attachmentDebugState: 'inactive' | 'active' | 'completed' = 'inactive';
  receiverUserId: string | null = null;
  newRecepientUserId: string | null = null;
  sessionImageObjectCounter = 0;

  // Start Session Panel - Process Window State
  isProcessWindowOpen = false;
  isProcessing = false;
  photosTaken = 0;
  private _photosProcessed = 0;
  processedGlowActive = false;
  private _processedGlowTimer?: any;
  glowDurationMs = 2500;
  totalBoundingBoxesCreated = 0;
  
  // Start Session Panel - Image Upload State
  sessionImagePaths: Array<any> = [];
  capturedImages: string[] = [];
  showWithBoxes = false;
  selectedThumbSrc: string | null = null;
  selectedImageTitle = '';
  sessionName: string = '';
  userIdPrefix: string = '';
  
  @ViewChild('video') videoRef!: ElementRef<HTMLVideoElement>;
  @ViewChild('canvas') canvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('fileInput') fileInputRef!: ElementRef<HTMLInputElement>;
  @ViewChild('thumbScroll') thumbScrollRef!: ElementRef<HTMLElement>;

  imagePreview: string | null = null;
  // authoritative list of stored images pulled from ImageStorageService
  storedImages: StoredImage[] = [];
  usingFrontCamera = false;
  mediaStream: MediaStream | null = null;
  extraText: string | null = null;

  // transient flag to show a short glow when a photo finishes processing

  get photosProcessed() {
    return this._photosProcessed;
  }
  set photosProcessed(v: number) {
    const prev = this._photosProcessed;
    this._photosProcessed = v;
    if (v > prev) {
      this.triggerProcessedGlow();
    }
  }
  savedImage: StoredImage | null = null;
  lastPrediction: { type: string; shape: string; severity: string } | null = null;

  // --- Gallery / testing helpers (from feedback-page) ---
  interfaceDisplayImageDummy = true; // harmless flag so source compiles when referencing DisplayImage

  // Small type inside the class to avoid import churn
  // DisplayImage: { original, withBoxes, fileName?, detectionMessage?, detectionResult?, rawPrediction?, statusMessage? }
  imagePaths: Array<any> = []; // populated from stored images or test assets
  selectedImage: string = '';
  includeTestAssets = true; // set to false after testing to remove placeholder assets
  // debug panel and selected prediction
  showDebugPanel = false;
  selectedPrediction: { type?: string; shape?: string; severity?: string } | null = null;
  selectedStatusMessage: string = '';


  private _thumbScrollTimeout: any = null;
  // sessions list for session selection UI
  selectedSessionId: string | null = null;
  sessionIsPristine: boolean = true; // Tracks if current session has had images added during this visit
  imagesUploadedThisSession: number = 0; // Track number of images uploaded during this page visit
  
  // Session Editor State (Design 2 - Editing View)
  currentImageIndex: number = 0; // Track current image index in session
  galleryViewMode: 'grid' | 'list' = 'grid'; // Gallery view mode
  sessionGallerySort: 'date-newest' | 'date-oldest' | 'name-az' | 'name-za' = 'date-newest'; // Gallery sort option
  sessionEditorImages: Array<{ original: string; withBoxes?: string; fileName?: string; createdAt?: any }> = []; // Working copy of images for editing
  startNewSessionState: 'startSession' | 'sessionStart' | 'feedbackAndSaving' = 'startSession';
  
  // Feedback and Saving State (Design 3) - Form controls for editing session image properties
  feedbackImageDisplayMode: 'original' | 'withBoxes' = 'original'; // Toggle between original and withBoxes
  feedbackDropdownType: string = ''; // Type of Crack (from feedback-page)
  feedbackDropdownShape: string = ''; // Shape (from feedback-page)
  feedbackDropdownSeverity: string = ''; // Severity (from feedback-page)
  feedbackZoomLevel: number = 100; // Zoom percentage for image viewer
  feedbackCurrentImageIndex: number = 0; // Track current image in feedback gallery
  // Dropdown options matching feedback-page
  dropdownOptionsType: string[] = ['branching', 'diagonal', 'horizontal', 'map/web', 'vertical'];
  dropdownOptionsShape: string[] = ['branching', 'curved', 'mapped/network', 'straight'];
  dropdownOptionsSeverity: string[] = ['hairline', 'minor', 'moderate', 'severe'];
  
  // Process Window state
  private backButtonSub: any; // hardware back handler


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
    const currentUser = this.auth3.getCurrentUser();
    this.newOfficeForm.email = (currentUser && (currentUser.email || '')) || '';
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

  // NOTE: crackDetectionService is optional and may not be available in web environment
  private crackDetectionService?: any;

  constructor(private firestore: Firestore, private chatService: ChatService, public auth3: Auth3Service, private imageStorage: ImageStorage, private cdr: ChangeDetectorRef,
    private router: Router
  ) {
    // CrackDetectionService is called optionally in processDataUrl if available
    // Initialize observables as empty - user-dashboard doesn't need to fetch global users/pendingAccounts
    this.userProfiles$ = of([]);
    this.pendingAccounts$ = of([]);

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
    // Load user profile from session storage first
    await this.loadUserProfileFromSession();

    // If session profile not available, fetch from auth service
    if (!this.userProfile) {
      try {
        this.userProfile = await this.auth3.getUserProfile();
        console.log('[UserDashboardPage] User profile loaded from auth service:', this.userProfile);
        // Save to session storage for next load
        this.saveUserProfileToSession(this.userProfile);
      } catch (e) {
        this.userProfile = null;
        console.error('[UserDashboardPage] Error loading user profile:', e);
      }
    }

    const currentUser = this.auth3.getCurrentUser();
    if (!currentUser) {
      this.isLoggedIn = false;
      console.log('[UserDashboardPage] isLoggedIn:', this.isLoggedIn);
      console.error('[UserDashboardPage] No authenticated user found');
      return;
    }

    // Store current user ID for session image filtering
    this.currentUserId = currentUser.uid;
    this.isLoggedIn = true;
    console.log('[UserDashboardPage] isLoggedIn:', this.isLoggedIn);
    console.log('[UserDashboardPage] Current User Profile:', this.userProfile);
    console.log('[UserDashboardPage] Current User ID:', this.currentUserId);

    // Set up user-scoped images observable from user's subcollection
    const imagesRef = collection(this.firestore, 'users', currentUser.uid, 'images');
    this.sessionAssets$ = (collectionData(imagesRef, { idField: 'id' }) as Observable<SessionImageAsset[]>).pipe(
      tap({
        next: (assets) => {
          console.log('[UserDashboardPage] user images collection loaded:', assets);
          if (!assets.length) {
            console.warn('[UserDashboardPage] user images collection is empty.');
          }
        },
        error: (err) => {
          console.error('[UserDashboardPage] user images collection load failed:', err);
        }
      })
    );

    // Initialize office markers, chats, and sessions
    this.loadCurrentUserOfficeMarkers(currentUser.uid);
    this.loadUserChats(currentUser.uid);
    
    // Load sessions for the current user
    await this.loadSessions();
    
    // Load all session images for the current user
    await this.loadAllSessionImagesWithS3();
    
    this.logCurrentUserInfo();
  }

  /**
   * Load user profile from session storage
   */
  async loadUserProfileFromSession(): Promise<void> {
    try {
      const profileData = sessionStorage.getItem('userProfile');
      const userId = sessionStorage.getItem('userId') || localStorage.getItem('userId');
      
      if (profileData) {
        this.userProfile = JSON.parse(profileData);
        const profileUserId = this.userProfile?.userID || this.userProfile?.userId || null;
        const authUserId = this.auth3.getCurrentUser()?.uid || null;
        this.currentUserId = userId || profileUserId || authUserId;

        if (this.currentUserId) {
          sessionStorage.setItem('userId', this.currentUserId);
          localStorage.setItem('userId', this.currentUserId);
        }

        console.log('[UserDashboardPage] User profile loaded from session storage:', {
          userProfile: this.userProfile,
          userId: this.currentUserId
        });
      }
    } catch (e) {
      console.warn('[UserDashboardPage] Failed to load user profile from session storage:', e);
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
      const profileUserId = profile?.userID || profile?.userId || null;
      const authUserId = this.auth3.getCurrentUser()?.uid || null;
      const resolvedUserId = profileUserId || authUserId;

      sessionStorage.setItem('userProfile', JSON.stringify(profile));
      if (resolvedUserId) {
        sessionStorage.setItem('userId', resolvedUserId);
        localStorage.setItem('userId', resolvedUserId);
      }
      console.log('[UserDashboardPage] User profile saved to session storage:', profile);
    } catch (e) {
      console.warn('[UserDashboardPage] Failed to save user profile to session storage:', e);
    }
  }

  /**
   * Log the current logged-in user information to console
   * Displays userId and a search prefix for filtering
   */
  private logCurrentUserInfo(): void {
    const currentUser = this.auth3.getCurrentUser();
    if (!currentUser) {
      console.log('[UserDashboardPage] No user logged in');
      return;
    }

    const userId = currentUser.uid;
     this.userIdPrefix = `userId:${userId}`;
    console.log(`current logged in user ${userId}, the prefix to search ${this.userIdPrefix}`);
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
      dateTo: '',
      userId: ''
    };
    this.sessionSearchTerm = '';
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

  /**
   * Get session sort label
   */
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
    if (!uid) {
      console.warn('[UserDashboardPage] Cannot load chats - no user ID available');
      return;
    }

    try { this.chatsSub?.unsubscribe(); } catch {}

    this.chatsSub = this.chatService.getUserChats(uid).subscribe(
      (rawChats) => {
        console.log('[UserDashboardPage] User chats loaded:', rawChats);
        
        this.hydrateChatsForDisplay(rawChats || [], uid)
          .then((hydratedChats) => {
            this.chats = hydratedChats;
            console.log('[UserDashboardPage] Chats hydrated successfully:', this.chats);
            this.cdr.markForCheck();
          })
          .catch((error) => {
            console.warn('[UserDashboardPage] Failed to hydrate chat previews:', error);
            this.chats = (rawChats || []).map((chat) => ({
              ...chat,
              name: chat.name || chat.chatId,
            }));
            this.cdr.markForCheck();
          });
      },
      (error) => {
        console.error('[UserDashboardPage] Error loading user chats:', error);
        this.chats = [];
        this.cdr.markForCheck();
      }
    );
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

  // ==================== Start Session Panel Methods ====================

  /**
   * Open the Process Window modal showing Photos Taken, Photos Processed, and Cracks Detected
   */
  openProcessWindow() {
    this.isProcessWindowOpen = true;
  }

  /**
   * Close the Process Window modal
   */
  closeProcessWindow() {
    this.isProcessWindowOpen = false;
  }

  /**
   * Toggle the pristine state - when entering editing state, initialize a new session
   * After creating the session, automatically open the file picker to upload images
   */
  async toggleSessionPristineState(): Promise<void> {
    try {
      if (this.sessionIsPristine) {
        // Transitioning from pristine to editing state - create new session
        await this.createNewSession();
        this.sessionIsPristine = false;
        // Automatically open file picker after entering editing state
        setTimeout(() => this.pickImagesMobile(), 100);
      } else {
        // Transitioning to pristine state (reset)
        this.resetSessionPristineState();
      }
      console.log('[UserDashboardPage] Session pristine state toggled to:', this.sessionIsPristine);
    } catch (e) {
      console.error('[UserDashboardPage] Failed to toggle session state:', e);
      alert('Failed to initialize session. Please try again.');
    }
  }

  /**
   * Initialize a new session and open file picker without changing UI state yet
   * The pristine state will change to false only when images are actually added
   */
  async initializeSessionAndPickImages(): Promise<void> {
    try {
      // Create a new session for image upload
      await this.createNewSession();
      this.startNewSessionState = 'sessionStart';
      // Open file picker without changing pristine state - that will happen when files are actually selected
      setTimeout(() => this.pickImagesMobile(), 100);
      console.log('[UserDashboardPage] Session initialized and file picker opened');
    } catch (e) {
      console.error('[UserDashboardPage] Failed to initialize session and pick images:', e);
      alert('Failed to initialize session. Please try again.');
    }
  }

  /**
   * Create a new empty session for the current user
   */
  private async createNewSession(): Promise<void> {
    try {
      const user = this.auth3.getCurrentUser();
      if (!user || !user.uid) {
        throw new Error('No authenticated user');
      }

      // Generate unique session name with timestamp
      const now = new Date();
      const sessionName = `Session-${now.toLocaleDateString()}-${now.toLocaleTimeString()}`;

      // Create session using ImageStorage service
      const session = this.imageStorage.createSession(
        sessionName,
        [], // empty image keys
        user.uid,
        user.uid,
        'user'
      );

      this.selectedSessionId = session.id;
      this.sessionImagePaths = [];
      this.capturedImages = [];
      this.imagePaths = [];
      this.photosTaken = 0;
      this._photosProcessed = 0;
      this.totalBoundingBoxesCreated = 0;
      this.imagesUploadedThisSession = 0;

      console.log('[UserDashboardPage] New session created:', session.id);
    } catch (e) {
      console.error('[UserDashboardPage] Failed to create new session:', e);
      throw e;
    }
  }

  /**
   * Reset session to pristine state (true) - typically called when starting a new session
   */
  resetSessionPristineState(): void {
    this.sessionIsPristine = true;
    this.selectedSessionId = null;
    this.sessionImagePaths = [];
    this.capturedImages = [];
    this.imagePaths = [];
    this.photosTaken = 0;
    this._photosProcessed = 0;
    this.totalBoundingBoxesCreated = 0;
    this.imagesUploadedThisSession = 0;
    console.log('[UserDashboardPage] Session reset to pristine state');
  }

  /**
   * Trigger a brief glow effect when an image is processed
   */
  private triggerProcessedGlow(durationMs?: number) {
    const ms = typeof durationMs === 'number' ? durationMs : this.glowDurationMs;
    this.processedGlowActive = true;
    if (this._processedGlowTimer) {
      clearTimeout(this._processedGlowTimer);
    }
    this._processedGlowTimer = setTimeout(() => {
      this.processedGlowActive = false;
      this._processedGlowTimer = undefined;
    }, ms);
  }

  /**
   * Get CSS classes for thumbnail scroll container based on number of images
   */
  getThumbClasses(imageCount: number): string {
    if (imageCount === 1) return 'single-thumb';
    if (imageCount === 2) return 'double-thumb';
    return '';
  }

  /**
   * Get shortened image title (truncate long filenames)
   */
  getShortImageTitle(title: string): string {
    if (!title) return '';
    if (title.length > 30) {
      return title.substring(0, 27) + '...';
    }
    return title;
  }

  /**
   * Handle thumbnail click to select an image
   */
  onStoredThumbClick(img: any) {
    if (!img) return;
    const src = (this.showWithBoxes && img.withBoxes) ? img.withBoxes : img.original;
    this.selectedThumbSrc = src;
    this.selectedImageTitle = img.fileName || '';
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

  clearSelectedSessionForImages(): void {
    this.selectedSessionForImages = null;
    this.selectedSessionImage = null;
  }

  setPanel(panel: 'network' | 'accounts' | 'pending' | 'chat' | 'unread' | 'sessions' | 'map' | 'officeLocation' | 'sessionImage' | 'allSessionImages' | 'startSession' | 'startNewSession') {
    this.activePanel = panel;
    if (panel !== 'chat') {
      this.activeChat = null; // Clear active chat when switching panels
    }
    if (panel !== 'sessions' && panel !== 'sessionImage') {
      this.clearSelectedSessionForImages();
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

    // Load gallery images when switching to allSessionImages panel
    if (panel === 'allSessionImages') {
      this.loadUserGalleryImages();
    }

    if (panel === 'startNewSession') {
      this.startNewSessionState = 'startSession';
      this.cdr.markForCheck();
    }
  }

  setSessionFilter(filter: 'all' | 'engineer' | 'user') {
    this.activeSessionFilter = filter;
    this.activePanel = 'sessions';
    this.clearSelectedSessionForImages();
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
      case 'sessionImage':
        return 'Session Images';
      case 'allSessionImages':
        return 'Gallery';
      case 'officeLocation':
        return 'Office';
      case 'startNewSession':
        return 'Start New Session';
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
      case 'sessionImage':
        return 'Images from Sessions';
      case 'allSessionImages':
        return 'All Images with User Prefix';
      case 'officeLocation':
        return 'Location and Office Directory';
      case 'startNewSession':
        return 'Create a fresh upload session';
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

    if (this.activePanel === 'sessionImage') {
      return 'Session Images';
    }

    if (this.activePanel === 'allSessionImages') {
      return 'Gallery';
    }

    if (this.activePanel === 'officeLocation') {
      return 'Office';
    }

    if (this.activePanel === 'startNewSession') {
      return 'New Session';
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

    if (this.activePanel === 'sessionImage') {
      return 'Session Images';
    }

    if (this.activePanel === 'allSessionImages') {
      return 'All Session Images';
    }

    if (this.activePanel === 'officeLocation') {
      return 'Office Locations';
    }

    if (this.activePanel === 'startNewSession') {
      return 'Start New Session';
    }

    return this.activePanel === 'pending' ? 'Pending Accounts' : 'Engineer Accounts';
  }


  // ==================== Engineer Account Management Methods ====================
  

  // Start Session Methods

  /** Image picker — uses file input on web (ng serve/browser) and Capacitor on native platforms */
  async pickImagesMobile() {
    try {
      const isWebEnvironment = typeof window !== 'undefined' && (!((window as any).Capacitor?.isNative || false));
      
      // For web environment (ng serve, browsers), use file input directly
      if (isWebEnvironment) {
        console.log('[UserDashboardPage] Using web file input for image selection');
        const fileInput = this.fileInputRef?.nativeElement;
        if (fileInput) {
          fileInput.accept = 'image/*';
          fileInput.multiple = true;
          fileInput.click();
        } else {
          console.error('[UserDashboardPage] File input reference not found');
          alert('Unable to open file picker. Please try again.');
        }
        return;
      }

      // For native platforms, try Capacitor Camera API
      const Camera = (window as any).Capacitor?.Plugins?.Camera;
      const CameraResultType = (window as any).Capacitor?.Plugins?.CameraResultType;
      const CameraSource = (window as any).Capacitor?.Plugins?.CameraSource;
      
      if (Camera && CameraResultType && CameraSource) {
        try {
          console.log('[UserDashboardPage] Using Capacitor Camera for native image selection');
          const photo = await Camera.getPhoto({
            quality: 80,
            allowEditing: false,
            resultType: CameraResultType.Base64,
            source: CameraSource.Photos
          });

          if (photo?.base64String) {
            const dataUrl = `data:image/jpeg;base64,${photo.base64String}`;
            const filename = `photo-${Date.now()}.jpg`;
            console.log('[UserDashboardPage] Processing native camera photo:', filename);

            try {
              await Promise.race([
                this.processDataUrl(dataUrl, filename),
                new Promise((_, rej) => setTimeout(() => rej(new Error('processing-timeout')), 10_000))
              ]);
            } catch (e) {
              console.warn('[UserDashboardPage] Image processing failed or timed out:', e);
              alert('Failed to process image. Please try again.');
            }
          }
        } catch (e) {
          console.warn('[UserDashboardPage] Capacitor Camera error:', e);
          alert('Camera access failed. Please check permissions and try again.');
        }
      } else {
        console.warn('[UserDashboardPage] Capacitor not available, falling back to file input');
        const fileInput = this.fileInputRef?.nativeElement;
        if (fileInput) {
          fileInput.accept = 'image/*';
          fileInput.click();
        }
      }
    } catch (e) {
      console.error('[UserDashboardPage] pickImagesMobile unexpected error:', e);
      alert('An unexpected error occurred. Please try again.');
    }
  }

  /**
   * Handle file input change - processes selected files
   */
  async onFileSelected(event: any): Promise<void> {
    try {
      const fileList: FileList = event.target.files;
      if (!fileList || fileList.length === 0) return;

      const filesToProcess: { file: File; name: string }[] = [];

      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        if (file.type.startsWith('image/')) {
          filesToProcess.push({ file, name: file.name });
        }
      }

      // Process files sequentially and add them to sessionEditorImages
      for (const { file, name } of filesToProcess) {
        const reader = new FileReader();
        reader.onload = async (e: any) => {
          const dataUrl = e.target.result as string;
          
          // Add to sessionEditorImages with filename
          this.sessionEditorImages.push({
            original: dataUrl,
            withBoxes: dataUrl,
            fileName: name,
            createdAt: new Date()
          });

          // Process for inference and storage
          await this.processDataUrl(dataUrl, name);

          // Update counters after first image is processed
          if (this.sessionEditorImages.length === 1) {
            this.currentImageIndex = 0;
          }
          
          // Update photosTaken to match total images
          this.photosTaken = this.sessionEditorImages.length;
          this.sessionIsPristine = false;
          
          console.log(`[UserDashboardPage] Processed: ${name}, Total: ${this.sessionEditorImages.length}`);
          this.cdr.markForCheck();
        };
        reader.readAsDataURL(file);
      }
    } catch (e) {
      console.warn('[UserDashboardPage] onFileSelected failed', e);
    }
  }

  
  /** Helper to process a data URL (image) — runs inference and stores the image */
  async processDataUrl(dataUrl: string, filename: string) {
    // Log the current image being processed
    console.log(`🖼️ [UploadImagePage] Current image name is: ${filename}`);
    // Update UI
    this.imagePreview = dataUrl;
    // Add to sessionEditorImages if not already added (when called from processDataUrl directly)
    if (!this.sessionIsPristine) {
      const exists = this.sessionEditorImages.some(img => img.original === dataUrl);
      if (!exists) {
        this.sessionEditorImages.push({
          original: dataUrl,
          withBoxes: dataUrl,
          fileName: filename,
          createdAt: new Date()
        });
      }
    }
    //prepend to captured images for thumbnail scroller
    this.capturedImages.unshift(dataUrl);
    // detect center thumbnail after UI update
    setTimeout(() => this.detectCenterThumbnail(), 60);
    //set processing as true to show indicator
    this.isProcessing = true;
    // yield to the event loop so the spinner can render/animate before heavy work
    await this.sleep(50);
    try { this.cdr.detectChanges(); } catch (e) { /* ignore */ }

    //set for tracking inference success/failure
    let inferenceCalled = false;
    let inferenceSucceeded = false;
    
    // Retrieve the stored userID from storage
    let userId: string | undefined = undefined;
    try {
      const storage = await (this.imageStorage as any)._storage;
      if (storage) {
        userId = await storage.get('userID');
      }
    } catch (e) {
      console.warn('[UploadImagePage] processDataUrl: Failed to retrieve userID from storage', e);
    }
    
    //actual process and run interfrence
    const doWork = async () => {
      let prediction: any = null;
      try {
        inferenceCalled = true;
        //converts the img dataURL into exact Float32 tensor the model expects
        const tensor = await this.preprocessImage(dataUrl);
        // run the service to call the model to get back end data
        try {
          if (this.crackDetectionService && typeof this.crackDetectionService.runInference === 'function') {
            prediction = await this.crackDetectionService.runInference(tensor);
            inferenceSucceeded = !!prediction;
          } else {
            // CrackDetectionService not available - proceed without inference
            inferenceCalled = false; // Mark as not called if service is unavailable
          }
        } catch (infErr) {
          console.warn('[UserDashboardPage] Inference error in processDataUrl', infErr);
        }
      } catch (err) {
        console.warn('[UserDashboardPage] Preprocess failed in processDataUrl', err);
      }
      // Prepare storage entry or build StoredImage entry
      const maxBytes = 900_000;
      const safeOriginal = await this.shrinkDataUrlToBytes(dataUrl, maxBytes, 4000);
      const timestamp = new Date().toISOString();
      const generatedFilename = this.buildSessionFilename(!!prediction, timestamp, filename);
      
      // Build entry object - only include non-undefined fields to avoid Firebase errors
      const entry: StoredImage = {
        original: safeOriginal,
        timestamp,
        filename: generatedFilename,
        hasPrediction: !!prediction,
        statusMessage: prediction ? 'Prediction succeeded' : (inferenceCalled ? 'Prediction failed' : 'No prediction')
      };
      
      // Only add optional fields if they have values
      if (filename) entry.fileImageName = filename;
      if (prediction) entry.prediction = prediction;
      if (userId) entry.userId = userId;
      if (this.selectedSessionId) entry.sessionId = this.selectedSessionId;

      // If the model returned bounding boxes, create a "withBoxes" image and attach boxes
      try {
        // helper to compute a single box covering all predicted boxes
        const computeAggregatedBox = (boxes: any[]) => {
          if (!Array.isArray(boxes) || boxes.length === 0) return null;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          boxes.forEach((b: any) => {
            const bx = Number(b.x) || 0;
            const by = Number(b.y) || 0;
            const bw = Number(b.w) || 0;
            const bh = Number(b.h) || 0;
            minX = Math.min(minX, bx);
            minY = Math.min(minY, by);
            maxX = Math.max(maxX, bx + bw);
            maxY = Math.max(maxY, by + bh);
          });
          return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
        };

        if (prediction && Array.isArray(prediction.boxes) && prediction.boxes.length > 0) {
          const rawBoxes = prediction.boxes;
          // compute aggregated (max-extents) box and fallback to original boxes if aggregation fails
          const agg = computeAggregatedBox(rawBoxes);
          const boxesToDraw = agg ? [agg] : rawBoxes.map((b: any) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));

          const maskW = prediction.maskWidth || prediction.maskW || 128;
          const maskH = prediction.maskHeight || prediction.maskH || 128;
         // try to create withBoxes image with drawn boxes based on the bouding box data
          try {
            const withBoxesDataUrl = await this.drawBoxesOnImage(dataUrl, boxesToDraw, maskW, maskH);
            const safeWithBoxes = await this.shrinkDataUrlToBytes(withBoxesDataUrl, maxBytes, 4000);
            (entry as any).withBoxes = safeWithBoxes;
            (entry as any).boxes = boxesToDraw;
            (entry as any).detectionMessage = `Rendered ${boxesToDraw.length} aggregated/simplified box(es) from ${rawBoxes.length} prediction box(es)`;
            this.totalBoundingBoxesCreated += boxesToDraw.length;
          } catch (renderErr) {
            console.warn('[UploadImagePage] drawBoxesOnImage failed', renderErr);
            (entry as any).withBoxes = safeOriginal;
            (entry as any).boxes = [];
            (entry as any).detectionMessage = 'Box rendering failed';
          }
        } else {
          (entry as any).withBoxes = safeOriginal;
          (entry as any).boxes = [];
          (entry as any).detectionMessage = 'No boxes detected';
        }
      } catch (e) {
        console.warn('[UploadImagePage] Failed to render boxes', e);
        (entry as any).withBoxes = safeOriginal;
        (entry as any).boxes = [];
        (entry as any).detectionMessage = 'Box rendering failed';
      }
      //store image entry via image storage service
      await this.imageStorage.addImage(entry, this.selectedSessionId || undefined);
      // Debug: log the full entry after processing and storage
      console.log('[UploadImagePage] processDataUrl saved entry:', entry);
      // also add to active session if one exists
      try {
        if (this.selectedSessionId && typeof (this.imageStorage.addImageToSession) === 'function') {
          this.imageStorage.addImageToSession(this.selectedSessionId, entry.filename);
          this.sessionIsPristine = false; // Mark session as no longer pristine
        }
        await this.refreshDisplayedImages();
      } catch (e) {
        console.warn('[UploadImagePage] Failed to add upload to session or refresh display', e);
      }
      this.imagePaths.unshift({ original: entry.original, withBoxes: (entry as any).withBoxes || entry.original, fileName: entry.filename, rawPrediction: entry.prediction });
      // Persist entry and current session to user-scoped Firestore if userId is available
      if (userId) {
        try {
          await this.imageStorage.saveImageToUser(userId, entry);
          if (this.selectedSessionId && typeof (this.imageStorage.getSession) === 'function') {
            const session = this.imageStorage.getSession(this.selectedSessionId);
            if (session) await this.imageStorage.saveSessionToUser(userId, session);
          }
        } catch (e) {
          console.warn('[UploadImagePage] Failed to save user-scoped Firestore data', e);
        }
      }
      // Increment upload counter for this session
      this.imagesUploadedThisSession += 1;
      this.sessionIsPristine = false; // Mark session as no longer pristine
      // keep counters in sync with persistent storage
      await this.updatePhotoCounts();
      // Force UI update and center detection with longer delay to ensure DOM is ready
      setTimeout(() => {
        // Trigger change detection
        this.detectCenterThumbnail();
      }, 250);
      return entry;
    };

    try {
      // overall timeout: 10s
      await Promise.race([doWork(), new Promise((_, rej) => setTimeout(() => rej(new Error('processing-timeout')), 10_000))]);
    } catch (err: any) {
      if (err && err.message === 'processing-timeout') {
        console.warn('[UploadImagePage] processDataUrl overall timeout');
        // Persist fallback entry indicating failure/no-prediction
        try {
          const timestamp = new Date().toISOString();
          const fallbackFilename = this.buildSessionFilename(false, timestamp, filename);
          const entry: StoredImage = {
            original: dataUrl,
            timestamp,
            filename: fallbackFilename,
            fileImageName: filename || undefined,
            prediction: undefined,
            hasPrediction: false,
            statusMessage: inferenceCalled ? 'Prediction failed' : 'No prediction',
            userId: userId,
            sessionId: this.selectedSessionId || undefined
          };
          await this.imageStorage.addImage(entry, this.selectedSessionId || undefined);
          try {
            if (this.selectedSessionId && typeof (this.imageStorage.addImageToSession) === 'function') {
              this.imageStorage.addImageToSession(this.selectedSessionId, entry.filename);
              this.sessionIsPristine = false; // Mark session as no longer pristine
            }
            await this.refreshDisplayedImages();
          } catch (e) {
            console.warn('[UploadImagePage] Failed to add fallback upload to session', e);
          }
          this.imagePaths.unshift({ original: entry.original, withBoxes: entry.original, fileName: entry.filename, rawPrediction: entry.prediction });
          // Increment upload counter for this session
          this.imagesUploadedThisSession += 1;
          this.sessionIsPristine = false; // Mark session as no longer pristine
          await this.updatePhotoCounts();
        } catch (e) {
          console.warn('[UploadImagePage] Failed to persist fallback entry after timeout', e);
        }
      } else {
        console.warn('processDataUrl failed', err);
      }
    } finally {
      // Do NOT increment photosProcessed here - let updatePhotoCounts handle it from storage
      this.isProcessing = false;
      // Log cumulative bounding box stats after upload processing
      this.logBoundingBoxStats();
    }
  }

  /**
   * Save the current session with all images to Firestore and S3
   * Uploads images to S3 and saves session metadata to Firestore
   */
  async saveSessionWithImages(sessionName?: string): Promise<boolean> {
    try {
      const user = this.auth3.getCurrentUser();
      if (!user || !user.uid) {
        alert('No authenticated user found. Please log in and try again.');
        return false;
      }

      if (!this.selectedSessionId) {
        alert('No active session. Please upload images first.');
        return false;
      }

      const userId = user.uid;
      const session = this.imageStorage.getSession(this.selectedSessionId);
      
      if (!session) {
        alert('Session not found. Please try again.');
        return false;
      }

      // Update session name if provided
      if (sessionName && sessionName.trim()) {
        this.imageStorage.updateSessionName(this.selectedSessionId, sessionName.trim());
      }

      // Show progress indicator
      this.isProcessing = true;
      this.cdr.detectChanges();

      // Get all images in the session
      const sessionImages = this.imagePaths.filter(img => img.fileName);
      
      if (sessionImages.length === 0) {
        alert('No images to save. Please upload images first.');
        this.isProcessing = false;
        return false;
      }

      console.log(`[UserDashboardPage] Saving session ${this.selectedSessionId} with ${sessionImages.length} images...`);

      // Upload each image to S3 and update Firestore
      for (let i = 0; i < sessionImages.length; i++) {
        const imgData = sessionImages[i];
        
        try {
          // Generate S3 paths
          const originalFileName = `original_${i}_${Date.now()}.jpg`;
          const withBoxesFileName = `withboxes_${i}_${Date.now()}.jpg`;

          // Upload original image
          const originalResult = await this.imageStorage.uploadSessionImageOriginal(
            imgData.original,
            this.selectedSessionId,
            originalFileName
          );

          // Upload withBoxes image if available
          let withBoxesResult = null;
          if (imgData.withBoxes && imgData.withBoxes !== imgData.original) {
            withBoxesResult = await this.imageStorage.uploadSessionImageWithBoxes(
              imgData.withBoxes,
              this.selectedSessionId,
              withBoxesFileName
            );
          }

          // Build session image metadata
          const storedImage: StoredImage = {
            original: imgData.original,
            withBoxes: imgData.withBoxes,
            timestamp: new Date().toISOString(),
            filename: imgData.fileName,
            sessionId: this.selectedSessionId,
            userId: userId,
            originalS3Key: originalResult?.s3Key,
            originalS3Url: originalResult?.url,
            withBoxesS3Key: withBoxesResult?.s3Key,
            withBoxesS3Url: withBoxesResult?.url,
            prediction: imgData.rawPrediction,
            hasPrediction: !!imgData.rawPrediction,
          };

          // Save to Firestore
          await this.imageStorage.saveImageToUser(userId, storedImage);

          console.log(`[UserDashboardPage] Saved image ${i + 1}/${sessionImages.length} to Firestore and S3`);
        } catch (e) {
          console.error(`[UserDashboardPage] Failed to save image ${i}:`, e);
          // Continue with next image on error
        }
      }

      // Save session to Firestore
      await this.imageStorage.saveSessionToUser(userId, session);
      console.log(`[UserDashboardPage] Session ${this.selectedSessionId} saved to Firestore`);

      // Reset state
      this.isProcessing = false;
      this.resetSessionPristineState();
      this.startNewSessionState = 'startSession';
      this.cdr.detectChanges();

      alert(`Session "${session.name}" saved successfully with ${sessionImages.length} image(s)`);
      return true;

    } catch (e) {
      console.error('[UserDashboardPage] Failed to save session:', e);
      this.isProcessing = false;
      alert('Failed to save session. See console for details.');
      return false;
    }
  }

  // ==================== Helper Methods ====================

  /**
   * Small helper to yield to the event loop so UI can repaint (spinner animations)
   */
  private sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Produce Float32 tensor [1,3,128,128] normalized to [-1,1] from a dataUrl.
   * Used by upload flows prior to inference.
   */
  async preprocessImage(dataUrl: string): Promise<Float32Array> {
    const img = new Image();
    img.src = dataUrl;
    await new Promise(resolve => (img.onload = resolve));

    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 128, 128);

    const imageData = ctx.getImageData(0, 0, 128, 128);
    const data = new Float32Array(1 * 3 * 128 * 128);

    for (let i = 0; i < 128 * 128; i++) {
      const r = imageData.data[i * 4 + 0] / 255.0;
      const g = imageData.data[i * 4 + 1] / 255.0;
      const b = imageData.data[i * 4 + 2] / 255.0;
      // CHW order
      data[i] = r;
      data[128 * 128 + i] = g;
      data[2 * 128 * 128 + i] = b;
    }

    return data;
  }

  /**
   * Reduce data URL size to stay under Firestore document limits.
   */
  private async shrinkDataUrlToBytes(dataUrl: string, maxBytes: number, timeoutMs: number = 4000): Promise<string> {
    try {
      const estimateBytes = (url: string) => {
        // Rough estimate: Base64 is ~33% larger, add overhead
        const base64Length = url.length - (url.indexOf(',') + 1);
        return Math.ceil(base64Length * 0.75);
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

      if (loadResult !== 'loaded') return dataUrl;

      let scale = 1;
      let quality = 0.92;
      const minQuality = 0.5;
      const scaleStep = 0.85;
      const maxLoops = 8;

      for (let i = 0; i < maxLoops; i += 1) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const candidate = canvas.toDataURL('image/jpeg', quality);
        if (estimateBytes(candidate) <= maxBytes) return candidate;
        scale *= scaleStep;
        quality = Math.max(minQuality, quality - 0.08);
      }
    } catch (e) {
      console.warn('[UserDashboardPage] shrinkDataUrlToBytes failed', e);
    }
    return dataUrl;
  }

  /**
   * Build a filename for a session image
   */
  private buildSessionFilename(hasCrack: boolean, timestamp?: string, fallbackName?: string): string {
    const svc: any = this.imageStorage as any;
    if (svc && typeof svc.generateSessionFilename === 'function') {
      return svc.generateSessionFilename({
        sessionId: this.selectedSessionId || undefined,
        hasCrack,
        timestamp
      });
    }
    return fallbackName || this.generateFilename();
  }

  /**
   * Generate a filename with current time
   */
  private generateFilename(count?: number): string {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const idx = typeof count === 'number' ? count : this.photosTaken;
    return `P${idx}${hh}${mm}.jpg`;
  }

  /**
   * Draw bounding boxes on the supplied Base64 image and return a new Base64 image.
   */
  async drawBoxesOnImage(Base64: string, boxes: BoundingBox[], maskW = 128, maskH = 128): Promise<string> {
    const img = new Image();
    img.src = Base64;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;

    return new Promise((resolve) => {
      img.onload = () => {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        ctx.drawImage(img, 0, 0);

        // Draw bounding boxes
        ctx.strokeStyle = '#00FF00';
        ctx.lineWidth = 3;
        boxes.forEach((box: BoundingBox) => {
          const x = (box.x / maskW) * canvas.width;
          const y = (box.y / maskH) * canvas.height;
          const w = (box.w / maskW) * canvas.width;
          const h = (box.h / maskH) * canvas.height;
          ctx.strokeRect(x, y, w, h);
        });

        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      if (img.complete && img.naturalWidth) img.onload!(null as any);
    });
  }

  /**
   * Log current bounding box statistics
   */
  private logBoundingBoxStats() {
    console.log(`
╔════════════════════════════════════════╗
║   📊 BOUNDING BOX STATISTICS           ║
╠════════════════════════════════════════╣
║ Total Images Captured/Processed: ${String(this.photosTaken).padEnd(13)}║
║ Total Bounding Boxes Created: ${String(this.totalBoundingBoxesCreated).padEnd(18)}║
║ Avg Boxes Per Image: ${(this.photosTaken > 0 ? (this.totalBoundingBoxesCreated / this.photosTaken).toFixed(2) : '0').padEnd(23)}║
╚════════════════════════════════════════╝
    `);
  }

  /**
   * Refresh displayed images after new images are added or deleted
   */
  private async refreshDisplayedImages(): Promise<void> {
    try {
      if (this.selectedSessionId) {
        const images = await this.loadSessionImages(this.selectedSessionId);
        this.imagePaths = images.map(img => ({
          original: img.imageUrl || img.images?.[0] || '',
          withBoxes: img.imageUrls?.[1] || img.images?.[1] || img.imageUrl || img.images?.[0] || '',
          fileName: img.filename || img.name || '',
          rawPrediction: undefined
        }));
      } else {
        this.imagePaths = [];
      }
    } catch (e) {
      console.warn('[UserDashboardPage] refreshDisplayedImages failed', e);
      try { this.cdr.detectChanges(); } catch { }
    }
  }

  /**
   * Update photo counts from persistent storage
   */
  private async updatePhotoCounts(): Promise<void> {
    try {
      if (this.selectedSessionId) {
        const count = (typeof (this.imageStorage as any).getSessionImageCount === 'function')
          ? (this.imageStorage as any).getSessionImageCount(this.selectedSessionId)
          : 0;
        this.photosTaken = count;
        this._photosProcessed = count;
      }
    } catch (e) {
      console.warn('[UserDashboardPage] updatePhotoCounts failed', e);
    }
  }

  /**
   * Detect and scroll to center thumbnail
   */
  detectCenterThumbnail(): void {
    const container = this.thumbScrollRef?.nativeElement as HTMLElement | undefined;
    if (!container) return;
    const images = container.querySelectorAll('img');
    if (!images || images.length === 0) return;

    const containerRect = container.getBoundingClientRect();
    const centerX = containerRect.left + containerRect.width / 2;

    let closestImg: HTMLImageElement | null = null;
    let closestDistance = Infinity;

    images.forEach(i => {
      const rect = i.getBoundingClientRect();
      const distance = Math.abs(rect.left + rect.width / 2 - centerX);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestImg = i;
      }
    });

    if (!closestImg) return;
    const imgEl: any = closestImg;
    const src = (imgEl && (imgEl.src || (imgEl.getAttribute && imgEl.getAttribute('src')))) || '';
    this.selectedThumbSrc = src;

    const matched = this.imagePaths.find((p: any) => p.original === src || p.withBoxes === src);
    let title = '';
    if (matched) {
      title = matched.fileName || '';
    } else {
      const idx = Array.from(images).indexOf(closestImg);
      title = idx >= 0 ? `Image ${idx + 1}` : src;
    }

    this.selectedImageTitle = title;
    console.log('[UserDashboardPage] Center thumbnail selected:', { title, src });
  }

  /**
   * Debounce scroll events from the thumbnail strip and recenter the selected item.
   */
  onThumbnailScroll(event: Event): void {
    try {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      if (this._thumbScrollTimeout) {
        clearTimeout(this._thumbScrollTimeout);
      }

      this._thumbScrollTimeout = setTimeout(() => {
        this.detectCenterThumbnail();
      }, 100);
    } catch (error) {
      console.warn('[UserDashboardPage] onThumbnailScroll failed', error);
    }
  }

  /**
   * Load session images as assets
   */
  private async loadSessionImages(sessionId: string): Promise<SessionImageAsset[]> {
    try {
      const currentUser = this.auth3.getCurrentUser();
      if (!currentUser) return [];
      
      const imagesRef = collection(this.firestore, 'users', currentUser.uid, 'sessions', sessionId, 'images');
      const snapshot = await getDocs(imagesRef);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
    } catch (e) {
      console.warn('[UserDashboardPage] loadSessionImages failed', e);
      return [];
    }
  }

  /**
   * Request camera permissions for native platforms
   */
  async requestCameraPermission() {
    try {
      const Capacitor = (window as any).Capacitor;
      const Camera = (window as any).Capacitor?.Plugins?.Camera;
      
      if (Capacitor && Camera && (Capacitor.getPlatform() === 'android' || Capacitor.getPlatform() === 'ios')) {
        const status = await Camera.requestPermissions();
        return status;
      }
      // On web, no camera permission request needed
      return { camera: 'granted' };
    } catch (error) {
      console.warn('[UserDashboardPage] Camera permission request error', error);
      return { camera: 'granted' }; // Default to granted on web
    }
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
   * Refresh all user data - sessions, images, and chats
   * Called on initialization and can be called to refresh data
   */
  async refreshAllUserData(): Promise<void> {
    const currentUser = this.auth3.getCurrentUser();
    if (!currentUser) {
      console.warn('[UserDashboardPage] Cannot refresh data - no user authenticated');
      return;
    }

    this.currentUserId = currentUser.uid;
    console.log('[UserDashboardPage] Refreshing all user data for:', this.currentUserId);

    try {
      // Load sessions
      await this.loadSessions();
      console.log('[UserDashboardPage] Sessions refreshed');

      // Load session images
      await this.loadAllSessionImagesWithS3();
      console.log('[UserDashboardPage] Session images refreshed');

      // Reload chats
      this.loadUserChats(currentUser.uid);
      console.log('[UserDashboardPage] Chats refreshed');
    } catch (error) {
      console.error('[UserDashboardPage] Error refreshing user data:', error);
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

  // ==================== Gallery Management Methods ====================

  /**
   * Load all user gallery images from S3
   * Images filtered by userIdPrefix are fetched and displayed in a gallery
   */
  private async loadUserGalleryImages(): Promise<void> {

    const currentUser = this.auth3.getCurrentUser();
    if (!currentUser) {
      console.log('[UserDashboardPage] No user logged in');
      return;
    }

    const userId = currentUser.uid;
     this.userIdPrefix = `userId:${userId}`;
    console.log(`current logged in user ${userId}, the prefix to search ${this.userIdPrefix}`);

    try {
      console.log('[UserDashboardPage] Loading user gallery images with prefix:', this.userIdPrefix);
      const userImages = await this.imageStorage.fetchAllUserImagesFromS3(
        (current, total) => {
          console.log(`[UserDashboardPage] Fetching user images: ${current}/${total}`);
        }
      );
      
      // Filter images by userIdPrefix
      const filteredImages = this.userIdPrefix 
        ? userImages.filter(image => image.filename?.startsWith(this.userIdPrefix))
        : userImages;
      
      console.log('[UserDashboardPage] Loaded', filteredImages.length, 'user gallery images (filtered by prefix: ' + this.userIdPrefix + ')');
      
      console.log('[UserDashboardPage] S3 Images:');
      filteredImages.forEach((image, index) => {
        console.log(`[${index + 1}] Image Name: ${image.filename}`, {
          filename: image.filename,
          imageUrl: image.original,
          sessionId: image.sessionId,
          userId: image.userId,
          timestamp: image.timestamp,
          hasPrediction: image.hasPrediction
        });
      });
      
      this.userGalleryImages$ = of(filteredImages);
    } catch (error) {
      console.error('[UserDashboardPage] Error loading user gallery images:', error);
      this.userGalleryImages$ = of([]);
    }
  }

  /**
   * Extract base filename by removing version suffix (_original, _withBoxes, and timestamp)
   */
  private getBaseFilename(filename: string): string {
    const lowerFilename = filename.toLowerCase();
    
    let match = filename.match(/_original\d+\.jpg$/i);
    if (match) {
      return filename.substring(0, filename.length - match[0].length);
    }
    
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
    
    this.galleryAllImages = allImages;
    
    this.selectedGalleryImage = image;
    this.selectedGalleryImagePair = {
      original: isOriginal ? image : pairedImage,
      withboxes: isOriginal ? pairedImage : image
    };
    this.galleryImageDisplayMode = 'original';
    this.galleryImageIsFavorite = false;
    this.showGalleryImageModal = true;
    
    console.log('[UserDashboardPage] Gallery image modal opened:', {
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
      console.log('[UserDashboardPage] Image favorite toggled:', {
        filename: this.selectedGalleryImage.filename,
        isFavorite: this.galleryImageIsFavorite
      });
    }
  }

  /**
   * Get the current gallery image URL for display
   */
  getGalleryImageUrl(): string {
    const url = this.selectedGalleryImage?.original || '';
    console.log('[UserDashboardPage] getGalleryImageUrl() called - returning:', url?.substring(0, 80));
    return url;
  }

  /**
   * Toggle between original and withboxes display mode
   */
  toggleGalleryImageDisplayMode(): void {
    const newMode = this.galleryImageDisplayMode === 'original' ? 'withboxes' : 'original';
    this.galleryImageDisplayMode = newMode;
    
    console.log('\n=== TOGGLE START ===');
    console.log('[UserDashboardPage] Toggling gallery image mode to:', newMode);
    console.log('[UserDashboardPage] Current pair state:');
    console.log('  - original:', this.selectedGalleryImagePair.original?.filename);
    console.log('    URL:', this.selectedGalleryImagePair.original?.original?.substring(0, 80) || 'NULL');
    console.log('  - withboxes:', this.selectedGalleryImagePair.withboxes?.filename);
    console.log('    URL:', this.selectedGalleryImagePair.withboxes?.original?.substring(0, 80) || 'NULL');
    console.log('[UserDashboardPage] Currently displaying:', this.selectedGalleryImage?.filename);
    console.log('[UserDashboardPage] Currently displaying URL:', this.selectedGalleryImage?.original?.substring(0, 80) || 'NULL');
    console.log('[UserDashboardPage] Gallery all images count:', this.galleryAllImages?.length || 0);

    let nextImage: StoredImage | null = null;

    if (newMode === 'withboxes') {
      if (this.selectedGalleryImagePair.withboxes) {
        nextImage = this.selectedGalleryImagePair.withboxes;
        console.log('[UserDashboardPage] ✓ Using stored withboxes image');
      } else if (this.selectedGalleryImage && this.galleryAllImages.length > 0) {
        console.log('[UserDashboardPage] ⚠ No stored withboxes, searching for pair in', this.galleryAllImages.length, 'images');
        nextImage = this.findPairedImage(this.selectedGalleryImage, this.galleryAllImages);
        if (nextImage) {
          this.selectedGalleryImagePair.withboxes = nextImage;
          console.log('[UserDashboardPage] ✓ Found withboxes pair:', nextImage.filename);
          console.log('[UserDashboardPage]   URL:', nextImage.original?.substring(0, 80));
        } else {
          console.warn('[UserDashboardPage] ✗ No withboxes pair found for:', this.selectedGalleryImage.filename);
        }
      }
    } else {
      if (this.selectedGalleryImagePair.original) {
        nextImage = this.selectedGalleryImagePair.original;
        console.log('[UserDashboardPage] ✓ Using stored original image');
      } else if (this.selectedGalleryImage && this.galleryAllImages.length > 0) {
        console.log('[UserDashboardPage] ⚠ No stored original, searching for pair in', this.galleryAllImages.length, 'images');
        nextImage = this.findPairedImage(this.selectedGalleryImage, this.galleryAllImages);
        if (nextImage) {
          this.selectedGalleryImagePair.original = nextImage;
          console.log('[UserDashboardPage] ✓ Found original pair:', nextImage.filename);
          console.log('[UserDashboardPage]   URL:', nextImage.original?.substring(0, 80));
        } else {
          console.log('[UserDashboardPage] ⚠ No pair found, keeping current image');
          nextImage = this.selectedGalleryImage;
        }
      }
    }

    if (nextImage && nextImage.original) {
      const oldUrl = this.selectedGalleryImage?.original?.substring(0, 80);
      const newUrl = nextImage.original.substring(0, 80);
      
      console.log('[UserDashboardPage] URL CHANGE:');
      console.log('  FROM:', oldUrl);
      console.log('  TO:  ', newUrl);
      
      this.selectedGalleryImage = nextImage;
      this.cdr.markForCheck();
      
      console.log('[UserDashboardPage] ✓ Image updated, new getGalleryImageUrl():', this.getGalleryImageUrl().substring(0, 80));
    } else {
      console.error('[UserDashboardPage] ✗ FAILED - nextImage is null or has no URL:', nextImage);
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

    const seenBasenames = new Set<string>();
    const deduplicated = filtered.filter((image) => {
      const baseFilename = this.getBaseFilename(image.filename);
      if (seenBasenames.has(baseFilename)) {
        return false;
      }
      seenBasenames.add(baseFilename);
      return true;
    });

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
      const searchPrefix = `userId:${userId}`;
      
      console.log('[loadAllSessionImagesWithS3] Current logged in user:', currentUser);
      console.log('[loadAllSessionImagesWithS3] Current logged in user (userId here):', userId);
      console.log('[loadAllSessionImagesWithS3] The prefix to search userId:', searchPrefix);
      console.log('[loadAllSessionImagesWithS3] Using prefix to search for S3 images:', searchPrefix);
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
   * Fetch session images from Firestore collection(users/{userId}/images)
   * matching imageKey/filename criteria
   */
  private async fetchSessionImagesFromFirestore(session: SessionImage): Promise<void> {
    try {
      const imageKeys = (session.imageKeys || [])
        .map((key) => key.trim())
        .filter((key) => !!key);

      if (!imageKeys.length) {
        console.log('[UserDashboardPage] No imageKeys found on session, returning empty images', { sessionId: session.id });
        this.selectedSessionImages = [];
        return;
      }

      console.log('[UserDashboardPage] Searching in-memory sessionImageCollection for session images:', {
        sessionId: session.id,
        imageKeysRequested: imageKeys,
      });

      // Prefer images from the matching session entry, otherwise search all loaded images
      const selectedCollection = this.sessionImageCollection.find((item) => item.session?.id === session.id);
      const fallbackImages = this.sessionImageCollection.flatMap((item) => item.images || []);
      const sourceImages = selectedCollection?.images || fallbackImages;

      const imageKeySet = new Set(imageKeys);
      const matchedImages = (sourceImages || []).filter((image) => {
        const filename = (image.filename || image.fileName || '').trim();
        return !!filename && imageKeySet.has(filename);
      });

      const perKeyMatches: Record<string, string[]> = {};
      for (const key of imageKeys) {
        perKeyMatches[key] = matchedImages
          .filter((m) => ((m.filename || m.fileName || '').trim()) === key)
          .map((m) => m.id || m.filename || m.fileName || 'unknown');
      }

      console.log('[UserDashboardPage] In-memory search complete:', {
        sessionId: session.id,
        imageKeysRequested: imageKeys.length,
        imageKeysMatched: matchedImages.length,
        perKeyMatches,
      });

      const hydratedImages = await Promise.all(
        matchedImages.map(async (image) => {
          const imageIdentifier = image.id || image.filename || image.fileName || 'unknown-image';

          const original = await this.checkAndFetchS3Variant(image, 'original', imageIdentifier);
          const withBoxes = await this.checkAndFetchS3Variant(image, 'withBoxes', imageIdentifier);

          // Ensure we generate a withBoxes data URL in-memory when prediction boxes exist
          let finalOriginal = original || image.imageUrl || image.originalUrl || '';
          let finalWithBoxes = withBoxes || (image as any).withBoxes || '';

          try {
            const prediction = (image as any).prediction || (image as any).rawPrediction || undefined;
            const boxes = (image as any).boxes || (prediction && Array.isArray(prediction.boxes) ? prediction.boxes : undefined);
            const maskW = (prediction && (prediction.maskWidth || prediction.maskW)) || 128;
            const maskH = (prediction && (prediction.maskHeight || prediction.maskH)) || 128;

            if (boxes && Array.isArray(boxes) && boxes.length > 0) {
              const needsGeneration = !finalWithBoxes || !finalWithBoxes.startsWith('data:');
              if (needsGeneration && finalOriginal) {
                try {
                  const drawn = await this.drawBoxesOnImage(finalOriginal, boxes.map((b: any) => ({ x: b.x, y: b.y, w: b.w, h: b.h })), maskW, maskH);
                  if (drawn) {
                    finalWithBoxes = drawn;
                  }
                } catch (err) {
                  console.warn('[UserDashboardPage] drawBoxesOnImage failed for', imageIdentifier, err);
                  finalWithBoxes = finalOriginal;
                }
              }
            } else {
              if (!finalWithBoxes) finalWithBoxes = finalOriginal;
            }
          } catch (err) {
            console.warn('[UserDashboardPage] Error while generating withBoxes for', imageIdentifier, err);
            if (!finalWithBoxes) finalWithBoxes = finalOriginal;
          }

          return {
            ...image,
            original: finalOriginal,
            withBoxes: finalWithBoxes,
            imageUrl: finalOriginal || image.imageUrl || image.originalUrl || '',
          } as SessionImageAsset;
        })
      );

      this.selectedSessionImages = hydratedImages;
    } catch (error) {
      console.error('[UserDashboardPage] ✕ Error searching in-memory session images:', error);
      this.selectedSessionImages = [];
    }
  }

  private async checkAndFetchS3Variant(
    image: SessionImageAsset,
    variant: 'original' | 'withBoxes',
    imageIdentifier: string
  ): Promise<string | null> {
    const key = variant === 'original'
      ? ((image as any).originalS3Key || '').trim()
      : ((image as any).withBoxesS3Key || '').trim();

    if (!key) {
      console.log(`[UserDashboardPage] [S3:${variant}] Skipping image ${imageIdentifier}: key is missing.`);
      return null;
    }

    console.log(`[UserDashboardPage] [S3:${variant}] Checking image ${imageIdentifier} with key:`, key);

    try {
      await this.imageStorage.fetchSpecificImage(key);
      console.log(`[UserDashboardPage] [S3:${variant}] Found image ${imageIdentifier} in S3.`);
    } catch (error) {
      console.warn(`[UserDashboardPage] [S3:${variant}] Not found, skipping image ${imageIdentifier}.`, error);
      return null;
    }

    const fetchedDataUrl = await this.imageStorage.fetchS3ObjectAsDataUrl(key);
    if (fetchedDataUrl) {
      console.log(`[UserDashboardPage] [S3:${variant}] Fetched and stored image ${imageIdentifier}.`);
      return fetchedDataUrl;
    }

    console.warn(`[UserDashboardPage] [S3:${variant}] Found key but failed to fetch image ${imageIdentifier}.`);
    return null;
  }

  /**
   * Navigate to session image view
   */
  async viewSessionImages(session: SessionImage): Promise<void> {
    if (!session.id) return;
    this.isSessionPanelLoadingModalOpen = true;
    this.sessionPanelLoadingMessage = 'Loading session images...';
    this.selectedSessionForImages = session;
    this.selectedSessionImage = null;
    this.selectedSessionImages = [];
    console.log('[UserDashboardPage] Viewing session object:', session);

    try {
      await this.fetchSessionImagesFromFirestore(session);
      if (this.selectedSessionImages.length > 0) {
        this.selectSessionImageForMetadata(this.selectedSessionImages[0]);
      }
      this.setPanel('sessionImage');
    } catch (error) {
      console.error('[UserDashboardPage] Failed while opening session image panel:', error);
    } finally {
      this.isSessionPanelLoadingModalOpen = false;
      this.sessionPanelLoadingMessage = 'Loading session images...';
      this.cdr.markForCheck();
    }
  }

  /**
   * Get the selected session collection for the current image view
   */
  getSelectedSessionImageCollection(): { session: any; images: SessionImageAsset[] } | null {
    const selectedSession = this.selectedSessionForImages;
    if (!selectedSession) {
      return null;
    }

    const imageKeys = (selectedSession.imageKeys || [])
      .map((key) => key.trim())
      .filter((key) => !!key);

    if (!imageKeys.length) {
      return { session: selectedSession, images: [] };
    }

    const imageKeySet = new Set(imageKeys);
    const selectedCollection = this.sessionImageCollection.find((item) => item.session?.id === selectedSession.id);
    const fallbackImages = this.sessionImageCollection.flatMap((item) => item.images || []);
    const sourceImages = selectedCollection?.images || fallbackImages;

    const matchedImages = sourceImages.filter((image) => {
      const filename = (image.filename || image.fileName || '').trim();
      return !!filename && imageKeySet.has(filename);
    });

    return {
      session: selectedSession,
      images: matchedImages,
    };
  }

  /**
   * Select an image to view its metadata
   */
  selectSessionImageForMetadata(image: SessionImageAsset): void {
    this.selectedSessionImage = image;
    this.hydrateInspectionFormFromImage(image);
    console.log('[UserDashboardPage] Selected image for metadata:', image);
    
    // Reset S3 loading state
    this.s3LoadError = null;
    this.s3ImageDisplayMode = 'original';
    this.s3LoadedImages = {
      original: image.original || null,
      withBoxes: image.withBoxes || null,
    };

    if (this.s3LoadedImages.original || this.s3LoadedImages.withBoxes) {
      console.log('[UserDashboardPage] Using preloaded S3 image variants from session fetch.', {
        imageId: image.id,
        hasOriginal: !!this.s3LoadedImages.original,
        hasWithBoxes: !!this.s3LoadedImages.withBoxes,
      });
      this.cdr.markForCheck();
      return;
    }
    
    // Start fetching S3 images
    this.fetchSessionImageFromS3(image);
  }

  /**
   * Fetch session image from S3 and populate the loaded images
   * Logs the session image object and fetches both original and withBoxes versions
   */
  async fetchSessionImageFromS3(image: SessionImageAsset): Promise<void> {
    try {
      this.isS3ImageLoading = true;
      this.s3LoadError = null;
      this.s3LoadingProgressText = 'Fetching image from S3...';

      // Log the session image object to console
      console.log('[UserDashboardPage] Session Image Object Details:', {
        id: image.id,
        sessionId: image.sessionId,
        fileName: image.fileName,
        filename: image.filename,
        name: image.name,
        originalName: image.originalName,
        createdAt: image.createdAt,
        imageUrl: image.imageUrl,
        imageUrls: image.imageUrls,
        images: image.images,
        originalUrl: image.originalUrl,
        // Extended properties if they exist in the actual object
        ...image
      });

      // Check if S3 keys exist
      const hasOriginalS3Key = !!(image as any).originalS3Key;
      const hasWithBoxesS3Key = !!(image as any).withBoxesS3Key;

      if (!hasOriginalS3Key && !hasWithBoxesS3Key) {
        this.s3LoadError = 'No S3 keys found for this image. Available URLs will be displayed instead.';
        console.warn('[UserDashboardPage] No S3 keys found:', image);
        this.isS3ImageLoading = false;
        return;
      }

      // Fetch original image if S3 key exists
      if (hasOriginalS3Key) {
        this.s3LoadingProgressText = 'Fetching original image...';
        try {
          const originalUrl = await this.imageStorage.fetchS3ObjectAsDataUrl((image as any).originalS3Key);
          if (originalUrl) {
            this.s3LoadedImages.original = originalUrl;
            console.log('[UserDashboardPage] Original image fetched successfully');
          } else {
            console.warn('[UserDashboardPage] Failed to fetch original image - returned null');
          }
        } catch (error) {
          console.error('[UserDashboardPage] Error fetching original image:', error);
        }
      }

      // Fetch withBoxes image if S3 key exists
      if (hasWithBoxesS3Key) {
        this.s3LoadingProgressText = 'Fetching image with boxes...';
        try {
          const withBoxesUrl = await this.imageStorage.fetchS3ObjectAsDataUrl((image as any).withBoxesS3Key);
          if (withBoxesUrl) {
            this.s3LoadedImages.withBoxes = withBoxesUrl;
            console.log('[UserDashboardPage] WithBoxes image fetched successfully');
          } else {
            console.warn('[UserDashboardPage] Failed to fetch withBoxes image - returned null');
          }
        } catch (error) {
          console.error('[UserDashboardPage] Error fetching withBoxes image:', error);
        }
      }

      this.s3LoadingProgressText = 'Images loaded successfully!';
      console.log('[UserDashboardPage] S3 image loading complete. Loaded images:', this.s3LoadedImages);
    } catch (error) {
      this.s3LoadError = `Error loading images from S3: ${error instanceof Error ? error.message : 'Unknown error'}`;
      console.error('[UserDashboardPage] Error in fetchSessionImageFromS3:', error);
    } finally {
      this.isS3ImageLoading = false;
      this.cdr.markForCheck();
    }
  }

  /**
   * Toggle between original and withBoxes display mode
   */
  toggleS3ImageDisplayMode(): void {
    if (this.s3LoadedImages.original && this.s3LoadedImages.withBoxes) {
      this.s3ImageDisplayMode = this.s3ImageDisplayMode === 'original' ? 'withBoxes' : 'original';
      this.cdr.markForCheck();
    }
  }

  /**
   * Get the current S3 image to display based on display mode
   */
  getCurrentS3Image(): string | null {
    return this.s3ImageDisplayMode === 'original' 
      ? this.s3LoadedImages.original 
      : this.s3LoadedImages.withBoxes;
  }

  /**
   * Check if both images are available for toggling
   */
  canToggleS3Images(): boolean {
    return !!(this.s3LoadedImages.original && this.s3LoadedImages.withBoxes);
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
    this.selectedSessionForImages = null;
    this.inspectionNotesExpanded = false;
    this.inspectionNotesText = '';
    this.s3ImageDisplayMode = 'original';
    this.setPanel('sessions');
  }

  onInspectionGalleryToggleChange(checked: boolean): void {
    if (checked && !this.canToggleS3Images()) {
      return;
    }
    this.s3ImageDisplayMode = checked ? 'withBoxes' : 'original';
  }

  getInspectionGalleryImageUrl(image: SessionImageAsset): string | null {
    if (this.s3ImageDisplayMode === 'withBoxes') {
      return image.withBoxes || image.original || image.imageUrl || image.originalUrl || null;
    }
    return image.original || image.imageUrl || image.originalUrl || image.withBoxes || null;
  }

  getInspectionSelectedImageTitle(): string {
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
    const prediction = image.correctedPrediction || image.prediction || image.rawPrediction || null;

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
    this.inspectionNotesText = image.notes || '';
    this.inspectionEngineerLookedSession = !!image.engineerCheckedSession;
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

    return fullTitle
      .replace(/userID:[^\s]+/gi, '')
      .replace(/sessionId:[^\s]+/gi, '')
      .replace(/img\d+/gi, '')
      .replace(/^[_\-\s]+/, '')
      .trim() || fullTitle;
  }

  // Back button action - returns to sessions panel
  onBack(): void {
    this.sessionIsPristine = true;
    this.backToSessions();
  }

  // ==================== Session Editor Methods (Design 2) ====================

  /**
   * Get current session images (either from sessionImagePaths or capturedImages)
   */
  getCurrentSessionImages(): any[] {
    // When in editing mode, return sessionEditorImages which has full metadata
    if (!this.sessionIsPristine && this.sessionEditorImages.length > 0) {
      return this.sessionEditorImages;
    }
    // Otherwise fall back to the other arrays
    if (this.sessionImagePaths.length > 0) {
      return this.sessionImagePaths;
    }
    return this.capturedImages.map(img => ({
      original: img,
      withBoxes: img,
      fileName: ''
    }));
  }

  /**
   * Get the currently selected image
   */
  getCurrentSessionImage(): any {
    const images = this.getCurrentSessionImages();
    if (images && images.length > 0 && this.currentImageIndex >= 0 && this.currentImageIndex < images.length) {
      return images[this.currentImageIndex];
    }
    return null;
  }

  /**
   * Navigate to previous image
   */
  goToPreviousImage(): void {
    if (this.currentImageIndex > 0) {
      this.currentImageIndex--;
      if (this.startNewSessionState === 'feedbackAndSaving') {
        this.feedbackCurrentImageIndex = this.currentImageIndex;
        this.updateFeedbackFormFromCurrentImage();
      }
      this.cdr.markForCheck();
    }
  }

  /**
   * Navigate to next image
   */
  goToNextImage(): void {
    const images = this.getCurrentSessionImages();
    if (this.currentImageIndex < images.length - 1) {
      this.currentImageIndex++;
      if (this.startNewSessionState === 'feedbackAndSaving') {
        this.feedbackCurrentImageIndex = this.currentImageIndex;
        this.updateFeedbackFormFromCurrentImage();
      }
      this.cdr.markForCheck();
    }
  }

  /**
   * Select an image from the gallery by index
   */
  selectImageFromGallery(index: number): void {
    this.currentImageIndex = index;
    if (this.startNewSessionState === 'feedbackAndSaving') {
      this.feedbackCurrentImageIndex = index;
      this.updateFeedbackFormFromCurrentImage();
    }
    this.cdr.markForCheck();
  }

  /**
   * Toggle between original and with-boxes image display
   * Updates the main image container display based on the toggle state
   */
  toggleImageDisplay(): void {
    this.showWithBoxes = !this.showWithBoxes;
    this.detectCenterThumbnail();
    this.cdr.markForCheck();
  }

  /**
   * Update feedback form fields from the currently selected image's prediction data
   */
  updateFeedbackFormFromCurrentImage(): void {
    const currentImg = this.getCurrentSessionImage();
    if (currentImg && currentImg.prediction) {
      this.feedbackDropdownType = currentImg.prediction.type || '';
      this.feedbackDropdownShape = currentImg.prediction.shape || '';
      this.feedbackDropdownSeverity = currentImg.prediction.severity || '';
    } else {
      this.feedbackDropdownType = '';
      this.feedbackDropdownShape = '';
      this.feedbackDropdownSeverity = '';
    }
    this.cdr.markForCheck();
  }

  /**
   * Get sorted gallery images
   */
  getSortedSessionImages(): any[] {
    const images = this.getCurrentSessionImages();
    const sorted = [...images];

    switch (this.sessionGallerySort) {
      case 'date-oldest':
        sorted.sort((a, b) => {
          const dateA = new Date(a.createdAt || 0).getTime();
          const dateB = new Date(b.createdAt || 0).getTime();
          return dateA - dateB;
        });
        break;
      case 'name-az':
        sorted.sort((a, b) => (a.fileName || '').localeCompare(b.fileName || ''));
        break;
      case 'name-za':
        sorted.sort((a, b) => (b.fileName || '').localeCompare(a.fileName || ''));
        break;
      case 'date-newest':
      default:
        sorted.sort((a, b) => {
          const dateA = new Date(a.createdAt || 0).getTime();
          const dateB = new Date(b.createdAt || 0).getTime();
          return dateB - dateA;
        });
        break;
    }

    return sorted;
  }

  /**
   * Set gallery view mode (grid or list)
   */
  setGalleryViewMode(mode: 'grid' | 'list'): void {
    this.galleryViewMode = mode;
  }

  /**
   * Apply sort to gallery (trigger refresh)
   */
  applySortToGallery(): void {
    this.cdr.markForCheck();
  }

  /**
   * Download current image
   */
  downloadCurrentImage(): void {
    const currentImg = this.getCurrentSessionImage();
    if (!currentImg) {
      console.warn('No image to download');
      return;
    }

    const imageUrl = this.showWithBoxes && currentImg.withBoxes ? currentImg.withBoxes : currentImg.original;
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = currentImg.fileName || `image_${this.currentImageIndex + 1}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /**
   * Delete current image from session
   */
  deleteCurrentImage(): void {
    const images = this.getCurrentSessionImages();
    if (images.length === 0) {
      console.warn('No images to delete');
      return;
    }

    // Remove image at current index
    images.splice(this.currentImageIndex, 1);

    // Adjust current index if necessary
    if (this.currentImageIndex >= images.length && this.currentImageIndex > 0) {
      this.currentImageIndex--;
    }

    // If no images left, reset to pristine state
    if (images.length === 0) {
      this.sessionIsPristine = true;
      this.backToSessions();
    }

    this.cdr.markForCheck();
  }

  /**
   * Handle image upload from file input
   */
  onImageUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = input.files;

    if (!files || files.length === 0) {
      return;
    }

    const file = files[0];
    const reader = new FileReader();

    reader.onload = async (e) => {
      const imageData = e.target?.result as string;
      
      // Add to sessionEditorImages immediately with filename
      this.sessionEditorImages.push({
        original: imageData,
        withBoxes: imageData,
        fileName: file.name,
        createdAt: new Date()
      });

      // Process the image data URL (for inference, storage, etc.)
      await this.processDataUrl(imageData, file.name);
      
      // Update counters
      this.photosTaken = this.sessionEditorImages.length;
      this.currentImageIndex = this.sessionEditorImages.length - 1;
      this.sessionIsPristine = false;
      
      console.log(`[UserDashboardPage] Image uploaded: ${file.name}, Total images: ${this.sessionEditorImages.length}`);
      this.cdr.markForCheck();
    };

    reader.readAsDataURL(file);
    
    // Reset input so same file can be selected again
    input.value = '';
  }

  /**
   * Format date for display
   */
  formatDate(date: any): string {
    if (!date) return '';

    try {
      const d = new Date(date);
      return d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  }

  /**
   * Open full gallery window (placeholder for future full gallery view)
   */
  openFullGalleryWindow(): void {
    // TODO: Implement full gallery view
    console.log('Open full gallery window');
  }

  /**
   * Finish session and save
   */
  finishSession(): void {
    // Transition to review session state instead of immediately returning
    console.log('Finishing session — entering review state with', this.getCurrentSessionImages().length, 'images');
    // Prepare review images from current session images
    try {
      const images = this.getCurrentSessionImages();
      // Normalize images to imagePaths used by gallery/review UI
      this.imagePaths = images.map((img: any) => ({
        original: img.original || img.imageUrl || '',
        withBoxes: img.withBoxes || img.original || img.imageUrl || '',
        fileName: img.fileName || img.filename || img.name || ''
      }));
    } catch (e) {
      console.warn('[UserDashboardPage] finishSession: failed to build review imagePaths', e);
      this.imagePaths = [];
    }

    // reset selection and counters in editor, but keep images for review
    this.sessionIsPristine = true;
    this.currentImageIndex = 0;

    // Set active panel to reviewSession
    this.activePanel = 'reviewSession';
    this.cdr.markForCheck();
    this.backToSessions();
  }

  /** Start a fresh session/editor view. Resets editor state and switches panel. */
  startSession(): void {
    console.log('[UserDashboardPage] Starting new session — resetting editor state');
    this.startNewSessionState = 'startSession';
    this.sessionIsPristine = true;
    this.sessionEditorImages = [];
    this.capturedImages = [];
    this.sessionImagePaths = [];
    this.imagePaths = [];
    this.currentImageIndex = 0;
    this.photosTaken = 0;
    this.photosProcessed = 0;
    this.selectedSessionId = null;
    // Use setPanel so other panel-specific resets run
    this.setPanel('startSession');
    this.cdr.markForCheck();
  }

  /** Move the new-session flow into the confirmation/save step. */
  startNewSessionFeedbackAndSaving(): void {
    this.startNewSessionState = 'feedbackAndSaving';
    // Initialize feedback form from current image
    this.feedbackCurrentImageIndex = this.currentImageIndex;
    this.updateFeedbackFormFromCurrentImage();
    this.cdr.markForCheck();
  }

  /** Return from save/feedback view back to the image editor state. */
  backToStartNewSessionEditor(): void {
    this.startNewSessionState = 'sessionStart';
    this.cdr.markForCheck();
  }

  decreaseFeedbackZoom(): void {
    this.feedbackZoomLevel = Math.max(50, this.feedbackZoomLevel - 10);
    this.cdr.markForCheck();
  }

  increaseFeedbackZoom(): void {
    this.feedbackZoomLevel = Math.min(200, this.feedbackZoomLevel + 10);
    this.cdr.markForCheck();
  }

  resetFeedbackZoom(): void {
    this.feedbackZoomLevel = 100;
    this.cdr.markForCheck();
  }

  // Review dropdowns/options (mirrored from feedback page)
  reviewDropdownDirection: string = '';
  reviewDropdownShape: string = '';
  reviewDropdownSeverity: string = '';
  reviewDropdownOptionsDirection: string[] = ['Horizontal', 'Vertical', 'Diagonal', 'Other'];
  reviewDropdownOptionsShape: string[] = ['Straight', 'Curved', 'Branching', 'Other'];
  reviewDropdownOptionsSeverity: string[] = ['Minor', 'Moderate', 'Severe'];

  // Finish button action - navigates to feedback page
  goToFeedBackPage(): void {
    const sessionId = this.selectedSessionId || null;
    if (sessionId) {
      this.router.navigate(['/feedback-page'], { queryParams: { sessionId } });
      return;
    }

    this.router.navigate(['/feedback-page']);
  }

  goLandingPage() {
      this.router.navigateByUrl('/Home');
      console.log("Triggered GoLandingPage from Navbar");
  }

  // ====== Session Copy/Share Implementation ======
  
  /**
   * Main function to copy and share a session with another user.
   * This is adapted from chat-page.page.ts confirmAttachmentShareCopy.
   */
  async confirmAttachmentShareCopy(attachment: any): Promise<void> {
    console.log('[UserDashboardPage.confirmAttachmentShareCopy] ===== SESSION COPY WORKFLOW START =====');

    const selectedSession = attachment || this.selectedAttachmentForDebug;
    if (!selectedSession) {
      console.error('[UserDashboardPage.confirmAttachmentShareCopy] No session selected');
      alert('No session selected');
      return;
    }

    if (selectedSession.type !== 'session' && !selectedSession.id) {
      console.error('[UserDashboardPage.confirmAttachmentShareCopy] Invalid session attachment:', selectedSession);
      alert('Invalid session attachment');
      return;
    }

    if (!this.validateSessionBelongsToCurrentUser(selectedSession)) {
      console.error('[UserDashboardPage.confirmAttachmentShareCopy] SECURITY: session does not belong to the current user');
      alert('Security error: Cannot share session from another user');
      return;
    }

    const currentUserId = this.auth3.getCurrentUser()?.uid || this.currentUserId;
    if (!currentUserId) {
      console.error('[UserDashboardPage.confirmAttachmentShareCopy] Cannot determine current user ID');
      alert('Error: Cannot determine current user');
      return;
    }

    const recipientUserId = this.resolveAttachmentShareRecipient();
    if (!recipientUserId) {
      console.error('[UserDashboardPage.confirmAttachmentShareCopy] Cannot determine recipient user ID');
      alert('Error: Cannot determine recipient. Please select a valid recipient first.');
      return;
    }

    this.receiverUserId = recipientUserId;
    this.newRecepientUserId = recipientUserId;

    const service: any = this.imageStorage;
    const newSessionId = `s-${Date.now()}`;
    const copiedSession: any = JSON.parse(JSON.stringify(selectedSession));
    copiedSession.id = newSessionId;
    copiedSession.sessionId = newSessionId;
    copiedSession.userId = recipientUserId;
    copiedSession.created = new Date().toISOString();
    copiedSession.imageKeys = [];

    try {
      this.isAttachmentCopyInProgress = true;
      this.attachmentDebugState = 'active';
      this.attachmentCopyProgress = 0;
      this.attachmentCopyStatusText = 'Initializing session copy...';

      this.updateCopyProgress(5, 'Loading session data...');

      const sourceImageKeys = Array.isArray(selectedSession.imageKeys) ? selectedSession.imageKeys : [];
      copiedSession.imageKeys = sourceImageKeys.map((key: string) => this.transformKeyForAttachmentShare(key, recipientUserId));
      const copiedImages: any[] = [];
      const uploadStatusByImage: Array<{
        sourceImageKey: string;
        copiedFilename: string;
        originalUploadAttempted: boolean;
        originalUploadSucceeded: boolean;
        withBoxesUploadAttempted: boolean;
        withBoxesUploadSucceeded: boolean;
      }> = [];

      this.updateCopyProgress(15, 'Copying session images...');

      const firestoreImageObjects = new Map<string, any>();
      const sessionImageObjectsWithFetchedS3ByKey = new Map<string, any>();
      const sourceSessionImageObjectsFromFirestore: any[] = [];

      try {
        const fetchedImageObjects = await this.fetchSessionImageObjectsFromFirestoreByImageKeys(
          selectedSession.id,
          sourceImageKeys
        );
        sourceSessionImageObjectsFromFirestore.push(...fetchedImageObjects);

        sourceSessionImageObjectsFromFirestore.forEach((imageDoc: any) => {
          const docId = (imageDoc?.firestoreDocId || '').toString();
          if (docId) {
            firestoreImageObjects.set(docId, imageDoc);
          }
          if (imageDoc?.filename) {
            firestoreImageObjects.set(imageDoc.filename, imageDoc);
          }
          if (imageDoc?.originalKey) {
            firestoreImageObjects.set(imageDoc.originalKey, imageDoc);
          }
          if (imageDoc?.originalS3Key) {
            firestoreImageObjects.set(imageDoc.originalS3Key, imageDoc);
          }
          if (imageDoc?.withBoxesS3Key) {
            firestoreImageObjects.set(imageDoc.withBoxesS3Key, imageDoc);
          }
        });

        console.log('[UserDashboardPage.confirmAttachmentShareCopy] Firestore session image objects fetched:', {
          sessionId: selectedSession.id,
          matchedCount: sourceSessionImageObjectsFromFirestore.length
        });
      } catch (firestoreError) {
        console.warn('[UserDashboardPage.confirmAttachmentShareCopy] Unable to load session images from Firestore, falling back to local cache only:', firestoreError);
      }

      for (let i = 0; i < sourceImageKeys.length; i++) {
        const imageKey = sourceImageKeys[i];
        const fetchedImageFromSessionObjects = sessionImageObjectsWithFetchedS3ByKey.get(imageKey) || null;
        const cachedImage = this.getStoredImageForAttachment(imageKey);
        const originalImage = fetchedImageFromSessionObjects
          || cachedImage
          || firestoreImageObjects.get(imageKey)
          || firestoreImageObjects.get(cachedImage?.filename || '')
          || null;

        if (!originalImage) {
          console.warn('[UserDashboardPage.confirmAttachmentShareCopy] Image not found for key:', imageKey);
          continue;
        }

        this.updateCopyProgress(
          15 + ((i / Math.max(sourceImageKeys.length, 1)) * 45),
          `Copying image ${i + 1}/${sourceImageKeys.length}...`
        );

        const copiedImage = await this.copySessionImageForRecipient(originalImage, imageKey, recipientUserId, newSessionId);
        if (!copiedImage) {
          console.warn('[UserDashboardPage.confirmAttachmentShareCopy] Skipping image because no usable image data was found:', imageKey);
          continue;
        }

        copiedImages.push(copiedImage);
        uploadStatusByImage.push({
          sourceImageKey: imageKey,
          copiedFilename: copiedImage.filename,
          originalUploadAttempted: !!copiedImage.originalUploadAttempted,
          originalUploadSucceeded: !!copiedImage.originalUploadSucceeded,
          withBoxesUploadAttempted: !!copiedImage.withBoxesUploadAttempted,
          withBoxesUploadSucceeded: !!copiedImage.withBoxesUploadSucceeded
        });

        const transformedOriginalKey = this.transformKeyForAttachmentShare(imageKey, recipientUserId);
        const existingKeyIndex = copiedSession.imageKeys.findIndex((key: string) => key === transformedOriginalKey);
        if (existingKeyIndex >= 0) {
          copiedSession.imageKeys[existingKeyIndex] = copiedImage.filename;
        } else {
          copiedSession.imageKeys.push(copiedImage.filename);
        }

        if (typeof service.addImage === 'function') {
          await service.addImage(copiedImage);
        }
      }

      copiedSession.totalBoundingBoxes = copiedSession.totalBoundingBoxes ?? selectedSession.totalBoundingBoxes ?? 0;

      if (typeof service.addSessionIfNotExists === 'function') {
        service.addSessionIfNotExists(copiedSession);
      }

      this.updateCopyProgress(70, 'Uploading copied session to Firestore...');

      await service.saveSessionWithImagesToFirestore(copiedSession.id, recipientUserId);

      this.updateCopyProgress(100, 'Session copy completed');

      console.log('[UserDashboardPage.confirmAttachmentShareCopy] ===== SESSION COPY WORKFLOW COMPLETE =====');
      console.log('[UserDashboardPage.confirmAttachmentShareCopy] Original session:', selectedSession);
      console.log('[UserDashboardPage.confirmAttachmentShareCopy] Copied session:', copiedSession);
      console.log('[UserDashboardPage.confirmAttachmentShareCopy] Copied images:', copiedImages);

      this.isAttachmentCopyInProgress = false;
      this.attachmentDebugState = 'completed';
      this.selectedAttachmentForDebug = copiedSession;
      
      alert('Session copied successfully!');
    } catch (error) {
      console.error('[UserDashboardPage.confirmAttachmentShareCopy] Failed to copy session:', error);
      this.isAttachmentCopyInProgress = false;
      this.attachmentCopyProgress = 0;
      this.attachmentCopyStatusText = '';
      this.attachmentDebugState = 'inactive';
      alert('Error sharing session. Check console for details.');
      return;
    }
  }

  private transformKeyForAttachmentShare(value: string, recipientUserId: string): string {
    if (!value || !recipientUserId) {
      return value;
    }

    const regex = /(userID:).*?(?=sessionId:)/;
    if (regex.test(value)) {
      return value.replace(regex, `$1${recipientUserId}`);
    }

    const transformedByPageMethod = this.transformImageFilenameUserId(value, recipientUserId);
    if (transformedByPageMethod && transformedByPageMethod !== value) {
      return transformedByPageMethod;
    }

    return value;
  }

  private changeUserIdPrefixUntilSessionId(filename: string, recipientUserId: string): string {
    if (!filename || !recipientUserId) {
      return filename;
    }

    if (!filename.startsWith('userID:')) {
      return filename;
    }

    const regex = /(userID:).*?(?=sessionId:)/;
    if (regex.test(filename)) {
      return filename.replace(regex, `$1${recipientUserId}`);
    }

    return filename;
  }

  private async copySessionImageForRecipient(
    originalImage: any,
    imageKey: string,
    recipientUserId: string,
    newSessionId: string
  ): Promise<any | null> {
    const service: any = this.imageStorage;
    const effectiveRecipientUserId = (this.newRecepientUserId || recipientUserId || '').toString().trim();

    if (!effectiveRecipientUserId) {
      console.error('[UserDashboardPage.copySessionImageForRecipient] Missing recipient user ID for key:', imageKey);
      return null;
    }

    const originalDataUrl = originalImage?.original || (originalImage?.originalS3Key ? await service.fetchS3ObjectAsDataUrl(originalImage.originalS3Key) : null);
    const withBoxesDataUrl = originalImage?.withBoxes || (originalImage?.withBoxesS3Key ? await service.fetchS3ObjectAsDataUrl(originalImage.withBoxesS3Key) : null);

    if (!originalDataUrl && !withBoxesDataUrl) {
      return null;
    }

    const sourceFilename = originalImage?.filename || imageKey;
    const transformedFilename = this.transformKeyForAttachmentShare(sourceFilename, effectiveRecipientUserId);
    const transformedOriginalS3Key = originalImage?.originalS3Key
      ? this.transformKeyForAttachmentShare(originalImage.originalS3Key, effectiveRecipientUserId)
      : transformedFilename;
    const transformedWithBoxesFilename = originalImage?.withBoxesS3Key
      ? this.transformKeyForAttachmentShare(originalImage.withBoxesS3Key, effectiveRecipientUserId)
      : (service.buildWithBoxesFilename ? service.buildWithBoxesFilename(transformedFilename) : transformedFilename);
    const transformedStoragePath = originalImage?.storagePath
      ? this.transformKeyForAttachmentShare(originalImage.storagePath, effectiveRecipientUserId)
      : transformedOriginalS3Key;
    const transformedWithBoxesStoragePath = originalImage?.withBoxesStoragePath
      ? this.transformKeyForAttachmentShare(originalImage.withBoxesStoragePath, effectiveRecipientUserId)
      : transformedWithBoxesFilename;

    const copiedImage: any = {
      ...originalImage,
      original: originalDataUrl || originalImage?.original || '',
      withBoxes: withBoxesDataUrl || originalImage?.withBoxes || '',
      filename: transformedFilename,
      userId: effectiveRecipientUserId,
      sessionId: newSessionId,
      originalKey: imageKey,
      fileImageName: this.transformKeyForAttachmentShare(
        originalImage?.fileImageName || sourceFilename || imageKey,
        effectiveRecipientUserId
      ),
      originalS3Key: transformedOriginalS3Key,
      originalS3Url: null,
      withBoxesS3Key: transformedWithBoxesFilename,
      withBoxesS3Url: null,
      storagePath: transformedStoragePath,
      storageUrl: null,
      withBoxesStoragePath: transformedWithBoxesStoragePath,
      withBoxesStorageUrl: null,
      originalUploadAttempted: !!originalDataUrl,
      originalUploadSucceeded: false,
      withBoxesUploadAttempted: !!withBoxesDataUrl,
      withBoxesUploadSucceeded: false
    };

    if (originalDataUrl) {
      const originalUpload = await service.uploadSessionImageOriginal(originalDataUrl, newSessionId, transformedOriginalS3Key || transformedFilename);
      if (originalUpload) {
        copiedImage.originalS3Key = originalUpload.s3Key;
        copiedImage.originalS3Url = originalUpload.url;
        copiedImage.storagePath = originalUpload.s3Key;
        copiedImage.storageUrl = originalUpload.url;
        copiedImage.originalUploadSucceeded = true;
      }
    }

    if (withBoxesDataUrl) {
      const withBoxesUpload = await service.uploadSessionImageWithBoxes(withBoxesDataUrl, newSessionId, transformedWithBoxesFilename);
      if (withBoxesUpload) {
        copiedImage.withBoxesS3Key = withBoxesUpload.s3Key;
        copiedImage.withBoxesS3Url = withBoxesUpload.url;
        copiedImage.withBoxesStoragePath = withBoxesUpload.s3Key;
        copiedImage.withBoxesStorageUrl = withBoxesUpload.url;
        copiedImage.withBoxesUploadSucceeded = true;
      }
    }

    return copiedImage;
  }

  private async fetchSessionImageObjectsFromFirestoreByImageKeys(
    sessionId: string,
    imageKeys: string[]
  ): Promise<any[]> {
    if (!sessionId || !Array.isArray(imageKeys) || imageKeys.length === 0) {
      return [];
    }

    const sourceKeys = new Set(imageKeys.filter((key) => typeof key === 'string' && key.trim().length > 0));
    if (sourceKeys.size === 0) {
      return [];
    }

    const matchedSessionImageObjects: any[] = [];

    try {
      const imagesRef = collection(this.firestore, 'images');
      const imageQuery = query(imagesRef, where('sessionId', '==', sessionId));
      const querySnapshot = await getDocs(imageQuery);

      querySnapshot.forEach((docSnap) => {
        const imageDoc: any = {
          firestoreDocId: docSnap.id,
          ...docSnap.data()
        };

        const candidates = [
          docSnap.id,
          imageDoc?.filename,
          imageDoc?.originalKey,
          imageDoc?.originalS3Key,
          imageDoc?.withBoxesS3Key
        ].filter((candidate) => typeof candidate === 'string' && candidate.trim().length > 0);

        const isRelatedToSessionKey = candidates.some((candidate) => sourceKeys.has(candidate));
        if (isRelatedToSessionKey) {
          matchedSessionImageObjects.push(imageDoc);
        }
      });

      console.log('[UserDashboardPage] Firestore session image objects fetched:', {
        sessionId,
        requestedImageKeys: Array.from(sourceKeys),
        matchedCount: matchedSessionImageObjects.length
      });
    } catch (error) {
      console.warn('[UserDashboardPage] Failed to fetch session image objects from Firestore:', error);
    }

    return matchedSessionImageObjects;
  }

  private getStoredImageForAttachment(imageKey: string): any | null {
    if (!imageKey) {
      return null;
    }

    const service: any = this.imageStorage;

    if (typeof service.getAllImages === 'function') {
      const storedImages = service.getAllImages() || [];
      return storedImages.find((img: any) => {
        return img?.filename === imageKey
          || img?.original === imageKey
          || img?.withBoxes === imageKey
          || img?.originalKey === imageKey
          || img?.originalS3Key === imageKey
          || img?.withBoxesS3Key === imageKey;
      }) || null;
    }

    return null;
  }

  private transformImageFilenameUserId(filename: string, newUserId: string): string {
    try {
      const match = filename.match(/^userID:(.+?)sessionId:/);
      
      if (match) {
        const oldUserId = match[1];
        const restIndex = filename.indexOf('sessionId:');
        const rest = filename.substring(restIndex);
        const newFilename = `userID:${newUserId}${rest}`;
        
        console.log(`[UserDashboardPage] Filename transform successful:`);
        console.log(`  Original:    ${filename}`);
        console.log(`  Transformed: ${newFilename}`);
        
        return newFilename;
      } else {
        console.warn('[UserDashboardPage] Filename pattern not recognized for transformation');
        return filename;
      }
    } catch (e) {
      console.error('[UserDashboardPage] Error transforming filename:', e);
      return filename;
    }
  }

  private resolveAttachmentShareRecipient(): string | null {
    if (this.newRecepientUserId) {
      return this.newRecepientUserId;
    }

    if (this.receiverUserId) {
      if (!this.newRecepientUserId) {
        this.extractOriginalUserIdFromReceiverUserId();
      }
      return this.receiverUserId;
    }

    return null;
  }

  private extractOriginalUserIdFromReceiverUserId(): void {
    if (!this.receiverUserId || typeof this.receiverUserId !== 'string') {
      console.warn('[UserDashboardPage.extractOriginalUserIdFromReceiverUserId] receiverUserId is not valid:', this.receiverUserId);
      return;
    }

    const rawReceiver = String(this.receiverUserId).trim();
    const currentUid = (this.auth3.getCurrentUser()?.uid || this.currentUserId || '').trim();
    let extractedRecipient: string | null = null;

    if (!rawReceiver.includes('_')) {
      extractedRecipient = rawReceiver;
    } else {
      const directParts = rawReceiver.split('_').map((p) => p.trim()).filter(Boolean);
      if (currentUid) {
        const other = directParts.find((p) => p !== currentUid);
        if (other) extractedRecipient = other;
      }

      if (!extractedRecipient && currentUid) {
        const currentPrefix = `${currentUid}_`;
        const currentSuffix = `_${currentUid}`;
        if (rawReceiver.startsWith(currentPrefix)) {
          extractedRecipient = rawReceiver.slice(currentPrefix.length).trim();
        } else if (rawReceiver.endsWith(currentSuffix)) {
          extractedRecipient = rawReceiver.slice(0, rawReceiver.length - currentSuffix.length).trim();
        }
      }

      if (!extractedRecipient && directParts.length > 0) {
        extractedRecipient = directParts[0];
      }
    }

    if (!extractedRecipient) {
      console.warn('[UserDashboardPage.extractOriginalUserIdFromReceiverUserId] Could not extract original user ID');
      return;
    }

    this.newRecepientUserId = extractedRecipient;
    this.receiverUserId = extractedRecipient;

    console.log('[UserDashboardPage.extractOriginalUserIdFromReceiverUserId] Extracted recipient user ID:', {
      rawReceiverUserId: rawReceiver,
      newRecepientUserId: this.newRecepientUserId
    });
  }

  private validateSessionBelongsToCurrentUser(session: any): boolean {
    const currentUserId = this.auth3.getCurrentUser()?.uid || this.currentUserId;
    const sessionUserId = session?.userId;

    if (!currentUserId || !sessionUserId) {
      console.warn('[UserDashboardPage.validateSessionBelongsToCurrentUser] Cannot validate - missing current or session userId');
      return false;
    }

    if (currentUserId !== sessionUserId) {
      console.error('[UserDashboardPage.validateSessionBelongsToCurrentUser] SECURITY: Session belongs to different user!');
      return false;
    }

    return true;
  }

  private updateCopyProgress(percent: number, status: string): void {
    this.attachmentCopyProgress = Math.min(percent, 100);
    this.attachmentCopyStatusText = status;
    console.log(`[UserDashboardPage.copyProgress] ${percent}% - ${status}`);
  }

}

