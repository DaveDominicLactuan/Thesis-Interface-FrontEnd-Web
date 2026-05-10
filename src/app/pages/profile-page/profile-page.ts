import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Firestore, collection, collectionData, doc, docData, getDoc } from '@angular/fire/firestore';
import { Observable, tap, switchMap, of } from 'rxjs';
import { Timestamp } from 'firebase/firestore';
import { Auth3Service } from '../../services/auth3';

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
  selector: 'app-profile-page',
  standalone: false,
  templateUrl: './profile-page.html',
  styleUrl: './profile-page.scss',
})
export class ProfilePage implements OnInit {
  requestedTimePlaceholder = 'Date and Time';
  selectedProfile: UserProfile | null = null;
  currentUserId: string | null = null;
  showAdvancedOptions = false;
  isProfileLoading = false;
  profileLoadError: string | null = null;

  constructor(
    private firestore: Firestore,
    private router: Router,
    private auth3: Auth3Service,
  ) {}

  ngOnInit(): void {
    this.loadCurrentUserProfile();
  }

  private resolveCurrentUserId(): string | null {
    const fromSessionStorage = sessionStorage.getItem('userId');
    const fromLocalStorage = localStorage.getItem('userId');
    if (fromSessionStorage || fromLocalStorage) {
      return fromSessionStorage || fromLocalStorage;
    }

    try {
      const rawUserData = sessionStorage.getItem('userData') || localStorage.getItem('userData');
      if (rawUserData) {
        const parsedUserData = JSON.parse(rawUserData);
        const candidate = parsedUserData?.userID || parsedUserData?.userId || parsedUserData?.uid || null;
        if (candidate) {
          return candidate;
        }
      }
    } catch (err) {
      console.warn('[ProfilePage] Failed to parse userData while resolving userId:', err);
    }

    return this.auth3.getCurrentUser()?.uid ?? null;
  }

  /**
   * Load the currently logged-in user's profile from Firestore
   * Uses userId stored in sessionStorage or localStorage
   */
  private async loadCurrentUserProfile(): Promise<void> {
    try {
      this.currentUserId = this.resolveCurrentUserId();

      if (!this.currentUserId) {
        console.warn('[ProfilePage] No userId found in storage. Redirecting to Dashboard.');
        this.profileLoadError = 'No user session found. Please log in again.';
        this.selectedProfile = null;
        return;
      }

      // Keep storages aligned so downstream pages can rely on userId.
      sessionStorage.setItem('userId', this.currentUserId);
      localStorage.setItem('userId', this.currentUserId);

      console.log('[ProfilePage] Loading profile for userId:', this.currentUserId);
      this.isProfileLoading = true;
      this.profileLoadError = null;

      // Load the specific user document from Firestore using Promise-based getDoc
      const userDocRef = doc(this.firestore, 'users', this.currentUserId);
      const docSnapshot = await getDoc(userDocRef);

      if (docSnapshot.exists()) {
        const user = { id: docSnapshot.id, ...docSnapshot.data() } as UserProfile;
        console.log('[ProfilePage] User profile loaded successfully:', user);
        this.selectedProfile = user;
        this.isProfileLoading = false;
      } else {
        console.warn('[ProfilePage] User document does not exist for userId:', this.currentUserId);
        this.profileLoadError = 'User profile not found.';
        this.selectedProfile = null;
        this.isProfileLoading = false;
      }
    } catch (err) {
      console.error('[ProfilePage] Error loading user profile:', err);
      this.isProfileLoading = false;
      this.profileLoadError = 'Failed to load user profile. Please try again.';
      this.selectedProfile = null;
    }
  }

  closeProfilePage(): void {
    // Navigate back to Dashboard (admin) or UserDashboard (regular user)
    const sessionUserData = sessionStorage.getItem('userData') || localStorage.getItem('userData');
    try {
      const userData = sessionUserData ? JSON.parse(sessionUserData) : null;
      const isAdmin = userData?.isAdmin || false;
      const route = isAdmin ? '/Dashboard' : '/UserDashboard';
      this.router.navigate([route]);
    } catch (err) {
      console.warn('[ProfilePage] Error parsing user data, defaulting to Dashboard:', err);
      this.router.navigate(['/Dashboard']);
    }
  }

  getFullName(profile: UserProfile | null | undefined): string {
    if (!profile) {
      return 'Firstname And lastname';
    }
    const firstName = profile.firstName || '';
    const lastName = profile.lastName || '';
    return `${firstName} ${lastName}`.trim() || 'User';
  }

  getProfileInitials(profile: UserProfile | null | undefined): string {
    if (!profile) {
      return 'UP';
    }

    const initials = [profile.firstName, profile.lastName]
      .map((value) => value?.trim()?.[0] || '')
      .join('')
      .toUpperCase();

    return initials || 'UP';
  }

  getProfileDisplayRole(profile: UserProfile | null | undefined): string {
    if (!profile) {
      return 'user';
    }

    if (typeof profile.isAdmin === 'boolean') {
      return profile.isAdmin ? 'admin' : 'user';
    }

    if (typeof profile.isAdmin === 'string' && profile.isAdmin.trim()) {
      return profile.isAdmin;
    }

    return profile.role || 'user';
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

  toggleAdvancedOptions(event?: Event): void {
    event?.stopPropagation();
    this.showAdvancedOptions = !this.showAdvancedOptions;
  }

  async logoutUser(): Promise<void> {
    // Clear all user data from session storage
    sessionStorage.removeItem('isLoggedIn');
    sessionStorage.removeItem('userData');
    sessionStorage.removeItem('userId');
    sessionStorage.removeItem('userProfile');

    // Clear all user data from local storage
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('userData');
    localStorage.removeItem('userId');
    localStorage.removeItem('userProfile');

    // Clear auth state in the service
    await this.auth3.logout();

    console.log('[ProfilePage] User logged out successfully');

    // Navigate to home
    this.router.navigateByUrl('/', { replaceUrl: true });
  }
}
