import { Component, OnDestroy, OnInit, HostListener } from '@angular/core';
import { Router } from '@angular/router';
import { Auth3Service } from '../../services/auth3';

@Component({
  selector: 'app-navbar',
  standalone: false,
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class Navbar implements OnInit, OnDestroy {
  isLoggedIn = false;
  showUserMenu = false;

  // placeholder user info used in the logged-in navbar state
  user = {
    initials: 'DA',
    displayName: 'dave admin',
    role: 'Administrator',
  };
  private authUnsubscribe: (() => void) | null = null;

  constructor(private router: Router, private auth3: Auth3Service) {}

  ngOnInit(): void {
    this.syncAuthStateFromStorage();
    this.authUnsubscribe = this.auth3.onAuthChange((user) => {
      this.isLoggedIn = !!user;
      if (user) {
        this.loadUserProfileFromStorage();
      }
    });
  }

  ngOnDestroy(): void {
    if (this.authUnsubscribe) {
      this.authUnsubscribe();
      this.authUnsubscribe = null;
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    // Close menu if clicking outside the user menu area
    const target = event.target as HTMLElement;
    if (!target.closest('.user-menu-container')) {
      this.showUserMenu = false;
    }
  }

  private syncAuthStateFromStorage(): void {
    const sessionFlag = sessionStorage.getItem('isLoggedIn') === 'true';
    const localFlag = localStorage.getItem('isLoggedIn') === 'true';
    this.isLoggedIn = sessionFlag || localFlag || !!this.auth3.getCurrentUser();

    if (this.isLoggedIn) {
      this.loadUserProfileFromStorage();
    }
  }

  private loadUserProfileFromStorage(): void {
    try {
      const sessionUserData = sessionStorage.getItem('userData');
      const localUserData = localStorage.getItem('userData');
      const userProfile = sessionStorage.getItem('userProfile');

      const parsedUserData = sessionUserData ? JSON.parse(sessionUserData) : (localUserData ? JSON.parse(localUserData) : null);
      const parsedUserProfile = userProfile ? JSON.parse(userProfile) : null;
      const profile = parsedUserProfile || parsedUserData || {};

      const firstName = profile.firstName || parsedUserData?.firstName || '';
      const lastName = profile.lastName || parsedUserData?.lastName || '';
      const displayName = [firstName, lastName].filter(Boolean).join(' ').trim() || parsedUserData?.username || 'Logged in user';
      const initials = `${firstName?.[0] || ''}${lastName?.[0] || ''}`.trim() || (displayName[0] || 'U');

      this.user = {
        initials: initials.toUpperCase(),
        displayName,
        role: profile.role || parsedUserData?.userRole || 'User',
      };
    } catch {
      // keep the default placeholder user if storage parsing fails
    }
  }

  goToHome(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.router.navigateByUrl('/Home');
  }

  goToLogin(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.router.navigateByUrl('/Login');
  }

  goToContact(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.router.navigateByUrl('/Contact');
  }

  gotoAbout(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }
    this.router.navigateByUrl('/About');  
  }

  goToUserDashboard(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.router.navigateByUrl('/UserDashboard');
  }

  goToUserDashboardAdmin2(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }
     this.router.navigateByUrl('/UserDashboardAdmin2');
  }

  goToProfilePage(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }
     this.router.navigateByUrl('/Profile');
  }
  
  toggleUserMenu(event?: MouseEvent) {
    if (event) {
      event.stopPropagation();
    }
    this.showUserMenu = !this.showUserMenu;
  }

  goToProfile(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    // Placeholder action for the profile row.
    this.showUserMenu = false;
  }

  logout(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.showUserMenu = false;
    this.isLoggedIn = false;
    // Clear user data from storage
    sessionStorage.removeItem('isLoggedIn');
    sessionStorage.removeItem('userData');
    sessionStorage.removeItem('userProfile');
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('userData');
    localStorage.removeItem('userProfile');
    this.router.navigateByUrl('/Home');
  }

  // helper to toggle state while developing the UI
  toggleLoginState() {
    this.isLoggedIn = !this.isLoggedIn;
  }

}
