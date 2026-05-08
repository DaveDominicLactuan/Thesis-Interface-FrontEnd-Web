import { Injectable } from '@angular/core';
import { Firestore, collection, doc, setDoc, getDoc, getDocs, query, where, collectionData, serverTimestamp, deleteDoc, writeBatch, QuerySnapshot } from '@angular/fire/firestore';
import { Auth, User } from '@angular/fire/auth';
import { Observable, BehaviorSubject, of } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { Timestamp } from 'firebase/firestore';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, ListObjectsV2Command, CopyObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { fromCognitoIdentityPool } from '@aws-sdk/credential-providers';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';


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
  fullScreenImageKey: string | null = null; // Track the key!
  showDeleteConfirm: boolean = false;
  isDeleting: boolean = false;


  
  // Counter map to track image number per session
  private imageCounterPerSession: Map<string, number> = new Map();

  private currentImage$ = new BehaviorSubject<StoredImage | null>(null);
  private sessionImages$ = new BehaviorSubject<ImageSession[]>([]);

  // S3 Configuration
  private bucketName = 'my-angular-test-bucket-12345';
  private region = 'ap-southeast-2';
  private identityPoolId = 'ap-southeast-2:e70f96d9-6860-4f80-9bf8-082d2661b665';
  private s3Client: S3Client;
  private readonly FIRESTORE_DOC_MAX_BYTES = 900_000;

  constructor(private firestore: Firestore, private auth: Auth) {
    this.initializeStorage();
    this.s3Client = new S3Client({
      region: this.region,
      credentials: fromCognitoIdentityPool({
        clientConfig: { region: this.region },
        identityPoolId: this.identityPoolId,
      }),
    });
  }

  private initializeStorage(): void {
    // Initialize on load
  }

  private getCurrentUserId(): string | null {
    return this.auth.currentUser?.uid ?? null;
  }

  // ==================== File Upload Methods ====================

  /** Read a file as ArrayBuffer */
  private readAsArrayBuffer(file: File): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  /** Upload a file to S3 and return the URL */
  async uploadFile(file: File): Promise<string> {
    const fileName = file.name || `upload-${Date.now()}`;

    try {
      const fileBuffer = await this.readAsArrayBuffer(file);
      const uint8Array = new Uint8Array(fileBuffer);
      const params = {
        Bucket: this.bucketName,
        Key: fileName,
        Body: uint8Array,
        ContentType: file.type
      };

      const command = new PutObjectCommand(params);
      await this.s3Client.send(command);

      const finalUrl = `https://${this.bucketName}.s3.${this.region}.amazonaws.com/${fileName}`;
      console.log('[ImageStorage] File uploaded successfully:', finalUrl);
      return finalUrl;
    } catch (error: any) {
      console.error('[ImageStorage] Error uploading file to S3:', error);
      throw error;
    }
  }

  /** Handle file selection from input event */
  onFileSelected(event: any): File | null {
    const fileList: FileList = event.target.files;
    if (fileList && fileList.length > 0) {
      return fileList[0];
    }
    return null;
  }

  /** Main upload method that handles file upload and storage */
  async upload(file: File, sessionId?: string): Promise<string | null> {
    if (!file) {
      console.error('[ImageStorage] No file provided');
      return null;
    }

    try {
      return await this.uploadFile(file);
    } catch (error) {
      console.error('[ImageStorage] Upload failed:', error);
      return null;
    }
  }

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
      const uint8Array = this.dataUrlToUint8Array(dataUrl);
      const s3Key = `${userId}/${sessionId}/original/${originalFilename}`;
      
      // Upload to S3
      const params = {
        Bucket: this.bucketName,
        Key: s3Key,
        Body: uint8Array,
        ContentType: 'image/jpeg'
      };

      const command = new PutObjectCommand(params);
      await this.s3Client.send(command);

      const url = `https://${this.bucketName}.s3.${this.region}.amazonaws.com/${s3Key}`;
      console.log('[uploadSessionImageOriginal] Uploaded to S3:', url);
      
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
      const uint8Array = this.dataUrlToUint8Array(dataUrl);
      const s3Key = `${userId}/${sessionId}/withBoxes/${originalFilename}`;

      // Upload to S3
      const params = {
        Bucket: this.bucketName,
        Key: s3Key,
        Body: uint8Array,
        ContentType: 'image/jpeg'
      };

      const command = new PutObjectCommand(params);
      await this.s3Client.send(command);

      const url = `https://${this.bucketName}.s3.${this.region}.amazonaws.com/${s3Key}`;
      console.log('[uploadSessionImageWithBoxes] Uploaded to S3:', url);
      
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

  /** Estimate data URL size in bytes */
  private estimateDataUrlBytes(url: string): number {
    const commaIdx = url.indexOf(',');
    if (commaIdx === -1) return 0;
    const b64 = url.slice(commaIdx + 1);
    const padding = (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
    return Math.floor((b64.length * 3) / 4) - padding;
  }

  private async clampDataUrlToBytes(dataUrl: string | null | undefined, maxBytes: number): Promise<string | null> {
    if (!dataUrl) return null;
    if (this.estimateDataUrlBytes(dataUrl) <= maxBytes) return dataUrl;
    if (typeof document === 'undefined') return null;

    try {
      const img = document.createElement('img');
      img.src = dataUrl;
      await new Promise(resolve => img.onload = resolve);

      const canvas = document.createElement('canvas');
      let quality = 0.9;
      let result = dataUrl;

      while (quality > 0.1) {
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0);
        result = canvas.toDataURL('image/jpeg', quality);
        if (this.estimateDataUrlBytes(result) <= maxBytes) return result;
        quality -= 0.1;
      }

      return result;
    } catch (e) {
      console.error('[clampDataUrlToBytes] Error:', e);
    }

    return null;
  }

  /**
   * Fetch a single S3 object by key and convert to base64 data URL
   * @param s3Key The S3 object key to fetch
   * @returns Promise<string> Base64 data URL or null on failure
   */
  async fetchS3ObjectAsDataUrl(s3Key: string): Promise<string | null> {
    try {
      const params = {
        Bucket: this.bucketName,
        Key: s3Key,
      };

      const command = new GetObjectCommand(params);
      const response = await this.s3Client.send(command);

      if (!response.Body) return null;

      const buffer = await response.Body.transformToByteArray();
      const blob = new Blob([buffer], { type: response.ContentType || 'image/jpeg' });
      
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      console.error('[fetchS3ObjectAsDataUrl] Error:', error);
      return null;
    }
  }

  /**
   * Fetch session images from Firestore and S3, with progress tracking
   * @param sessionId The session ID to fetch
   * @param userId The user ID for query filtering
   * @param onProgress Optional callback for progress updates: (current: number, total: number) => void
   * @returns Promise<void> Updates this.images with fetched S3 data
   */
  async fetchSessionImagesFromS3(
    sessionId: string,
    userId: string,
    onProgress?: (current: number, total: number) => void
  ): Promise<void> {
    try {
      const sessionImagesRef = collection(this.firestore, 'users', userId, 'sessionImages');
      const sessionImagesQuery = query(sessionImagesRef, where('sessionId', '==', sessionId));
      
      const querySnapshot = await getDocs(sessionImagesQuery);
      const images: StoredImage[] = [];
      const total = querySnapshot.docs.length;

      for (let i = 0; i < querySnapshot.docs.length; i++) {
        const docSnap = querySnapshot.docs[i];
        const data = docSnap.data() as any;
        
        onProgress?.(i, total);

        if (data.originalS3Key) {
          const original = await this.fetchS3ObjectAsDataUrl(data.originalS3Key);
          
          const image: StoredImage = {
            filename: data.filename || docSnap.id,
            timestamp: new Date().toISOString(),
            original: original || '',
            sessionId,
            userId,
            originalS3Key: data.originalS3Key,
            ...data,
          };
          images.push(image);
        }
      }

      for (const image of images) {
        await this.addImageIfNotExists(image, sessionId);
      }

      onProgress?.(total, total);
    } catch (error) {
      console.error('[fetchSessionImagesFromS3] Error:', error);
    }
  }

  /**
   * Log and confirm the complete S3/Firestore integration workflow
   * @param sessionId Session ID to verify
   * @param imageFilenames Optional array of filenames to verify
   */
  async logSaveWorkflowStatus(sessionId: string, imageFilenames?: string[]): Promise<void> {
    try {
      console.log(`[ImageStorage] ====== WORKFLOW STATUS FOR SESSION: ${sessionId} ======`);
      const session = this.getSession(sessionId);
      console.log(`[ImageStorage] Session Name: ${session?.name}`);
      console.log(`[ImageStorage] Session Images: ${session?.imageKeys.length || 0}`);
      
      if (imageFilenames && imageFilenames.length > 0) {
        console.log(`[ImageStorage] Verifying ${imageFilenames.length} filenames...`);
        for (const filename of imageFilenames) {
          const image = this.images.get(filename);
          console.log(`  - ${filename}: ${image ? 'FOUND' : 'NOT FOUND'}`);
        }
      }
      console.log(`[ImageStorage] ====== END WORKFLOW STATUS ======`);
    } catch (error) {
      console.error('[logSaveWorkflowStatus] Error:', error);
    }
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
   * Fetch all user images from Firestore/S3 that start with 'user' prefix
   * @param onProgress Optional callback for progress updates: (current: number, total: number) => void
   * @returns Promise<StoredImage[]> Array of user images fetched from S3
   */
  async fetchAllUserImagesFromS3(
    onProgress?: (current: number, total: number) => void
  ): Promise<StoredImage[]> {
    try {
      const allImages: StoredImage[] = [];
      let continuationToken: string | undefined;
      let totalProcessed = 0;

      // List all objects in S3 bucket
      while (true) {
        const listCommand = new ListObjectsV2Command({
          Bucket: this.bucketName,
          ContinuationToken: continuationToken,
          MaxKeys: 1000,
        });

        const listResponse = await this.s3Client.send(listCommand);
        const contents = listResponse.Contents || [];
        
        onProgress?.(totalProcessed, totalProcessed + contents.length);

        // Fetch each object from S3
        for (const obj of contents) {
          if (obj.Key && !obj.Key.endsWith('/')) {
            try {
              const imageUrl = await this.fetchS3ObjectAsDataUrl(obj.Key);
              
              const image: StoredImage = {
                filename: obj.Key.split('/').pop() || obj.Key,
                timestamp: obj.LastModified?.toISOString() || new Date().toISOString(),
                original: imageUrl || '',
                originalS3Key: obj.Key,
              };
              
              allImages.push(image);
              totalProcessed++;
              onProgress?.(totalProcessed, totalProcessed);
            } catch (error) {
              console.warn('[fetchAllUserImagesFromS3] Failed to fetch object:', obj.Key, error);
            }
          }
        }

        // Check if there are more results
        if (!listResponse.IsTruncated || !listResponse.NextContinuationToken) {
          break;
        }
        continuationToken = listResponse.NextContinuationToken;
      }

      onProgress?.(totalProcessed, totalProcessed);
      return allImages;
    } catch (error) {
      console.error('[fetchAllUserImagesFromS3] Error listing S3 objects:', error);
      return [];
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

  // ==================== S3 Deletion Methods ====================

  /**
   * Delete a single S3 object by key
   * @param s3Key The S3 object key to delete
   * @returns Promise<boolean> True if deletion succeeded
   */
  async deleteS3Object(s3Key: string): Promise<boolean> {
    try {
      const params = {
        Bucket: this.bucketName,
        Key: s3Key,
      };

      const command = new DeleteObjectCommand(params);
      await this.s3Client.send(command);
      console.log('[ImageStorage] S3 object deleted:', s3Key);
      return true;
    } catch (error) {
      console.error('[ImageStorage] Error deleting S3 object:', error);
      return false;
    }
  }

  /**
   * Delete multiple S3 objects by array of keys
   * @param s3Keys Array of S3 object keys to delete
   * @param onProgress Optional callback for progress updates: (current: number, total: number) => void
   * @returns Promise with deletion results
   */
  async deleteMultipleS3Objects(
    s3Keys: string[],
    onProgress?: (current: number, total: number) => void
  ): Promise<{ successful: number; failed: number }> {
    const results = { successful: 0, failed: 0 };

    for (let i = 0; i < s3Keys.length; i++) {
      const success = await this.deleteS3Object(s3Keys[i]);
      if (success) {
        results.successful++;
      } else {
        results.failed++;
      }
      onProgress?.(i + 1, s3Keys.length);
    }

    console.log(`[ImageStorage.deleteMultipleS3Objects] Deleted ${results.successful}/${s3Keys.length} S3 objects`);
    return results;
  }

  /**
   * Delete a session and all its related resources (Firestore session, images, and S3 objects)
   * @param sessionId The session ID to delete
   * @param onProgress Optional callback for progress updates: (stage: string, current: number, total: number) => void
   * @returns Promise<boolean> True if deletion succeeded
   */
  async deleteSessionAndResources(
    sessionId: string,
    onProgress?: (stage: string, current: number, total: number) => void
  ): Promise<boolean> {
    try {
      const userId = this.getCurrentUserId();
      if (!userId) {
        console.error('[deleteSessionAndResources] No authenticated user');
        return false;
      }

      onProgress?.('Fetching session', 0, 100);
      
      const session = this.getSession(sessionId);
      if (!session) {
        console.error('[deleteSessionAndResources] Session not found:', sessionId);
        return false;
      }

      onProgress?.('Collecting S3 keys', 10, 100);

      // Collect all S3 keys for this session
      const s3Keys: string[] = [];
      const sessionImagesRef = collection(this.firestore, 'users', userId, 'sessionImages');
      const sessionImagesQuery = query(sessionImagesRef, where('sessionId', '==', sessionId));
      const querySnapshot = await getDocs(sessionImagesQuery);

      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data() as any;
        if (data.originalS3Key) s3Keys.push(data.originalS3Key);
        if (data.withBoxesS3Key) s3Keys.push(data.withBoxesS3Key);
      });

      onProgress?.('Deleting S3 objects', 20, 100);

      // Delete S3 objects
      const s3Results = await this.deleteMultipleS3Objects(s3Keys, (current, total) => {
        onProgress?.('Deleting S3 objects', 20 + ((current / total) * 40), 100);
      });

      onProgress?.('Deleting Firestore documents', 60, 100);

      // Delete Firestore documents
      const batch = writeBatch(this.firestore);
      querySnapshot.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });

      // Delete session document
      const sessionRef = doc(collection(this.firestore, 'users', userId, 'sessions'), sessionId);
      batch.delete(sessionRef);

      await batch.commit();

      onProgress?.('Cleaning up local storage', 85, 100);

      // Remove session and associated images from local storage
      this.removeSession(sessionId);
      for (const imageKey of session.imageKeys) {
        this.images.delete(imageKey);
      }

      onProgress?.('Complete', 100, 100);
      console.log(`[deleteSessionAndResources] Session ${sessionId} and all resources deleted successfully`);
      return true;
    } catch (error) {
      console.error('[deleteSessionAndResources] Error:', error);
      return false;
    }
  }

  /**
   * Delete a StoredImage from Firestore 'images' collection.
   * Queries by timestamp and filename to find matching document(s).
   */
  private async deleteImageFromFirestore(image: StoredImage): Promise<void> {
    try {
      const userId = this.getCurrentUserId();
      if (!userId) return;

      const imagesRef = collection(this.firestore, 'users', userId, 'images');
      const q = query(imagesRef, where('filename', '==', image.filename));
      const querySnapshot = await getDocs(q);

      const batch = writeBatch(this.firestore);
      querySnapshot.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    } catch (error) {
      console.error('[deleteImageFromFirestore] Error:', error);
    }
  }

  /**
   * Delete a session from Firestore 'sessionsImages' collection.
   */
  private async deleteSessionFromFirestore(sessionId: string): Promise<void> {
    try {
      const userId = this.getCurrentUserId();
      if (!userId) return;

      const sessionRef = doc(collection(this.firestore, 'users', userId, 'sessions'), sessionId);
      await deleteDoc(sessionRef);
    } catch (error) {
      console.error('[deleteSessionFromFirestore] Error:', error);
    }
  }

  /**
   * Transform an image filename to use a new userId
   * Format: userID:oldUserIdpart...sessionId:sessionIdpart...
   * Replace the old userId with new userId while preserving the rest
   * @param originalKey Original image key/filename
   * @param newUserId New user ID to use
   * @returns Transformed filename with new userId
   */
  transformImageFilenameUserId(originalKey: string, newUserId: string): string {
    // Format: userID:abc123sessionId:xyz789img1crack1041120261109original.jpg
    // Extract parts and rebuild with new userId
    const userIdMatch = originalKey.match(/userID:([^:]+)/);
    const sessionIdMatch = originalKey.match(/sessionId:([^i]+)/);
    
    if (!sessionIdMatch) {
      // If format is not recognized, just add userId prefix
      return `userID:${newUserId}${originalKey}`;
    }

    const sessionId = sessionIdMatch[1];
    const afterSessionId = originalKey.substring(originalKey.indexOf(sessionId) + sessionId.length);
    
    return `userID:${newUserId}sessionId:${sessionId}${afterSessionId}`;
  }

  /**
   * Copy a session with transformed filenames for a new user
   * This creates a new session from an existing one, transforming image filenames and userId
   * @param originalSession Original session to copy
   * @param newUserId New user ID for the copy
   * @param onProgress Optional progress callback
   * @returns Promise<ImageSession> The new copied session
   */
  async copySessionForUser(
    originalSession: any,
    newUserId: string,
    onProgress?: (current: number, total: number, status: string) => void
  ): Promise<ImageSession> {
    try {
      const updateProgress = (current: number, total: number, status: string) => {
        if (onProgress) {
          onProgress(Math.min(current, total), total, status);
        }
      };

      updateProgress(5, 100, 'Initializing session copy...');

      // Step 1: Create NEW session with unique ID
      const newSessionId = `s-${Date.now()}`;
      console.log('[ImageStorage] Original session ID:', originalSession.id);
      console.log('[ImageStorage] New copied session ID:', newSessionId);

      // Fetch original session images from Firestore
      const sessionImagesRef = collection(this.firestore, `users/${originalSession.userId}/sessions/${originalSession.id}/images`);
      const imagesSnapshot = await getDocs(sessionImagesRef);
      
      const newSession: ImageSession = {
        id: newSessionId,
        name: originalSession.name,
        imageKeys: [],
        created: new Date().toISOString(),
        totalBoundingBoxes: originalSession.totalBoundingBoxes || 0,
        userId: newUserId,
        sessionId: newSessionId
      };

      updateProgress(15, 100, 'Fetching images from Firestore...');

      // Step 2: Fetch and transform images
      const transformedImages: StoredImage[] = [];
      const totalImages = imagesSnapshot.docs.length;

      for (let i = 0; i < imagesSnapshot.docs.length; i++) {
        const docSnapshot = imagesSnapshot.docs[i];
        const originalImage = docSnapshot.data() as StoredImage;
        const imageKey = originalImage.filename;

        updateProgress(
          15 + ((i) / totalImages) * 40,
          100,
          `Processing image ${i + 1}/${totalImages}...`
        );

        // Transform filename to use new userId
        const newFilename = this.transformImageFilenameUserId(imageKey, newUserId);

        const transformedImage: StoredImage = {
          ...originalImage,
          filename: newFilename,
          userId: newUserId,
          sessionId: newSession.id
        };

        transformedImages.push(transformedImage);
        console.log('[ImageStorage] Transformed image:', newFilename);
      }

      // Update session imageKeys with new filenames
      newSession.imageKeys = transformedImages.map(img => img.filename);

      updateProgress(60, 100, 'Storing images to Firestore...');

      // Step 3: Store transformed images to Firestore
      for (let i = 0; i < transformedImages.length; i++) {
        const image = transformedImages[i];
        const imagesCollection = collection(this.firestore, `users/${newUserId}/sessions/${newSessionId}/images`);
        const imageDoc = doc(imagesCollection, image.filename);
        await setDoc(imageDoc, image);
        updateProgress(60 + ((i + 1) / transformedImages.length) * 25, 100, `Storing image ${i + 1}/${transformedImages.length}...`);
      }

      updateProgress(85, 100, 'Saving session...');

      // Step 4: Save session to Firestore
      const sessionsCollection = collection(this.firestore, `users/${newUserId}/sessions`);
      const sessionDoc = doc(sessionsCollection, newSessionId);
      await setDoc(sessionDoc, {
        id: newSession.id,
        name: newSession.name,
        imageKeys: newSession.imageKeys,
        created: newSession.created,
        totalBoundingBoxes: newSession.totalBoundingBoxes,
        userId: newSession.userId,
      });

      updateProgress(100, 100, 'Session copy completed!');

      console.log('[ImageStorage] ====== SESSION COPY COMPLETED ======');
      console.log('[ImageStorage] ORIGINAL SESSION (unchanged):');
      console.log(`  - ID: ${originalSession.id}`);
      console.log(`  - User: ${originalSession.userId}`);
      console.log(`  - Name: ${originalSession.name}`);
      console.log('[ImageStorage] NEW COPIED SESSION (current user):');
      console.log(`  - ID: ${newSession.id}`);
      console.log(`  - User: ${newUserId}`);
      console.log(`  - Name: ${newSession.name}`);
      console.log(`  - Images: ${transformedImages.length}`);
      console.log('[ImageStorage] ====== END SESSION COPY ======');

      return newSession;
    } catch (error) {
      console.error('[ImageStorage] Error during session copy:', error);
      throw error;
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

  //S3 logic/behavior 

  /**
   * Fetches metadata and a secure URL for a specific S3 Key
   */
  async fetchSpecificImage(key: string) {
    try {
      // 1. Get the Metadata (Size, Content Type, Dates)
      const headCommand = new HeadObjectCommand({ Bucket: this.bucketName, Key: key });
      const metadata = await this.s3Client.send(headCommand);

      // 2. Get the Secure Display URL
      const getCommand = new GetObjectCommand({ Bucket: this.bucketName, Key: key });
      const url = await getSignedUrl(this.s3Client, getCommand, { expiresIn: 3600 });

      // Print success to console as requested!
      console.log(`✅ Success! Found image: ${key}`);

      return {
        url: url,
        details: {
          key: key,
          contentType: metadata.ContentType,
          sizeBytes: metadata.ContentLength,
          lastModified: metadata.LastModified
        }
      };
    } catch (error) {
      console.error(`❌ Could not find image with key: ${key}`, error);
      throw error;
    }
  }

   async executeDelete() {
    if (!this.fullScreenImageKey) return;

    console.log(`🗑️ UI [START]: Initiating delete sequence for: ${this.fullScreenImageKey}`);
    this.isDeleting = true;

    try {
      console.log(`⏳ UI: Awaiting response from S3 service...`);
      const result = await this.deleteFile(this.fullScreenImageKey);

      if (result && result.success) {
        console.log(`✅ UI [SUCCESS]: File deleted from S3.`);
        
        this.showDeleteConfirm = false;
        // this.closeImage();
        
        console.log(`🔄 UI: Refreshing gallery to remove deleted item...`);
        // await this.loadGallery();
      } else {
        console.warn(`⚠️ UI [WARNING]: S3 service returned failure. File may not be deleted.`);
      }
    } catch (error) {
      console.error(`❌ UI [ERROR]: Exception caught during component delete execution!`, error);
    } finally {
      this.isDeleting = false;
      console.log(`🛑 UI [END]: Delete sequence complete.`);
    }
  }

   // Add this function inside your S3 Service class
async deleteFile(key: string): Promise<{ success: boolean }> {
  console.log(`🌐 S3 Service [START]: Preparing to delete key: ${key}`);
  
  try {
    const command = new DeleteObjectCommand({
      Bucket: 'my-angular-test-bucket-12345', // Use your dynamic bucket variable if you have one
      Key: key
    });

    console.log(`🌐 S3 Service: Sending DeleteObjectCommand to AWS...`);
    await this.s3Client.send(command);
    
    // AWS S3 DeleteObject usually returns a 204 No Content on success
    console.log(`🌐 S3 Service [SUCCESS]: AWS confirmed deletion of ${key}`);
    return { success: true };

  } catch (error) {
    console.error(`🌐 S3 Service [ERROR]: AWS rejected deletion of ${key}`, error);
    return { success: false };
  }
  }

  /**
   * Persist a single session and its images to Firestore using filename as image doc ID
   * Adapted from mobile project's image-storage.service.ts
   */
  async saveSessionWithImagesToFirestore(sessionId: string, receiverId?: string): Promise<void> {
    const session = this.sessions.find(s => s.id === sessionId);
    if (!session) {
      console.warn('[ImageStorage] saveSessionWithImagesToFirestore: session not found', sessionId);
      return;
    }

    const imagesForSession: StoredImage[] = [];
    for (const key of session.imageKeys || []) {
      const img = this.images.get(key) || Array.from(this.images.values()).find(i => 
        i.filename === key || i.original === key || (i.withBoxes && i.withBoxes === key)
      );
      if (img && img.filename) imagesForSession.push(img);
    }

    try {
      const currentUid = this.auth.currentUser?.uid;
      console.log('[ImageStorage] currentUserId for saveSessionWithImagesToFirestore', currentUid);
      if (!currentUid) {
        console.warn('[ImageStorage] No authenticated user; skipping Firestore write');
        return;
      }
      
      // CRITICAL: Ensure the payload always has a concrete owner/user value.
      const targetUserId = receiverId || currentUid;
      const createdBy = currentUid;

      session.userId = targetUserId;

      console.log('[ImageStorage] Saving session to Firestore', {
        sessionId: session.id,
        sessionName: session.name,
        imageCount: imagesForSession.length,
        userId: currentUid
      });
      
      const sessionsCollection = collection(this.firestore, this.FIRESTORE_SESSIONS_COLLECTION);
      const imagesCollection = collection(this.firestore, this.FIRESTORE_IMAGES_COLLECTION);

      const batch = writeBatch(this.firestore);
      const sessionRef = doc(sessionsCollection, session.id);
      const sessionWritePayload = {
        id: session.id,
        name: session.name,
        imageKeys: session.imageKeys || [],
        created: session.created,
        totalBoundingBoxes: session.totalBoundingBoxes || 0,
        userId: targetUserId,
        createdBy,
        sessionId: sessionId
      };

      const sessionDocumentPath = `${this.FIRESTORE_SESSIONS_COLLECTION}/${session.id}`;
      console.group('[ImageStorage] Session write preview');
      console.log('Target session document path:', sessionDocumentPath);
      console.log('Session payload:', sessionWritePayload);
      console.log('Image documents target collection:', this.FIRESTORE_IMAGES_COLLECTION);
      console.log('Image document IDs queued:', imagesForSession.map(image => image.filename));
      console.groupEnd();

      batch.set(sessionRef, sessionWritePayload);

      for (const image of imagesForSession) {
        // CRITICAL: Ensure userId is always concrete and share writes include a creator marker.
        image.userId = targetUserId;
        
        const imageRef = doc(imagesCollection, image.filename);
        batch.set(imageRef, {
          timestamp: image.timestamp,
          filename: image.filename,
          userId: targetUserId,
          createdBy,
          sessionId: session.id,
          hasPrediction: image.hasPrediction || false,
          statusMessage: image.statusMessage || '',
          detectionMessage: image.detectionMessage || '',
          prediction: image.prediction || null,
          boxes: image.boxes || [],
          // S3 references for original image
          originalS3Key: image.storagePath || null,
          originalS3Url: image.storageUrl || null,
          storagePath: image.storagePath || null,
          storageUrl: image.storageUrl || null,
          // S3 references for withBoxes image
          withBoxesS3Key: image.withBoxesStoragePath || null,
          withBoxesS3Url: image.withBoxesStorageUrl || null,
          withBoxesStoragePath: image.withBoxesStoragePath || null,
          withBoxesStorageUrl: image.withBoxesStorageUrl || null
        });
      }

      await batch.commit();
      console.log(`✅ Session and images saved to Firestore: ${session.id}`);
    } catch (error) {
      console.error('[ImageStorage] Error saving session/images to Firestore:', error);
      throw error;
    }
  }

  private readonly FIRESTORE_SESSIONS_COLLECTION = 'sessionsImages';
  private readonly FIRESTORE_IMAGES_COLLECTION = 'images';

}
