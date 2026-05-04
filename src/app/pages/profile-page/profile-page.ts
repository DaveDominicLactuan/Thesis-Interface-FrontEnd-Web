import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { Firestore, collection, collectionData } from '@angular/fire/firestore';
import { Observable, tap } from 'rxjs';
import { Timestamp } from 'firebase/firestore';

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
export class ProfilePage {
  requestedTimePlaceholder = 'Date and Time';
  userProfiles$: Observable<UserProfile[]>;
  showAdvancedOptions = false;

  constructor(
    private firestore: Firestore,
    private router: Router,
  ) {
    const usersRef = collection(this.firestore, 'users');
    this.userProfiles$ = (collectionData(usersRef, { idField: 'id' }) as Observable<UserProfile[]>).pipe(
      tap({
        next: (users) => {
          console.log('[ProfilePage] users collection loaded:', users);
          if (!users.length) {
            console.warn('[ProfilePage] users collection is empty.');
          }
        },
        error: (err) => {
          console.error('[ProfilePage] users collection load failed:', err);
        }
      })
    );
  }

  closeProfilePage(): void {
    this.router.navigate(['/Dashboard']);
  }

  getFullName(profile: UserProfile | null | undefined) {
    if (!profile) {
      return 'Firstname And lastname';
    }

    const firstName = profile.firstName?.trim() || '';
    const lastName = profile.lastName?.trim() || '';
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || 'Firstname And lastname';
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
}
