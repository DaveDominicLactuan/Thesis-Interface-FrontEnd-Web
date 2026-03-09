import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import * as L from 'leaflet';

@Component({
  selector: 'app-leaflet-map',
  standalone: false,
  templateUrl: './leaflet-map.html',
  styleUrl: './leaflet-map.scss',
})
export class LeafletMapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('mapContainer', { static: false }) private mapContainerRef?: ElementRef<HTMLElement>;

  private map: L.Map | null = null;
  markerOverlayVisible = false;
  pendingLatLng: { lat: number; lng: number } | null = null;

  ngAfterViewInit(): void {
    setTimeout(() => this.initMap(), 50);
  }

  ngOnDestroy(): void {
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }

  openMarkerCreationOverlay(lat?: number, lng?: number) {
    if (typeof lat === 'number' && typeof lng === 'number') {
      this.pendingLatLng = { lat, lng };
    } else if (this.map) {
      const center = this.map.getCenter();
      this.pendingLatLng = { lat: center.lat, lng: center.lng };
    } else {
      this.pendingLatLng = null;
    }

    this.markerOverlayVisible = true;
  }

  placeMarker() {
    if (!this.pendingLatLng || !this.map) return;

    const { lat, lng } = this.pendingLatLng;
    L.marker([lat, lng]).addTo(this.map);

    this.markerOverlayVisible = false;
    this.pendingLatLng = null;
  }

  private initMap() {
    const el = this.mapContainerRef?.nativeElement;
    if (!el || this.map) {
      return;
    }

    this.fixLeafletIcons();

    this.map = L.map(el).setView([10.324849, 123.849164], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(this.map);

    this.map.on('click', (e: L.LeafletMouseEvent) => {
      this.openMarkerCreationOverlay(e.latlng.lat, e.latlng.lng);
    });
  }

  private fixLeafletIcons() {
    const iconDefault = L.Icon.Default.prototype as { _getIconUrl?: unknown };
    delete iconDefault._getIconUrl;

    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });
  }
}