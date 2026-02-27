import { AfterViewInit, Component } from '@angular/core';
import * as L from 'leaflet';

@Component({
  selector: 'app-map-test',
  standalone: false,
  templateUrl: './map-test.html',
  styleUrl: './map-test.scss',
})
export class MapTestComponent implements AfterViewInit {
  private map: L.Map | null = null;
  lastClickedLocation = 'None';

  ngAfterViewInit() {
    this.setMapToUserLocation();
  }

  ionViewDidEnter() {
    if (this.map) {
      setTimeout(() => this.map?.invalidateSize(), 0);
    }
  }

  private initMap(center: [number, number]) {
    if (this.map) {
      return;
    }

    this.fixLeafletIcons();

    const map = L.map('map-test', {
      zoomControl: true,
    }).setView(center, 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker(center, {
      interactive: true,
    }).addTo(map);

    marker.bindPopup('Test marker');

    marker.on('click', (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng;
      this.lastClickedLocation = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      console.log('[MapTest] marker clicked:', event.latlng);
      marker.openPopup();
    });

    this.map = map;
  }

  private setMapToUserLocation() {
    if (!navigator.geolocation) {
      // Fallback to default location (Manila)
      this.initMap([14.5995, 120.9842]);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        this.initMap([lat, lng]);
      },
      (error) => {
        // On error, fallback to default location (Manila)
        this.initMap([14.5995, 120.9842]);
      }
    );
  }

  private fixLeafletIcons() {
    const iconDefault = L.Icon.Default.prototype as { _getIconUrl?: unknown };
    delete iconDefault._getIconUrl;

    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'assets/leaflet/marker-icon-2x.png',
      iconUrl: 'assets/leaflet/marker-icon.png',
      shadowUrl: 'assets/leaflet/marker-shadow.png',
    });
  }
}
