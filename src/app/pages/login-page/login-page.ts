import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { Auth3Service } from '../../services/auth3';

@Component({
  selector: 'app-login-page',
  standalone: false,
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
})
export class LoginPage {
  email = '';
  password = '';
  error = '';
  passwordVisible = false;
  isLoggedIn = false;

  constructor(private router: Router, private auth3: Auth3Service) {}

  private toBooleanFlag(value: unknown): boolean {
    if (typeof value === 'boolean') {
      return value;
    }

    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      return normalized === 'true' || normalized === '1' || normalized === 'yes';
    }

    if (typeof value === 'number') {
      return value === 1;
    }

    return false;
  }

  /**
   * Save user session to session storage
   * @param userData User profile data to save
   */
  saveUserSession(userData: any): void {
    try {
      sessionStorage.setItem('userData', JSON.stringify(userData));
      sessionStorage.setItem('isLoggedIn', 'true');
      this.isLoggedIn = true;
      console.log('[LoginPage] User session saved to sessionStorage', userData);
    } catch (e) {
      console.warn('[LoginPage] Failed to save session storage', e);
    }
  }

  /**
   * Save user profile to session and local storage
   * @param userProfile User profile object
   * @param userId User ID
   */
  saveUserProfile(userProfile: any, userId: string): void {
    try {
      sessionStorage.setItem('userProfile', JSON.stringify(userProfile));
      sessionStorage.setItem('userId', userId);
      localStorage.setItem('userProfile', JSON.stringify(userProfile));
      localStorage.setItem('userId', userId);
      console.log('[LoginPage] User profile saved to sessionStorage and localStorage', { userProfile, userId });
    } catch (e) {
      console.warn('[LoginPage] Failed to save user profile to storage', e);
    }
  }

  /**
   * Clear user session from session storage
   */
  clearUserSession(): void {
    try {
      sessionStorage.removeItem('userData');
      sessionStorage.removeItem('isLoggedIn');
      this.isLoggedIn = false;
      console.log('[LoginPage] User session cleared from sessionStorage');
    } catch (e) {
      console.warn('[LoginPage] Failed to clear session storage', e);
    }
  }

  togglePasswordVisibility() {
    this.passwordVisible = !this.passwordVisible;
  }

  goToRegistration(event?: Event) {
    console.log('routing called');
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    try {
      this.router.navigateByUrl('/Registration');
      console.log('[LoginPage] navigate to registration succeeded');
    } catch (e) {
      console.warn('[LoginPage] navigate to registration failed', e);
    }
  }

  async login() {
    this.error = '';
    try {
      const email = this.email?.trim();
      const password = this.password?.trim();

      if (!email || !password) {
        this.error = 'Email and password are required.';
        return;
      }

      console.log('[LoginPage] Attempting login with email:', email);
      console.log('[LoginPage] Password length:', password?.length || 0);
      
      await this.auth3.login(email, password);
      console.log('[LoginPage] login succeeded');
      this.isLoggedIn = true;

      try {
        const profile = await this.auth3.getUserProfile();
        const firstName = profile['firstName'] || '';
        const lastName = profile['lastName'] || '';
        const engineeringID = profile['engineeringID'] || '';
        const email = profile['email'] || this.email;
        const userID = profile['userID'] || '';
        const username = (firstName && lastName) ? `${firstName} ${lastName}` : (email || '');
        const userRole = engineeringID ? 'engineer' : 'user';
        const isAdmin = this.toBooleanFlag(profile['isAdmin']);

        const userData = { username, userRole, firstName, lastName, engineeringID, email, userID, isAdmin };
        
        // Save to session storage - complete user data
        this.saveUserSession(userData);
        
        // Save user profile and userId separately for dashboard access
        this.saveUserProfile(profile, userID);
        
        console.log('[LoginPage] DEBUG - Full user profile saved:', {
          userProfile: profile,
          userId: userID,
          userData: userData,
          isAdmin: isAdmin
        });

        // Also save to localStorage for persistence across sessions
        try {
          localStorage.setItem('userData', JSON.stringify(userData));
        } catch {}

        try {
          localStorage.setItem('isLoggedIn', 'true');
        } catch {}

        // Auto-navigate based on user role
        if (isAdmin) {
          console.log('[LoginPage] Admin user logged in. Navigating to Dashboard');
          this.router.navigateByUrl('/Dashboard', { replaceUrl: true });
        } else {
          console.log('[LoginPage] Regular user logged in. Navigating to UserDashboard');
          this.router.navigateByUrl('/UserDashboard', { replaceUrl: true });
        }
      } catch (e) {
        console.warn('[LoginPage] getUserProfile failed; proceeding with fallback email only', e);
      }
    } catch (err: any) {
      const firebaseCode = err?.code || 'unknown';
      const firebaseMessage = err?.message || 'Login failed';
      
      console.error('[LoginPage] login failed with Firebase code:', firebaseCode);
      console.error('[LoginPage] Full error:', err);
      
      // Provide user-friendly error messages
      if (firebaseCode === 'auth/invalid-credential' || firebaseCode === 'auth/wrong-password' || firebaseCode === 'auth/user-not-found') {
        this.error = 'Invalid email or password. Please check your credentials and try again.';
      } else if (firebaseCode === 'auth/user-disabled') {
        this.error = 'This account has been disabled. Please contact support.';
      } else if (firebaseCode === 'auth/invalid-email') {
        this.error = 'Please enter a valid email address.';
      } else {
        this.error = firebaseMessage;
      }
      
      this.clearUserSession();
    }
  }
}
