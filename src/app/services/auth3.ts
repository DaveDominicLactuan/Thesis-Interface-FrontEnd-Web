import { Injectable } from '@angular/core';
import { Auth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from '@angular/fire/auth';
import { Firestore, setDoc, serverTimestamp, doc, getDoc } from '@angular/fire/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';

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

  async register(email: string, password: string, firstName: string, lastName: string, engineeringID: string, role?: string) {
    if (!email) {
      throw new Error('Email is required');
    }

    try {
      const userCredential = await createUserWithEmailAndPassword(this.auth, email, password);
      const uid = userCredential.user.uid;

      const payload = {
        userID: uid,
        firstName,
        lastName,
        engineeringID,
        email,
        role: role || (engineeringID ? 'engineer' : 'user'),
        isAdmin: false,
        createdAt: serverTimestamp()
      };

      try {
        await setDoc(doc(this.firestore, 'users', uid), payload);
      } catch (setErr) {
        console.error('[Auth3Service] setDoc failed for users/', uid, setErr);
        throw setErr;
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

  async createPendingEngineerAccount(payload: PendingEngineerAccountPayload): Promise<void> {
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
    await setDoc(doc(this.firestore, 'pendingAccounts', docId), pendingAccountPayload);

    console.log('[Auth3Service] Pending engineer account created successfully');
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
