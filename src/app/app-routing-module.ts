import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { DashboardPage } from './pages/dashboard-page/dashboard-page';
import { LandingPage } from './pages/landing-page/landing-page';
import { LoginPage } from './pages/login-page/login-page';
import { RegistrationPage } from './pages/registration-page/registration-page';
import { ProfilePage } from './pages/profile-page/profile-page';
import { UserDashboardPage } from './pages/user-dashboard-page/user-dashboard-page';
import { Navbar } from './components/navbar/navbar';
import { ContactPage } from './pages/contact-page/contact-page';
import { AboutUsPage } from './pages/about-us-page/about-us-page';

const routes: Routes = [
  { path: '', component: LandingPage },
  { path: 'Login', component: LoginPage },
  { path: 'Registration', component: RegistrationPage },
  { path: 'Profile', component: ProfilePage },
  { path: 'Dashboard', component: DashboardPage },
  { path: 'UserDashboard', component: UserDashboardPage },
  { path: 'Contact', component: ContactPage },
  { path: 'About', component: AboutUsPage },
  { path: 'Home', component: LandingPage },
  { path: '**', redirectTo: '' } // Redirect errors to landing
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
