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

@Component({
  selector: 'app-leaflet-map',
  standalone: false,
  templateUrl: './leaflet-map.html',
  styleUrl: './leaflet-map.scss',
})
export class LeafletMapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('mapContainer', { static: false }) private mapContainerRef?: ElementRef<HTMLElement>;
  @Output() engineerSelected = new EventEmitter<EngineerOption>();

  private map: L.Map | null = null;
  private userLocationMarker?: L.Marker;
  private markerSelectionSquare?: L.Rectangle;
  private readonly fallbackCoordinates: MapCoordinates = { latitude: 10.324849, longitude: 123.849164 };
  // private readonly markerSquareHalfSideMeters = 500; // 500m half side means 1km square area for marker selection
  // private readonly markerSquareHalfSideMeters = 805; // ~0.5 mile half side means ~1 mile square area for marker selection
  private readonly markerSquareHalfSideMeters = 8050; // ~0.5 mile half side means ~1 mile square area for marker selection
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

  constructor(private firestore: Firestore, private auth3: Auth3Service) {}

  ngAfterViewInit(): void {
    setTimeout(() => {
      void this.initMap();
    }, 50);
  }

  ngOnDestroy(): void {
    this.markerOverlayVisible = false;
    this.markerSelectionOverlayVisible = false;
    this.clearOfficeLocationMapMarkers();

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

    const halfSideMeters = this.markerSquareHalfSideMeters;
    const sideMeters = halfSideMeters * 2;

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

    const openOverlay = (trigger: MarkerTrigger) => {
      this.drawMarkerCenteredSquare(marker.getLatLng(), trigger, titleText);
      void this.openMarkerSelectionOverlay(titleText);
    };

    marker.on('click', () => openOverlay('click'));
    marker.on('touchend', () => openOverlay('touchend'));
  }

  private handleMapTap(event: L.LeafletMouseEvent): void {
    this.openMarkerCreationOverlay(event.latlng.lat, event.latlng.lng);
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
      return;
    }

    this.clearOfficeLocationMapMarkers();

    for (const markerData of this.officeLocationMarkersData) {
      const latitude = this.parseCoordinate(markerData.latitude);
      const longitude = this.parseCoordinate(markerData.longitude);

      if (
        latitude === null
        || longitude === null
        || latitude < -90
        || latitude > 90
        || longitude < -180
        || longitude > 180
      ) {
        continue;
      }

      const locationName = (markerData.locationName || '').trim() || 'Office Location';
      const locationAddress = (markerData.address || '').trim();
      const popupContent = locationAddress
        ? `<strong>${locationName}</strong><br/>${locationAddress}`
        : `<strong>${locationName}</strong>`;

      const marker = L.marker([latitude, longitude])
        .addTo(this.map)
        .bindPopup(popupContent);

      marker.on('click', () => {
        console.log('[LeafletMap] userOfficeLocationMarker clicked:', markerData);
      });

      marker.on('touchend', () => {
        console.log('[LeafletMap] userOfficeLocationMarker touched:', markerData);
      });

      this.officeLocationMapMarkers.push(marker);
    }
  }

  private async loadUserOfficeLocationMarkersFromFirestore(): Promise<void> {
    try {
      const currentUserUid = this.auth3.getCurrentUser()?.uid || '';
      if (!currentUserUid) {
        this.officeLocationMarkersData = [];
        this.renderOfficeLocationMarkersFromStoredData();
        console.warn('[LeafletMap] Skipping userOfficeLocationMarker load because there is no authenticated user.');
        return;
      }

      const officeMarkersRef = collection(this.firestore, 'userOfficeLocationMarker');
      const officeMarkersQuery = query(officeMarkersRef, where('userID', '==', currentUserUid));
      const snapshot = await getDocs(officeMarkersQuery);

      const officeMarkers: UserOfficeLocationMarker[] = [];

      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as Record<string, unknown>;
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
      console.log('[LeafletMap] userOfficeLocationMarker collection loaded for current user:', {
        userID: currentUserUid,
        count: this.officeLocationMarkersData.length,
      });
      this.renderOfficeLocationMarkersFromStoredData();
    } catch (error) {
      console.error('[LeafletMap] Failed to load userOfficeLocationMarker collection:', error);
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
}