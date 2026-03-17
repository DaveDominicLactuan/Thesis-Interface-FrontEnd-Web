import { Component } from '@angular/core';
import { RegistrationMapCoordinates } from '../../components/registration-leaflet-map/registration-leaflet-map';

type AccountType = 'individual' | 'business';

@Component({
  selector: 'app-registration-page',
  standalone: false,
  templateUrl: './registration-page.html',
  styleUrl: './registration-page.scss',
})
export class RegistrationPage {
  selectedAccountType: AccountType = 'individual';
  currentStep: number = 0;

  // Step 1
  email: string = '';
  password: string = '';
  confirmPassword: string = '';
  showPassword: boolean = false;
  showConfirmPassword: boolean = false;

  // Step 2
  firstName: string = '';
  lastName: string = '';
  engineerId: string = '';

  // Step 3
  phoneNumber: string = '';
  officeAddress: string = '';
  officeLocation: RegistrationMapCoordinates | null = null;

  selectAccount(type: AccountType): void {
    this.selectedAccountType = type;
    this.currentStep = 1;
  }

  goBack(): void {
    if (this.currentStep > 0) {
      this.currentStep--;
    }
  }

  proceedToNextStep(): void {
    if (this.currentStep < 3) {
      this.currentStep++;
    }
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  toggleConfirmPasswordVisibility(): void {
    this.showConfirmPassword = !this.showConfirmPassword;
  }

  onOfficeLocationSelected(location: RegistrationMapCoordinates): void {
    this.officeLocation = {
      latitude: location.latitude,
      longitude: location.longitude
    };
  }

  onRegister(): void {
    // Handle final registration submission
  }
}
