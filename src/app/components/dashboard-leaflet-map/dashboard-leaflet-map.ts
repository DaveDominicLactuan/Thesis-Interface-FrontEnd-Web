import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import * as L from 'leaflet';

export type DashboardMapCoordinates = {
  latitude: number;
  longitude: number;
};

@Component({
  selector: 'app-dashboard-leaflet-map',
  standalone: false,
  templateUrl: './dashboard-leaflet-map.html',
  styleUrl: './dashboard-leaflet-map.scss',
})
export class DashboardLeafletMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() selectedLocation: DashboardMapCoordinates | null = null;
  @Output() locationSelected = new EventEmitter<DashboardMapCoordinates>();

  @ViewChild('pickerMapContainer', { static: false }) private pickerMapContainerRef?: ElementRef<HTMLElement>;

  isPickerOpen = false;
  pendingLocation: DashboardMapCoordinates | null = null;

  private pickerMap: L.Map | null = null;
  private pickerMarker?: L.Marker;
  private currentLocation: DashboardMapCoordinates | null = null;
  private readonly mapInitMaxAttempts = 8;
  private mapInitAttempt = 0;

  private readonly fallbackCoordinates: DashboardMapCoordinates = {
    latitude: 10.324849,
    longitude: 123.849164
  };

  constructor(private cdr: ChangeDetectorRef) {}

  ngAfterViewInit(): void {
    // Component initialization
  }

  ngOnChanges(changes: SimpleChanges): void {
    const selectedLocationChange = changes['selectedLocation'];
    if (!selectedLocationChange) {
      return;
    }

    this.currentLocation = this.selectedLocation
      ? {
          latitude: this.selectedLocation.latitude,
          longitude: this.selectedLocation.longitude
        }
      : null;
  }

  ngOnDestroy(): void {
    console.log('[DashboardLeafletMap] ngOnDestroy');
    this.destroyPickerMap();
  }

  openPicker(): void {
    if (this.isPickerOpen) {
      return;
    }

    this.isPickerOpen = true;
    this.mapInitAttempt = 0;
    this.pendingLocation = this.currentLocation
      ? {
          latitude: this.currentLocation.latitude,
          longitude: this.currentLocation.longitude
        }
      : null;

    console.log('[DashboardLeafletMap] openPicker', {
      currentLocation: this.currentLocation,
      pendingLocation: this.pendingLocation,
      hasContainerRef: !!this.pickerMapContainerRef,
      hasContainerElement: !!this.pickerMapContainerRef?.nativeElement
    });

    this.cdr.detectChanges();

    setTimeout(() => {
      this.initializePickerMapWithRetry();
    }, 150);
  }

  closePicker(): void {
    console.log('[DashboardLeafletMap] closePicker');
    this.isPickerOpen = false;
    this.pendingLocation = null;
    this.destroyPickerMap();
  }

  confirmLocation(): void {
    if (!this.pendingLocation) {
      return;
    }

    this.currentLocation = {
      latitude: this.pendingLocation.latitude,
      longitude: this.pendingLocation.longitude
    };
    console.log('[DashboardLeafletMap] confirmLocation', this.currentLocation);
    this.locationSelected.emit({
      latitude: this.currentLocation.latitude,
      longitude: this.currentLocation.longitude
    });
    this.closePicker();
  }

  get currentLocationText(): string {
    return this.formatLocation(this.currentLocation, 'Click to select location');
  }

  get pendingLocationText(): string {
    return this.formatLocation(this.pendingLocation, 'Click on the map to place a marker');
  }

  private initializePickerMapWithRetry(): void {
    const container = this.pickerMapContainerRef?.nativeElement;
    if (!container) {
      console.warn('[DashboardLeafletMap] initializePickerMapWithRetry: container not found', {
        attempt: this.mapInitAttempt + 1,
        isPickerOpen: this.isPickerOpen
      });

      if (this.mapInitAttempt < this.mapInitMaxAttempts) {
        this.mapInitAttempt++;
        setTimeout(() => this.initializePickerMapWithRetry(), 120);
      }
      return;
    }

    const rect = container.getBoundingClientRect();
    const hasSize = rect.width > 0 && rect.height > 0;

    console.log('[DashboardLeafletMap] initializePickerMapWithRetry: container metrics', {
      attempt: this.mapInitAttempt + 1,
      width: rect.width,
      height: rect.height,
      display: getComputedStyle(container).display,
      visibility: getComputedStyle(container).visibility,
      opacity: getComputedStyle(container).opacity,
      hasSize
    });

    if (!hasSize) {
      if (this.mapInitAttempt < this.mapInitMaxAttempts) {
        this.mapInitAttempt++;
        setTimeout(() => this.initializePickerMapWithRetry(), 120);
      } else {
        console.error('[DashboardLeafletMap] map container never received size after retries');
      }
      return;
    }

    this.initializePickerMap();
  }

  private initializePickerMap(): void {
    const container = this.pickerMapContainerRef?.nativeElement;
    if (!container) {
      console.error('[DashboardLeafletMap] initializePickerMap: container missing at init time');
      return;
    }

    if (this.pickerMap) {
      console.warn('[DashboardLeafletMap] initializePickerMap: existing map detected, destroying first');
      this.destroyPickerMap();
    }

    this.fixLeafletIcons();

    const center = this.pendingLocation || this.currentLocation || this.fallbackCoordinates;
    const rect = container.getBoundingClientRect();

    console.log('[DashboardLeafletMap] initializePickerMap: creating map', {
      center,
      containerWidth: rect.width,
      containerHeight: rect.height,
      className: container.className
    });

    try {
      this.pickerMap = L.map(container, {
        attributionControl: false
      }).setView([center.latitude, center.longitude], 16);
    } catch (error) {
      console.error('[DashboardLeafletMap] initializePickerMap: failed to create map', error);
      return;
    }

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    });

    tileLayer.on('loading', () => {
      console.log('[DashboardLeafletMap] tileLayer loading');
    });

    tileLayer.on('load', () => {
      console.log('[DashboardLeafletMap] tileLayer loaded successfully');
    });

    tileLayer.on('tileerror', (event) => {
      console.error('[DashboardLeafletMap] tileLayer tileerror', event);
    });

    tileLayer.addTo(this.pickerMap);

    if (this.pendingLocation) {
      this.setPickerMarker(this.pendingLocation);
    }

    this.pickerMap.on('click', (event: L.LeafletMouseEvent) => {
      this.pendingLocation = {
        latitude: event.latlng.lat,
        longitude: event.latlng.lng
      };
      console.log('[DashboardLeafletMap] map click', this.pendingLocation);
      this.setPickerMarker(this.pendingLocation);
    });

    // Invalidate size multiple times to ensure proper rendering
    setTimeout(() => {
      this.pickerMap?.invalidateSize();
      console.log('[DashboardLeafletMap] invalidateSize at 100ms');
    }, 100);
    
    setTimeout(() => {
      this.pickerMap?.invalidateSize();
      console.log('[DashboardLeafletMap] invalidateSize at 250ms');
    }, 250);

    setTimeout(() => {
      this.pickerMap?.invalidateSize();
      const mapContainer = this.pickerMap?.getContainer();
      if (mapContainer) {
        const mapRect = mapContainer.getBoundingClientRect();
        console.log('[DashboardLeafletMap] post-init map container metrics', {
          width: mapRect.width,
          height: mapRect.height,
          childCount: mapContainer.childElementCount,
          className: mapContainer.className
        });
      }
    }, 500);
  }

  private setPickerMarker(location: DashboardMapCoordinates): void {
    if (!this.pickerMap) {
      return;
    }

    const latLng: [number, number] = [location.latitude, location.longitude];
    if (this.pickerMarker) {
      this.pickerMarker.setLatLng(latLng);
      return;
    }

    this.pickerMarker = L.marker(latLng).addTo(this.pickerMap);
  }

  private destroyPickerMap(): void {
    console.log('[DashboardLeafletMap] destroyPickerMap', {
      hasMarker: !!this.pickerMarker,
      hasMap: !!this.pickerMap
    });
    try {
      this.pickerMarker?.remove();
    } catch {}
    this.pickerMarker = undefined;

    if (this.pickerMap) {
      this.pickerMap.remove();
      this.pickerMap = null;
    }
  }

  private formatLocation(location: DashboardMapCoordinates | null, fallbackText: string): string {
    if (!location) {
      return fallbackText;
    }

    return `Lat: ${location.latitude.toFixed(6)}, Lng: ${location.longitude.toFixed(6)}`;
  }

  private fixLeafletIcons(): void {
    console.log('[DashboardLeafletMap] fixLeafletIcons');
    const iconDefault = L.Icon.Default.prototype as { _getIconUrl?: unknown };
    delete iconDefault._getIconUrl;

    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });
  }
}
