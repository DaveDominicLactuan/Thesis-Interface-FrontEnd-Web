import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { Auth3Service } from '../../services/auth3';

@Component({
  selector: 'app-registration-page',
  standalone: false,
  templateUrl: './registration-page.html',
  styleUrl: './registration-page.scss',
})
export class RegistrationPage {
  firstName = '';
  lastName = '';
  email = '';
  password = '';
  confirmPassword = '';
  error = '';

  constructor(private router: Router, private auth3: Auth3Service) {}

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
        const profileEmail = profile['email'] || this.email;
        const userID = profile['userID'] || '';
        const username = (firstName && lastName) ? `${firstName} ${lastName}` : (profileEmail || '');
        const userRole = engineeringID ? 'engineer' : 'user';

        const userData = { username, userRole, firstName, lastName, engineeringID, email: profileEmail, userID };
        try {
          localStorage.setItem('userData', JSON.stringify(userData));
        } catch {}
      } catch (e) {
        console.warn('[LoginPage] getUserProfile failed; proceeding with fallback email only', e);
      }

      try {
        localStorage.setItem('isLoggedIn', 'true');
      } catch {}

      this.router.navigateByUrl('/Dashboard', { replaceUrl: true });
    } catch (err: any) {
      this.error = err?.message || 'Login failed';
      console.error('[LoginPage] login failed', err);
    }
  }
}
