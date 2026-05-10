import { Component, OnDestroy, OnInit, HostListener } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { Auth3Service } from '../../services/auth3';
import { filter } from 'rxjs/operators';

@Component({
  selector: 'app-navbar',
  standalone: false,
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class Navbar implements OnInit, OnDestroy {
  isLoggedIn = false;
  showUserMenu = false;

  // Auth state tracking properties
  isLoggedInSession = false;
  isLoggedInLocal = false;
  hasSessionProfile = false;
  hasLocalProfile = false;
  isAdmin = false;

  // placeholder user info used in the logged-in navbar state
  user = {
    initials: 'DA',
    displayName: 'dave admin',
    role: 'Administrator',
  };
  private authUnsubscribe: (() => void) | null = null;
  private navigationSubscription: any = null;

  constructor(private router: Router, private auth3: Auth3Service) {}

  ngOnInit(): void {
    console.log("Value of isLoggedIn", this.isLoggedIn);
    this.syncAuthStateFromStorage();
    
    // Subscribe to auth changes
    this.authUnsubscribe = this.auth3.onAuthChange((user) => {
      this.isLoggedIn = !!user;
      if (user) {
        this.loadUserProfileFromStorage();
      }
    });

    // Listen to route changes and re-sync state
    // This ensures navbar reflects the current auth state after navigation
    this.navigationSubscription = this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        this.syncAuthStateFromStorage();
      });
  }

  ngOnDestroy(): void {
    if (this.authUnsubscribe) {
      this.authUnsubscribe();
      this.authUnsubscribe = null;
    }
    if (this.navigationSubscription) {
      this.navigationSubscription.unsubscribe();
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
    const authUser = this.auth3.getCurrentUser();
    this.isLoggedIn = sessionFlag || localFlag || !!authUser;
    this.isLoggedInSession = sessionFlag;
    this.isLoggedInLocal = localFlag;
    this.hasSessionProfile = !!sessionStorage.getItem('userProfile');
    this.hasLocalProfile = !!localStorage.getItem('userProfile');

    console.log('[Navbar] Auth state synced:', { sessionFlag, localFlag, authUser: !!authUser, isLoggedIn: this.isLoggedIn });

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

      this.isAdmin = profile.isAdmin || parsedUserData?.isAdmin || false;
      console.log('[Navbar] User profile loaded - isAdmin:', this.isAdmin);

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

  private ensureUserIdInStorage(): void {
    if (sessionStorage.getItem('userId') || localStorage.getItem('userId')) {
      return;
    }

    const authUid = this.auth3.getCurrentUser()?.uid;
    let userDataUid: string | null = null;

    try {
      const rawUserData = sessionStorage.getItem('userData') || localStorage.getItem('userData');
      if (rawUserData) {
        const parsed = JSON.parse(rawUserData);
        userDataUid = parsed?.userID || parsed?.userId || parsed?.uid || null;
      }
    } catch {
      // Ignore malformed storage payloads and continue with auth fallback.
    }

    const resolvedUserId = authUid || userDataUid;
    if (resolvedUserId) {
      sessionStorage.setItem('userId', resolvedUserId);
      localStorage.setItem('userId', resolvedUserId);
    }
  }

  goToProfilePage(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.ensureUserIdInStorage();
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

  async logout(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.showUserMenu = false;
    
    // Clear all user data from session storage
    sessionStorage.removeItem('isLoggedIn');
    sessionStorage.removeItem('userData');
    sessionStorage.removeItem('userId');
    sessionStorage.removeItem('userProfile');
    
    // Clear all user data from local storage
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('userData');
    localStorage.removeItem('userId');
    localStorage.removeItem('userProfile');
    
    // Clear auth state in the service
    await this.auth3.logout();
    
    // Reset all auth state properties to false
    this.isLoggedIn = false;
    this.isLoggedInSession = false;
    this.isLoggedInLocal = false;
    this.hasSessionProfile = false;
    this.hasLocalProfile = false;
    this.isAdmin = false;
    
    // Reset user profile to placeholder
    this.user = {
      initials: 'DA',
      displayName: 'dave admin',
      role: 'Administrator',
    };
    
    console.log('[Navbar] User logged out. All auth states cleared:', {
      isLoggedIn: this.isLoggedIn,
      isLoggedInSession: this.isLoggedInSession,
      isLoggedInLocal: this.isLoggedInLocal,
      hasSessionProfile: this.hasSessionProfile,
      hasLocalProfile: this.hasLocalProfile,
      isAdmin: this.isAdmin
    });
    
    this.router.navigateByUrl('/', { replaceUrl: true });
  }

  // helper to toggle state while developing the UI
  toggleLoginState() {
    this.isLoggedIn = !this.isLoggedIn;
  }

  goLandingPage() {
      this.router.navigateByUrl('/Home');
      console.log("Triggered GoLandingPage from Navbar");
  }

}
