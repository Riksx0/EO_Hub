import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { addIcons } from 'ionicons';
import {
  checkmarkCircleOutline,
  alertCircleOutline,
  shieldCheckmarkOutline,
} from 'ionicons/icons';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: true,
  imports: [CommonModule, IonContent, IonIcon, IonSpinner],
})
export class LoginPage {
  loading = false;
  errorMsg = '';
  successMsg = '';

  constructor(
    private authService: AuthService,
    private router: Router,
  ) {
    addIcons({ checkmarkCircleOutline, alertCircleOutline, shieldCheckmarkOutline });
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
