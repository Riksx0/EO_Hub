import { Injectable } from '@angular/core';
import { EveItem } from '../../models/eve-market.model';
import {
  CatalogRepository,
  CatalogTypeRow,
} from '../db/repositories/catalog.repository';
import { CatalogImportService, CatalogProgress } from './catalog-import.service';

export interface CatalogGroup {
  groupId: number;
  name: string;
}

export interface CatalogCategory {
  categoryId: number;
  name: string;
  groups: CatalogGroup[];
}

/** API de lectura del catálogo (SDE). La UI no habla con el repositorio directamente. */
@Injectable({
  providedIn: 'root',
})
export class CatalogService {
  constructor(
    private repo: CatalogRepository,
    private importer: CatalogImportService,
  ) {}

  /** Importa el catálogo si hace falta. Seguro de llamar desde cada página. */
  ensureReady(onProgress?: CatalogProgress): Promise<void> {
    return this.importer.ensure(onProgress);
  }

  async search(query: string, limit = 50): Promise<EveItem[]> {
    await this.ensureReady();
    const rows = await this.repo.search(query, limit);
    return rows.map((row) => this.toItem(row));
  }

  async getItem(typeId: number): Promise<EveItem | null> {
    await this.ensureReady();
    const row = await this.repo.findById(typeId);
    return row ? this.toItem(row) : null;
  }

  async getItems(typeIds: number[]): Promise<EveItem[]> {
    if (typeIds.length === 0) {
      return [];
    }
    await this.ensureReady();
    const rows = await this.repo.findByIds(typeIds);
    const byId = new Map(rows.map((row) => [row.type_id, row]));
    return typeIds.map((typeId) => {
      const row = byId.get(typeId);
      return row
        ? this.toItem(row)
        : {
            typeId,
            name: `Type ${typeId}`,
            categoryName: 'Desconocido',
            groupName: 'Desconocido',
            iconUrl: this.iconUrl(typeId),
          };
    });
  }

  /** Categorías con sus grupos (sin tipos: se piden al expandir). */
  async getCategoryTree(): Promise<CatalogCategory[]> {
    await this.ensureReady();
    const [categories, groups] = await Promise.all([
      this.repo.listCategories(),
      this.repo.listGroups(),
    ]);

    const byCategory = new Map<number, CatalogCategory>();
    for (const category of categories) {
      byCategory.set(category.category_id, {
        categoryId: category.category_id,
        name: category.name,
        groups: [],
      });
    }
    for (const group of groups) {
      if (group.category_id === null) {
        continue;
      }
      byCategory.get(group.category_id)?.groups.push({ groupId: group.group_id, name: group.name });
    }

    return [...byCategory.values()].filter((category) => category.groups.length > 0);
  }

  async getTypesByGroup(groupId: number, limit = 200): Promise<EveItem[]> {
    await this.ensureReady();
    const rows = await this.repo.listTypesByGroup(groupId, limit);
    return rows.map((row) => this.toItem(row));
  }

  async listRecentSearches(limit = 8): Promise<string[]> {
    return this.repo.listRecentSearches(limit);
  }

  async addRecentSearch(query: string): Promise<void> {
    await this.repo.addRecentSearch(query);
  }

  iconUrl(typeId: number, size = 64): string {
    return `https://wsrv.nl/?url=https://images.evetech.net/types/${typeId}/icon?size=${size}&w=${size}`;
  }

  private toItem(row: CatalogTypeRow): EveItem {
    return {
      typeId: row.type_id,
      name: row.name,
      categoryName: row.category_name ?? 'Sin categoría',
      groupName: row.group_name ?? 'Sin grupo',
      iconUrl: this.iconUrl(row.type_id),
    };
  }
}
