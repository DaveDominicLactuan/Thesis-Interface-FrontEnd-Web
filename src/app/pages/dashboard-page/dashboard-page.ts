import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { Firestore, collection, collectionData, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { Observable, map, of, tap, from, switchMap } from 'rxjs';
import { Timestamp } from 'firebase/firestore';
import { Auth3Service } from '../../services/auth3';
import { ImageStorage, StoredImage } from '../../services/image-storage';
import { RegistrationMapCoordinates } from '../../components/registration-leaflet-map/registration-leaflet-map';

type UserProfile = {
  id?: string;
  userID?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  engineeringID?: string;
  role?: string;
  createdAt?: Timestamp | Date | string | null;
  status?: boolean | string;
  isSoftDeleted?: boolean;
  softDeletedAt?: Timestamp | Date | string | null;
  softDeletedBy?: string;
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
  selector: 'app-dashboard-page',
  standalone: false,
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.scss',
})
export class DashboardPage implements OnInit {
  activePanel: 'accounts' | 'softDeletedAccounts' | 'pending' | 'sessions' | 'officeLocation' | 'network' | 'allSessionImages' = 'accounts';
  activeSessionFilter: 'all' | 'engineer' | 'user' = 'all';
  requestedTimePlaceholder = 'Date and Time';
  isOfficeAdmin = false;
  currentUserId: string | null = null;
  userProfile: any = null;
  userProfiles$: Observable<UserProfile[]>;
  activeUserProfiles$: Observable<UserProfile[]> = of([]);
  softDeletedUserProfiles$: Observable<UserProfile[]> = of([]);
  pendingAccounts$: Observable<PendingAccount[]>;
  sessionImages$: Observable<SessionImage[]>;
  sessionAssets$: Observable<SessionImageAsset[]>;
  userGalleryImages$: Observable<StoredImage[]> = of([]);
  officeMarkers$: Observable<UserOfficeLocationMarker[]> = of([]);
  selectedSession: SessionImage | null = null;
  selectedPendingAccount: PendingAccount | null = null;
  showAddOfficeModal = false;
  showHardDeletePrompt = false;
  hardDeleteConfirmed = false;
  hardDeleteTarget: UserProfile | null = null;
  isDeletingProfile = false;
  selectedOfficeUserId: string | null = null;
  newOfficeForm = {
    locationName: '',
    address: '',
    contactInfo: '',
    availableTime: '',
    email: '',
    unavailableTime: ''
  };
  selectedOfficeCoordinates: RegistrationMapCoordinates | null = null;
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
    userId: ''
  };
  selectedSessionFilterUser: UserProfile | null = null;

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

  constructor(private firestore: Firestore, private auth3: Auth3Service, private imageStorage: ImageStorage, private cdr: ChangeDetectorRef) {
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

    // Load all sessions from global collection (admin view of all sessions)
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
    console.log('[DashboardPage] Current User ID:', this.currentUserId);
    this.loadCurrentUserOfficeMarkers();
  }

  private async isCurrentUserAdmin(): Promise<boolean> {
    try {
      const userProfile = await this.auth3.getUserProfile();
      return userProfile?.isAdmin === true;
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
      this.newOfficeForm.unavailableTime,
    ].every((value) => value.trim().length > 0);
  }

  getFullName(profile: UserProfile | any) {
    const firstName = profile?.firstName?.trim() || '';
    const lastName = profile?.lastName?.trim() || '';
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || 'Firstname And lastname';
  }

  getDeletedAtTime(profile: any): Timestamp | Date | string | null | undefined {
    return profile?.softDeletedAt || profile?.createdAt;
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

    try {
      await this.deleteUserOfficeMarkers(profileId);
      await deleteDoc(doc(this.firestore, 'officeLocations', profileId));
      await deleteDoc(doc(this.firestore, 'users', profileId));

      const currentAuthUser = this.auth3.getCurrentUser();
      if (currentAuthUser?.uid === profileId) {
        try {
          await currentAuthUser.delete();
          console.log('[DashboardPage] Deleted matching Firebase Auth user for current account:', profileId);
        } catch (authError) {
          console.warn('[DashboardPage] Auth delete for current user failed (may require recent login):', authError);
        }
      } else {
        console.warn('[DashboardPage] Firebase Auth users other than current user require backend/admin privileges to hard delete.');
      }

      console.log('[DashboardPage] Hard deleted user profile from Firestore:', profileId);
      this.closeHardDeletePrompt();
    } catch (error) {
      console.error('[DashboardPage] Hard delete failed:', error);
      this.isDeletingProfile = false;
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
    if (!this.isOfficeAdmin) {
      this.selectedOfficeUserId = this.currentUserId;
    }
    this.showAddOfficeModal = true;
  }

  closeAddOfficeModal(): void {
    this.showAddOfficeModal = false;
    this.selectedOfficeUserId = null;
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

  onOfficeLocationSelected(coords: RegistrationMapCoordinates): void {
    this.selectedOfficeCoordinates = coords;
    console.log('[OfficePanel] Location selected - latitude:', coords.latitude, 'longitude:', coords.longitude);
  }

  selectOfficeUser(userId: string | undefined): void {
    if (!userId) {
      return;
    }

    const currentUserId = this.currentUserId ?? this.auth3.getCurrentUser()?.uid ?? null;
    if (!this.isOfficeAdmin && currentUserId !== userId) {
      console.warn('[OfficePanel] Non-admin users can only select their own account.');
      return;
    }

    this.selectedOfficeUserId = userId;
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
    
    this.officeMarkers$ = from(this.isCurrentUserAdmin()).pipe(
      switchMap((isAdmin) => {
        this.isOfficeAdmin = isAdmin;
        this.currentUserId = this.auth3.getCurrentUser()?.uid ?? null;
        if (!isAdmin) {
          this.selectedOfficeUserId = this.currentUserId;
        }

        const officeMarkerSource = isAdmin
          ? officeMarkersRef
          : (() => {
              const currentUser = this.auth3.getCurrentUser();
              return currentUser?.uid
                ? query(officeMarkersRef, where('userID', '==', currentUser.uid))
                : officeMarkersRef;
            })();

        return (collectionData(officeMarkerSource, { idField: 'id' }) as Observable<UserOfficeLocationMarker[]>).pipe(
          map((markers) => [...(markers || [])].sort(
            (a, b) => this.resolveTimestampToMillis(b.createdAt) - this.resolveTimestampToMillis(a.createdAt)
          )),
          tap({
            next: (markers) => {
              console.log('[OfficePanel] userOfficeLocationMarker loaded:', markers, 'isAdmin:', isAdmin);
            },
            error: (err) => {
              console.error('[OfficePanel] userOfficeLocationMarker load failed:', err);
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
    const ownerUserId = isAdmin ? this.selectedOfficeUserId : currentUserId;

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

  setSelectedSession(session: SessionImage) {
    this.selectedSession = session;
  }

  clearSelectedSession() {
    this.selectedSession = null;
  }

  setSelectedPendingAccount(profile: PendingAccount | any) {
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

  setPanel(panel: 'accounts' | 'softDeletedAccounts' | 'pending' | 'sessions' | 'officeLocation' | 'network' | 'allSessionImages') {
    this.activePanel = panel;
    if (panel !== 'sessions') {
      this.clearSelectedSession();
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
    return sessions.filter((session) => {
      // Search by name or created by
      const searchMatch = !this.sessionSearchTerm || 
        (session.name?.toLowerCase().includes(this.sessionSearchTerm)) ||
        (session.createdBy?.toLowerCase().includes(this.sessionSearchTerm));

      // Filter by creator
      const createdByMatch = !this.sessionFilters.createdBy ||
        session.createdBy?.toLowerCase().includes(this.sessionFilters.createdBy.toLowerCase());

      // Filter by userId
      const userIdMatch = !this.sessionFilters.userId ||
        (session.userId && session.userId.includes(this.sessionFilters.userId));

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

      return searchMatch && createdByMatch && userIdMatch && dateMatch;
    });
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

    if (this.activePanel === 'officeLocation') {
      return 'Office Locations';
    }

    if (this.activePanel === 'softDeletedAccounts') {
      return 'Soft Deleted Accounts';
    }

    if (this.activePanel === 'allSessionImages') {
      return 'All Session Images';
    }

    return this.activePanel === 'pending' ? 'Pending Accounts' : 'Engineer Accounts';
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
        const fullName = this.getFullName(account as UserProfile).toLowerCase();
        if (!fullName.includes(this.filters.accountName.toLowerCase())) {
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

    // Note: Full chat functionality is available in user-dashboard-page
    // This admin dashboard displays the selection without opening a chat
  }

  /**
   * Load all user gallery images from S3
   * Images with 'user' prefix are fetched and displayed in a gallery
   */
  private async loadUserGalleryImages(): Promise<void> {
    try {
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
    } catch (error) {
      console.error('[DashboardPage] Error loading user gallery images:', error);
      this.userGalleryImages$ = of([]);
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
}
