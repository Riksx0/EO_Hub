import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonContent, IonCard, IonCardHeader, IonCardTitle, IonCardSubtitle, IonCardContent, IonIcon, IonSpinner } from '@ionic/angular';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { addIcons } from 'ionicons';
import {
  rocketOutline,
  checkmarkCircleOutline,
  alertCircleOutline,
  shieldCheckmarkOutline,
  personOutline,
} from 'ionicons/icons';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: true,
  imports: [CommonModule, IonContent, IonCard, IonCardHeader, IonCardTitle, IonCardSubtitle, IonCardContent, IonIcon, IonSpinner],
})
export class LoginPage {
  loading = false;
  errorMsg = '';
  successMsg = '';

  constructor(
    private authService: AuthService,
    private router: Router,
  ) {
    addIcons({ rocketOutline, checkmarkCircleOutline, alertCircleOutline, shieldCheckmarkOutline, personOutline });
  }

  async login() {
    if (this.loading) {
      return;
    }

    this.loading = true;
    this.errorMsg = '';
    this.successMsg = '';

    try {
      const result = await this.authService.loginWithEve();
      if (result.success) {
        this.successMsg = result.message ?? 'Sesión iniciada.';
        await this.router.navigate(['/']);
      } else {
        this.errorMsg = result.message ?? 'No se pudo iniciar sesión con EVE.';
      }
    } finally {
      this.loading = false;
    }
  }
}
