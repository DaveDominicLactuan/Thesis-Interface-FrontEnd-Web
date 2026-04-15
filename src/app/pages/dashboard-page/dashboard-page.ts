import { Component, OnInit } from '@angular/core';
import { Firestore, collection, collectionData, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { Observable, map, of, tap, from, switchMap } from 'rxjs';
import { Timestamp } from 'firebase/firestore';
import { Auth3Service } from '../../services/auth3';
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
  activePanel: 'accounts' | 'softDeletedAccounts' | 'pending' | 'sessions' | 'officeLocation' | 'mapView' = 'accounts';
  activeSessionFilter: 'all' | 'engineer' | 'user' = 'all';
  requestedTimePlaceholder = 'Date and Time';
  isOfficeAdmin = false;
  currentUserId: string | null = null;
  userProfiles$: Observable<UserProfile[]>;
  activeUserProfiles$: Observable<UserProfile[]> = of([]);
  softDeletedUserProfiles$: Observable<UserProfile[]> = of([]);
  pendingAccounts$: Observable<PendingAccount[]>;
  sessionImages$: Observable<SessionImage[]>;
  sessionAssets$: Observable<SessionImageAsset[]>;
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

  constructor(private firestore: Firestore, private auth3: Auth3Service) {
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
    this.currentUserId = this.auth3.getCurrentUser()?.uid ?? null;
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

  get isOfficeFormComplete(): boolean {
    return [
      this.newOfficeForm.locationName,
      this.newOfficeForm.address,
      this.newOfficeForm.contactInfo,
      this.newOfficeForm.availableTime,
      this.newOfficeForm.unavailableTime,
    ].every((value) => value.trim().length > 0);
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

  async softDeleteProfile(profile: UserProfile, event?: Event): Promise<void> {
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

  async recoverSoftDeletedProfile(profile: UserProfile, event?: Event): Promise<void> {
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

  openHardDeletePrompt(profile: UserProfile, event?: Event): void {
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

  setPanel(panel: 'accounts' | 'softDeletedAccounts' | 'pending' | 'sessions' | 'officeLocation' | 'mapView') {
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

    return this.activePanel === 'pending' ? 'Pending Accounts' : 'Engineer Accounts';
  }
}
