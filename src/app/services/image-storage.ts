import { Injectable } from '@angular/core';
import { Firestore, collection, doc, setDoc, getDoc, getDocs, query, where, collectionData, serverTimestamp, deleteDoc, writeBatch, QuerySnapshot } from '@angular/fire/firestore';
import { Auth, User } from '@angular/fire/auth';
import { Observable, BehaviorSubject, of } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { Timestamp } from 'firebase/firestore';

// Image object stored in a session
export interface StoredImage {
  original: string; // Base64 image
  withBoxes?: string;
  boxes?: any[];
  faceDetected?: boolean;
  faceData?: any[];
  timestamp: string;
  filename: string;
  prediction?: { type: string; shape: string; severity: string };
  hasPrediction?: boolean;
  statusMessage?: string;
  detectionMessage?: string;
  sessionId?: string;
  userId?: string;
  fileImageName?: string;
  storagePath?: string;
  storageUrl?: string;
  withBoxesStoragePath?: string;
  withBoxesStorageUrl?: string;
  originalS3Key?: string;
  originalS3Url?: string;
  withBoxesS3Key?: string;
  withBoxesS3Url?: string;
}

// Session object
export interface ImageSession {
  id: string;
  name: string;
  imageKeys: string[];
  created: string | Date | Timestamp;
  totalBoundingBoxes?: number;
  userId?: string;
  sessionId?: string;
  createdBy?: string;
  type?: 'engineer' | 'user';
}

export interface SessionImageAsset {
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
}

@Injectable({
  providedIn: 'root',
})
export class ImageStorage {
  // In-memory storage for images and sessions
  private images: Map<string, StoredImage> = new Map();
  private sessions: ImageSession[] = [];
  
  // Counter map to track image number per session
  private imageCounterPerSession: Map<string, number> = new Map();

  private currentImage$ = new BehaviorSubject<StoredImage | null>(null);
  private sessionImages$ = new BehaviorSubject<ImageSession[]>([]);

  constructor(private firestore: Firestore, private auth: Auth) {
    this.initializeStorage();
  }

  private initializeStorage(): void {
    // Initialize on load
  }

  // ==================== File Upload Methods ====================

  /**
   * Upload original image to S3/Firestore with session-scoped filename
   */
  async uploadSessionImageOriginal(
    dataUrl: string,
    sessionId: string,
    originalFilename: string
  ): Promise<{ url: string; s3Key: string } | null> {
    try {
      const currentUser = this.auth.currentUser;
      if (!currentUser) {
        console.error('[uploadSessionImageOriginal] No authenticated user');
        return null;
      }

      const userId = currentUser.uid;
      const s3Key = `${userId}/${sessionId}/original/${originalFilename}`;
      
      // Store metadata in Firestore
      const sessionImageRef = doc(
        collection(this.firestore, 'users', userId, 'sessionImages'),
        this.generateSessionFilename({
          sessionId,
          filename: originalFilename,
          imageType: 'original',
        })
      );

      const imageData = {
        s3Key,
        originalName: originalFilename,
        sessionId,
        userId,
        createdAt: serverTimestamp(),
        imageType: 'original',
      };

      await setDoc(sessionImageRef, imageData);

      // For web, we'll store the base64 directly or return a local URL
      const url = dataUrl; // In production, this would be the S3 URL
      return { url, s3Key };
    } catch (error) {
      console.error('[uploadSessionImageOriginal] Error:', error);
      return null;
    }
  }

  /**
   * Upload withBoxes image to S3/Firestore with session-scoped filename
   */
  async uploadSessionImageWithBoxes(
    dataUrl: string,
    sessionId: string,
    originalFilename: string
  ): Promise<{ url: string; s3Key: string } | null> {
    try {
      const currentUser = this.auth.currentUser;
      if (!currentUser) {
        console.error('[uploadSessionImageWithBoxes] No authenticated user');
        return null;
      }

      const userId = currentUser.uid;
      const s3Key = `${userId}/${sessionId}/withBoxes/${originalFilename}`;

      const sessionImageRef = doc(
        collection(this.firestore, 'users', userId, 'sessionImages'),
        this.generateSessionFilename({
          sessionId,
          filename: originalFilename,
          imageType: 'withBoxes',
        })
      );

      const imageData = {
        s3Key,
        originalName: originalFilename,
        sessionId,
        userId,
        createdAt: serverTimestamp(),
        imageType: 'withBoxes',
      };

      await setDoc(sessionImageRef, imageData);

      const url = dataUrl;
      return { url, s3Key };
    } catch (error) {
      console.error('[uploadSessionImageWithBoxes] Error:', error);
      return null;
    }
  }

  /**
   * Helper: Convert data URL to Uint8Array
   */
  private dataUrlToUint8Array(dataUrl: string): Uint8Array {
    const arr = dataUrl.split(',');
    const bstr = atob(arr[1]);
    const n = bstr.length;
    const u8arr = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      u8arr[i] = bstr.charCodeAt(i);
    }
    return u8arr;
  }

  /**
   * Fetch session images from Firestore
   */
  async fetchSessionImages(
    sessionId: string,
    userId: string,
    onProgress?: (current: number, total: number) => void
  ): Promise<void> {
    try {
      const sessionImagesRef = collection(this.firestore, 'users', userId, 'sessionImages');
      const sessionImagesQuery = query(sessionImagesRef, where('sessionId', '==', sessionId));
      
      const querySnapshot = await getDocs(sessionImagesQuery);
      const images: StoredImage[] = [];

      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data() as Partial<StoredImage>;
        if (data.filename) {
          images.push({
            filename: data.filename,
            timestamp: new Date().toISOString(),
            original: '',
            ...data,
          });
        }
      });

      const total = images.length;
      for (let i = 0; i < images.length; i++) {
        this.addImageIfNotExists(images[i], sessionId);
        if (onProgress) {
          onProgress(i + 1, total);
        }
      }
    } catch (error) {
      console.error('[fetchSessionImages] Error:', error);
    }
  }

  /**
   * Generate a unique filename based on date/time and session counter
   */
  generateImageFilename(sessionId?: string, timestamp?: string): string {
    const now = timestamp ? new Date(timestamp) : new Date();
    const dateStr = now.toISOString().replace(/[-:T.]/g, '').substring(0, 14);
    
    const counter = this.imageCounterPerSession.get(sessionId || 'global') || 0;
    this.imageCounterPerSession.set(sessionId || 'global', counter + 1);

    return `img_${dateStr}_${counter}.jpg`;
  }

  /**
   * Get the number of images with predictions in a session
   */
  getSessionCrackCount(sessionId?: string): number {
    let count = 0;
    this.images.forEach((img) => {
      if ((!sessionId || img.sessionId === sessionId) && img.hasPrediction) {
        count++;
      }
    });
    return count;
  }

  /**
   * Generate a session-scoped filename with image type
   */
  generateSessionFilename(options: {
    sessionId?: string;
    filename?: string;
    imageType?: string;
    hasCrack?: boolean;
    timestamp?: string;
  } = {}): string {
    const { sessionId = '', filename = '', imageType = '', hasCrack = false, timestamp } = options;
    const now = timestamp ? new Date(timestamp) : new Date();
    const dateStr = now.toISOString().replace(/[-:T.]/g, '').substring(0, 12);

    const counter = this.imageCounterPerSession.get(sessionId) || 0;

    let filenameBase = filename.replace(/\.[^/.]+$/, '');
    let result = `img${counter}`;

    if (hasCrack) {
      result += `_crack${this.getSessionCrackCount(sessionId)}`;
    }

    if (filenameBase) {
      result += `_${filenameBase}`;
    }

    if (imageType) {
      result += `_${imageType}`;
    }

    result += `_${dateStr}.jpg`;

    return result;
  }

  /**
   * Get the next counter value for a session
   */
  getNextImageNumber(sessionId?: string): number {
    return (this.imageCounterPerSession.get(sessionId || 'global') || 0) + 1;
  }

  /**
   * Reset the counter for a session
   */
  resetImageCounter(sessionId?: string): void {
    this.imageCounterPerSession.delete(sessionId || 'global');
  }

  /**
   * Add a new image and persist it
   */
  async addImage(image: StoredImage, sessionId?: string): Promise<void> {
    this.images.set(image.filename, image);
    const currentUser = this.auth.currentUser;
    if (currentUser && sessionId) {
      await this.saveImageToUser(currentUser.uid, image);
    }
  }

  /**
   * Add a session from remote source if it does not already exist locally
   */
  addSessionIfNotExists(session: Partial<ImageSession>): boolean {
    const exists = this.sessions.find((s) => s.id === session.id);
    if (!exists && session.id && session.name) {
      this.sessions.push({
        id: session.id,
        name: session.name,
        imageKeys: session.imageKeys || [],
        created: session.created || new Date(),
        userId: session.userId,
        createdBy: session.createdBy,
        type: session.type,
      });
      this.sessionImages$.next([...this.sessions]);
      return true;
    }
    return false;
  }

  /**
   * Add an image from remote source if it does not already exist locally
   */
  async addImageIfNotExists(image: StoredImage, sessionId?: string): Promise<boolean> {
    const exists = this.images.has(image.filename);
    if (!exists) {
      this.images.set(image.filename, image);
      return true;
    }
    return false;
  }

  /**
   * Build a filename for the boxed image variant
   */
  buildWithBoxesFilename(filename: string): string {
    return filename.replace(/\.jpg$/, '_withBoxes.jpg');
  }

  /**
   * Save a StoredImage to Firestore under a user
   */
  async saveImageToUser(uid: string, image: StoredImage): Promise<void> {
    try {
      const imageRef = doc(collection(this.firestore, 'users', uid, 'images'), image.filename);
      await setDoc(imageRef, {
        ...image,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      console.error('[saveImageToUser] Error:', error);
    }
  }

  /**
   * Save an ImageSession to Firestore under a user
   */
  async saveSessionToUser(uid: string, session: ImageSession): Promise<void> {
    try {
      const sessionRef = doc(collection(this.firestore, 'users', uid, 'sessions'), session.id);
      await setDoc(sessionRef, {
        ...session,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      console.error('[saveSessionToUser] Error:', error);
    }
  }

  /**
   * Get all images
   */
  getAllImages(): StoredImage[] {
    return Array.from(this.images.values());
  }

  /**
   * Get all images async
   */
  async getAllImagesAsync(): Promise<StoredImage[]> {
    return this.getAllImages();
  }

  /**
   * Select image by key (filename)
   */
  selectImageByKey(imageKey: string): StoredImage | undefined {
    return this.images.get(imageKey);
  }

  /**
   * Get current image observable
   */
  getCurrentImage$(): Observable<StoredImage | null> {
    return this.currentImage$.asObservable();
  }

  /**
   * Create a session
   */
  createSession(name: string, imageKeys: string[] = [], userId?: string, createdBy?: string, type?: 'engineer' | 'user'): ImageSession {
    const session: ImageSession = {
      id: this.generateSessionId(),
      name,
      imageKeys,
      created: new Date(),
      userId,
      createdBy,
      type,
    };
    this.sessions.push(session);
    this.sessionImages$.next([...this.sessions]);
    return session;
  }

  /**
   * Generate a unique session ID
   */
  private generateSessionId(): string {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Get all sessions
   */
  getSessions(): ImageSession[] {
    return [...this.sessions];
  }

  /**
   * Get sessions as observable
   */
  getSessions$(): Observable<ImageSession[]> {
    return this.sessionImages$.asObservable();
  }

  /**
   * Get a session by ID
   */
  getSession(id: string): ImageSession | undefined {
    return this.sessions.find((s) => s.id === id);
  }

  /**
   * Get the number of images in a session
   */
  getSessionImageCount(sessionId: string): number {
    const session = this.getSession(sessionId);
    return session ? session.imageKeys.length : 0;
  }

  /**
   * Add image to session
   */
  addImageToSession(sessionId: string, imageKey: string): boolean {
    const session = this.getSession(sessionId);
    if (session && !session.imageKeys.includes(imageKey)) {
      session.imageKeys.push(imageKey);
      this.sessionImages$.next([...this.sessions]);
      return true;
    }
    return false;
  }

  /**
   * Remove a session
   */
  async removeSession(id: string): Promise<boolean> {
    const index = this.sessions.findIndex((s) => s.id === id);
    if (index !== -1) {
      const session = this.sessions[index];
      this.sessions.splice(index, 1);
      this.sessionImages$.next([...this.sessions]);

      // Remove from Firestore
      const currentUser = this.auth.currentUser;
      if (currentUser) {
        try {
          const sessionRef = doc(collection(this.firestore, 'users', currentUser.uid, 'sessions'), id);
          await deleteDoc(sessionRef);
        } catch (error) {
          console.error('[removeSession] Error deleting from Firestore:', error);
        }
      }

      return true;
    }
    return false;
  }

  /**
   * Update a session's name
   */
  updateSessionName(sessionId: string, newName: string): boolean {
    const session = this.getSession(sessionId);
    if (session) {
      session.name = newName;
      this.sessionImages$.next([...this.sessions]);
      return true;
    }
    return false;
  }

  /**
   * Load sessions from Firestore for a user
   */
  async loadUserSessions(userId: string): Promise<ImageSession[]> {
    try {
      const sessionsRef = collection(this.firestore, 'users', userId, 'sessions');
      const querySnapshot = await getDocs(sessionsRef);
      const sessions: ImageSession[] = [];

      querySnapshot.forEach((doc) => {
        const data = doc.data() as any;
        sessions.push({
          id: doc.id,
          name: data['name'],
          imageKeys: data['imageKeys'] || [],
          created: data['created'] || new Date(),
          userId: data['userId'],
          createdBy: data['createdBy'],
          type: data['type'],
        });
      });

      this.sessions = sessions;
      this.sessionImages$.next([...this.sessions]);
      return sessions;
    } catch (error) {
      console.error('[loadUserSessions] Error:', error);
      return [];
    }
  }

  /**
   * Clear all images
   */
  async clear(): Promise<void> {
    this.images.clear();
    this.sessions = [];
    this.imageCounterPerSession.clear();
    this.currentImage$.next(null);
    this.sessionImages$.next([]);
  }
}
