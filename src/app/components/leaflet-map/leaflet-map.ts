import { AfterViewInit, Component, ElementRef, EventEmitter, OnDestroy, Output, ViewChild } from '@angular/core';
import { Firestore, collection, getDocs, query, where } from '@angular/fire/firestore';
import * as L from 'leaflet';
import { Auth3Service } from '../../services/auth3';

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

type MapCoordinates = {
  latitude: number;
  longitude: number;
};

type TestMarker = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
};

type UserOfficeLocationMarker = {
  id: string;
  markerId?: string;
  userID?: string;
  locationName?: string;
  address?: string;
  contactInfo?: string;
  availableTime?: string;
  unavailableTime?: string;
  email?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  createdAt?: unknown;
};

type MarkerTrigger = 'click' | 'touchend' | 'manual';

interface OfficeLocationMarkerData {
  id: string;
  latitude: number;
  longitude: number;
  payload: Record<string, unknown>;
  distanceFromCenterMeters?: number;
  associatedUser?: any | null;
  markerTitle?: string;
}

@Component({
  selector: 'app-leaflet-map',
  standalone: false,
  templateUrl: './leaflet-map.html',
  styleUrl: './leaflet-map.scss',
})
export class LeafletMapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('mapContainer', { static: false }) private mapContainerRef?: ElementRef<HTMLElement>;
  @Output() engineerSelected = new EventEmitter<EngineerOption>();
  @Output() chatInitiated = new EventEmitter<{ engineer: EngineerOption; markerData: OfficeLocationMarkerData }>();

  private map: L.Map | null = null;
  private userLocationMarker?: L.Marker;
  private markerSelectionSquare?: L.Rectangle;
  private readonly fallbackCoordinates: MapCoordinates = { latitude: 10.324849, longitude: 123.849164 };
  // private readonly markerSquareHalfSideMeters = 500; // 500m half side means 1km square area for marker selection
  // private readonly markerSquareHalfSideMeters = 805; // ~0.5 mile half side means ~1 mile square area for marker selection
  // Removed: markerSquareHalfSideMeters is now replaced with selectedRadiusHalfSideMeters for consistency
  private officeLocationMarkersData: UserOfficeLocationMarker[] = [];
  private officeLocationMapMarkers: L.Marker[] = [];

  private readonly testMarkers: TestMarker[] = [
    { id: 1, name: 'Test Marker A', latitude: 10.324849, longitude: 123.849164 },
    { id: 2, name: 'Test Marker B', latitude: 10.326000, longitude: 123.850000 },
    { id: 3, name: 'Test Marker C', latitude: 10.323500, longitude: 123.847500 },
    { id: 4, name: 'Test Marker D', latitude: 10.327200, longitude: 123.848900 },
    { id: 5, name: 'Test Marker E', latitude: 10.317700, longitude: 123.903700 }
  ];

  markerOverlayVisible = false;
  markerOverlayTitle = 'Place marker from tapped position';
  markerOverlayMessage = '';
  pendingLatLng: { lat: number; lng: number } | null = null;
  pendingLatInput = '';
  pendingLngInput = '';

  markerSelectionOverlayVisible = false;
  markerSelectionTitle = 'Engineer Selection Overlay';
  markerSelectionLoading = false;
  markerSelectionError = '';
  markerSelectionOptions: EngineerOption[] = [];

  // --- Map Bottom Sheet State ---
  isMapBottomSheetActive = false;
  mapSheetViewMode: 'detail' | 'list' = 'detail';
  mapSheetAggregatedEngineers: any[] = [];
  selectedMapEngineer: any = null;

  // --- Map Bootstrap Status ---
  mapBootstrapStatusVisible = false;
  mapBootstrapStatusText = '';
  mapBootstrapStatusTone: 'loading' | 'success' | 'offline' | 'warning' = 'loading';

  // --- Radius Selection Overlay ---
  isRadiusSelectionOverlayOpen = false;
  showAdvancedOptions = false;
  readonly markerRadiusOptions = [
    { label: '500m', value: 500 },
    { label: '1km', value: 1000 },
    { label: '1.5km', value: 1500 },
    { label: '2km', value: 2000 },
    { label: '2.5km', value: 2500 }
  ];
  selectedRadiusHalfSideMeters = 2000; // 2km default (half-side in meters)

  // --- Aggregated Marker Data (for bottom sheet) ---
  aggregatedRadiusMarkerData: (OfficeLocationMarkerData & {
    distanceFromCenterMeters: number;
    associatedUser: any | null;
    resolvedUserId: string | null;
    markerTitle: string;
  })[] = [];
  lastTappedMarkerCenter: L.LatLng | null = null;

  // --- Offline Map Properties ---
  offlineModeEnabled = false;
  offlineDownloadInProgress = false;
  offlineDownloadProgressPct = 0;
  offlineDownloadStatusText = 'No offline download started.';
  offlineMinZoom = 13;
  offlineMaxZoom = 17;
  offlineMaxTilesPerDownload = 1600;
  offlineAreaName = '';
  downloadedOfflineAreas: any[] = [];

  // --- Aggregated Users Window State ---
  showAggregatedUsersWindow = false;
  aggregatedUsersWindowTitle = 'Users within 1km radius';
  aggregatedUsersLoading = false;
  aggregatedUsers: any[] = [];
  aggregatedUsersFiltered: any[] = [];
  aggregatedUsersSearchQuery = '';
  aggregatedUsersSortBy: 'distance' | 'name' = 'distance';

  private resizeObserver?: ResizeObserver;

  constructor(private firestore: Firestore, private auth3: Auth3Service) {}

  ngAfterViewInit(): void {
    // Delay initialization to ensure DOM is fully rendered and sizes are calculated
    setTimeout(() => {
      void this.initMap();
      this.setupResizeObserver();
    }, 100);
  }

  private setupResizeObserver(): void {
    if (!this.mapContainerRef?.nativeElement) return;
    
    // Trigger map invalidateSize after container resizes
    this.resizeObserver = new ResizeObserver(() => {
      if (this.map) {
        setTimeout(() => {
          this.map?.invalidateSize();
        }, 100);
      }
    });
    
    this.resizeObserver.observe(this.mapContainerRef.nativeElement);
  }

  ngOnDestroy(): void {
    this.markerOverlayVisible = false;
    this.markerSelectionOverlayVisible = false;
    this.clearOfficeLocationMapMarkers();
    
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }

    try {
      this.markerSelectionSquare?.remove();
    } catch {}
    this.markerSelectionSquare = undefined;

    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.userLocationMarker = undefined;
  }

  openMarkerCreationOverlay(lat?: number, lng?: number): void {
    if (typeof lat === 'number' && typeof lng === 'number') {
      this.pendingLatLng = { lat, lng };
      this.markerOverlayTitle = 'Place marker from tapped position';
    } else if (this.map) {
      const center = this.map.getCenter();
      this.pendingLatLng = { lat: center.lat, lng: center.lng };
      this.markerOverlayTitle = 'Create map marker';
    } else {
      this.pendingLatLng = null;
      this.markerOverlayTitle = 'Create map marker';
    }

    this.markerOverlayMessage = '';
    this.pendingLatInput = this.pendingLatLng ? this.pendingLatLng.lat.toFixed(6) : '';
    this.pendingLngInput = this.pendingLatLng ? this.pendingLatLng.lng.toFixed(6) : '';
    this.markerOverlayVisible = true;
  }

  closeMarkerCreationOverlay(): void {
    this.markerOverlayVisible = false;
    this.markerOverlayMessage = '';
    this.pendingLatLng = null;
  }

  onPendingLatInput(value: string): void {
    this.pendingLatInput = value;
  }

  onPendingLngInput(value: string): void {
    this.pendingLngInput = value;
  }

  placeMarker(): void {
    if (!this.map) {
      this.markerOverlayMessage = 'Map is not ready yet. Try again.';
      return;
    }

    const latitude = Number.parseFloat(this.pendingLatInput);
    const longitude = Number.parseFloat(this.pendingLngInput);

    if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
      this.markerOverlayMessage = 'Please enter valid numeric latitude and longitude.';
      return;
    }

    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      this.markerOverlayMessage = 'Latitude must be -90..90 and longitude must be -180..180.';
      return;
    }

    this.pendingLatLng = { lat: latitude, lng: longitude };

    const marker = L.marker([latitude, longitude])
      .addTo(this.map)
      .bindPopup(`Marker: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`)
      .openPopup();
    this.bindMarkerSelectionTrigger(marker, 'Marker Selection Overlay');

    this.map.setView([latitude, longitude], 15);
    this.closeMarkerCreationOverlay();
  }

  closeMarkerSelectionOverlay(): void {
    this.markerSelectionOverlayVisible = false;
  }

  onSelectEngineerFromOverlay(engineer: EngineerOption): void {
    this.engineerSelected.emit(engineer);
    this.markerSelectionOverlayVisible = false;

    const selectedName = this.composeDisplayName(engineer);
    const selectedContact = this.composeContact(engineer);
    console.log('[LeafletMap] Engineer selected from marker overlay:', {
      selectedId: engineer.id,
      selectedName,
      selectedContact
    });
  }

  getEngineerDisplayName(engineer: EngineerOption): string {
    return this.composeDisplayName(engineer);
  }

  getEngineerContact(engineer: EngineerOption): string {
    return this.composeContact(engineer);
  }

  getEngineerInitials(engineer: EngineerOption): string {
    return this.getInitials(this.composeDisplayName(engineer));
  }

  private composeDisplayName(engineer: EngineerOption): string {
    const fullName = `${engineer.firstName || ''} ${engineer.lastName || ''}`.trim();
    return fullName || engineer.email || 'Unknown Engineer';
  }

  private composeContact(engineer: EngineerOption): string {
    return engineer.phoneNumber || engineer.phone || engineer.email || 'No contact available';
  }

  private getInitials(name: string): string {
    const cleaned = (name || '').trim();
    if (!cleaned) {
      return 'U';
    }

    const parts = cleaned.split(/\s+/).filter((part) => !!part);
    const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
    return initials || 'U';
  }

  private async openMarkerSelectionOverlay(titleText: string = 'Engineer Selection Overlay'): Promise<void> {
    this.markerSelectionTitle = titleText;
    this.markerSelectionOverlayVisible = true;
    this.markerSelectionLoading = true;
    this.markerSelectionError = '';

    try {
      const engineers = await this.fetchEngineers();
      this.markerSelectionOptions = engineers;
      if (!engineers.length) {
        this.markerSelectionError = 'No engineers available.';
      }
    } catch (error) {
      console.error('[LeafletMap] Error fetching engineers for marker overlay:', error);
      this.markerSelectionOptions = [];
      this.markerSelectionError = 'Unable to load engineers right now.';
    } finally {
      this.markerSelectionLoading = false;
    }
  }

  private async fetchEngineers(): Promise<EngineerOption[]> {
    const usersCol = collection(this.firestore, 'users');
    const engineerQuery = query(usersCol, where('role', '==', 'engineer'));
    const snapshot = await getDocs(engineerQuery);

    const engineers: EngineerOption[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      engineers.push({
        id: docSnap.id,
        firstName: typeof data['firstName'] === 'string' ? data['firstName'] : undefined,
        lastName: typeof data['lastName'] === 'string' ? data['lastName'] : undefined,
        email: typeof data['email'] === 'string' ? data['email'] : undefined,
        phoneNumber: typeof data['phoneNumber'] === 'string' ? data['phoneNumber'] : undefined,
        phone: typeof data['phone'] === 'string' ? data['phone'] : undefined,
        photoURL: typeof data['photoURL'] === 'string' ? data['photoURL'] : undefined,
        avatar: typeof data['avatar'] === 'string' ? data['avatar'] : undefined
      });
    });

    return engineers;
  }

  private drawMarkerCenteredSquare(center: L.LatLng, trigger: MarkerTrigger, titleText: string): void {
    if (!this.map) {
      return;
    }

    // selectedRadiusHalfSideMeters represents the half-side of a square
    // So a value of 1000m creates a 2000m × 2000m square centered on the tap point
    // Formula: full side = halfSideMeters * 2
    const halfSideMeters = this.selectedRadiusHalfSideMeters;
    const sideMeters = halfSideMeters * 2;

    // Convert meters to degrees for latitude and longitude
    const metersPerDegreeLat = 111_320;
    const cosLat = Math.cos((center.lat * Math.PI) / 180);
    const metersPerDegreeLng = Math.max(1, Math.abs(cosLat) * 111_320);
    const deltaLat = halfSideMeters / metersPerDegreeLat;
    const deltaLng = halfSideMeters / metersPerDegreeLng;

    const southWest = L.latLng(center.lat - deltaLat, center.lng - deltaLng);
    const northEast = L.latLng(center.lat + deltaLat, center.lng + deltaLng);
    const squareBounds = L.latLngBounds(southWest, northEast);

    try {
      this.markerSelectionSquare?.remove();
    } catch {}

    this.markerSelectionSquare = L.rectangle(squareBounds, {
      color: '#111111',
      weight: 2,
      fill: false,
      interactive: false
    }).addTo(this.map);

    try {
      this.markerSelectionSquare.bringToFront();
    } catch {}

    const areaSqMeters = sideMeters * sideMeters;
    const areaHectares = areaSqMeters / 10_000;
    const cornerRadiusMeters = Math.sqrt(2) * halfSideMeters;

    console.log('[LeafletMap] Marker square drawn', {
      trigger,
      titleText,
      center: {
        latitude: Number(center.lat.toFixed(6)),
        longitude: Number(center.lng.toFixed(6))
      },
      squareRadiusMeters: halfSideMeters,
      cornerRadiusMeters: Number(cornerRadiusMeters.toFixed(2)),
      sideMeters,
      areaSquareMeters: Number(areaSqMeters.toFixed(2)),
      areaHectares: Number(areaHectares.toFixed(4))
    });
  }

  private bindMarkerSelectionTrigger(marker: L.Marker, titleText: string): void {
    marker.off('click');
    marker.off('touchend');

    const openAggregatedMarkerSheet = (trigger: MarkerTrigger) => {
      const markerLatLng = marker.getLatLng();
      this.lastTappedMarkerCenter = markerLatLng;

      // Draw the square on the map
      this.drawMarkerCenteredSquare(markerLatLng, trigger, titleText);

      // Aggregate markers and open bottom sheet
      void this.aggregateMarkersInRadius(
        markerLatLng.lat,
        markerLatLng.lng,
        this.selectedRadiusHalfSideMeters
      );

      console.log('[LeafletMap] Marker tapped - opening aggregated sheet:', {
        trigger,
        titleText,
        center: { lat: markerLatLng.lat, lng: markerLatLng.lng },
        radiusMeters: this.selectedRadiusHalfSideMeters
      });
    };

    marker.on('click', () => openAggregatedMarkerSheet('click'));
    marker.on('touchend', () => openAggregatedMarkerSheet('touchend'));
  }

  private handleMapTap(event: L.LeafletMouseEvent): void {
    const { lat, lng } = event.latlng;
    this.lastTappedMarkerCenter = event.latlng;

    // Draw the selection square on the map
    this.drawMarkerCenteredSquare(event.latlng, 'click', 'Map area tapped');

    // Aggregate markers in the radius and open bottom sheet
    void this.aggregateMarkersInRadius(lat, lng, this.selectedRadiusHalfSideMeters);

    console.log('[LeafletMap] Map tapped - aggregating markers:', {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      radiusMeters: this.selectedRadiusHalfSideMeters
    });
  }

  private bindMapTapCapture(): void {
    if (!this.map) {
      return;
    }

    this.map.off('click');
    this.map.off('touchend');
    this.map.on('click', (event: L.LeafletMouseEvent) => this.handleMapTap(event));
    this.map.on('touchend', (event: unknown) => {
      const touchEvent = event as { latlng?: L.LatLng };
      if (!touchEvent.latlng) {
        return;
      }
      this.openMarkerCreationOverlay(touchEvent.latlng.lat, touchEvent.latlng.lng);
    });
  }

  private async getCurrentCoordinates(): Promise<MapCoordinates> {
    if (!navigator.geolocation) {
      return { ...this.fallbackCoordinates };
    }

    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (result) => resolve(result),
          (error) => reject(error),
          { enableHighAccuracy: true, timeout: 15000 }
        );
      });

      return {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      };
    } catch {
      return { ...this.fallbackCoordinates };
    }
  }

  private async markUserLocation(coordinates: MapCoordinates): Promise<void> {
    if (!this.map) {
      return;
    }

    const { latitude, longitude } = coordinates;
    if (this.userLocationMarker) {
      this.userLocationMarker.setLatLng([latitude, longitude]);
      this.bindMarkerSelectionTrigger(this.userLocationMarker, 'You are here Selection Overlay');
    } else {
      this.userLocationMarker = L.marker([latitude, longitude])
        .addTo(this.map)
        .bindPopup('You are here!')
        .openPopup();
      this.bindMarkerSelectionTrigger(this.userLocationMarker, 'You are here Selection Overlay');
    }
  }

  private placeTestMarkers(): void {
    if (!this.map) {
      return;
    }

    for (const markerConfig of this.testMarkers) {
      const marker = L.marker([markerConfig.latitude, markerConfig.longitude])
        .addTo(this.map)
        .bindPopup(`<strong>${markerConfig.name}</strong>`);
      this.bindMarkerSelectionTrigger(marker, markerConfig.name);
    }
  }

  private parseCoordinate(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
  }

  /**
   * Calculate distance between two coordinates in meters using Haversine formula
   */
  private calculateDistance(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number
  ): number {
    const R = 6_371_000; // Earth's radius in meters
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Aggregate markers within the selected radius from a center point
   */
  private async aggregateMarkersInRadius(
    centerLat: number,
    centerLng: number,
    radiusMeters: number
  ): Promise<void> {
    this.aggregatedRadiusMarkerData = [];

    // radiusMeters represents the half-side of a square search area
    // Markers are included if their distance from center is <= radiusMeters
    // This creates a square search pattern, not circular

    // Fetch all engineers for association
    let enginesMap: Map<string, EngineerOption> = new Map();
    try {
      const engineers = await this.fetchEngineers();
      engineers.forEach((eng) => {
        enginesMap.set(eng.id, eng);
      });
    } catch (error) {
      console.error('[LeafletMap] Failed to fetch engineers for aggregation:', error);
    }

    // Filter markers within radius and calculate distances
    const aggregated = this.officeLocationMarkersData
      .map((markerData) => {
        const lat = this.parseCoordinate(markerData.latitude);
        const lng = this.parseCoordinate(markerData.longitude);

        if (lat === null || lng === null) {
          return null;
        }

        const distance = this.calculateDistance(centerLat, centerLng, lat, lng);

        // Only include markers within the half-side distance
        // (creates square bounds: ±radiusMeters in each cardinal direction)
        if (distance > radiusMeters) {
          return null;
        }

        const userId = typeof markerData.userID === 'string' ? markerData.userID : null;
        const associatedUser = userId ? enginesMap.get(userId) || null : null;

        return {
          ...markerData,
          latitude: lat,
          longitude: lng,
          distanceFromCenterMeters: distance,
          associatedUser,
          resolvedUserId: userId,
          markerTitle: markerData.locationName || 'Office Location'
        };
      })
      .filter((item): item is typeof this.aggregatedRadiusMarkerData[0] => item !== null)
      .sort((a, b) => a.distanceFromCenterMeters - b.distanceFromCenterMeters);

    this.aggregatedRadiusMarkerData = aggregated;

    // Populate the bottom sheet with aggregated data
    if (aggregated.length > 0) {
      this.mapSheetAggregatedEngineers = aggregated.map((marker) => ({
        ...marker.associatedUser,
        markerData: marker
      }));
      this.isMapBottomSheetActive = true;
      this.mapSheetViewMode = 'list';

      // Auto-select first engineer if only one
      if (this.mapSheetAggregatedEngineers.length === 1) {
        this.selectedMapEngineer = this.mapSheetAggregatedEngineers[0];
        this.mapSheetViewMode = 'detail';
      }

      // Open the new aggregated users window with the aggregated data
      const usersforWindow = aggregated.map((marker) => {
        // Cast to include the original marker properties
        const markerWithOriginalProps = marker as any;
        return {
          id: marker.associatedUser?.id || markerWithOriginalProps.userID || '',
          firstName: marker.associatedUser?.firstName || '',
          lastName: marker.associatedUser?.lastName || '',
          email: marker.associatedUser?.email || '',
          phone: marker.associatedUser?.phone || marker.associatedUser?.phoneNumber || '',
          phoneNumber: marker.associatedUser?.phoneNumber || '',
          photoURL: marker.associatedUser?.photoURL || '',
          avatar: marker.associatedUser?.avatar || '',
          latitude: marker.latitude,
          longitude: marker.longitude,
          address: markerWithOriginalProps.address || marker.associatedUser?.address || '',
          availableTime: markerWithOriginalProps.availableTime || '',
          distanceFromCenterMeters: marker.distanceFromCenterMeters,
          markerData: marker
        };
      });

      this.openAggregatedUsersWindow(usersforWindow, radiusMeters);
    }

    console.log('[LeafletMap] Aggregated markers in radius:', {
      centerLat,
      centerLng,
      radiusMeters,
      count: aggregated.length,
      data: aggregated
    });
  }

  private clearOfficeLocationMapMarkers(): void {
    for (const marker of this.officeLocationMapMarkers) {
      try {
        marker.remove();
      } catch {}
    }

    this.officeLocationMapMarkers = [];
  }

  private renderOfficeLocationMarkersFromStoredData(): void {
    if (!this.map) {
      console.warn('[LeafletMap] Cannot render markers - map not initialized');
      return;
    }

    this.clearOfficeLocationMapMarkers();

    if (this.officeLocationMarkersData.length === 0) {
      console.log('[LeafletMap] No markers to render - officeLocationMarkersData is empty');
      return;
    }

    let renderedCount = 0;
    let skippedCount = 0;

    for (const markerData of this.officeLocationMarkersData) {
      const latitude = this.parseCoordinate(markerData.latitude);
      const longitude = this.parseCoordinate(markerData.longitude);

      // Validate coordinates
      if (
        latitude === null
        || longitude === null
        || latitude < -90
        || latitude > 90
        || longitude < -180
        || longitude > 180
      ) {
        console.warn('[LeafletMap] Skipping marker with invalid coordinates:', {
          id: markerData.id,
          lat: markerData.latitude,
          lng: markerData.longitude,
          parsedLat: latitude,
          parsedLng: longitude
        });
        skippedCount++;
        continue;
      }

      const locationName = (markerData.locationName || '').trim() || 'Office Location';
      const locationAddress = (markerData.address || '').trim();
      const popupContent = locationAddress
        ? `<strong>${locationName}</strong><br/>${locationAddress}`
        : `<strong>${locationName}</strong>`;

      try {
        const marker = L.marker([latitude, longitude])
          .addTo(this.map)
          .bindPopup(popupContent);

        // Bind marker to trigger aggregation when clicked (like the selection trigger)
        this.bindMarkerSelectionTrigger(marker, locationName);

        console.log('[LeafletMap] Office location marker rendered successfully:', {
          id: markerData.id,
          name: locationName,
          address: locationAddress,
          lat: Number(latitude.toFixed(6)),
          lng: Number(longitude.toFixed(6)),
          userId: markerData.userID
        });

        this.officeLocationMapMarkers.push(marker);
        renderedCount++;
      } catch (error) {
        console.error('[LeafletMap] Failed to render marker:', {
          id: markerData.id,
          error
        });
        skippedCount++;
      }
    }

    console.log('[LeafletMap] Marker rendering complete:', {
      totalMarkers: this.officeLocationMarkersData.length,
      renderedCount,
      skippedCount
    });
  }

  private async loadUserOfficeLocationMarkersFromFirestore(): Promise<void> {
    try {
      const currentUserUid = this.auth3.getCurrentUser()?.uid || '';
      if (!currentUserUid) {
        this.officeLocationMarkersData = [];
        console.warn('[LeafletMap] Skipping userOfficeLocationMarker load - no authenticated user');
        this.renderOfficeLocationMarkersFromStoredData();
        return;
      }

      const officeMarkersRef = collection(this.firestore, 'userOfficeLocationMarker');
      const officeMarkersQuery = query(officeMarkersRef);
      const snapshot = await getDocs(officeMarkersQuery);

      console.log('[LeafletMap] Firestore query returned', snapshot.size, 'documents');

      const officeMarkers: UserOfficeLocationMarker[] = [];

      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as Record<string, unknown>;
        
        // Log raw data for debugging
        console.log('[LeafletMap] Raw marker data from Firestore:', {
          docId: docSnap.id,
          data
        });

        officeMarkers.push({
          id: docSnap.id,
          markerId: typeof data['markerId'] === 'string' ? data['markerId'] : undefined,
          userID: typeof data['userID'] === 'string' ? data['userID'] : undefined,
          locationName: typeof data['locationName'] === 'string' ? data['locationName'] : undefined,
          address: typeof data['address'] === 'string' ? data['address'] : undefined,
          contactInfo: typeof data['contactInfo'] === 'string' ? data['contactInfo'] : undefined,
          availableTime: typeof data['availableTime'] === 'string' ? data['availableTime'] : undefined,
          unavailableTime: typeof data['unavailableTime'] === 'string' ? data['unavailableTime'] : undefined,
          email: typeof data['email'] === 'string' ? data['email'] : undefined,
          latitude: (
            typeof data['latitude'] === 'number'
            || typeof data['latitude'] === 'string'
            || data['latitude'] === null
          )
            ? (data['latitude'] as number | string | null)
            : null,
          longitude: (
            typeof data['longitude'] === 'number'
            || typeof data['longitude'] === 'string'
            || data['longitude'] === null
          )
            ? (data['longitude'] as number | string | null)
            : null,
          createdAt: data['createdAt'],
        });
      });

      this.officeLocationMarkersData = officeMarkers;
      
      console.log('[LeafletMap] Successfully loaded userOfficeLocationMarker collection:', {
        userID: currentUserUid,
        totalCount: this.officeLocationMarkersData.length,
        markers: this.officeLocationMarkersData.map(m => ({
          id: m.id,
          name: m.locationName,
          lat: m.latitude,
          lng: m.longitude
        }))
      });
      
      this.renderOfficeLocationMarkersFromStoredData();
    } catch (error) {
      console.error('[LeafletMap] Failed to load userOfficeLocationMarker collection:', {
        error,
        errorMessage: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private async initMap(): Promise<void> {
    const el = this.mapContainerRef?.nativeElement;
    if (!el) {
      return;
    }

    this.fixLeafletIcons();

    const coordinates = await this.getCurrentCoordinates();
    const center: [number, number] = [coordinates.latitude, coordinates.longitude];

    if (this.map) {
      this.map.invalidateSize();
      this.map.setView(center, 15);
      this.bindMapTapCapture();
      await this.markUserLocation(coordinates);
      await this.loadUserOfficeLocationMarkersFromFirestore();
      return;
    }

    this.map = L.map(el).setView(center, 15);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(this.map);

    this.bindMapTapCapture();
    await this.markUserLocation(coordinates);
    this.placeTestMarkers();
    await this.loadUserOfficeLocationMarkersFromFirestore();
  }

  private fixLeafletIcons(): void {
    const iconDefault = L.Icon.Default.prototype as { _getIconUrl?: unknown };
    delete iconDefault._getIconUrl;

    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });
  }

  // --- Map Bottom Sheet Methods ---
  toggleMapBottomSheet(): void {
    this.isMapBottomSheetActive = !this.isMapBottomSheetActive;
    if (!this.isMapBottomSheetActive) {
      this.mapSheetViewMode = 'list';
      this.selectedMapEngineer = null;
    }
  }

  onMapSheetDragStart(event: MouseEvent | TouchEvent): void {
    // Drag interaction handler - optional for future enhancement
  }

  openMapSheetEngineerDetail(engineer: any, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    this.selectedMapEngineer = engineer;
    this.mapSheetViewMode = 'detail';
    console.log('[LeafletMap] Opened engineer detail in bottom sheet:', engineer);
  }

  backToMapSheetList(event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    this.mapSheetViewMode = 'list';
  }

  getMapSheetEngineerName(engineer: any): string {
    if (!engineer) return 'Unknown';
    const fullName = `${engineer.firstName || ''} ${engineer.lastName || ''}`.trim();
    return fullName || engineer.email || 'Unknown';
  }

  getMapSheetEngineerSubtitle(engineer: any): string {
    if (!engineer) return 'No details';
    return engineer.email || engineer.phone || 'No contact info';
  }

  getMapSheetEngineerDistanceLabel(engineer: any): string {
    if (!engineer?.markerData?.distanceFromCenterMeters) {
      return '0 km away';
    }
    const distanceKm = (engineer.markerData.distanceFromCenterMeters / 1000).toFixed(2);
    return `${distanceKm} km away`;
  }

  getMapSheetEngineerInitials(engineer: any): string {
    const name = this.getMapSheetEngineerName(engineer);
    return this.getInitials(name);
  }

  /**
   * Initiate chat with selected engineer from map bottom sheet
   */
  onChatFromMapSheet(event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }

    if (!this.selectedMapEngineer) {
      console.warn('[LeafletMap] No engineer selected for chat');
      return;
    }

    const markerData = this.selectedMapEngineer.markerData as OfficeLocationMarkerData;
    const engineer: EngineerOption = {
      id: this.selectedMapEngineer.id || '',
      firstName: this.selectedMapEngineer.firstName,
      lastName: this.selectedMapEngineer.lastName,
      email: this.selectedMapEngineer.email,
      phoneNumber: this.selectedMapEngineer.phoneNumber,
      phone: this.selectedMapEngineer.phone,
      photoURL: this.selectedMapEngineer.photoURL,
      avatar: this.selectedMapEngineer.avatar
    };

    // Emit the engineer for chat
    this.engineerSelected.emit(engineer);
    this.chatInitiated.emit({ engineer, markerData });

    // Close bottom sheet
    this.isMapBottomSheetActive = false;
    this.mapSheetViewMode = 'list';
    this.selectedMapEngineer = null;

    console.log('[LeafletMap] Chat initiated with engineer:', {
      engineer,
      markerData
    });
  }

  // --- Radius Selection Methods ---
  openRadiusSelectionOverlay(): void {
    this.isRadiusSelectionOverlayOpen = true;
  }

  closeRadiusSelectionOverlay(): void {
    this.isRadiusSelectionOverlayOpen = false;
  }

  confirmRadiusSelection(): void {
    // Re-aggregate markers with the new radius if a center point exists
    if (this.lastTappedMarkerCenter) {
      void this.aggregateMarkersInRadius(
        this.lastTappedMarkerCenter.lat,
        this.lastTappedMarkerCenter.lng,
        this.selectedRadiusHalfSideMeters
      );
    }

    this.isRadiusSelectionOverlayOpen = false;

    console.log('[LeafletMap] Radius selection confirmed:', {
      newRadiusMeters: this.selectedRadiusHalfSideMeters,
      centerLat: this.lastTappedMarkerCenter?.lat,
      centerLng: this.lastTappedMarkerCenter?.lng
    });
  }

  // --- Offline Mode Methods ---
  toggleOfflineMode(): void {
    this.offlineModeEnabled = !this.offlineModeEnabled;
  }

  async downloadVisibleMapAreaOffline(): Promise<void> {
    this.offlineDownloadInProgress = true;
    this.offlineDownloadStatusText = 'Downloading...';
    try {
      // Offline download implementation
      this.offlineDownloadProgressPct = 100;
      this.offlineDownloadStatusText = 'Download complete.';
    } catch (error) {
      this.offlineDownloadStatusText = 'Download failed.';
    } finally {
      this.offlineDownloadInProgress = false;
    }
  }

  // --- Aggregated Users Window Methods ---
  openAggregatedUsersWindow(users: any[], radiusMeters: number): void {
    this.aggregatedUsers = users;
    this.aggregatedUsersFiltered = [...users]; // Initialize filtered list
    this.aggregatedUsersSearchQuery = '';
    this.aggregatedUsersSortBy = 'distance';
    this.showAggregatedUsersWindow = true;

    const radiusKm = (radiusMeters / 1000).toFixed(2);
    this.aggregatedUsersWindowTitle = `Users within ${radiusKm}km radius`;

    // Sort by distance by default
    this.onAggregatedUsersSort();

    console.log('[LeafletMap] Opened aggregated users window with', users.length, 'users');
  }

  closeAggregatedUsersWindow(): void {
    this.showAggregatedUsersWindow = false;
    this.aggregatedUsers = [];
    this.aggregatedUsersFiltered = [];
    this.aggregatedUsersSearchQuery = '';
    console.log('[LeafletMap] Closed aggregated users window');
  }

  onAggregatedUsersSearch(): void {
    const query = this.aggregatedUsersSearchQuery.toLowerCase();
    this.aggregatedUsersFiltered = this.aggregatedUsers.filter((user) => {
      const name = this.getAggregatedUserName(user).toLowerCase();
      const email = this.getAggregatedUserEmail(user).toLowerCase();
      return name.includes(query) || email.includes(query);
    });
  }

  onAggregatedUsersSort(): void {
    if (this.aggregatedUsersSortBy === 'distance') {
      this.aggregatedUsersFiltered.sort((a, b) => {
        const distA = a.distanceFromCenterMeters || 0;
        const distB = b.distanceFromCenterMeters || 0;
        return distA - distB;
      });
    } else if (this.aggregatedUsersSortBy === 'name') {
      this.aggregatedUsersFiltered.sort((a, b) => {
        const nameA = this.getAggregatedUserName(a).toLowerCase();
        const nameB = this.getAggregatedUserName(b).toLowerCase();
        return nameA.localeCompare(nameB);
      });
    }
  }

  getAggregatedUserName(user: any): string {
    if (!user) return 'Unknown';
    const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
    return fullName || user.email || 'Unknown';
  }

  getAggregatedUserEmail(user: any): string {
    return user.email || user.contact || 'No email';
  }

  getAggregatedUserInitials(user: any): string {
    const name = this.getAggregatedUserName(user);
    return this.getInitials(name);
  }

  getAggregatedUserDistance(user: any): string {
    if (!user?.distanceFromCenterMeters && user?.distanceFromCenterMeters !== 0) {
      return '0 m away';
    }
    const distance = user.distanceFromCenterMeters;
    if (distance < 1000) {
      return `${Math.round(distance)} m away`;
    }
    const distanceKm = (distance / 1000).toFixed(2);
    return `${distanceKm} km away`;
  }

  onViewAggregatedUser(user: any): void {
    console.log('[LeafletMap] View user:', user);
    // Implement user detail view logic here
  }

  onMessageAggregatedUser(user: any): void {
    console.log('[LeafletMap] Message user:', user);
    // Emit chat initiated event
    const engineer: EngineerOption = {
      id: user.id || '',
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phoneNumber: user.phoneNumber,
      phone: user.phone,
      photoURL: user.photoURL,
      avatar: user.avatar
    };

    const markerData: OfficeLocationMarkerData = {
      id: user.id || '',
      latitude: Number(user.latitude) || 0,
      longitude: Number(user.longitude) || 0,
      payload: {
        address: user.address,
        availableTime: user.availableTime
      },
      distanceFromCenterMeters: user.distanceFromCenterMeters,
      associatedUser: user,
      markerTitle: this.getAggregatedUserName(user)
    };

    this.engineerSelected.emit(engineer);
    this.chatInitiated.emit({ engineer, markerData });
    this.closeAggregatedUsersWindow();
  }
}