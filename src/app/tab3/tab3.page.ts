import {
  Component,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ViewChild,
  ElementRef,
  ChangeDetectorRef
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButton,
  IonIcon,
  IonSpinner,
  IonSegment,
  IonSegmentButton,
  IonLabel
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  trendingUpOutline,
  trendingDownOutline,
  removeOutline,
  analyticsOutline,
  closeOutline,
  storefrontOutline,
  cloudOfflineOutline
} from 'ionicons/icons';
import { EveMarketService } from '../services/eve-market.service';
import { AuthService } from '../services/auth.service';
import { EveItem, MarketPrice, PriceHistoryPoint } from '../models/eve-market.model';
import { Chart, registerables } from 'chart.js';
import { Subscription } from 'rxjs';

Chart.register(...registerables);

@Component({
  selector: 'app-tab3',
  templateUrl: 'tab3.page.html',
  styleUrls: ['tab3.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonIcon,
    IonSpinner,
    IonSegment,
    IonSegmentButton,
    IonLabel
  ]
})
export class Tab3Page implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('trendCanvas') trendCanvas!: ElementRef<HTMLCanvasElement>;

  analyzerItems: EveItem[] = [];
  selectedItem: EveItem | null = null;
  historyData: PriceHistoryPoint[] = [];
  timeframeDays: number = 30;
  loadingChart: boolean = false;
  historyUnavailable: boolean = false;
  /** ESI no publica serie diaria para este ítem (PLEX se mueve por contratos). */
  seriesMissing: boolean = false;
  /** Precio actual de mercado: reemplaza al promedio cuando no hay serie. */
  currentMarketPrice: MarketPrice | null = null;

  // Métricas de análisis
  priceChangePercent: number = 0;
  currentAveragePrice: number = 0;
  highestPeriodPrice: number = 0;
  lowestPeriodPrice: number = 0;
  trendVerdict: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  trendMessage: string = '';

  private chartInstance: Chart | null = null;
  private sub = new Subscription();

  constructor(
    private marketService: EveMarketService,
    private authService: AuthService,
    private route: ActivatedRoute,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    addIcons({
      trendingUpOutline,
      trendingDownOutline,
      removeOutline,
      analyticsOutline,
      closeOutline,
      storefrontOutline,
      cloudOfflineOutline
    });
  }

  ngOnInit() {
    this.ensureUserData();

    this.sub.add(
      this.marketService.analyzer$.subscribe(items => {
        this.analyzerItems = items;
        if (!this.selectedItem && items.length > 0) {
          this.selectItem(items[0]);
        } else if (this.selectedItem && !items.some(i => i.typeId === this.selectedItem?.typeId)) {
          this.selectItem(items.length > 0 ? items[0] : null);
        }
        this.cdr.detectChanges();
      })
    );

    // Revisar si viene un typeId por query params
    this.sub.add(
      this.route.queryParams.subscribe(async params => {
        if (!params['typeId']) {
          return;
        }
        const tid = Number(params['typeId']);
        const target =
          this.analyzerItems.find(i => i.typeId === tid) ??
          (await this.marketService.getItem(tid));
        if (target) {
          this.selectItem(target);
        }
      })
    );
  }

  ionViewWillEnter() {
    this.ensureUserData();
    if (this.selectedItem && this.historyUnavailable) {
      void this.loadHistoryAndRenderChart();
    }
  }

  private ensureUserData() {
    const user = this.authService.getUser();
    if (user?.username) {
      this.marketService.loadUserData(user.username);
    }
  }

  ngAfterViewInit() {
    if (this.selectedItem) {
      this.loadHistoryAndRenderChart();
    }
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
    this.destroyChart();
  }

  selectItem(item: EveItem | null) {
    this.selectedItem = item;
    if (item) {
      this.loadHistoryAndRenderChart();
    } else {
      this.destroyChart();
    }
    this.cdr.detectChanges();
  }

  onTimeframeChange(event: any) {
    this.timeframeDays = Number(event.detail.value);
    this.loadHistoryAndRenderChart();
  }

  async loadHistoryAndRenderChart() {
    if (!this.selectedItem) return;

    const item = this.selectedItem;
    this.loadingChart = true;
    this.historyUnavailable = false;
    this.seriesMissing = false;
    this.cdr.detectChanges();

    try {
      const result = await this.marketService.getPriceHistory(item.typeId, this.timeframeDays);
      if (this.selectedItem?.typeId !== item.typeId) {
        return;
      }
      this.historyData = result.points;
      this.historyUnavailable = result.points.length === 0;
      this.seriesMissing = result.seriesMissing;
      this.calculateMetrics(result.points);

      if (result.seriesMissing) {
        // PLEX y otros ítems sin serie: mostrar el precio actual en vez de «—».
        this.trendMessage =
          'Sin serie histórica: ESI no publica historial diario de este ítem. Se muestra el precio actual del mercado.';
        this.currentMarketPrice = null;
        try {
          const price = await this.marketService.getMarketPrice(item.typeId);
          if (this.selectedItem?.typeId !== item.typeId) {
            return;
          }
          this.currentMarketPrice = price;
        } catch {
          this.currentMarketPrice = null;
        }
      } else {
        this.currentMarketPrice = null;
      }

      this.loadingChart = false;
      this.cdr.detectChanges();

      if (result.points.length > 0) {
        setTimeout(() => this.renderChart(result.points), 50);
      } else {
        this.destroyChart();
      }
    } catch {
      if (this.selectedItem?.typeId !== item.typeId) {
        return;
      }
      this.historyData = [];
      this.historyUnavailable = true;
      this.seriesMissing = false;
      this.currentMarketPrice = null;
      this.calculateMetrics([]);
      this.loadingChart = false;
      this.destroyChart();
      this.cdr.detectChanges();
    }
  }

  /** Valor de la primera métrica: promedio de la serie o precio actual si falta. */
  get metricPrice(): number {
    if (!this.seriesMissing) {
      return this.currentAveragePrice;
    }
    const price = this.currentMarketPrice;
    return price?.sellMin ?? price?.averagePrice ?? 0;
  }

  get metricLabel(): string {
    if (this.seriesMissing) {
      return this.metricPrice > 0 ? this.formatIsk(this.metricPrice) : '—';
    }
    return this.historyUnavailable ? '—' : this.formatIsk(this.metricPrice);
  }

  calculateMetrics(data: PriceHistoryPoint[]) {
    if (!data || data.length === 0) {
      this.priceChangePercent = 0;
      this.currentAveragePrice = 0;
      this.highestPeriodPrice = 0;
      this.lowestPeriodPrice = 0;
      this.trendVerdict = 'neutral';
      this.trendMessage = 'Sin suficientes datos históricos.';
      return;
    }

    const firstPoint = data[0];
    const lastPoint = data[data.length - 1];

    this.currentAveragePrice = lastPoint.average;

    const highs = data.map(d => d.highest || d.average);
    const lows = data.map(d => d.lowest || d.average);
    this.highestPeriodPrice = Math.max(...highs);
    this.lowestPeriodPrice = Math.min(...lows);

    if (firstPoint.average > 0) {
      this.priceChangePercent = ((lastPoint.average - firstPoint.average) / firstPoint.average) * 100;
    } else {
      this.priceChangePercent = 0;
    }

    if (this.priceChangePercent > 1.5) {
      this.trendVerdict = 'bullish';
      this.trendMessage = `Tendencia ALCISTA (+${this.priceChangePercent.toFixed(1)}%). La demanda en Jita supera la oferta. Probabilidad de que el precio continúe subiendo.`;
    } else if (this.priceChangePercent < -1.5) {
      this.trendVerdict = 'bearish';
      this.trendMessage = `Tendencia BAJISTA (${this.priceChangePercent.toFixed(1)}%). Presión vendedora en The Forge. Probable caída o estabilización de precios.`;
    } else {
      this.trendVerdict = 'neutral';
      this.trendMessage = `Tendencia ESTABLE (${this.priceChangePercent.toFixed(1)}%). Mercado lateral en equilibrio de compra y venta.`;
    }
  }

  renderChart(data: PriceHistoryPoint[]) {
    if (!this.trendCanvas || !this.trendCanvas.nativeElement) return;

    this.destroyChart();

    const ctx = this.trendCanvas.nativeElement.getContext('2d');
    if (!ctx) return;

    const labels = data.map(d => {
      const parts = d.date.split('-');
      return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : d.date;
    });
    const avgPrices = data.map(d => d.average);
    const highPrices = data.map(d => d.highest || d.average);
    const lowPrices = data.map(d => d.lowest || d.average);

    const isPositive = this.priceChangePercent >= 0;
    const accent = this.token('--eo-accent', '#33d6e8');
    const danger = this.token('--eo-danger', '#ff6b6b');
    const ok = this.token('--eo-ok', '#3ddc97');
    const warn = this.token('--eo-warn', '#f4b942');
    const textMuted = this.token('--eo-text-muted', '#8494a8');
    const border = this.token('--eo-border', '#1d2836');
    const surface = this.token('--eo-surface-2', '#101823');
    const mono = this.token('--eo-font-mono', 'monospace');

    const primaryLineColor = isPositive ? accent : danger;
    const gradientFill = ctx.createLinearGradient(0, 0, 0, 240);
    gradientFill.addColorStop(0, this.rgba(primaryLineColor, 0.28));
    gradientFill.addColorStop(1, this.rgba(primaryLineColor, 0));

    this.chartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Promedio',
            data: avgPrices,
            borderColor: primaryLineColor,
            backgroundColor: gradientFill,
            borderWidth: 2,
            fill: true,
            tension: 0.3,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointBackgroundColor: primaryLineColor,
            pointBorderColor: primaryLineColor
          },
          {
            label: 'Máximo',
            data: highPrices,
            borderColor: this.rgba(ok, 0.45),
            borderDash: [4, 4],
            borderWidth: 1,
            fill: false,
            pointRadius: 0
          },
          {
            label: 'Mínimo',
            data: lowPrices,
            borderColor: this.rgba(warn, 0.45),
            borderDash: [4, 4],
            borderWidth: 1,
            fill: false,
            pointRadius: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: {
            display: true,
            labels: {
              color: textMuted,
              boxWidth: 8,
              boxHeight: 8,
              usePointStyle: true,
              font: { size: 10, family: mono }
            }
          },
          tooltip: {
            backgroundColor: surface,
            titleColor: accent,
            bodyColor: this.token('--eo-text', '#e6edf7'),
            borderColor: border,
            borderWidth: 1,
            padding: 10,
            displayColors: false,
            callbacks: {
              label: (context: any) => {
                const val = context.parsed.y;
                return ` ${context.dataset.label}: ${this.formatIsk(val !== null ? val : 0)}`;
              }
            }
          }
        },
        scales: {
          x: {
            border: { color: border },
            grid: {
              color: this.rgba(border, 0.4),
              drawTicks: false
            },
            ticks: {
              color: textMuted,
              font: { size: 9, family: mono },
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: 6
            }
          },
          y: {
            border: { display: false },
            grid: {
              color: this.rgba(border, 0.4),
              drawTicks: false
            },
            ticks: {
              color: textMuted,
              font: { size: 9, family: mono },
              maxTicksLimit: 5,
              callback: (value: any) => this.formatIskShort(Number(value))
            }
          }
        }
      }
    });
  }

  /** Lee un token CSS para que la gráfica use exactamente los mismos colores. */
  private token(name: string, fallback: string): string {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  private rgba(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  private destroyChart() {
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }
  }

  removeFromAnalyzer(item: EveItem, event: Event) {
    event.stopPropagation();
    this.marketService.toggleAnalyzer(item);
    this.cdr.detectChanges();
  }

  isFavorite(typeId?: number): boolean {
    if (!typeId) return false;
    return this.marketService.isFavorite(typeId);
  }

  toggleFavorite(item: EveItem) {
    this.marketService.toggleFavorite(item);
    this.cdr.detectChanges();
  }

  goToMarket() {
    this.router.navigate(['/tabs/tab2']);
  }

  formatIsk(amount?: number | null): string {
    if (amount === undefined || amount === null) return '—';
    if (amount >= 1000000000) {
      return (amount / 1000000000).toFixed(2) + ' B ISK';
    }
    if (amount >= 1000000) {
      return (amount / 1000000).toFixed(2) + ' M ISK';
    }
    if (amount >= 1000) {
      return (amount / 1000).toFixed(2) + ' K ISK';
    }
    return amount.toFixed(2) + ' ISK';
  }

  formatIskShort(amount: number): string {
    if (amount >= 1000000000) return (amount / 1000000000).toFixed(1) + 'B';
    if (amount >= 1000000) return (amount / 1000000).toFixed(1) + 'M';
    if (amount >= 1000) return (amount / 1000).toFixed(0) + 'K';
    return amount.toString();
  }
}
