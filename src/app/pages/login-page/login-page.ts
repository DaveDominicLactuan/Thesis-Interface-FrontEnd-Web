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

  constructor(private router: Router, private auth3: Auth3Service) {}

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

      await this.auth3.login(email, password);
      console.log('[LoginPage] login succeeded');

      try {
        const profile = await this.auth3.getUserProfile();
        const firstName = profile['firstName'] || '';
        const lastName = profile['lastName'] || '';
        const engineeringID = profile['engineeringID'] || '';
        const email = profile['email'] || this.email;
        const userID = profile['userID'] || '';
        const username = (firstName && lastName) ? `${firstName} ${lastName}` : (email || '');
        const userRole = engineeringID ? 'engineer' : 'user';
        const isAdmin = profile['isAdmin'] || false;

        const userData = { username, userRole, firstName, lastName, engineeringID, email, userID, isAdmin };
        try {
          localStorage.setItem('userData', JSON.stringify(userData));
        } catch {}

        try {
          localStorage.setItem('isLoggedIn', 'true');
        } catch {}

        if (isAdmin) {
          console.log('[LoginPage] Navigating to Dashboard');
          this.router.navigateByUrl('/Dashboard', { replaceUrl: true });
        } else {
          console.log('[LoginPage] Navigating to UserDashboard');
          this.router.navigateByUrl('/UserDashboard', { replaceUrl: true });
        }
      } catch (e) {
        console.warn('[LoginPage] getUserProfile failed; proceeding with fallback email only', e);
      }
    } catch (err: any) {
      this.error = err?.message || 'Login failed';
      console.error('[LoginPage] login failed', err);
    }
  }
}
