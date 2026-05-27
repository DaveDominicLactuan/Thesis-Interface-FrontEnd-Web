import { Injectable } from '@angular/core';
import { Auth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from '@angular/fire/auth';
import { Firestore, setDoc, serverTimestamp, doc, getDoc } from '@angular/fire/firestore';
import { getFirestore as getNativeFirestore, setDoc as nativeSetDoc, doc as nativeDoc, serverTimestamp as nativeServerTimestamp } from 'firebase/firestore';
import { onAuthStateChanged, User, getAuth } from 'firebase/auth';
import { deleteApp, initializeApp } from 'firebase/app';

export type OfficeLocationPayload = {
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  officeAddress: string;
  latitude: number;
  longitude: number;
  accountType: string;
};

export type PendingEngineerAccountPayload = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  engineerId: string;
  phoneNumber: string;
  officeAddress: string;
  latitude: number;
  longitude: number;
  accountType: string;
};

export type PendingOfficeLocationPayload = {
  email: string;
  firstName: string;
  lastName: string;
  engineerId: string;
  phoneNumber: string;
  officeAddress: string;
  latitude: number;
  longitude: number;
  accountType: string;
};

@Injectable({
  providedIn: 'root',
})
export class Auth3Service {
  private firstName = '';
  private lastName = '';

  constructor(private auth: Auth, private firestore: Firestore) {}

  async login(email: string, password: string) {
    if (!email) {
      throw new Error('Email is required');
    }
    return await signInWithEmailAndPassword(this.auth, email, password);
  }

  async register(email: string, password: string, firstName: string, lastName: string, engineeringID: string, role?: string, officePayload?: OfficeLocationPayload | null, phoneNumber?: string) {
    if (!email) {
      throw new Error('Email is required');
    }

    try {
      // Use a secondary app/auth instance so admin finalization can create users
      // without replacing the currently signed-in session.
      const secondaryAppName = `register-helper-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const secondaryApp = initializeApp(this.auth.app.options, secondaryAppName);
      let userCredential;

      try {
        const secondaryAuth = getAuth(secondaryApp);
        userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, password);

        // Create a Firestore instance bound to the secondaryApp so we can write
        // the new user's document using the authenticated context of the
        // freshly-created user. This avoids insufficient-permissions errors
        // when security rules require the write to be performed by the
        // authenticated user that matches the uid.
        const secondaryFirestore = getNativeFirestore(secondaryApp);

        const uid = userCredential.user.uid;

        const payload = {
          userID: uid,
          firstName,
          lastName,
          engineeringID,
          email,
          phoneNumber: phoneNumber || officePayload?.phoneNumber || '',
          role: role || (engineeringID ? 'engineer' : 'user'),
          isAdmin: false,
          createdAt: nativeServerTimestamp()
        };

        try {
          await nativeSetDoc(nativeDoc(secondaryFirestore, 'users', uid), payload);

          // If an office payload was supplied (registration flow), write it
          // using the same secondary Firestore so the write is authorized.
          if (officePayload) {
            const officeLocationPayload = {
              userID: uid,
              email: officePayload.email,
              firstName: officePayload.firstName,
              lastName: officePayload.lastName,
              phoneNumber: officePayload.phoneNumber,
              officeAddress: officePayload.officeAddress,
              accountType: officePayload.accountType,
              officeLocation: {
                latitude: officePayload.latitude,
                longitude: officePayload.longitude,
              },
              createdAt: nativeServerTimestamp(),
            };

            await nativeSetDoc(nativeDoc(secondaryFirestore, 'officeLocations', uid), officeLocationPayload);
          }
        } catch (setErr) {
          console.error('[Auth3Service] native setDoc failed for users/officeLocations for', uid, setErr);
          throw setErr;
        }

        // sign out the helper auth session
        await signOut(secondaryAuth);
      } finally {
        await deleteApp(secondaryApp);
      }

      return userCredential;
    } catch (err: any) {
      const code = err?.code || 'auth/unknown-error';
      const message = err?.message || 'Registration failed';
      if (code === 'auth/email-already-in-use') throw new Error('The email address is already in use.');
      if (code === 'auth/invalid-email') throw new Error('The email address is invalid.');
      if (code === 'auth/weak-password') throw new Error('The password is too weak (min 6 characters).');
      throw new Error(message);
    }
  }
  async saveOfficeLocation(userId: string, payload: OfficeLocationPayload): Promise<void> {
    if (!userId) {
      throw new Error('User id is required to save office location.');
    }

    if (!Number.isFinite(payload.latitude) || !Number.isFinite(payload.longitude)) {
      throw new Error('Valid office latitude and longitude are required.');
    }

    const officeLocationPayload = {
      userID: userId,
      email: payload.email,
      firstName: payload.firstName,
      lastName: payload.lastName,
      phoneNumber: payload.phoneNumber,
      officeAddress: payload.officeAddress,
      accountType: payload.accountType,
      officeLocation: {
        latitude: payload.latitude,
        longitude: payload.longitude,
      },
      createdAt: serverTimestamp(),
    };

    console.log('[Auth3Service] Writing office location payload:', officeLocationPayload);
    await setDoc(doc(this.firestore, 'officeLocations', userId), officeLocationPayload);
  }

  async createPendingEngineerAccount(payload: PendingEngineerAccountPayload): Promise<string> {
    if (!payload.email) {
      throw new Error('Email is required to create pending engineer account.');
    }

    if (!Number.isFinite(payload.latitude) || !Number.isFinite(payload.longitude)) {
      throw new Error('Valid office latitude and longitude are required.');
    }

    const pendingAccountPayload = {
      email: payload.email,
      password: payload.password,
      firstName: payload.firstName,
      lastName: payload.lastName,
      engineerId: payload.engineerId,
      phoneNumber: payload.phoneNumber,
      officeAddress: payload.officeAddress,
      accountType: payload.accountType,
      officeLocation: {
        latitude: payload.latitude,
        longitude: payload.longitude,
      },
      status: 'pending',
      createdAt: serverTimestamp(),
    };

    console.log('[Auth3Service] Creating pending engineer account:', {
      ...pendingAccountPayload,
      password: '[REDACTED]',
    });

    // Generate a unique document ID based on email (or use auto-generated)
    const docId = payload.email.toLowerCase().replace(/[^a-z0-9]/g, '_');
    await setDoc(doc(this.firestore, 'pendingAccounts', docId), {
      userID: docId,
      prcNumber: payload.engineerId,
      role: 'engineer',
      ifAdmin: false,
      approvedAt: null,
      approvedBy: null,
      ...pendingAccountPayload,
    });

    console.log('[Auth3Service] Pending engineer account created successfully');
    return docId;
  }

  async savePendingOfficeLocation(userId: string, payload: PendingOfficeLocationPayload): Promise<void> {
    if (!userId) {
      throw new Error('User id is required to save pending office location.');
    }

    if (!Number.isFinite(payload.latitude) || !Number.isFinite(payload.longitude)) {
      throw new Error('Valid office latitude and longitude are required.');
    }

    // Firestore rules for `pendingUserOfficeLocationMarker` expect specific
    // field names and types (locationName, address, contactInfo, availableTime,
    // unavailableTime, email, latitude/longitude). Map our payload to that
    // shape so unauthenticated creation is permitted by the rules.
    const pendingOfficeLocationPayload = {
      markerId: userId,
      pendingAccountId: userId,
      userID: userId,
      firstName: payload.firstName,
      lastName: payload.lastName,
      role: 'engineer',
      status: 'pending',
      locationName: `${payload.firstName || ''} ${payload.lastName || ''}`.trim() || payload.officeAddress || 'Pending engineer office',
      address: payload.officeAddress || '',
      contactInfo: payload.phoneNumber || '',
      availableTime: '',
      unavailableTime: '',
      email: payload.email || '',
      officeAddress: payload.officeAddress || '',
      location: {
        latitude: Number.isFinite(payload.latitude) ? payload.latitude : null,
        longitude: Number.isFinite(payload.longitude) ? payload.longitude : null,
      },
      // The rules allow latitude/longitude to be number or null
      latitude: Number.isFinite(payload.latitude) ? payload.latitude : null,
      longitude: Number.isFinite(payload.longitude) ? payload.longitude : null,
      createdAt: serverTimestamp(),
    };

    console.log('[Auth3Service] Writing pending office location payload:', pendingOfficeLocationPayload);
    await setDoc(doc(this.firestore, 'pendingUserOfficeLocationMarker', userId), pendingOfficeLocationPayload);
    console.log('[Auth3Service] Pending office location saved for uid:', userId);
  }

  async logout() {
    return await signOut(this.auth);
  }

  onAuthChange(callback: (user: User | null) => void) {
    return onAuthStateChanged(this.auth, callback);
  }

  getCurrentUser() {
    return this.auth.currentUser;
  }

  async getUserProfile() {
    const user = this.getCurrentUser();
    if (!user) throw new Error('No user logged in');

    try {
      const userDoc = await getDoc(doc(this.firestore, 'users', user.uid));
      if (userDoc && userDoc.exists && userDoc.exists()) {
        const data = userDoc.data() as any;
        this.firstName = data['firstName'] || '';
        this.lastName = data['lastName'] || '';
        return data;
      }

      return {
        firstName: '',
        lastName: '',
        engineeringID: '',
        email: user.email || '',
        role: 'user'
      };
    } catch (err) {
      console.warn('[Auth3Service] getUserProfile failed, returning auth fallback', err);
      return {
        firstName: '',
        lastName: '',
        engineeringID: '',
        email: user.email || '',
        role: 'user'
      };
    }
  }

  getFirstName() {
    return this.firstName;
  }

  getLastName() {
    return this.lastName;
  }
}
