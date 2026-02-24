import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { DashboardPage } from './pages/dashboard-page/dashboard-page';
import { LandingPage } from './pages/landing-page/landing-page';
import { LoginPage } from './pages/login-page/login-page';
import { UserDashboardPage } from './pages/user-dashboard-page/user-dashboard-page';
import { Navbar } from './components/navbar/navbar';

const routes: Routes = [
  { path: '', component: LandingPage },
  { path: 'Login', component: LoginPage },
  { path: 'Dashboard', component: DashboardPage },
  { path: 'UserDashboard', component: UserDashboardPage },
  { path: '**', redirectTo: '' } // Redirect errors to landing
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
