import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-navbar',
  standalone: false,
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class Navbar {
  constructor(private router: Router) {}

  goToLogin(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.router.navigateByUrl('/Login');
  }

  goToUserDashboard(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
    }

    this.router.navigateByUrl('/UserDashboard');
  }

}
