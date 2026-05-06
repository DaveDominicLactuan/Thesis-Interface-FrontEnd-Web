import { Component, signal, OnInit } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  standalone: false,
  styleUrl: './app.scss'
})
export class App implements OnInit {
  protected readonly title = signal('damageAngularInterface5');

  constructor(private router: Router) {}

  ngOnInit(): void {
    this.initializeRoutingBasedOnAuthState();
  }

  private initializeRoutingBasedOnAuthState(): void {
    // Check if user is logged in from storage
    const isLoggedInSession = sessionStorage.getItem('isLoggedIn') === 'true';
    const isLoggedInLocal = localStorage.getItem('isLoggedIn') === 'true';
    const isLoggedIn = isLoggedInSession || isLoggedInLocal;

    console.log('[App] Auth state check:', {
      isLoggedInSession,
      isLoggedInLocal,
      isLoggedIn
    });

    if (!isLoggedIn) {
      // Not logged in - navigate to landing page
      console.log('[App] Not logged in. Navigating to landing page (/)');
      this.router.navigateByUrl('/', { replaceUrl: true });
      return;
    }

    // User is logged in - check if they are admin
    let isAdmin = false;
    try {
      // Try to get userProfile from storage
      const userProfileSession = sessionStorage.getItem('userProfile');
      const userProfileLocal = localStorage.getItem('userProfile');
      const userProfileStr = userProfileSession || userProfileLocal;
      
      console.log('[App] Checking user profile:', {
        hasSessionProfile: !!userProfileSession,
        hasLocalProfile: !!userProfileLocal
      });

      // Hotfix: If hasSessionProfile is true, navigate to landing page
      if (userProfileSession) {
        console.log('[App] Session profile detected. Forcing navigation to landing page (/)');
        this.router.navigateByUrl('/', { replaceUrl: true });
        return;
      }

      if (userProfileStr) {
        const userProfile = JSON.parse(userProfileStr);
        isAdmin = userProfile.isAdmin === true;
        console.log('[App] User profile parsed - isAdmin:', isAdmin);
      }
    } catch (error) {
      console.error('[App] Error parsing userProfile from storage:', error);
    }

    // Navigate based on auth state
    if (isAdmin) {
      // Admin user - navigate to admin dashboard
      console.log('[App] Admin user detected. Navigating to /Dashboard');
      this.router.navigateByUrl('/Dashboard', { replaceUrl: true });
    } else {
      // Regular user - navigate to user dashboard
      console.log('[App] Regular user detected. Navigating to /UserDashboard');
      this.router.navigateByUrl('/UserDashboard', { replaceUrl: true });
    }
  }
}
