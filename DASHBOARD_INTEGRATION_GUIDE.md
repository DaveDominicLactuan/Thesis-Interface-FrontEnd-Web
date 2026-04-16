# Dashboard Pages Integration with Leaflet-Map Chat Guide

## Summary of Updates

Both dashboard pages (`dashboard-page` and `user-dashboard-page`) have been updated to use the new leaflet-map component with full chat integration.

---

## Dashboard Page (`dashboard-page`) - Admin Interface

### Updates Made

#### HTML (`dashboard-page.html`)
```html
<!-- Updated map section with chat event handler -->
<app-leaflet-map 
  (engineerSelected)="onMapEngineerSelected($event)"
  (chatInitiated)="onMapChatInitiated($event)">
</app-leaflet-map>
```

#### TypeScript (`dashboard-page.ts`)
Added new method `onMapChatInitiated()` that:
- Receives engineer and marker data from map
- Logs the interaction for admin purposes
- Displays engineer info in map bottom sheet
- **Note**: Admin dashboard doesn't have full chat UI, only logging and reference storage

### Implementation Details

```typescript
onMapChatInitiated(event: { engineer: any; markerData: any }): void {
  // Logs engineer interaction with location and timestamp
  // Stores engineer reference for display
  // Does not open full chat - admin interface only
}
```

### Use Cases
- Admin views which engineers are being contacted
- Logs geographic and timestamp data for analytics
- Tracks engineer interaction patterns

---

## User Dashboard Page (`user-dashboard-page`) - Full Chat Integration

### Updates Made

#### HTML (`user-dashboard-page.html`)
```html
<!-- Updated map section with chat event handler -->
<app-leaflet-map 
  (engineerSelected)="onMapEngineerSelected($event)"
  (chatInitiated)="onMapChatInitiated($event)">
</app-leaflet-map>
```

#### TypeScript (`user-dashboard-page.ts`)
Added new method `onMapChatInitiated()` that:
- Receives engineer and marker data from map
- Uses existing `openChatWithUser()` infrastructure
- Switches to chat panel automatically
- Loads messages from Firestore
- Sets up presence tracking and typing indicators
- Closes map bottom sheet after initialization

### Implementation Details

```typescript
onMapChatInitiated(event: { engineer: any; markerData: any }): void {
  // Call existing openChatWithUser() method
  void this.openChatWithUser({
    id: event.engineer.id,
    firstName: event.engineer.firstName,
    lastName: event.engineer.lastName,
    email: event.engineer.email,
    role: 'engineer'
  });
  
  // Switch to chat panel
  this.setPanel('chat');
  
  // Close map sheet
  this.isMapBottomSheetActive = false;
}
```

### Use Cases
- User selects engineer from map
- Automatically opens chat with selected engineer
- Loads conversation history
- Displays engineer presence and typing status
- Seamless transition from map to chat

---

## Chat Functionality Available in User Dashboard

### Features Integrated

1. **Message Sending**
   ```typescript
   async sendMessage(event?: Event) {
     // Sends message to selected engineer
     // Updates message history in real-time
   }
   ```

2. **Real-Time Messages**
   - Subscribes to messages via `chatService.getMessages()`
   - Auto-updates when new messages arrive
   - Handles message sorting and display

3. **Presence Tracking**
   - Shows if engineer is online
   - Updates in real-time via `chatService.observeUserPresence()`
   - Green/red indicator on engineer avatar

4. **Typing Indicators**
   - Shows when engineer is typing
   - Automatically clears when message sent
   - Debounced for performance

5. **Chat History**
   - Pre-loads existing conversation
   - Pagination support (if implemented)
   - Message timestamps and read receipts

### Message Subscription Flow

```
Map Chat Initiated
  ↓
openChatWithUser() Called
  ↓
createOrEnsureChat() - Creates chat if needed
  ↓
openChatFromList() - Opens existing/new chat
  ↓
Subscribe to Messages
  ├─ messagesSub = chatService.getMessages()
  ├─ presenceSub = chatService.observeUserPresence()
  └─ typingSub = chatService.observeTyping()
  ↓
Chat Ready - Send/Receive Messages
```

---

## Event Flow Diagram

```
User Taps Map Marker
  ↓
Marker Triggers Aggregation
  ├─ Fetches engineers
  ├─ Filters by radius
  └─ Calculates distances
  ↓
Bottom Sheet Opens with Engineers List
  ↓
User Clicks "Chat" Button
  ↓
chatInitiated Event Emitted
  ├─ Engineer data
  └─ Marker data (location, address)
  ↓
Dashboard Page:
  └─ onMapChatInitiated() Logs & Records
  
UserDashboard Page:
  ├─ onMapChatInitiated() Triggered
  ├─ openChatWithUser() Called
  ├─ switchPanel('chat')
  ├─ Load Messages
  ├─ Setup Presence Tracking
  ├─ Setup Typing Indicators
  └─ Chat Ready for Messaging
```

---

## Configuration

### Required Firestore Collections

1. **users**
   ```typescript
   {
     id: string;
     firstName: string;
     lastName: string;
     email: string;
     role: 'engineer' | 'user';
   }
   ```

2. **userOfficeLocationMarker**
   ```typescript
   {
     id: string;
     userID: string;           // Links to engineer
     locationName: string;
     address: string;
     latitude: number;
     longitude: number;
     availableTime?: string;
   }
   ```

3. **chats** (auto-created by ChatService)
   ```typescript
   {
     id: string;
     participants: string[];   // User IDs
     createdAt: Timestamp;
     updatedAt: Timestamp;
   }
   ```

4. **messages** (auto-created by ChatService)
   ```typescript
   {
     id: string;
     chatId: string;
     senderId: string;
     text: string;
     createdAt: Timestamp;
     readBy: string[];
   }
   ```

---

## Testing Checklist

### Dashboard Page (Admin)
- [ ] Load dashboard with network/map panel
- [ ] Click map marker to open bottom sheet
- [ ] Verify engineers list shows with distances
- [ ] Click engineer to view detail
- [ ] Click "Chat" button
- [ ] Verify interaction logged in console
- [ ] Check engineer info displayed correctly
- [ ] Verify bottom sheet closes

### User Dashboard Page
- [ ] Load user dashboard with network/map panel
- [ ] Click map marker to open bottom sheet
- [ ] Verify engineers list shows with distances
- [ ] Click engineer to view detail
- [ ] Click "Chat" button
- [ ] Verify switches to chat panel
- [ ] Verify messages load from Firestore
- [ ] Verify can send message to engineer
- [ ] Verify presence indicator shows
- [ ] Verify typing indicator works
- [ ] Switch back to map, click another engineer
- [ ] Verify chat switches to new engineer automatically

---

## Error Handling

### Common Issues & Solutions

**Issue**: Messages not loading
- **Check**: Firestore security rules allow reads from `messages` collection
- **Check**: `currentUserId` is set correctly
- **Check**: Chat ID format matches Firestore

**Issue**: Chat not initializing
- **Check**: Engineer has valid `id` field
- **Check**: ChatService is injected in component
- **Check**: `openChatWithUser()` completes without errors

**Issue**: Map sheet doesn't close
- **Check**: `isMapBottomSheetActive` is set to `false`
- **Check**: No JavaScript errors in console

**Issue**: Presence not showing
- **Check**: `observeUserPresence()` subscription active
- **Check**: User presence data in Firestore `presence` collection

---

## Code Examples

### How to Manually Trigger Chat from Component

```typescript
// If you need to programmatically initiate chat
const engineer = {
  id: 'engineer-123',
  firstName: 'John',
  lastName: 'Doe',
  email: 'john@example.com',
  role: 'engineer'
};

const markerData = {
  address: '123 Main St',
  distanceFromCenterMeters: 500
};

// Call the handler directly
this.onMapChatInitiated({ engineer, markerData });
```

### How to Access Current Chat Info

```typescript
// In any method within the dashboard
console.log('Current Chat ID:', this.currentChatId);
console.log('Active Chat:', this.activeChat);
console.log('Messages Count:', this.messages.length);
console.log('Other User Typing:', this.isOtherUserTyping);
```

### How to Close Active Chat

```typescript
// User clicks back from chat
async closeActiveChat(): Promise<void> {
  try {
    this.messagesSub?.unsubscribe();
    this.presenceSub?.unsubscribe();
    this.typingSub?.unsubscribe();
  } catch {}
  
  this.currentChatId = null;
  this.activeChat = null;
  this.messages = [];
  this.messageText = '';
  this.isOtherUserTyping = false;
}
```

---

## Debugging Tips

### Enable Detailed Logging

```typescript
// In component, add to onMapChatInitiated()
console.log('[Component] Full event:', JSON.stringify(event, null, 2));
console.log('[Component] Engineer ID:', event.engineer.id);
console.log('[Component] Marker Location:', event.markerData.payload?.address);
```

### Monitor Chat State

```typescript
// Add to chat-related methods
console.log('Current State:', {
  currentChatId: this.currentChatId,
  activeChat: this.activeChat,
  messagesCount: this.messages.length,
  userTyping: this.isOtherUserTyping,
  subscriptionActive: !!this.messagesSub
});
```

---

## Summary of Integration

| Feature | Dashboard | User Dashboard |
|---------|-----------|-----------------|
| **Leaflet Map** | ✅ Integrated | ✅ Integrated |
| **Chat Initiation** | ✅ Logging | ✅ Full Chat |
| **Message History** | ❌ N/A | ✅ Auto-loaded |
| **Presence Tracking** | ❌ N/A | ✅ Enabled |
| **Typing Indicators** | ❌ N/A | ✅ Enabled |
| **Message Sending** | ❌ N/A | ✅ Available |
| **Chat UI** | ⚠️ Display Only | ✅ Full Chat Interface |

---

**Last Updated**: April 15, 2026  
**Integration Status**: ✅ Complete  
**Compilation Status**: ✅ No Errors  
**Ready for Testing**: ✅ Yes
