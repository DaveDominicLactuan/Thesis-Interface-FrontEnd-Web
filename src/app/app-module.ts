import { NgModule, provideBrowserGlobalErrorListeners } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { AppRoutingModule } from './app-routing-module';
import { App } from './app';

// --- FIREBASE IMPORTS ---
import { initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { getAuth, provideAuth } from '@angular/fire/auth';
import { getFirestore, provideFirestore } from '@angular/fire/firestore';
import { environment } from '../environments/environment';
import { Navbar } from './components/navbar/navbar';
import { LandingPage } from './pages/landing-page/landing-page';
import { LoginPage } from './pages/login-page/login-page';
import { DashboardPage } from './pages/dashboard-page/dashboard-page';
import { RegistrationPage } from './pages/registration-page/registration-page';
import { ProfilePage } from './pages/profile-page/profile-page';
import { UserDashboardPage } from './pages/user-dashboard-page/user-dashboard-page'; // Ensure this path is correct
import { MapTestComponent } from './components/map-test/map-test';
import { LeafletMapComponent } from './components/leaflet-map/leaflet-map';
import { RegistrationLeafletMapComponent } from './components/registration-leaflet-map/registration-leaflet-map';
import { DashboardLeafletMapComponent } from './components/dashboard-leaflet-map/dashboard-leaflet-map';
import { AboutUsPage } from './pages/about-us-page/about-us-page';
import { ContactPage } from './pages/contact-page/contact-page';

@NgModule({
  declarations: [
    App,
    Navbar,
    LandingPage,
    LoginPage,
    DashboardPage,
    RegistrationPage,
    ProfilePage,
    UserDashboardPage,
    MapTestComponent,
    LeafletMapComponent,
    RegistrationLeafletMapComponent,
    DashboardLeafletMapComponent,
    AboutUsPage,
    ContactPage
  ],
  imports: [
    BrowserModule,
    AppRoutingModule,
    FormsModule,
    ReactiveFormsModule,
  ],
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideFirebaseApp(() => initializeApp(environment.firebase)),
    provideAuth(() => getAuth()),
    provideFirestore(() => getFirestore()),
  ],
  bootstrap: [App]
})
export class AppModule { }
