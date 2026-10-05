import { Component, OnInit, ChangeDetectorRef, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonList,
  IonItem,
  IonLabel,
  IonAvatar,
  IonBadge,
  IonButton,
  IonButtons,
  IonIcon,
  IonSpinner,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonAlert,
  IonInput,
  IonChip,
  ToastController,
  AlertController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  trashOutline,
  createOutline,
  refreshOutline,
  personOutline,
  starOutline,
  star,
  checkmarkCircle,
  alertCircleOutline
} from 'ionicons/icons';
import { EveEsiService } from '../services/eve-esi.service';
import { AuthService } from '../services/auth.service';
import { EveCharacter } from '../models/eve-market.model';

@Component({
  selector: 'app-characters',
  templateUrl: './characters.page.html',
  styleUrls: ['./characters.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonContent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonList,
    IonItem,
    IonLabel,
    IonAvatar,
    IonBadge,
    IonButton,
    IonButtons,
    IonIcon,
    IonSpinner,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonAlert,
    IonInput,
    IonChip,
  ]
})
export class CharactersPage implements OnInit {
  characters: EveCharacter[] = [];
  loading = false;
  appUserId: number = 0;

  // Mensaje desde el callback OAuth
  callbackMsg: string = '';
  callbackError: string = '';

  constructor(
    private esiService: EveEsiService,
    private authService: AuthService,
    private route: ActivatedRoute,
    private toastCtrl: ToastController,
    private alertCtrl: AlertController,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
  ) {
    addIcons({
      addCircleOutline,
      trashOutline,
      createOutline,
      refreshOutline,
      personOutline,
      starOutline,
      star,
      checkmarkCircle,
      alertCircleOutline
    });
  }

  ngOnInit() {
    const user = this.authService.getUser();
    this.appUserId = user?.app_user_id ?? 0;

    // Leer parámetros del callback OAuth (PHP redirige aquí con ?eve_added=1 o ?eve_error=...)
    this.route.queryParams.subscribe(params => {
      if (params['eve_added']) {
        const charName = params['char'] || 'el personaje';
        this.callbackMsg = `✅ ${charName} vinculado correctamente.`;
        this.showToast(`${charName} añadido a tus cuentas`, 'success');
      }
      if (params['eve_error']) {
        this.callbackError = `❌ ${params['eve_error']}`;
        this.showToast(params['eve_error'], 'danger');
      }
    });

    this.loadCharacters();
  }

  loadCharacters() {
    if (!this.appUserId) {
      this.callbackError = 'No se pudo identificar tu usuario. Vuelve a iniciar sesión.';
      return;
    }
    this.loading = true;
    this.cdr.detectChanges();

    this.esiService.getCharacters(this.appUserId).subscribe({
      next: (chars) => {
        this.zone.run(() => {
          this.characters = chars;
          this.loading = false;
          this.cdr.detectChanges();
        });
      },
      error: () => {
        this.zone.run(() => {
          this.loading = false;
          this.cdr.detectChanges();
          this.showToast('Error al cargar personajes', 'danger');
        });
      }
    });
  }

  addAccount() {
    if (!this.appUserId) {
      this.showToast('Inicia sesión primero', 'warning');
      return;
    }
    // Redirige a EVE para autorizar — el callback PHP vuelve aquí
    this.esiService.startOAuthFlow(this.appUserId);
  }

  async confirmDelete(character: EveCharacter) {
    const alert = await this.alertCtrl.create({
      header: 'Desvincular personaje',
      message: `¿Seguro que quieres desvincular a <b>${character.character_name}</b>? Podrás volver a añadirlo cuando quieras.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Desvincular',
          role: 'destructive',
          handler: () => this.deleteCharacter(character),
        }
      ]
    });
    await alert.present();
  }

  deleteCharacter(character: EveCharacter) {
    this.esiService.deleteCharacter(this.appUserId, character.character_id).subscribe(ok => {
      if (ok) {
        this.characters = this.characters.filter(c => c.character_id !== character.character_id);
        this.showToast(`${character.character_name} desvinculado`, 'success');
      } else {
        this.showToast('Error al desvincular', 'danger');
      }
    });
  }

  async editLabel(character: EveCharacter) {
    const alert = await this.alertCtrl.create({
      header: 'Editar etiqueta',
      inputs: [{
        name: 'label',
        type: 'text',
        value: character.account_label,
        placeholder: 'Ej: Main, Alt Miner, PvP...'
      }],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Guardar',
          handler: (data) => {
            const newLabel = data.label?.trim();
            if (!newLabel) return;
            this.esiService.updateLabel(this.appUserId, character.character_id, newLabel).subscribe(ok => {
              if (ok) {
                character.account_label = newLabel;
                this.showToast('Etiqueta actualizada', 'success');
              }
            });
          }
        }
      ]
    });
    await alert.present();
  }

  getLabelColor(label: string): string {
    if (label === 'Main') return 'warning';
    return 'medium';
  }

  isTokenExpired(tokenExpires: string): boolean {
    return new Date(tokenExpires) < new Date();
  }

  private async showToast(message: string, color: 'success' | 'danger' | 'warning') {
    const toast = await this.toastCtrl.create({
      message,
      duration: 3000,
      color,
      position: 'top'
    });
    await toast.present();
  }
}

