import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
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
  ToastController,
  AlertController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  trashOutline,
  createOutline,
  refreshOutline,
  personOutline,
  star,
  alertCircleOutline,
} from 'ionicons/icons';
import { AuthService } from '../services/auth.service';
import { CharacterRecord } from '../core/db/repositories/character.repository';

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
  ],
})
export class CharactersPage implements OnInit {
  characters: CharacterRecord[] = [];
  loading = false;
  callbackMsg = '';
  callbackError = '';

  constructor(
    private authService: AuthService,
    private toastCtrl: ToastController,
    private alertCtrl: AlertController,
    private cdr: ChangeDetectorRef,
  ) {
    addIcons({ addCircleOutline, trashOutline, createOutline, refreshOutline, personOutline, star, alertCircleOutline });
  }

  async ngOnInit() {
    await this.authService.restoreSession();
    await this.loadCharacters();
  }

  async loadCharacters() {
    this.loading = true;
    try {
      this.characters = await this.authService.listCharacters();
    } catch (error) {
      console.error('[characters] no se pudieron cargar', error);
      this.callbackError = 'No se pudieron leer los personajes de la base local.';
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async addAccount() {
    this.callbackMsg = '';
    this.callbackError = '';

    const result = await this.authService.loginWithEve();
    if (result.success) {
      this.callbackMsg = result.message ?? 'Personaje vinculado.';
      await this.loadCharacters();
    } else {
      this.callbackError = result.message ?? 'No se pudo vincular el personaje.';
    }
    this.cdr.detectChanges();
  }

  async confirmDelete(character: CharacterRecord) {
    const alert = await this.alertCtrl.create({
      header: 'Desvincular personaje',
      message: `¿Seguro que quieres desvincular a <b>${character.character_name}</b>? Podrás volver a añadirlo cuando quieras.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Desvincular',
          role: 'destructive',
          handler: () => void this.deleteCharacter(character),
        },
      ],
    });
    await alert.present();
  }

  private async deleteCharacter(character: CharacterRecord) {
    try {
      await this.authService.removeCharacter(character.character_id);
      if (!this.authService.isLoggedIn()) {
        return;
      }
      this.characters = this.characters.filter((c) => c.character_id !== character.character_id);
      this.showToast(`${character.character_name} desvinculado`, 'success');
    } catch (error) {
      console.error('[characters] no se pudo desvincular', error);
      this.showToast('Error al desvincular', 'danger');
    }
  }

  async editLabel(character: CharacterRecord) {
    const alert = await this.alertCtrl.create({
      header: 'Editar etiqueta',
      inputs: [
        {
          name: 'label',
          type: 'text',
          value: character.account_label,
          placeholder: 'Ej: Main, Alt Miner, PvP...',
        },
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Guardar',
          handler: (data) => {
            const newLabel = data.label?.trim();
            if (!newLabel) return;
            void this.saveLabel(character, newLabel);
          },
        },
      ],
    });
    await alert.present();
  }

  private async saveLabel(character: CharacterRecord, label: string) {
    try {
      await this.authService.updateCharacterLabel(character.character_id, label);
      character.account_label = label;
      this.showToast('Etiqueta actualizada', 'success');
    } catch (error) {
      console.error('[characters] no se pudo guardar la etiqueta', error);
      this.showToast('Error al guardar la etiqueta', 'danger');
    }
  }

  getPortraitUrl(character: CharacterRecord): string {
    return `https://wsrv.nl/?url=images.evetech.net/characters/${character.character_id}/portrait&w=128&h=128`;
  }

  getLabelColor(label: string): string {
    return label === 'Main' ? 'warning' : 'medium';
  }

  isTokenExpired(tokenExpiresAt: string): boolean {
    return new Date(tokenExpiresAt) < new Date();
  }

  private async showToast(message: string, color: 'success' | 'danger' | 'warning') {
    const toast = await this.toastCtrl.create({ message, duration: 3000, color, position: 'top' });
    await toast.present();
  }
}
