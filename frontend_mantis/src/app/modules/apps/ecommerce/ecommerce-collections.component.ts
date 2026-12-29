import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';

import { EcommerceContextService } from 'src/app/core/services/ecommerce-context.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import {
  PublishedProduct,
  CollectionRulesPreviewProduct,
  CollectionRulesPreviewResponse,
  CollectionRuleField,
  CollectionRuleOperator,
  StoreCollection,
  StoreCollectionRule,
  StoreCollectionProduct,
  Storefront,
  StorefrontAdminService
} from 'src/app/core/services/storefront-admin.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

@Component({
  selector: 'app-ecommerce-collections',
  standalone: true,
  imports: [PanelTableDirective, PanelPaginationComponent, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule],
  templateUrl: './ecommerce-collections.component.html',
  styleUrls: ['./ecommerce-shared.component.scss', './ecommerce-collections.component.scss']
})
export class EcommerceCollectionsComponent implements OnInit, OnDestroy {
  private storefrontService = inject(StorefrontAdminService);
  private context = inject(EcommerceContextService);
  private permissions = inject(PermissionService);
  private swal = inject(SweetAlertService);

  loading = false;
  productsLoading = false;
  private productsRequestId = 0;
  saving = false;
  storefronts: Storefront[] = [];
  selectedStorefrontId = '';
  collections: StoreCollection[] = [];
  publishedProducts: PublishedProduct[] = [];
  collectionProducts: StoreCollectionProduct[] = [];
  collectionProductsLoading = false;
  collectionProductsLoadError = '';
  private collectionProductsRequestId = 0;
  rules: StoreCollectionRule[] = [];
  collectionRulesLoading = false;
  collectionRulesLoadError = '';
  private collectionRulesRequestId = 0;
  rulePreviewLoading = false;
  rulePreviewMatchedCount = 0;
  rulePreviewIncludedCount = 0;
  rulePreviewExcludedCount = 0;
  rulePreviewProducts: CollectionRulesPreviewProduct[] = [];
  rulePreviewError = '';
  legacyConversionLoading = false;
  legacyConversionError = '';
  legacyConversionComparison: { index: number; target: 'supplier' | 'brand'; before: CollectionRulesPreviewResponse; after: CollectionRulesPreviewResponse } | null = null;
  private rulePreviewTimer: ReturnType<typeof setTimeout> | null = null;
  private rulePreviewRequestId = 0;
  viewMode: 'list' | 'detail' = 'list';
  showConfigPanel = false;
  showAddProductsModal = false;
  selectedCollectionId = '';
  form: Partial<StoreCollection> = this.createForm();
  collectionSearch = '';
  private appliedSearch = '';
  private collectionRequest = 0;
  private savedForm = '';
  private savedRules = '';
  page = 0;
  readonly pageSize = 25;
  hasNext = false;
  listError = '';
  ruleDraft: StoreCollectionRule = this.createRuleDraft();
  ruleSaving = false;
  readonly ruleFields: Array<{ value: CollectionRuleField; label: string; description: string }> = [
    { value: 'title', label: 'Título', description: 'Nombre visible del producto' },
    { value: 'description', label: 'Descripción', description: 'Descripción del producto' },
    { value: 'supplier', label: 'Proveedor', description: 'Proveedor de abastecimiento asociado' },
    { value: 'brand', label: 'Marca', description: 'Marca del producto' },
    { value: 'product_type', label: 'Tipo de producto', description: 'Tipo configurado en el catálogo' },
    { value: 'category', label: 'Categoría', description: 'Categoría del producto' },
    { value: 'tag', label: 'Etiqueta', description: 'Etiquetas del producto' },
    { value: 'sku', label: 'SKU', description: 'SKU del producto o sus variantes' },
    { value: 'price', label: 'Precio', description: 'Precio publicado' },
    { value: 'inventory', label: 'Inventario', description: 'Existencias disponibles' },
    { value: 'status', label: 'Estado', description: 'Activo o borrador' },
    { value: 'variant_title', label: 'Título de variante', description: 'Nombre de una variante' }
  ];
  readonly existingRuleFields = [
    ...this.ruleFields,
    { value: 'vendor' as const, label: 'Proveedor o marca (heredado)', description: 'Compatibilidad con reglas guardadas antes de separar proveedor y marca' },
  ];
  assignment = { publishedProductId: '', sortOrder: 0 };
  availableSearch = '';
  linkedSearch = '';
  excludedSearch = '';
  availableSlugFilter = '';
  linkedSlugFilter = '';
  availableFeaturedFilter: 'all' | 'featured' | 'regular' = 'all';
  linkedFeaturedFilter: 'all' | 'featured' | 'regular' = 'all';
  availableMinPrice: number | null = null;
  availableMaxPrice: number | null = null;
  linkedMinPrice: number | null = null;
  linkedMaxPrice: number | null = null;
  selectedAvailableProductIds: string[] = [];
  selectedLinkedProductIds: string[] = [];

  get filteredCollections(): StoreCollection[] {
    return this.collections;
  }

  get rulePreviewIsAvailable(): boolean {
    return this.rules.length > 0 && this.rules.every((rule) => String(rule.value || '').trim().length > 0);
  }

  ngOnInit(): void {
    if (!this.permissions.hasPermission('manage_storefront_content')) {
      this.swal.error('Sin permiso', 'No puedes administrar ecommerce.');
      return;
    }
    this.loadData();
  }

  ngOnDestroy(): void {
    if (this.rulePreviewTimer) clearTimeout(this.rulePreviewTimer);
  }

  get selectedCollection(): StoreCollection | null {
    return this.collections.find((item) => item.id === this.selectedCollectionId) || null;
  }

  get linkedProducts(): PublishedProduct[] {
    const linkedIds = new Set(
      this.collectionProducts
        .filter((item) => item.is_active && !item.is_excluded)
        .map((item) => item.published_product_id)
    );
    return this.publishedProducts.filter((item) => linkedIds.has(item.id));
  }

  get excludedProducts(): PublishedProduct[] {
    const excludedIds = new Set(
      this.collectionProducts.filter((item) => item.is_excluded).map((item) => item.published_product_id)
    );
    return this.publishedProducts.filter((item) => excludedIds.has(item.id));
  }

  get availableProducts(): PublishedProduct[] {
    const linkedIds = new Set(this.collectionProducts.map((item) => item.published_product_id));
    return this.publishedProducts.filter((item) => !linkedIds.has(item.id));
  }

  get filteredAvailableProducts(): PublishedProduct[] {
    return this.availableProducts.filter((item) =>
      this.matchesFilters(
        item,
        this.availableSearch,
        this.availableSlugFilter,
        this.availableFeaturedFilter,
        this.availableMinPrice,
        this.availableMaxPrice
      )
    );
  }

  get filteredLinkedProducts(): PublishedProduct[] {
    return this.linkedProducts.filter((item) =>
      this.matchesFilters(
        item,
        this.linkedSearch,
        this.linkedSlugFilter,
        this.linkedFeaturedFilter,
        this.linkedMinPrice,
        this.linkedMaxPrice
      )
    );
  }

  loadData(): void {
    this.loading = true;
    this.storefrontService.getStorefronts().subscribe({
      next: (storefronts) => {
        this.storefronts = storefronts;
        this.selectedStorefrontId = this.context.resolveSelectedStorefront(storefronts);
        this.loadCollections();
      },
      error: (err) => {
        this.loading = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudieron cargar las colecciones.');
      }
    });
  }

  onStorefrontChange(): void {
    this.context.setSelectedStorefrontId(this.selectedStorefrontId);
    this.resetSelection();
    this.page = 0;
    this.collectionSearch = this.appliedSearch = '';
    this.loadCollections();
  }

  loadCollections(): void {
    const request = ++this.collectionRequest;
    this.listError = '';
    if (!this.selectedStorefrontId) {
      this.productsRequestId += 1;
      this.collections = [];
      this.publishedProducts = [];
      this.collectionProducts = [];
      this.productsLoading = false;
      this.loading = false;
      return;
    }
    this.loading = true;
    this.storefrontService.searchCollections(this.selectedStorefrontId, this.appliedSearch, this.page * this.pageSize, this.pageSize + 1).subscribe({
      next: (collections) => {
        if (request !== this.collectionRequest) return;
        this.hasNext = collections.length > this.pageSize;
        this.collections = collections.slice(0, this.pageSize);
        if (this.viewMode === 'list') {
          this.publishedProducts = [];
        }
        this.resetBulkSelection();
        this.loading = false;
      },
      error: (err) => {
        if (request !== this.collectionRequest) return;
        this.loading = false;
        this.listError = err?.error?.detail || 'No se pudieron cargar las colecciones.';
      }
    });
  }

  searchCollections(): void {
    this.appliedSearch = this.collectionSearch.trim();
    this.page = 0;
    this.loadCollections();
  }

  changePage(delta: number): void {
    if (this.loading || this.page + delta < 0 || (delta > 0 && !this.hasNext)) return;
    this.page += delta;
    this.loadCollections();
  }

  openCollection(collectionId: string): void {
    this.collectionProductsRequestId += 1;
    this.collectionRulesRequestId += 1;
    this.selectedCollectionId = collectionId;
    const selected = this.collections.find((item) => item.id === collectionId);
    this.form = selected ? { ...selected } : this.createForm();
    this.savedForm = JSON.stringify(this.form);
    this.savedRules = '[]';
    this.rules = [];
    this.collectionRulesLoading = false;
    this.collectionRulesLoadError = '';
    this.collectionProductsLoading = false;
    this.collectionProductsLoadError = '';
    this.resetRulePreview();
    this.ruleDraft = this.createRuleDraft();
    this.assignment = { publishedProductId: '', sortOrder: 0 };
    this.resetFilters();
    this.resetBulkSelection();
    this.viewMode = 'detail';
    this.showConfigPanel = false;
    this.showAddProductsModal = false;
    if (!collectionId) {
      this.collectionProducts = [];
      return;
    }
    this.loadCollectionProducts(collectionId);
    this.loadCollectionRules(collectionId);
    this.loadPublishedProducts();
  }

  get filteredExcludedProducts(): PublishedProduct[] {
    const query = this.excludedSearch.trim().toLowerCase();
    if (!query) return this.excludedProducts;
    return this.excludedProducts.filter((item) => this.matchesSearch(item, query));
  }

  loadPublishedProducts(): void {
    if (!this.selectedStorefrontId || this.productsLoading) {
      return;
    }
    const requestId = ++this.productsRequestId;
    this.productsLoading = true;
    this.storefrontService.getPublishedProducts(this.selectedStorefrontId).subscribe({
      next: (products) => {
        if (requestId !== this.productsRequestId) {
          return;
        }
        this.publishedProducts = products;
        this.productsLoading = false;
      },
      error: (err) => {
        if (requestId !== this.productsRequestId) {
          return;
        }
        this.publishedProducts = [];
        this.productsLoading = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudieron cargar los productos publicados.');
      }
    });
  }

  loadCollectionRules(collectionId: string): void {
    const requestId = ++this.collectionRulesRequestId;
    this.collectionRulesLoading = true;
    this.collectionRulesLoadError = '';
    this.storefrontService.getCollectionRules(collectionId).subscribe({
      next: (rules) => {
        if (requestId !== this.collectionRulesRequestId || this.selectedCollectionId !== collectionId) return;
        this.rules = rules.map((rule, index) => ({ ...rule, position: index }));
        this.savedRules = JSON.stringify(this.rules);
        this.collectionRulesLoading = false;
        this.scheduleRulePreview(0);
      },
      error: (err) => {
        if (requestId !== this.collectionRulesRequestId || this.selectedCollectionId !== collectionId) return;
        this.collectionRulesLoading = false;
        this.collectionRulesLoadError = err?.error?.detail || 'No se pudieron cargar las reglas de la colección.';
        this.resetRulePreview();
      }
    });
  }

  loadCollectionProducts(collectionId: string): void {
    const requestId = ++this.collectionProductsRequestId;
    this.collectionProductsLoading = true;
    this.collectionProductsLoadError = '';
    this.storefrontService.getCollectionProducts(collectionId).subscribe({
      next: (items) => {
        if (requestId !== this.collectionProductsRequestId || this.selectedCollectionId !== collectionId) return;
        this.collectionProducts = items;
        this.collectionProductsLoading = false;
        this.selectedLinkedProductIds = [];
      },
      error: (err) => {
        if (requestId !== this.collectionProductsRequestId || this.selectedCollectionId !== collectionId) return;
        this.collectionProductsLoading = false;
        this.collectionProductsLoadError = err?.error?.detail || 'No se pudieron cargar los productos de la colección.';
      }
    });
  }

  startNewCollection(): void {
    this.resetSelection();
    this.savedForm = JSON.stringify(this.form);
    this.savedRules = '[]';
    this.rules = [];
    this.ruleDraft = this.createRuleDraft();
    this.resetRulePreview();
    this.viewMode = 'detail';
    this.showConfigPanel = true;
  }

  save(): void {
    if (!this.selectedStorefrontId || this.saving) return;
    if (!this.form.name?.trim() || !this.form.slug?.trim()) {
      this.swal.warning('Datos incompletos', 'Indica el nombre y el identificador de la colección.');
      return;
    }
    if (this.selectedCollectionId && (this.collectionRulesLoading || this.collectionRulesLoadError)) {
      this.swal.warning('Reglas no verificadas', 'Recupera las reglas de la colección antes de guardar para evitar reemplazarlas por una lista incompleta.');
      return;
    }
    this.saving = true;
    const payload = {
      ...this.form,
      storefront_id: this.selectedStorefrontId,
      name: this.form.name?.trim(),
      slug: this.form.slug?.trim()
    };
    const request = this.selectedCollectionId
      ? this.storefrontService.updateCollection(this.selectedCollectionId, payload)
      : this.storefrontService.createCollection(payload);
    request.subscribe({
      next: (collection) => {
        this.selectedCollectionId = collection.id;
        this.form = { ...collection };
        this.viewMode = 'detail';
        this.savedForm = JSON.stringify(this.form);
        this.showConfigPanel = true;
        this.showAddProductsModal = false;
        this.persistRules(collection.id);
      },
      error: (err) => {
        this.saving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudo guardar la coleccion.');
      }
    });
  }

  assign(): void {
    if (!this.selectedCollectionId || !this.assignment.publishedProductId) {
      this.swal.warning('Faltan datos', 'Selecciona coleccion y producto publicado.');
      return;
    }
    this.saving = true;
    this.storefrontService.addProductToCollection(this.selectedCollectionId, {
      published_product_id: this.assignment.publishedProductId,
      sort_order: this.assignment.sortOrder
    }).subscribe({
      next: () => {
        this.saving = false;
        this.swal.success('Producto agregado a la coleccion');
        this.assignment = { publishedProductId: '', sortOrder: 0 };
        this.loadCollectionProducts(this.selectedCollectionId);
      },
      error: (err) => {
        this.saving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudo agregar el producto.');
      }
    });
  }

  openAddProductsModal(): void {
    if (!this.selectedCollectionId) return;
    this.loadPublishedProducts();
    this.availableSearch = '';
    this.availableSlugFilter = '';
    this.availableFeaturedFilter = 'all';
    this.availableMinPrice = null;
    this.availableMaxPrice = null;
    this.selectedAvailableProductIds = [];
    this.assignment.sortOrder = this.nextSortOrder();
    this.showAddProductsModal = true;
  }

  clearAvailableFilters(): void {
    this.availableSearch = '';
    this.availableSlugFilter = '';
    this.availableFeaturedFilter = 'all';
    this.availableMinPrice = null;
    this.availableMaxPrice = null;
  }

  clearLinkedFilters(): void {
    this.linkedSearch = '';
    this.linkedSlugFilter = '';
    this.linkedFeaturedFilter = 'all';
    this.linkedMinPrice = null;
    this.linkedMaxPrice = null;
  }

  addRule(): void {
    const value = String(this.ruleDraft.value || '').trim();
    if (!value) {
      this.swal.warning('Regla incompleta', 'Escribe el valor que debe cumplir el producto.');
      return;
    }
    this.rules = [...this.rules, { ...this.ruleDraft, value, position: this.rules.length }];
    this.ruleDraft = this.createRuleDraft();
    this.scheduleRulePreview();
  }

  removeRule(index: number): void {
    this.rules = this.rules.filter((_, ruleIndex) => ruleIndex !== index).map((rule, position) => ({ ...rule, position }));
    this.scheduleRulePreview();
  }

  availableOperators(field: CollectionRuleField): Array<{ value: CollectionRuleOperator; label: string }> {
    if (field === 'price' || field === 'inventory') {
      return [
        { value: 'equals', label: 'es igual a' },
        { value: 'not_equals', label: 'no es igual a' },
        { value: 'greater_than', label: 'es mayor que' },
        { value: 'less_than', label: 'es menor que' },
        { value: 'greater_or_equal', label: 'es mayor o igual que' },
        { value: 'less_or_equal', label: 'es menor o igual que' }
      ];
    }
    return [
      { value: 'equals', label: 'es igual a' },
      { value: 'not_equals', label: 'no es igual a' },
      { value: 'contains', label: 'contiene' },
      { value: 'not_contains', label: 'no contiene' },
      { value: 'starts_with', label: 'comienza con' },
      { value: 'ends_with', label: 'termina con' }
    ];
  }

  onRuleFieldChange(): void {
    const validOperators = this.availableOperators(this.ruleDraft.field).map((option) => option.value);
    if (!validOperators.includes(this.ruleDraft.operator)) {
      this.ruleDraft = { ...this.ruleDraft, operator: validOperators[0] };
    }
  }

  onExistingRuleFieldChange(rule: StoreCollectionRule): void {
    const validOperators = this.availableOperators(rule.field).map((option) => option.value);
    if (!validOperators.includes(rule.operator)) {
      rule.operator = validOperators[0];
    }
    this.scheduleRulePreview();
  }

  onRuleChanged(): void {
    this.legacyConversionComparison = null;
    this.scheduleRulePreview();
  }

  previewLegacyRuleConversion(index: number, target: 'supplier' | 'brand'): void {
    if (!this.selectedStorefrontId || this.rules[index]?.field !== 'vendor') return;
    const currentRules = this.rules.map((rule, position) => ({ ...rule, position }));
    const proposedRules = currentRules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, field: target } : rule);
    const base = {
      storefront_id: this.selectedStorefrontId,
      collection_id: this.selectedCollectionId || undefined,
      rule_match: this.form.rule_match || 'all',
    };
    this.legacyConversionLoading = true;
    this.legacyConversionError = '';
    this.legacyConversionComparison = null;
    forkJoin({
      before: this.storefrontService.previewCollectionRules({ ...base, rules: currentRules }),
      after: this.storefrontService.previewCollectionRules({ ...base, rules: proposedRules }),
    }).subscribe({
      next: ({ before, after }) => {
        this.legacyConversionLoading = false;
        this.legacyConversionComparison = { index, target, before, after };
      },
      error: (err) => {
        this.legacyConversionLoading = false;
        this.legacyConversionError = err?.error?.detail || 'No se pudo comparar la regla. No se guardaron cambios.';
      },
    });
  }

  confirmLegacyRuleConversion(): void {
    const comparison = this.legacyConversionComparison;
    if (!comparison || this.rules[comparison.index]?.field !== 'vendor') return;
    this.rules = this.rules.map((rule, index) => index === comparison.index ? { ...rule, field: comparison.target } : rule);
    this.legacyConversionComparison = null;
    this.legacyConversionError = '';
    this.scheduleRulePreview(0);
  }

  refreshRulePreview(): void {
    if (!this.selectedStorefrontId || !this.rulePreviewIsAvailable) {
      this.resetRulePreview();
      return;
    }
    if (this.rulePreviewTimer) {
      clearTimeout(this.rulePreviewTimer);
      this.rulePreviewTimer = null;
    }
    const requestId = ++this.rulePreviewRequestId;
    this.rulePreviewLoading = true;
    this.rulePreviewError = '';
    this.storefrontService.previewCollectionRules({
      storefront_id: this.selectedStorefrontId,
      collection_id: this.selectedCollectionId || undefined,
      rule_match: this.form.rule_match || 'all',
      rules: this.rules.map((rule, position) => ({ ...rule, position }))
    }).subscribe({
      next: (preview) => {
        if (requestId !== this.rulePreviewRequestId) return;
        this.rulePreviewLoading = false;
        this.rulePreviewMatchedCount = preview.matched_count;
        this.rulePreviewIncludedCount = preview.included_count;
        this.rulePreviewExcludedCount = preview.excluded_count;
        this.rulePreviewProducts = preview.products;
      },
      error: (err) => {
        if (requestId !== this.rulePreviewRequestId) return;
        this.rulePreviewLoading = false;
        this.rulePreviewError = err?.error?.detail || 'No se pudo calcular la vista previa.';
      }
    });
  }

  ruleFieldLabel(field: CollectionRuleField): string {
    return this.ruleFields.find((option) => option.value === field)?.label || field;
  }

  ruleOperatorLabel(operator: CollectionRuleOperator, field: CollectionRuleField = this.ruleDraft.field): string {
    return this.availableOperators(field).find((option) => option.value === operator)?.label || operator;
  }

  saveRules(): void {
    if (!this.selectedCollectionId || this.collectionRulesLoading || this.collectionRulesLoadError) return;
    this.persistRules(this.selectedCollectionId);
  }

  applyRules(): void {
    if (!this.selectedCollectionId || this.form.collection_mode !== 'automated') return;
    this.ruleSaving = true;
    this.storefrontService.applyCollectionRules(this.selectedCollectionId).subscribe({
      next: (result) => {
        this.savedRules = JSON.stringify(this.rules);
        this.showConfigPanel = false;
        this.ruleSaving = false;
        this.swal.success(
          'Colección actualizada',
          `${result.added_count} agregados, ${result.removed_count} retirados y ${result.excluded_count} excluidos.`
        );
        this.loadCollectionProducts(this.selectedCollectionId);
        this.scheduleRulePreview(0);
      },
      error: (err) => {
        this.ruleSaving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudieron aplicar las reglas.');
      }
    });
  }

  closeAddProductsModal(): void {
    this.showAddProductsModal = false;
    this.availableSearch = '';
    this.availableSlugFilter = '';
    this.availableFeaturedFilter = 'all';
    this.availableMinPrice = null;
    this.availableMaxPrice = null;
    this.selectedAvailableProductIds = [];
  }

  toggleAvailableSelection(productId: string, checked: boolean): void {
    this.selectedAvailableProductIds = checked
      ? Array.from(new Set([...this.selectedAvailableProductIds, productId]))
      : this.selectedAvailableProductIds.filter((id) => id !== productId);
  }

  toggleLinkedSelection(productId: string, checked: boolean): void {
    this.selectedLinkedProductIds = checked
      ? Array.from(new Set([...this.selectedLinkedProductIds, productId]))
      : this.selectedLinkedProductIds.filter((id) => id !== productId);
  }

  toggleSelectAllAvailable(checked: boolean): void {
    const filteredIds = this.filteredAvailableProducts.map((item) => item.id);
    if (checked) {
      this.selectedAvailableProductIds = Array.from(new Set([...this.selectedAvailableProductIds, ...filteredIds]));
      return;
    }
    this.selectedAvailableProductIds = this.selectedAvailableProductIds.filter((id) => !filteredIds.includes(id));
  }

  toggleSelectAllLinked(checked: boolean): void {
    const filteredIds = this.filteredLinkedProducts.map((item) => item.id);
    if (checked) {
      this.selectedLinkedProductIds = Array.from(new Set([...this.selectedLinkedProductIds, ...filteredIds]));
      return;
    }
    this.selectedLinkedProductIds = this.selectedLinkedProductIds.filter((id) => !filteredIds.includes(id));
  }

  isAvailableSelected(productId: string): boolean {
    return this.selectedAvailableProductIds.includes(productId);
  }

  isLinkedSelected(productId: string): boolean {
    return this.selectedLinkedProductIds.includes(productId);
  }

  areAllFilteredAvailableSelected(): boolean {
    return this.filteredAvailableProducts.length > 0 && this.filteredAvailableProducts.every((item) => this.isAvailableSelected(item.id));
  }

  areAllFilteredLinkedSelected(): boolean {
    return this.filteredLinkedProducts.length > 0 && this.filteredLinkedProducts.every((item) => this.isLinkedSelected(item.id));
  }

  addSelectedProducts(): void {
    if (!this.selectedCollectionId || this.selectedAvailableProductIds.length === 0) {
      this.swal.warning('Faltan datos', 'Selecciona al menos un producto para agregar.');
      return;
    }

    const startingSortOrder = Number(this.assignment.sortOrder || this.nextSortOrder());
    const requests = this.selectedAvailableProductIds.map((productId, index) =>
      this.storefrontService.addProductToCollection(this.selectedCollectionId, {
        published_product_id: productId,
        sort_order: startingSortOrder + index
      })
    );

    this.saving = true;
    forkJoin(requests).subscribe({
      next: () => {
        this.saving = false;
        this.swal.success('Productos agregados a la coleccion');
        this.closeAddProductsModal();
        this.loadCollectionProducts(this.selectedCollectionId!);
      },
      error: (err) => {
        this.saving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudieron agregar los productos.');
      }
    });
  }

  removeLinkedProduct(publishedProductId: string): void {
    if (!this.selectedCollectionId) return;
    this.storefrontService.removeProductFromCollection(this.selectedCollectionId, publishedProductId).subscribe({
      next: () => {
        this.swal.success(
          this.form.collection_mode === 'automated' ? 'Producto excluido de la colección automática' : 'Producto eliminado de la colección'
        );
        this.loadCollectionProducts(this.selectedCollectionId);
        this.scheduleRulePreview(0);
      },
      error: (err) => {
        this.swal.error('Error', err?.error?.detail || 'No se pudo eliminar el producto de la coleccion.');
      }
    });
  }

  removeSelectedLinkedProducts(): void {
    if (!this.selectedCollectionId || this.selectedLinkedProductIds.length === 0) {
      this.swal.warning('Sin seleccion', 'Selecciona productos de la coleccion para eliminarlos.');
      return;
    }

    const requests = this.selectedLinkedProductIds.map((productId) =>
      this.storefrontService.removeProductFromCollection(this.selectedCollectionId!, productId)
    );

    this.saving = true;
    forkJoin(requests).subscribe({
      next: () => {
        this.saving = false;
        this.selectedLinkedProductIds = [];
        this.swal.success(
          this.form.collection_mode === 'automated'
            ? 'Productos excluidos de la colección automática'
            : 'Productos eliminados de la colección'
        );
        this.loadCollectionProducts(this.selectedCollectionId!);
        this.scheduleRulePreview(0);
      },
      error: (err) => {
        this.saving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudieron eliminar los productos seleccionados.');
      }
    });
  }

  linkedSortOrder(publishedProductId: string): number {
    return this.collectionProducts.find((item) => item.published_product_id === publishedProductId)?.sort_order || 0;
  }

  productLabel(item: PublishedProduct): string {
    return item.product_name || item.slug;
  }

  priceLabel(item: PublishedProduct): string {
    const base = item.base_price ?? null;
    if (base === null) {
      return 'Sin precio';
    }
    return `Precio ERP ${base}`;
  }

  backToList(): void {
    if (this.saving || this.ruleSaving) return;
    if (JSON.stringify(this.form) !== this.savedForm || JSON.stringify(this.rules) !== this.savedRules || this.ruleDraft.value) {
      this.swal.confirm('¿Salir de la colección?', 'Los cambios sin guardar se perderán.').then(result => {
        if (result.isConfirmed) this.closeDetail();
      });
      return;
    }
    this.closeDetail();
  }

  private closeDetail(): void {
    this.viewMode = 'list';
    this.showConfigPanel = false;
    this.loadCollections();
  }

  toggleConfigPanel(): void {
    this.showConfigPanel = !this.showConfigPanel;
  }

  private resetSelection(): void {
    this.productsRequestId += 1;
    this.productsLoading = false;
    this.selectedCollectionId = '';
    this.form = this.createForm();
    this.collectionProducts = [];
    this.rules = [];
    this.resetRulePreview();
    this.assignment = { publishedProductId: '', sortOrder: 0 };
    this.resetFilters();
    this.resetBulkSelection();
    this.showAddProductsModal = false;
  }

  private matchesSearch(item: PublishedProduct, query: string): boolean {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return true;
    }

    return [item.product_name, item.product_description, item.slug]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(normalized));
  }

  private matchesFilters(
    item: PublishedProduct,
    query: string,
    slugFilter: string,
    featuredFilter: 'all' | 'featured' | 'regular',
    minPrice: number | null,
    maxPrice: number | null
  ): boolean {
    const matchesText = this.matchesSearch(item, query);
    const matchesSlug = !slugFilter.trim() || item.slug.toLowerCase().includes(slugFilter.trim().toLowerCase());
    const matchesFeatured =
      featuredFilter === 'all' ||
      (featuredFilter === 'featured' && item.is_featured) ||
      (featuredFilter === 'regular' && !item.is_featured);

    const price = item.base_price;
    const matchesMinPrice = minPrice === null || (price !== null && price !== undefined && price >= minPrice);
    const matchesMaxPrice = maxPrice === null || (price !== null && price !== undefined && price <= maxPrice);

    return matchesText && matchesSlug && matchesFeatured && matchesMinPrice && matchesMaxPrice;
  }

  private resetFilters(): void {
    this.availableSearch = '';
    this.linkedSearch = '';
    this.excludedSearch = '';
    this.availableSlugFilter = '';
    this.linkedSlugFilter = '';
    this.availableFeaturedFilter = 'all';
    this.linkedFeaturedFilter = 'all';
    this.availableMinPrice = null;
    this.availableMaxPrice = null;
    this.linkedMinPrice = null;
    this.linkedMaxPrice = null;
  }

  private resetBulkSelection(): void {
    this.selectedAvailableProductIds = [];
    this.selectedLinkedProductIds = [];
  }

  private nextSortOrder(): number {
    if (this.collectionProducts.length === 0) {
      return 1;
    }
    return Math.max(...this.collectionProducts.map((item) => item.sort_order || 0)) + 1;
  }

  private createForm(): Partial<StoreCollection> {
    return {
      name: '',
      slug: '',
      description: '',
      image_url: '',
      is_visible: true,
      is_featured: false,
      sort_order: 0,
      collection_mode: 'manual',
      rule_match: 'all'
    };
  }

  private createRuleDraft(): StoreCollectionRule {
    return {
      field: 'title',
      operator: 'contains',
      value: '',
      position: 0
    };
  }

  private persistRules(collectionId: string): void {
    this.ruleSaving = true;
    this.storefrontService.updateCollectionRules(collectionId, {
      collection_mode: this.form.collection_mode || 'manual',
      rule_match: this.form.rule_match || 'all',
      rules: this.rules.map((rule, position) => ({ ...rule, position }))
    }).subscribe({
      next: (result) => {
        this.ruleSaving = false;
        this.saving = false;
        const syncSummary = `${result.added_count} agregado(s), ${result.removed_count} retirado(s) y ${result.excluded_count} excluido(s).`;
        this.swal.success(
          result.added_count > 0 || result.removed_count > 0 || result.excluded_count > 0
            ? `Colección guardada: ${syncSummary}`
            : 'Colección guardada'
        );
        this.loadCollections();
        this.loadCollectionProducts(collectionId);
        this.loadCollectionRules(collectionId);
      },
      error: (err) => {
        this.ruleSaving = false;
        this.saving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudieron guardar las reglas de la colección.');
      }
    });
  }

  restoreExcludedProduct(publishedProductId: string): void {
    if (!this.selectedCollectionId) return;
    this.saving = true;
    this.storefrontService.restoreProductToAutomatedCollection(this.selectedCollectionId, publishedProductId).subscribe({
      next: () => {
        this.saving = false;
        this.swal.success('Producto restaurado', 'Volverá a la colección siempre que todavía cumpla las reglas.');
        this.loadCollectionProducts(this.selectedCollectionId);
        this.scheduleRulePreview(0);
      },
      error: (err) => {
        this.saving = false;
        this.swal.error('Error', err?.error?.detail || 'No se pudo restaurar el producto.');
      }
    });
  }

  private scheduleRulePreview(delay = 350): void {
    if (this.rulePreviewTimer) clearTimeout(this.rulePreviewTimer);
    this.rulePreviewTimer = setTimeout(() => this.refreshRulePreview(), delay);
  }

  private resetRulePreview(): void {
    this.rulePreviewRequestId += 1;
    if (this.rulePreviewTimer) clearTimeout(this.rulePreviewTimer);
    this.rulePreviewTimer = null;
    this.rulePreviewLoading = false;
    this.rulePreviewMatchedCount = 0;
    this.rulePreviewIncludedCount = 0;
    this.rulePreviewExcludedCount = 0;
    this.rulePreviewProducts = [];
    this.rulePreviewError = '';
  }
}
