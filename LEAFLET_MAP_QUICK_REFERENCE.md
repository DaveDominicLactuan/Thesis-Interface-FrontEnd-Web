# Leaflet Map Component - Quick Reference

## Component Usage

### Template Integration
```html
<app-leaflet-map
  (chatInitiated)="onMapChatInitiated($event)"
  (engineerSelected)="onEngineerSelected($event)">
</app-leaflet-map>
```

### Component Import
```typescript
import { LeafletMapComponent } from './components/leaflet-map/leaflet-map.component';
```

## Key Events

### `chatInitiated` Event
Emitted when user clicks "Chat" button from map bottom sheet

```typescript
onMapChatInitiated(event: { 
  engineer: EngineerOption; 
  markerData: OfficeLocationMarkerData 
}): void {
  // Engineer details
  const { id, firstName, lastName, email, phone } = event.engineer;
  
  // Marker/location details
  const { 
    address, 
    availableTime, 
    distanceFromCenterMeters 
  } = event.markerData.payload || {};
  
  // Initialize chat
  this.startChat(id, firstName, lastName);
}
```

### `engineerSelected` Event
Emitted whenever an engineer is selected (pure selection without chat)

```typescript
onEngineerSelected(engineer: EngineerOption): void {
  console.log('Selected:', engineer.firstName, engineer.lastName);
}
```

## Public Methods

### Toggle Bottom Sheet
```typescript
@ViewChild(LeafletMapComponent) leafletMap!: LeafletMapComponent;

toggleSheet(): void {
  this.leafletMap.toggleMapBottomSheet();
}
```

### Open Radius Selection Menu
```typescript
openRadiusMenu(): void {
  this.leafletMap.openRadiusSelectionOverlay();
}
```

### Change Radius Programmatically
```typescript
setRadius(meters: number): void {
  this.leafletMap.selectedRadiusHalfSideMeters = meters;
  this.leafletMap.confirmRadiusSelection();
}
```

### Get Aggregated Data
```typescript
getAggregatedEngineers(): any[] {
  return this.leafletMap.mapSheetAggregatedEngineers;
}

getSelectedEngineer(): any {
  return this.leafletMap.selectedMapEngineer;
}
```

## Common Tasks

### Task: Initialize Chat from Map
```typescript
private onMapChatInitiated(event: any): void {
  const { engineer, markerData } = event;
  
  // Create chat object
  this.currentChatId = `chat_${this.userID}_${engineer.id}`;
  this.activeChat = {
    id: engineer.id,
    name: `${engineer.firstName} ${engineer.lastName}`,
    email: engineer.email,
    location: markerData.payload?.address,
    distance: markerData.distanceFromCenterMeters
  };
  
  // Open chat view
  this.isChatOpen = true;
  
  // Load messages
  this.loadChatMessages(this.currentChatId);
  
  // Send typing indicator
  this.sendTypingIndicator(engineer.id);
}
```

### Task: Filter Engineers by Distance
```typescript
const nearbyEngineers = this.leafletMap.mapSheetAggregatedEngineers
  .filter(eng => eng.markerData.distanceFromCenterMeters < 1000) // < 1km
  .sort((a, b) => a.markerData.distanceFromCenterMeters - b.markerData.distanceFromCenterMeters);
```

### Task: Get Marker Data for Selected Engineer
```typescript
const markerInfo = this.getMapComponent().mapSheetAggregatedEngineers
  .find(eng => eng.id === selectedEngineerId)?.markerData;

if (markerInfo) {
  console.log('Address:', markerInfo.payload?.address);
  console.log('Distance:', markerInfo.distanceFromCenterMeters, 'meters');
  console.log('Available:', markerInfo.payload?.availableTime);
}
```

### Task: Programmatically Trigger Aggregation
```typescript
private triggerMapAggregation(lat: number, lng: number, radiusMeters: number): void {
  // Access private method would require modification
  // Instead, tap a marker programmatically or use component's public interface
  
  // For now, manually set the state
  this.leafletMap.selectedRadiusHalfSideMeters = radiusMeters;
  this.leafletMap.openRadiusSelectionOverlay();
}
```

## Data Interfaces

### EngineerOption
```typescript
type EngineerOption = {
  id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phoneNumber?: string;
  phone?: string;
  photoURL?: string;
  avatar?: string;
};
```

### OfficeLocationMarkerData
```typescript
interface OfficeLocationMarkerData {
  id: string;
  latitude: number;
  longitude: number;
  payload: Record<string, unknown>;
  distanceFromCenterMeters?: number;
  associatedUser?: any | null;
  markerTitle?: string;
}
```

### Aggregated Engineer (in bottom sheet)
```typescript
// Combination of EngineerOption + markerData
{
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  markerData: {
    id: string;
    latitude: number;
    longitude: number;
    payload: {
      address?: string;
      availableTime?: string;
      email?: string;
      contactInfo?: string;
    };
    distanceFromCenterMeters: number;
    markerTitle: string;
  };
}
```

## State Management

### Component State Properties
```typescript
// Bottom sheet
isMapBottomSheetActive: boolean = false;
mapSheetViewMode: 'detail' | 'list' = 'list';
mapSheetAggregatedEngineers: any[] = [];
selectedMapEngineer: any = null;

// Radius
isRadiusSelectionOverlayOpen: boolean = false;
showAdvancedOptions: boolean = false;
selectedRadiusHalfSideMeters: number = 1760; // 2km default

// Aggregation
lastTappedMarkerCenter: L.LatLng | null = null;
aggregatedRadiusMarkerData: any[] = [];

// Offline
offlineModeEnabled: boolean = false;
offlineDownloadInProgress: boolean = false;
offlineDownloadProgressPct: number = 0;
```

## Styling Customization

### Bottom Sheet
```scss
// In your component's SCSS file, override:
.map-bottom-sheet {
  max-height: 80%;
  background: #ffffff;
  border-radius: 20px;
}

.map-sheet-peek {
  padding: 12px 16px;
  // ... customize appearance
}
```

### Radius Selection Overlay
```scss
.radius-selection-panel {
  width: min(380px, calc(100% - 24px));
  background: #ffffff;
  // ... customize
}
```

## Console Logging

Component logs several events for debugging:

```typescript
// Marker tapped
'[LeafletMap] Marker tapped - opening aggregated sheet'

// Aggregation completed
'[LeafletMap] Aggregated markers in radius'

// Radius changed
'[LeafletMap] Radius selection confirmed'

// Chat initiated
'[LeafletMap] Chat initiated with engineer'

// Engineer selected
'[LeafletMap] Engineer selected from marker overlay'
```

Enable verbose logging in component by checking browser console (F12) when testing.

## Performance Tips

1. **Marker Fetching**: Only happens on first tap, cached automatically
2. **Distance Calculation**: Uses efficient Haversine formula
3. **Change Detection**: Component uses Angular's default detection
4. **Memory**: All event listeners properly cleaned up on destroy

## Common Issues & Fixes

**Issue**: Bottom sheet not showing after tap
- **Fix**: Check if `isMapBottomSheetActive` is true
- **Debug**: Log from `aggregateMarkersInRadius()` method

**Issue**: No engineers in list
- **Fix**: Verify Firestore `users` collection has `role: 'engineer'`
- **Fix**: Verify `userOfficeLocationMarker` documents have `userID` field

**Issue**: Chat not starting
- **Fix**: Check if `chatInitiated` event handler exists
- **Fix**: Verify `currentChatId` is set correctly

**Issue**: Markers not on map
- **Fix**: Verify `userOfficeLocationMarker` collection loaded with valid coordinates
- **Fix**: Check Firestore rules allow read access for current user

## Testing Checklist

- [ ] Map loads without errors
- [ ] User location marker appears
- [ ] Test markers display correctly
- [ ] Tapping marker opens bottom sheet
- [ ] Aggregation filters markers correctly
- [ ] Distance calculations accurate
- [ ] Radius menu opens and closes
- [ ] Changing radius re-aggregates
- [ ] Engineer list shows with distances
- [ ] Clicking engineer shows detail view
- [ ] Chat button emits `chatInitiated` event
- [ ] Parent receives event correctly
- [ ] Chat initializes with selected engineer
- [ ] Offline mode toggle works
- [ ] Advanced options expand/collapse

---

**Quick Start**:
1. Add component to module imports
2. Insert in template with event handlers
3. Implement `onMapChatInitiated()` handler
4. Verify Firestore security rules allow collection access

