import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { Auth3Service } from '../../services/auth3';
import { RegistrationMapCoordinates } from '../../components/registration-leaflet-map/registration-leaflet-map';

type AccountType = 'user' | 'engineer';

@Component({
  selector: 'app-registration-page',
  standalone: false,
  templateUrl: './registration-page.html',
  styleUrl: './registration-page.scss',
})
export class RegistrationPage {
  selectedAccountType: AccountType = 'user';
  selectedRole: 'engineer' | 'user' = 'user';
  private postRegistrationRoute = '/Login';
  currentStep: number = 0;
  isRegistering: boolean = false;
  submitted: boolean = false;
  registrationError: string = '';
  registrationSuccess: string = '';
  showPendingApprovalOverlay: boolean = false;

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

  constructor(private auth3: Auth3Service, private router: Router) {
    this.resolvePostRegistrationRoute();
  }

  selectAccount(type: AccountType): void {
    this.selectedAccountType = type;
    this.selectedRole = type;
    this.clearMessages();
    this.currentStep = 1;
  }

  goBack(): void {
    this.clearMessages();
    this.submitted = false;
    if (this.currentStep > 0) {
      this.currentStep--;
    }
  }

  goToStep(step: number): void {
    const totalSteps = this.getTotalSteps();

    if (step < 0 || step > totalSteps) {
      return;
    }

    this.clearMessages();
    this.submitted = false;
    this.currentStep = step;
  }

  goToPreviousStep(): void {
    if (this.currentStep > 0) {
      this.goToStep(this.currentStep - 1);
    }
  }

  proceedToNextStep(): void {
    this.clearMessages();
    this.submitted = false;

    if (this.currentStep === 1 && !this.validateStep1()) {
      return;
    }

    if (this.currentStep === 2 && !this.validateStep2()) {
      // Determine role based on engineerId
      this.selectedRole = this.engineerId.trim() ? 'engineer' : 'user';
      return;
    }

    if (this.currentStep === 3 && this.isEngineerAccount() && !this.validateStep3()) {
      return;
    }

    if (this.currentStep < this.getTotalSteps()) {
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

  async onRegister(): Promise<void> {
    if (this.isRegistering) {
      return;
    }

    this.submitted = true;
    this.clearMessages();

    if (!this.validateStep1() || !this.validateStep2()) {
      return;
    }

    if (this.isEngineerAccount() && !this.validateStep3()) {
      return;
    }

    // Determine role based on engineerId
    this.selectedRole = this.engineerId.trim() ? 'engineer' : 'user';

    const officeLocation = this.officeLocation;

    const registrationPayload = {
      accountType: this.selectedAccountType,
      email: this.email.trim(),
      firstName: this.firstName.trim(),
      lastName: this.lastName.trim(),
      engineerId: this.engineerId.trim(),
      phoneNumber: this.phoneNumber.trim(),
      officeAddress: this.officeAddress.trim(),
      officeLocation: officeLocation
        ? {
            latitude: officeLocation.latitude,
            longitude: officeLocation.longitude,
          }
        : null,
    };

    console.log('[RegistrationPage] Registration form values:', {
      ...registrationPayload,
      selectedRole: this.selectedRole,
      passwordLength: this.password.length,
      confirmPasswordLength: this.confirmPassword.length,
    });

    this.isRegistering = true;

    try {
      if (this.selectedRole === 'engineer') {
        if (!officeLocation) {
          this.setError('Please select an office location from the map.');
          return;
        }

        const pendingEngineerPayload = {
          email: registrationPayload.email,
          password: this.password,
          firstName: registrationPayload.firstName,
          lastName: registrationPayload.lastName,
          engineerId: registrationPayload.engineerId,
          phoneNumber: registrationPayload.phoneNumber,
          officeAddress: registrationPayload.officeAddress,
          latitude: officeLocation.latitude,
          longitude: officeLocation.longitude,
          accountType: registrationPayload.accountType,
        };

        // Engineer flow: Create pending account
        const pendingAccountId = await this.auth3.createPendingEngineerAccount(pendingEngineerPayload);

        await this.auth3.savePendingOfficeLocation(pendingAccountId, {
          email: pendingEngineerPayload.email,
          firstName: pendingEngineerPayload.firstName,
          lastName: pendingEngineerPayload.lastName,
          engineerId: pendingEngineerPayload.engineerId,
          phoneNumber: pendingEngineerPayload.phoneNumber,
          officeAddress: pendingEngineerPayload.officeAddress,
          latitude: pendingEngineerPayload.latitude,
          longitude: pendingEngineerPayload.longitude,
          accountType: pendingEngineerPayload.accountType,
        });

        this.showPendingApprovalOverlay = true;
        console.log('[RegistrationPage] Engineer account created as pending');
      } else {
        // User flow: Create regular account
        const userCredential = await this.auth3.register(
          registrationPayload.email,
          this.password,
          registrationPayload.firstName,
          registrationPayload.lastName,
          registrationPayload.engineerId,
          registrationPayload.accountType,
          null,
          registrationPayload.phoneNumber
        );

        this.registrationSuccess =
          this.postRegistrationRoute === '/Dashboard'
            ? 'Account created successfully. Redirecting to dashboard...'
            : 'Account created successfully. Redirecting to login...';

        setTimeout(() => {
          this.router.navigateByUrl(this.postRegistrationRoute);
        }, 700);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Registration failed';
      this.registrationError = message;
      console.error('[RegistrationPage] Registration failed:', error);
    } finally {
      this.isRegistering = false;
    }
  }

  closePendingApprovalOverlay(): void {
    this.showPendingApprovalOverlay = false;
    this.router.navigateByUrl(this.postRegistrationRoute);
  }

  private resolvePostRegistrationRoute(): void {
    const navigationState = this.router.getCurrentNavigation()?.extras.state as
      | { returnUrl?: string }
      | undefined;
    const returnUrl = navigationState?.returnUrl ?? history.state?.returnUrl;

    if (returnUrl === '/Dashboard') {
      this.postRegistrationRoute = returnUrl;
    }
  }

  private clearMessages(): void {
    this.registrationError = '';
    this.registrationSuccess = '';
  }

  private setError(message: string): false {
    this.registrationError = message;
    this.registrationSuccess = '';
    return false;
  }

  private validateStep1(): boolean {
    const email = this.email.trim();

    if (!email) {
      return this.setError('Email is required.');
    }

    if (!this.isValidEmail(email)) {
      return this.setError('Please enter a valid email address.');
    }

    if (!this.password) {
      return this.setError('Password is required.');
    }

    if (this.password.length < 6) {
      return this.setError('Password must be at least 6 characters.');
    }

    if (!this.confirmPassword) {
      return this.setError('Please confirm your password.');
    }

    if (this.password !== this.confirmPassword) {
      return this.setError('Passwords do not match.');
    }

    return true;
  }

  private validateStep2(): boolean {
    if (!this.firstName.trim()) {
      return this.setError('First name is required.');
    }

    if (!this.lastName.trim()) {
      return this.setError('Last name is required.');
    }

    if (this.selectedAccountType === 'engineer' && !this.engineerId.trim()) {
      return this.setError('PRC / Engineer ID is required.');
    }

    if (this.isUserAccount() && !this.phoneNumber.trim()) {
      return this.setError('Phone number is required.');
    }

    return true;
  }

  private validateStep3(): boolean {
    if (!this.phoneNumber.trim()) {
      return this.setError('Phone number is required.');
    }

    if (!this.officeAddress.trim()) {
      return this.setError('Office address is required.');
    }

    if (!this.officeLocation) {
      return this.setError('Please select an office location from the map.');
    }

    return true;
  }

  isStep(step: number): boolean {
    return this.currentStep === step;
  }

  canNavigateToStep(step: number): boolean {
    return step >= 0 && step <= this.getTotalSteps();
  }

  isEngineerAccount(): boolean {
    return this.selectedAccountType === 'engineer';
  }

  isUserAccount(): boolean {
    return this.selectedAccountType === 'user';
  }

  getTotalSteps(): number {
    return this.isEngineerAccount() ? 4 : 3;
  }

  private isValidEmail(value: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }
}
