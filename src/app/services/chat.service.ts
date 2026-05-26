import { Injectable } from '@angular/core';
import { Firestore, collection, doc, setDoc, serverTimestamp, writeBatch, query, where, orderBy, collectionData, docData, getDocs, getDoc, deleteDoc } from '@angular/fire/firestore';
import { Observable } from 'rxjs';

export interface Chat {
  chatId: string;
  participants: string[];
  name?: string;
  lastMessage?: string;
  timestamp?: any;
}

export interface Message {
  id?: string;
  senderId: string;
  text: string;
  timestamp?: any;
  deliveredAt?: any;
  isRead?: boolean;
  readAt?: any;
}

export interface TypingState {
  userId: string;
  isTyping: boolean;
  updatedAt?: any;
}

export interface UserModel {
  uid: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  isOnline?: boolean;
  lastSeen?: number;
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  constructor(private firestore: Firestore) {}

  createChatIdForUsers(uidA: string, uidB: string): string {
    const sorted = [uidA, uidB].sort();
    return `${sorted[0]}_${sorted[1]}`;
  }

  async createOrEnsureChat(uidA: string, uidB: string): Promise<Chat> {
    const chatId = this.createChatIdForUsers(uidA, uidB);
    const participants = [uidA, uidB].sort();
    const chatRef = doc(this.firestore, 'chats', chatId);
    await setDoc(chatRef, { chatId, participants }, { merge: true });
    return { chatId, participants };
  }

  getUserChats(uid: string): Observable<Chat[]> {
    const chatsCol = collection(this.firestore, 'chats');
    const q = query(chatsCol, where('participants', 'array-contains', uid));
    return collectionData(q, { idField: 'chatId' }) as Observable<Chat[]>;
  }

  observeChat(chatId: string): Observable<Chat | undefined> {
    const chatRef = doc(this.firestore, 'chats', chatId);
    return docData(chatRef, { idField: 'chatId' }) as Observable<Chat | undefined>;
  }

  getMessages(chatId: string): Observable<Message[]> {
    const msgsCol = collection(this.firestore, 'chats', chatId, 'messages');
    const q = query(msgsCol, orderBy('timestamp', 'asc'));
    return collectionData(q, { idField: 'id' }) as Observable<Message[]>;
  }

  observeTyping(chatId: string): Observable<TypingState[]> {
    const typingCol = collection(this.firestore, 'chats', chatId, 'typing');
    return collectionData(typingCol, { idField: 'userId' }) as Observable<TypingState[]>;
  }

  async setTypingState(chatId: string, userId: string, isTyping: boolean): Promise<void> {
    const typingRef = doc(this.firestore, 'chats', chatId, 'typing', userId);
    await setDoc(
      typingRef,
      {
        userId,
        isTyping,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  async sendMessage(chatId: string, message: { senderId: string; text: string; }): Promise<void> {
    const chatRef = doc(this.firestore, 'chats', chatId);
    const msgsCol = collection(this.firestore, 'chats', chatId, 'messages');
    const messageRef = doc(msgsCol);

    const batch = writeBatch(this.firestore);
    batch.set(messageRef, {
      senderId: message.senderId,
      text: message.text,
      timestamp: serverTimestamp(),
      deliveredAt: serverTimestamp(),
      isRead: false
    });
    batch.set(chatRef, { lastMessage: message.text, timestamp: serverTimestamp() }, { merge: true });
    await batch.commit();
  }

  async markMessageAsRead(chatId: string, messageId: string): Promise<void> {
    const msgRef = doc(this.firestore, 'chats', chatId, 'messages', messageId);
    await setDoc(msgRef, { isRead: true, readAt: serverTimestamp() }, { merge: true });
  }

  private async deleteQueryDocuments(target: Parameters<typeof getDocs>[0]): Promise<void> {
    const snap = await getDocs(target);
    if (snap.empty) {
      return;
    }

    const docs = [...snap.docs];
    while (docs.length > 0) {
      const batch = writeBatch(this.firestore);
      const chunk = docs.splice(0, 450);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }

  async deleteChat(chatId: string): Promise<void> {
    const messagesCol = collection(this.firestore, 'chats', chatId, 'messages');
    const typingCol = collection(this.firestore, 'chats', chatId, 'typing');
    const chatRef = doc(this.firestore, 'chats', chatId);

    await this.deleteQueryDocuments(messagesCol);
    await this.deleteQueryDocuments(typingCol);
    await deleteDoc(chatRef);
  }

  // mark unread messages as read for a given user (marks messages sent by others)
  async markMessagesRead(chatId: string, userId: string): Promise<void> {
    const msgsCol = collection(this.firestore, 'chats', chatId, 'messages');
    const q = query(msgsCol, where('isRead', '==', false));
    const snap = await getDocs(q as any);
    if (snap.empty) return;

    const batch = writeBatch(this.firestore);
    snap.forEach((d) => {
      const data: any = d.data();
      if (data && data.senderId && data.senderId !== userId) {
        batch.update(d.ref, { isRead: true, readAt: serverTimestamp() });
      }
    });

    // update chat lastRead map for this user
    const chatRef = doc(this.firestore, 'chats', chatId);
    batch.set(chatRef, { lastRead: { [userId]: serverTimestamp() } }, { merge: true });

    await batch.commit();
  }

  // presence: set user online/offline and last seen
  async setUserPresence(userId: string, online: boolean): Promise<void> {
    if (!userId) return;
    const presRef = doc(this.firestore, 'presence', userId);
    await setDoc(presRef, { online: !!online, lastSeen: serverTimestamp() }, { merge: true });
  }

  observeUserPresence(userId: string): Observable<any> {
    const presRef = doc(this.firestore, 'presence', userId);
    return docData(presRef) as Observable<any>;
  }

  async getLastSeen(userId: string): Promise<number | null> {
    const userRef = doc(this.firestore, 'users', userId);
    const userDoc = await getDoc(userRef);
    if (userDoc.exists()) {
      const userData = userDoc.data() as UserModel;
      return userData.lastSeen || null;
    }
    return null;
  }

  // Fetch the other participant's details based on the chatId
  async getOtherParticipant(chatId: string, currentUserId: string): Promise<UserModel | null> {
    const [uidA, uidB] = chatId.split('_');
    const otherUserId = uidA === currentUserId ? uidB : uidA;

    const userRef = doc(this.firestore, 'users', otherUserId);
    const userDoc = await getDoc(userRef);

    if (userDoc.exists()) {
      return userDoc.data() as UserModel;
    }

    return null;
  }
}
