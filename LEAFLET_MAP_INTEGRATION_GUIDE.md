# Leaflet Map Integration Guide

## Overview
The `leaflet-map` component has been enhanced with full marker aggregation, radius selection, and chat initiation functionality. This guide shows how to integrate it into your chat-page or use it directly.

## Features Implemented

### 1. ✅ Marker Aggregation
- Fetches markers from Firestore collection `userOfficeLocationMarker`
- Filters markers within a configurable radius (500m - 2.5km)
- Calculates precise distances using Haversine formula
- Automatically associates markers with engineer users

### 2. ✅ Radius Selection Menu
- Interactive overlay to change aggregation radius
- **Advanced Options** section with:
  - Offline mode toggle
  - Map tile download functionality
  - Min/Max zoom level controls
  - Max tiles per download setting
  - Progress tracking with percentage display

### 3. ✅ Map Bottom Sheet
- **List View**: Shows all aggregated markers with distances
- **Detail View**: Displays selected engineer with:
  - Full name, email, phone
  - Office address from marker data
  - Available time information
  - Chat button to initiate conversation
- Auto-selects single engineer for detail view

### 4. ✅ User-Marker Association
- Automatically fetches engineers from Firestore (role === 'engineer')
- Links markers to engineers by userID
- Displays engineer information in list and detail views
- Shows "Unknown Engineer" if association fails

### 5. ✅ Chat Integration
- Emits `chatInitiated` event with:
  - Selected engineer details
  - Associated marker data (location, address, availability)
- Emits `engineerSelected` event for parent component handling

## Component API

### Inputs
*(None currently)*

### Outputs

```typescript
@Output() engineerSelected = new EventEmitter<EngineerOption>();
@Output() chatInitiated = new EventEmitter<{
  engineer: EngineerOption;
  markerData: OfficeLocationMarkerData;
}>();
```

### Key Methods (Public)

| Method | Purpose |
|--------|---------|
| `toggleMapBottomSheet()` | Show/hide bottom sheet |
| `openRadiusSelectionOverlay()` | Open radius selection menu |
| `closeRadiusSelectionOverlay()` | Close radius menu |
| `confirmRadiusSelection()` | Apply radius change & re-aggregate |
| `openMapSheetEngineerDetail()` | Switch to detail view for engineer |
| `backToMapSheetList()` | Return to list view |
| `onChatFromMapSheet()` | Initiate chat with selected engineer |

### Public Properties

```typescript
// Bottom sheet state
isMapBottomSheetActive: boolean;
mapSheetViewMode: 'detail' | 'list';
mapSheetAggregatedEngineers: any[];
selectedMapEngineer: any;

// Radius selection
isRadiusSelectionOverlayOpen: boolean;
showAdvancedOptions: boolean;
selectedRadiusHalfSideMeters: number; // in meters
markerRadiusOptions: { label: string; value: number }[];

// Offline mode
offlineModeEnabled: boolean;
offlineDownloadInProgress: boolean;
offlineDownloadProgressPct: number;
downloadedOfflineAreas: any[];
```

## Integration Steps

### Option 1: Replace Inline Map in Chat-Page (Recommended)

1. **Update chat-page.module.ts** (or component standalone imports):
   ```typescript
   import { LeafletMapComponent } from './components/leaflet-map/leaflet-map.component';
   
   @NgModule({
     imports: [
       // ... other imports
       LeafletMapComponent // if standalone
     ]
   })
   ```

2. **Replace HTML in chat-page.page.html** (around line 497):
   ```html
   <!-- Before: Raw map div -->
   <ng-container *ngIf="activeTab === 'location' && !isChatOpen">
     <div class="map-view">
       <div id="map"></div>
       <!-- ... other overlays ... -->
     </div>
   </ng-container>

   <!-- After: Component -->
   <ng-container *ngIf="activeTab === 'location' && !isChatOpen">
     <app-leaflet-map
       (chatInitiated)="onMapChatInitiated($event)"
       (engineerSelected)="onEngineerSelected($event)">
     </app-leaflet-map>
   </ng-container>
   ```

3. **Add handlers in chat-page.page.ts**:
   ```typescript
   // Import the types
   import { EngineerOption } from '../components/leaflet-map/leaflet-map.component';
   
   onMapChatInitiated(event: { 
     engineer: EngineerOption; 
     markerData: any 
   }): void {
     console.log('Chat initiated from map:', event);
     
     // Prepare new chat
     this.activeChat = event.engineer;
     this.currentChatId = `${this.userID}_${event.engineer.id}`;
     this.isChatOpen = true;
     this.messages = [];
     
     // Optionally fetch existing conversation
     this.loadConversationMessages(this.currentChatId);
   }

   onEngineerSelected(engineer: EngineerOption): void {
     console.log('Engineer selected:', engineer);
     // Optional: Handle pure engineer selection (without chat)
   }
   ```

4. **Remove old Leaflet initialization** from chat-page.ts:
   - Delete `initMap()` method
   - Delete `handleMapTap()` method
   - Delete `bindMapTapCapture()` method
   - Delete all `officeLocationLeafletMarkers` management code
   - Keep only the data loading for `officeLocationMarkersData`

### Option 2: Keep Both (Gradual Migration)

If you want to keep your existing map code and run leaflet-map alongside:

1. Add component to chat-page template
2. Style it with minimal height/hidden state initially
3. Gradually migrate features over time

## Data Requirements

### Firestore Collections Expected

#### `userOfficeLocationMarker` Collection
```typescript
{
  id: string;                    // Document ID
  userID: string;                // Links to engineer user
  locationName: string;          // e.g., "Main Office"
  address: string;               // Full address
  latitude: number | string;     // Coordinates
  longitude: number | string;
  availableTime?: string;        // e.g., "8AM - 5PM"
  email?: string;                // Optional contact
  contactInfo?: string;          // Optional details
  createdAt?: Timestamp;         // Optional timestamp
}
```

#### `users` Collection (Engineer Users)
```typescript
{
  id: string;              // User ID (must match userOfficeLocationMarker.userID)
  role: 'engineer';        // Essential for filtering
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  phone?: string;
  photoURL?: string;
  avatar?: string;
  // ... other fields
}
```

## Event Handling Flow

```
User taps marker on map
  ↓
bindMarkerSelectionTrigger() called
  ↓
aggregateMarkersInRadius() executed
  ├─ Fetch engineers from Firestore
  ├─ Calculate distances (Haversine formula)
  ├─ Filter by radius
  ├─ Sort by distance
  └─ Associate with engineers
  ↓
Bottom sheet opens with list view
  ↓
User clicks marker item
  ↓
openMapSheetEngineerDetail() called
Bottom sheet switches to detail view
  ↓
User clicks "Chat" button
  ↓
onChatFromMapSheet() called
  ├─ Collect engineer & marker data
  ├─ Emit chatInitiated event
  ├─ Close bottom sheet
  └─ Reset state
  ↓
Parent component receives event
  ↓
onMapChatInitiated() called
  ├─ Set active engineer
  ├─ Initialize chat
  └─ Display conversation
```

## CSS Styling

The leaflet-map component comes with complete SCSS styling in `leaflet-map.scss`:
- Map container and layout
- Bottom sheet animations and states
- Radius selection overlay
- Bootstrap status chip
- Marker selection styles
- Offline mode controls

Make sure the SCSS file is properly loaded:
```typescript
@Component({
  styleUrl: './leaflet-map.scss'
})
```

## Troubleshooting

### Issue: Bottom sheet not visible
- Check `isMapBottomSheetActive` property
- Ensure marker has been tapped (triggers aggregation)
- Verify Firestore markers are being loaded

### Issue: Engineers not showing
- Verify `userOfficeLocationMarker` documents have valid `userID`
- Check if `users` collection has matching documents with `role: 'engineer'`
- Look at browser console for fetch errors

### Issue: Distance calculation wrong
- Ensure coordinates are valid (lat: -90 to 90, lng: -180 to 180)
- Check that Haversine formula is using correct formula (implemented in component)

### Issue: Chat not initiated
- Verify `chatInitiated` event listener is attached in parent
- Check if selected engineer has required fields (id, firstName, lastName)
- Look at console logs for any errors

## Performance Considerations

1. **Marker Aggregation**: Efficient distance filtering uses Haversine formula
2. **Engineer Fetching**: Cached on first marker tap, not refetched on every aggregation
3. **Bottom Sheet**: Uses Angular's `*ngIf` and `*ngFor` for efficient rendering
4. **Memory**: Cleans up markers on component destroy

## Advanced Usage

### Custom Radius Range
Modify `markerRadiusOptions` in component:
```typescript
readonly markerRadiusOptions = [
  { label: '1km', value: 880 },
  { label: '5km', value: 4400 },
  { label: '10km', value: 8800 }
];
```

### Custom Marker Colors
Update marker styles in CSS or use custom marker icons in marker creation.

### Offline Map Tiles
Implement the offline mode handlers in `toggleOfflineMode()` and `downloadVisibleMapAreaOffline()` methods using your preferred offline tile strategy.

## Example Integration (Complete)

```typescript
// chat-page.page.ts
export class ChatPagePage implements OnInit {
  // ... existing properties ...
  
  onMapChatInitiated(event: { 
    engineer: EngineerOption; 
    markerData: any 
  }): void {
    // Stop any other tab activity
    this.isSearching = false;
    
    // Initialize new chat
    this.activeChat = event.engineer;
    this.currentChatId = `${this.userID}_${event.engineer.id}`;
    this.isChatOpen = true;
    this.messages = [];
    this.messageText = '';
    
    console.log('[ChatPage] Chat initiated with:', {
      engineerId: event.engineer.id,
      engineerName: `${event.engineer.firstName} ${event.engineer.lastName}`,
      markerAddress: event.markerData.payload?.address
    });
    
    // Load conversation from Firestore
    this.subscribeToMessages();
  }
}
```

```html
<!-- chat-page.page.html -->
<ng-container *ngIf="activeTab === 'location' && !isChatOpen">
  <app-leaflet-map
    (chatInitiated)="onMapChatInitiated($event)"
    (engineerSelected)="onEngineerSelected($event)">
  </app-leaflet-map>
</ng-container>
```

---

**Last Updated**: April 15, 2026
**Component**: `leaflet-map.component.ts`
**Compatible With**: Angular 16+, Leaflet 1.9.4+
