"use client";
import { useState, useEffect, useRef, useCallback, useMemo, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Breadcrumb from "../Common/Breadcrumb";
import CustomSelect from "./CustomSelect";
import CategoryDropdown from "./CategoryDropdown";
import GenderDropdown from "./GenderDropdown";
import PriceDropdown from "./PriceDropdown";
import SizeDropdown from "./SizeDropdown";
import ColorsDropdwon from "./ColorsDropdwon";
import SingleGridItem from "../Shop/SingleGridItem";
import SingleListItem from "../Shop/SingleListItem";
import { Product } from "@/types/product";
import { ShopFilterCategory, ShopFilterFacet, ShopFilterType } from "@/lib/shop-data";
import { toTemplateProduct } from "@/lib/product-view-model";
import { PublicCatalogResponse } from "@/types/storefront";
import { useStorefrontUi } from "@/lib/storefront-ui";
import { isTrustedPreviewMessage } from "@/lib/preview";
import {
  collectionTemplateContent,
  collectionTemplateSection,
  collectionTemplateSectionEnabled,
  normalizeCollectionTemplate,
  CollectionTemplateDocument,
} from "@/lib/collection-template";
import {
  normalizeSearchTemplate,
  searchTemplateContent,
  searchTemplateSection,
  searchTemplateSectionEnabled,
  SearchTemplateDocument,
} from "@/lib/search-template";

const PRODUCTS_PER_BATCH = 12;

function ProductLoadingSkeleton({ list }: { list: boolean }) {
  if (list) {
    return (
      <div className="flex gap-5 rounded-lg bg-white p-4 shadow-1" aria-hidden="true">
        <div className="h-36 w-36 shrink-0 animate-pulse rounded-md bg-gray-2" />
        <div className="flex flex-1 flex-col justify-center gap-3">
          <div className="h-4 w-2/3 animate-pulse rounded bg-gray-2" />
          <div className="h-3 w-1/3 animate-pulse rounded bg-gray-2" />
          <div className="h-5 w-1/4 animate-pulse rounded bg-gray-2" />
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg bg-white shadow-1" aria-hidden="true">
      <div className="aspect-[4/5] animate-pulse bg-gray-2" />
      <div className="space-y-3 p-4">
        <div className="h-4 w-4/5 animate-pulse rounded bg-gray-2" />
        <div className="h-3 w-2/5 animate-pulse rounded bg-gray-2" />
        <div className="h-5 w-1/3 animate-pulse rounded bg-gray-2" />
      </div>
    </div>
  );
}

const ShopWithSidebar = ({
  items,
  categories,
  collections,
  brands,
  productTypes,
  sizes,
  colors,
  selectedCollectionName,
  selectedCollectionDescription,
  collectionSlug,
  collectionTemplate,
  searchTemplate,
  templateKey = "collection",
  breadcrumbPages,
  searchTerm,
  priceRangeMin,
  priceRangeMax,
  minPrice,
  maxPrice,
  activeSort,
  activeCollections,
  activeCategories,
  activeBrands,
  activeTypes,
  activeSizes,
  activeColors,
  totalProducts,
  currentPage,
  hasNextPage,
}: {
  items: Product[];
  categories: ShopFilterCategory[];
  collections: ShopFilterCategory[];
  brands: ShopFilterFacet[];
  productTypes: ShopFilterType[];
  sizes: ShopFilterFacet[];
  colors: ShopFilterFacet[];
  selectedCollectionName?: string;
  selectedCollectionDescription?: string;
  collectionSlug?: string;
  collectionTemplate?: CollectionTemplateDocument;
  searchTemplate?: SearchTemplateDocument;
  templateKey?: "collection" | "search";
  breadcrumbPages?: string[];
  searchTerm?: string;
  priceRangeMin: number;
  priceRangeMax: number;
  minPrice: number;
  maxPrice: number;
  activeSort: string;
  activeCollections: string[];
  activeCategories: string[];
  activeBrands: string[];
  activeTypes: string[];
  activeSizes: string[];
  activeColors: string[];
  totalProducts: number;
  currentPage: number;
  hasNextPage: boolean;
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isNavigating, startNavigation] = useTransition();
  const [optimisticQuery, setOptimisticQuery] = useState<string | null>(null);
  const latestQueryRef = useRef(searchParams.toString());
  const [productStyle, setProductStyle] = useState("grid");
  const [productSidebar, setProductSidebar] = useState(false);
  const mobileFilterTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileFilterPanelRef = useRef<HTMLDivElement>(null);
  const [loadedItems, setLoadedItems] = useState<Product[]>(items);
  const [nextPage, setNextPage] = useState(currentPage + 1);
  const [hasMoreItems, setHasMoreItems] = useState(hasNextPage);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<unknown>(templateKey === "search" ? searchTemplate : collectionTemplate);
  const [previewMode, setPreviewMode] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const { buttonLabels } = useStorefrontUi();
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const batchRequestRef = useRef<AbortController | null>(null);
  const normalizedCatalogTemplate = useMemo(
    () => templateKey === "search" ? normalizeSearchTemplate(previewTemplate) : normalizeCollectionTemplate(previewTemplate),
    [previewTemplate, templateKey],
  );
  const templateContent = templateKey === "search" ? searchTemplateContent(previewTemplate) : collectionTemplateContent(previewTemplate);
  const headerSectionType = templateKey === "search" ? "search_header" as const : "collection_header" as const;
  const filtersSectionType = templateKey === "search" ? "search_filters" as const : "collection_filters" as const;
  const gridSectionType = templateKey === "search" ? "search_grid" as const : "collection_grid" as const;
  const headerSection = templateKey === "search"
    ? searchTemplateSection(previewTemplate, "search_header")
    : collectionTemplateSection(previewTemplate, "collection_header");
  const filtersSection = templateKey === "search"
    ? searchTemplateSection(previewTemplate, "search_filters")
    : collectionTemplateSection(previewTemplate, "collection_filters");
  const gridSection = templateKey === "search"
    ? searchTemplateSection(previewTemplate, "search_grid")
    : collectionTemplateSection(previewTemplate, "collection_grid");
  const headerEnabled = templateKey === "search"
    ? searchTemplateSectionEnabled(previewTemplate, "search_header")
    : collectionTemplateSectionEnabled(previewTemplate, "collection_header");
  const filtersEnabled = templateKey === "search"
    ? searchTemplateSectionEnabled(previewTemplate, "search_filters")
    : collectionTemplateSectionEnabled(previewTemplate, "collection_filters");
  const gridEnabled = templateKey === "search"
    ? searchTemplateSectionEnabled(previewTemplate, "search_grid")
    : collectionTemplateSectionEnabled(previewTemplate, "collection_grid");
  const sectionOrder = (type: string) => {
    const index = normalizedCatalogTemplate.sections.findIndex((section) => section.type === type);
    return index >= 0 ? index : 999;
  };
  const catalogPreviewClass = (sectionId: string) => previewMode
    ? `lumefy-catalog-preview-section ${selectedSectionId === sectionId ? "lumefy-catalog-preview-section--selected" : ""}`
    : "";
  const gridColumns = Number(gridSection.settings["columns"] || 3);
  const gridColumnClass = gridColumns === 4 ? "lg:grid-cols-4" : gridColumns === 2 ? "lg:grid-cols-2" : "lg:grid-cols-3";
  const showSort = filtersSection.settings["show_sort"] !== false;
  const showCount = gridSection.settings["show_count"] !== false;
  const showLayoutToggle = gridSection.settings["show_layout_toggle"] !== false;
  const showFilterChips = filtersSection.settings["show_active_filters"] !== false;
  const showMobileFilterButton = filtersSection.settings["show_mobile_button"] !== false;
  const startProduct = loadedItems.length ? (currentPage - 1) * PRODUCTS_PER_BATCH + 1 : 0;
  const endProduct = loadedItems.length ? startProduct + loadedItems.length - 1 : 0;
  const effectiveSearchParams = useMemo(
    () => new URLSearchParams(optimisticQuery ?? searchParams.toString()),
    [optimisticQuery, searchParams],
  );
  const queryValues = useCallback(
    (key: string) => (effectiveSearchParams.get(key) || "").split(",").map((value) => value.trim()).filter(Boolean),
    [effectiveSearchParams],
  );
  const visibleCategories = queryValues("category");
  const visibleCollections = queryValues("collection");
  const visibleBrands = queryValues("brand");
  const visibleTypes = queryValues("type");
  const visibleSizes = queryValues("size");
  const visibleColors = queryValues("color");
  const activeMinPrice = effectiveSearchParams.get("minPrice");
  const activeMaxPrice = effectiveSearchParams.get("maxPrice");

  useEffect(() => {
    if (optimisticQuery === null) latestQueryRef.current = searchParams.toString();
    if (optimisticQuery !== null && searchParams.toString() === optimisticQuery) {
      setOptimisticQuery(null);
    }
  }, [optimisticQuery, searchParams]);

  const navigateTo = (url: string) => {
    batchRequestRef.current?.abort();
    batchRequestRef.current = null;
    setIsLoadingMore(false);
    setLoadError(null);
    setProductSidebar(false);
    const query = new URL(url, window.location.href).searchParams.toString();
    latestQueryRef.current = query;
    setOptimisticQuery(query);
    startNavigation(() => router.push(url, { scroll: false }));
  };


  // Server navigation replaces the first batch when a filter changes. Reset
  // the client-side list so products from the previous filter never leak into
  // the new result set.
  useEffect(() => {
    batchRequestRef.current?.abort();
    batchRequestRef.current = null;
    setIsLoadingMore(false);
    setLoadedItems(items);
    setNextPage(currentPage + 1);
    setHasMoreItems(hasNextPage);
    setLoadError(null);
  }, [items, currentPage, hasNextPage]);

  useEffect(() => {
    const handleHistory = () => {
      latestQueryRef.current = new URLSearchParams(window.location.search).toString();
      batchRequestRef.current?.abort();
      batchRequestRef.current = null;
      setIsLoadingMore(false);
      setLoadError(null);
      setOptimisticQuery(null);
    };
    window.addEventListener("popstate", handleHistory);
    return () => {
      window.removeEventListener("popstate", handleHistory);
      batchRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setPreviewTemplate(templateKey === "search" ? searchTemplate : collectionTemplate);
  }, [collectionTemplate, searchTemplate, templateKey]);

  useEffect(() => {
    const handlePreviewMessage = (event: MessageEvent) => {
      if (!isTrustedPreviewMessage(event)) return;
      const message = event.data;
      if (!message || message.type !== "lumefy:preview:apply" || message.template !== templateKey) return;
      setPreviewMode(true);
      if (message.document && typeof message.document === "object") {
        setPreviewTemplate(message.document);
      }
      if (typeof message.selectedSectionId === "string") setSelectedSectionId(message.selectedSectionId);
      if (typeof message.selectionMode === "boolean") setSelectionMode(message.selectionMode);
      window.parent.postMessage(
        { type: "lumefy:preview:ack", requestId: message.requestId || null },
        event.origin || "*",
      );
    };

    setPreviewMode(window.parent !== window);
    window.addEventListener("message", handlePreviewMessage);
    if (window.parent !== window) {
      window.parent.postMessage({ type: "lumefy:preview:ready" }, "*");
    }
    return () => window.removeEventListener("message", handlePreviewMessage);
  }, [templateKey]);

  const handlePreviewSectionClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!previewMode) return;
    const target = event.target as HTMLElement;
    const section = target.closest<HTMLElement>("[data-lumefy-catalog-section]");
    if (!section) return;
    if (!selectionMode && target.closest("a,button,input,textarea,select")) return;
    const sectionId = section.dataset.lumefyCatalogSection;
    if (!sectionId) return;
    event.preventDefault();
    event.stopPropagation();
    setSelectedSectionId(sectionId);
    window.parent.postMessage({ type: "lumefy:preview:select", sectionId }, "*");
  };

  const loadNextBatch = useCallback(async () => {
    if (batchRequestRef.current || isLoadingMore || !hasMoreItems || isNavigating || optimisticQuery !== null) return;

    const controller = new AbortController();
    batchRequestRef.current = controller;
    setIsLoadingMore(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams(searchParams.toString());
      const minPrice = params.get("minPrice");
      const maxPrice = params.get("maxPrice");
      params.delete("minPrice");
      params.delete("maxPrice");
      if (minPrice) params.set("min_price", minPrice);
      if (maxPrice) params.set("max_price", maxPrice);
      // Collection pages encode the collection in the pathname, not in the
      // query string. Preserve it for every incremental request so a later
      // batch cannot fall back to the complete storefront catalog.
      if (templateKey === "collection" && collectionSlug) {
        params.set("collection", collectionSlug);
      }
      params.set("page", String(nextPage));
      params.set("page_size", String(PRODUCTS_PER_BATCH));
      params.set("include_facets", "false");

      const response = await fetch(`/storefront-api/products?${params.toString()}`, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error("No se pudo cargar la siguiente tanda de productos");
      }

      const catalog = (await response.json()) as PublicCatalogResponse;
      if (controller.signal.aborted || batchRequestRef.current !== controller) return;
      const nextItems = catalog.items.map(toTemplateProduct);
      setLoadedItems((previous) => {
        const knownIds = new Set(previous.map((item) => item.publishedProductId || String(item.id)));
        return [...previous, ...nextItems.filter((item) => !knownIds.has(item.publishedProductId || String(item.id)))];
      });
      setNextPage((catalog.current_page || nextPage) + 1);
      setHasMoreItems(
        Boolean(nextItems.length) && (catalog.current_page || nextPage) < (catalog.total_pages || nextPage),
      );
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "No se pudo cargar el catálogo");
    } finally {
      if (batchRequestRef.current === controller) {
        batchRequestRef.current = null;
        setIsLoadingMore(false);
      }
    }
  }, [collectionSlug, hasMoreItems, isLoadingMore, isNavigating, optimisticQuery, nextPage, searchParams, templateKey]);

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasMoreItems || loadError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadNextBatch();
      },
      { rootMargin: "720px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMoreItems, loadNextBatch, loadError]);

  const options = [
    { label: "Más recientes", value: "latest" },
    { label: "Más vendidos", value: "best-selling" },
    { label: "Precio: menor a mayor", value: "price-low" },
    { label: "Precio: mayor a menor", value: "price-high" },
    { label: "Más antiguos", value: "oldest" },
  ];

  const toggleMultiFilter = (key: string, value?: string) => {
    const params = new URLSearchParams(latestQueryRef.current);
    if (!value) {
      params.delete(key);
      navigateTo(`${pathname}?${params.toString()}`);
      return;
    }

    const current = (params.get(key) || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const next = current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value];

    if (next.length) {
      params.set(key, next.join(","));
    } else {
      params.delete(key);
    }
    params.delete("page");

    navigateTo(`${pathname}?${params.toString()}`);
  };

  const updateFilters = (entries: Record<string, string | undefined>) => {
    const params = new URLSearchParams(latestQueryRef.current);
    for (const [key, value] of Object.entries(entries)) {
      if (!value) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    params.delete("page");
    navigateTo(`${pathname}?${params.toString()}`);
  };

  const removeFilterValue = (key: string, value?: string) => {
    const params = new URLSearchParams(latestQueryRef.current);
    if (!value) {
      params.delete(key);
    } else {
      const next = (params.get(key) || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
        .filter((item) => item !== value);

      if (next.length) {
        params.set(key, next.join(","));
      } else {
        params.delete(key);
      }
    }
    params.delete("page");
    navigateTo(`${pathname}?${params.toString()}`);
  };

  const clearAllFilters = () => {
    const params = new URLSearchParams(effectiveSearchParams.toString());
    ["collection", "category", "brand", "type", "size", "color", "minPrice", "maxPrice", "page"].forEach((key) =>
      params.delete(key),
    );
    navigateTo(`${pathname}?${params.toString()}`);
  };

  const removePriceFilter = () => {
    const params = new URLSearchParams(effectiveSearchParams.toString());
    params.delete("minPrice");
    params.delete("maxPrice");
    params.delete("page");
    navigateTo(`${pathname}?${params.toString()}`);
  };

  const categoryLabelMap = new Map(categories.map((item) => [item.slug, item.name]));
  const collectionLabelMap = new Map(collections.map((item) => [item.slug, item.name]));
  const brandLabelMap = new Map(brands.map((item) => [item.value.toLowerCase(), item.value]));
  const typeLabelMap = new Map(productTypes.map((item) => [item.value, item.name]));
  const activeFilterChips = [
    ...visibleCategories.map((value) => ({
      key: `category:${value}`,
      label: categoryLabelMap.get(value) || value,
      filter: "category", value,
    })),
    ...visibleCollections.map((value) => ({
      key: `collection:${value}`,
      label: collectionLabelMap.get(value) || value,
      filter: "collection", value,
    })),
    ...visibleBrands.map((value) => ({
      key: `brand:${value}`,
      label: brandLabelMap.get(value.toLowerCase()) || value,
      filter: "brand", value,
    })),
    ...visibleTypes.map((value) => ({
      key: `type:${value}`,
      label: typeLabelMap.get(value) || value,
      filter: "type", value,
    })),
    ...visibleSizes.map((value) => ({
      key: `size:${value}`,
      label: `Talla ${value}`,
      filter: "size", value,
    })),
    ...visibleColors.map((value) => ({
      key: `color:${value}`,
      label: `Color ${value}`,
      filter: "color", value,
    })),
    ...(activeMinPrice || activeMaxPrice
      ? [
          {
            key: "price",
            label: `Precio ${activeMinPrice || "0"} - ${activeMaxPrice || "max"}`,
            filter: "price", value: "",
          },
        ]
      : []),
  ];

  useEffect(() => {
    // Keep the page still while the mobile filter drawer is open.
    const previousOverflow = document.body.style.overflow;
    const mobileTrigger = mobileFilterTriggerRef.current;
    document.body.style.overflow = productSidebar ? "hidden" : "";

    // Closing the drawer while clicking outside it also supports touch devices.
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".sidebar-content")) {
        setProductSidebar(false);
      }
    }

    if (productSidebar) {
      document.addEventListener("mousedown", handleClickOutside);
      const closeButton = document.querySelector<HTMLButtonElement>(".sidebar-content button[aria-label='Cerrar filtros']");
      (closeButton || mobileFilterPanelRef.current)?.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && productSidebar) setProductSidebar(false);
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (productSidebar) mobileTrigger?.focus();
    };
  }, [productSidebar]);

  return (
    <>
      <Breadcrumb
        title={
          searchTerm?.trim()
            ? `Búsqueda: ${searchTerm}`
            : templateContent.breadcrumb_title || selectedCollectionName || "Todos los productos"
        }
        pages={breadcrumbPages || ["Productos"]}
        hideTitle
      />
      <section className={`overflow-hidden relative pb-20 pt-5 lg:pt-20 xl:pt-28 bg-[#f3f4f6] ${previewMode && selectionMode ? "lumefy-preview--selecting" : ""}`}>
        <div className="max-w-[1170px] w-full mx-auto px-4 sm:px-8 xl:px-0">
          <div className="flex gap-7.5">
            {/* <!-- Sidebar Start --> */}
            <div
              className={`sidebar-content ${catalogPreviewClass(filtersSection.id)} fixed xl:z-1 z-9999 left-0 top-0 xl:visible xl:pointer-events-auto xl:translate-x-0 xl:static max-w-[310px] xl:max-w-[270px] w-full ease-out duration-200 ${
                productSidebar
                  ? "visible pointer-events-auto translate-x-0 bg-white p-5 h-screen overflow-y-auto"
                  : "invisible pointer-events-none -translate-x-full"
              }`}
              ref={mobileFilterPanelRef}
              tabIndex={productSidebar ? -1 : undefined}
              role={productSidebar ? "dialog" : undefined}
              aria-modal={productSidebar ? true : undefined}
              aria-label={productSidebar ? "Filtros del catálogo" : undefined}
              data-lumefy-catalog-section={previewMode ? filtersSectionType : undefined}
              style={{
                display: filtersEnabled ? undefined : "none",
              }}
              onClick={previewMode ? handlePreviewSectionClick : undefined}
            >
              <div className="mb-5 flex items-center justify-between xl:hidden">
                <p className="font-medium text-dark">{templateContent.filters_label}</p>
                <button
                  type="button"
                  aria-label="Cerrar filtros"
                  onClick={() => setProductSidebar(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-gray-3 text-dark-4 hover:border-dark hover:text-dark"
                >
                  <span aria-hidden="true" className="text-xl leading-none">x</span>
                </button>
              </div>
              <form onSubmit={(e) => e.preventDefault()}>
                <div className="flex flex-col gap-6">
                  {/* <!-- filter box --> */}
                  <div className="bg-white shadow-1 rounded-lg py-4 px-5">
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        className="text-sm font-medium text-blue"
                        onClick={() =>
                          navigateTo(
                            searchTerm?.trim()
                              ? `${pathname}?q=${encodeURIComponent(searchTerm)}`
                              : pathname,
                          )
                        }
                      >
                        Limpiar filtros
                      </button>
                    </div>
                  </div>

                  {/* <!-- category box --> */}
                  <CategoryDropdown
                    categories={categories.map((category) => ({
                      ...category,
                      isRefined: visibleCategories.includes(category.slug),
                    }))}
                    onSelect={(slug) => toggleMultiFilter("category", slug)}
                  />

                  {!!collections.length && (
                    <CategoryDropdown
                      title="Colecciones"
                      allLabel="Todas las colecciones"
                      categories={collections.map((collection) => ({
                        ...collection,
                        isRefined: visibleCollections.includes(collection.slug),
                      }))}
                      onSelect={(slug) => toggleMultiFilter("collection", slug)}
                    />
                  )}

                  {!!brands.length && (
                    <CategoryDropdown
                      title="Marca"
                      allLabel="Todas las marcas"
                      categories={brands.map((brand) => ({
                        name: brand.value,
                        slug: brand.value,
                        products: brand.products,
                        isRefined: visibleBrands.includes(brand.value),
                      }))}
                      onSelect={(value) => toggleMultiFilter("brand", value)}
                    />
                  )}

                  <GenderDropdown
                    types={productTypes.map((type) => ({
                      ...type,
                      isRefined: visibleTypes.includes(type.value),
                    }))}
                    onSelect={(value) => toggleMultiFilter("type", value)}
                  />

                  {!!sizes.length && (
                    <SizeDropdown
                      sizes={sizes}
                      activeSize={visibleSizes}
                      onSelect={(value) => toggleMultiFilter("size", value)}
                    />
                  )}

                  {!!colors.length && (
                    <ColorsDropdwon
                      colors={colors}
                      activeColor={visibleColors}
                      onSelect={(value) => toggleMultiFilter("color", value)}
                    />
                  )}

                  {/* // <!-- price range box --> */}
                  <PriceDropdown
                    min={priceRangeMin}
                    max={Math.max(priceRangeMax, priceRangeMin + 1)}
                    selectedMin={activeMinPrice ? Number(activeMinPrice) : minPrice}
                    selectedMax={activeMaxPrice ? Number(activeMaxPrice) : maxPrice}
                    onApply={(nextMin, nextMax) =>
                      updateFilters({
                        minPrice: String(nextMin),
                        maxPrice: String(nextMax),
                      })
                    }
                  />
                </div>
              </form>
            </div>
            {/* // <!-- Sidebar End --> */}

            {productSidebar ? (
              <button
                type="button"
                aria-label="Cerrar filtros"
                onClick={() => setProductSidebar(false)}
                className="fixed inset-0 z-[9998] bg-dark/40 xl:hidden"
              />
            ) : null}

            {/* // <!-- Content Start --> */}
            <div className="catalog-template-content xl:max-w-[870px] w-full">
              {templateKey === "collection" && !previewMode ? (
                <div className="sr-only">
                  <h1>{selectedCollectionName || "Todos los productos"}</h1>
                  {selectedCollectionDescription ? <p>{selectedCollectionDescription}</p> : null}
                </div>
              ) : templateKey !== "search" && headerEnabled ? (
                <div
                  className={`${catalogPreviewClass(headerSection.id)} mb-6 rounded-lg bg-white px-6 py-7 shadow-1 sm:px-8 sm:py-9`}
                  data-lumefy-catalog-section={previewMode ? headerSectionType : undefined}
                  onClick={previewMode ? handlePreviewSectionClick : undefined}
                  style={{ order: sectionOrder(headerSectionType), textAlign: headerSection.settings["alignment"] === "center" ? "center" : "left" }}
                >
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-blue">
                    {templateContent.breadcrumb_title}
                  </p>
                  <h1 className="font-semibold text-3xl text-dark sm:text-4xl">
                    {selectedCollectionName || "Todos los productos"}
                  </h1>
                  {selectedCollectionDescription && headerSection.settings["show_description"] !== false ? (
                    <p className="mt-3 max-w-2xl text-dark-4" style={{ marginRight: headerSection.settings["alignment"] === "center" ? "auto" : undefined, marginLeft: headerSection.settings["alignment"] === "center" ? "auto" : undefined }}>
                      {selectedCollectionDescription}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {filtersEnabled && showFilterChips && !!activeFilterChips.length && (
                <div className="mb-4 rounded-lg border border-gray-3 bg-white px-3 py-3 shadow-1 sm:px-4">
                  <div className="mb-2 flex items-center justify-between gap-3 sm:mb-3">
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-dark-4">
                      Filtros activos
                    </p>
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="shrink-0 text-xs font-medium text-dark-4 underline-offset-4 transition hover:text-dark hover:underline sm:text-sm"
                    >
                      {templateContent.clear_filters_label || buttonLabels.clearFilters}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => chip.filter === "price" ? removePriceFilter() : removeFilterValue(chip.filter, chip.value)}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gray-3 bg-gray-1 px-2.5 py-1 text-xs font-medium text-dark transition hover:border-dark hover:bg-white sm:px-3 sm:py-1.5 sm:text-sm"
                    >
                      <span className="truncate">{chip.label}</span>
                      <span className="text-sm leading-none text-dark-4 sm:text-base">x</span>
                    </button>
                  ))}
                  </div>
                </div>
              )}

              <div
                className={`${catalogPreviewClass(gridSection.id)} rounded-lg bg-white shadow-1 pl-3 pr-2.5 py-2.5 mb-6`}
                data-lumefy-catalog-section={previewMode ? gridSectionType : undefined}
                onClick={previewMode ? handlePreviewSectionClick : undefined}
                style={{ display: gridEnabled ? undefined : "none", order: sectionOrder(gridSectionType) }}
              >
                <div className="flex items-center justify-between">
                  {/* <!-- top bar left --> */}
                  <div className="flex flex-wrap items-center gap-4">
                    {showSort ? (
                      <div className="flex items-center gap-2">
                        <span className="hidden text-sm text-dark-4 sm:inline">{templateContent.sort_label}</span>
                        <CustomSelect
                          options={options}
                          value={activeSort}
                          onChange={(value) => updateFilters({ sort: value })}
                        />
                      </div>
                    ) : null}

                    {showCount ? (
                      <p>
                        Mostrando{" "}
                        <span className="text-dark">
                          {totalProducts === 0 ? 0 : startProduct}-{endProduct}
                        </span>{" "}
                        de <span className="text-dark">{totalProducts}</span> {totalProducts === 1 ? "producto" : "productos"}
                      </p>
                    ) : null}
                  </div>

                  {/* <!-- top bar right --> */}
                  {showLayoutToggle ? <div className="flex items-center gap-2.5">
                    <button
                      onClick={() => setProductStyle("grid")}
                      aria-label="button for product grid tab"
                      className={`${
                        productStyle === "grid"
                          ? "bg-blue border-blue text-white"
                          : "text-dark bg-gray-1 border-gray-3"
                      } flex items-center justify-center w-10.5 h-9 rounded-[5px] border ease-out duration-200 hover:bg-blue hover:border-blue hover:text-white`}
                    >
                      <svg
                        className="fill-current"
                        width="18"
                        height="18"
                        viewBox="0 0 18 18"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M4.836 1.3125C4.16215 1.31248 3.60022 1.31246 3.15414 1.37244C2.6833 1.43574 2.2582 1.57499 1.91659 1.91659C1.57499 2.2582 1.43574 2.6833 1.37244 3.15414C1.31246 3.60022 1.31248 4.16213 1.3125 4.83598V4.914C1.31248 5.58785 1.31246 6.14978 1.37244 6.59586C1.43574 7.06671 1.57499 7.49181 1.91659 7.83341C2.2582 8.17501 2.6833 8.31427 3.15414 8.37757C3.60022 8.43754 4.16213 8.43752 4.83598 8.4375H4.914C5.58785 8.43752 6.14978 8.43754 6.59586 8.37757C7.06671 8.31427 7.49181 8.17501 7.83341 7.83341C8.17501 7.49181 8.31427 7.06671 8.37757 6.59586C8.43754 6.14978 8.43752 5.58787 8.4375 4.91402V4.83601C8.43752 4.16216 8.43754 3.60022 8.37757 3.15414C8.31427 2.6833 8.17501 2.2582 7.83341 1.91659C7.49181 1.57499 7.06671 1.43574 6.59586 1.37244C6.14978 1.31246 5.58787 1.31248 4.91402 1.3125H4.836ZM2.71209 2.71209C2.80983 2.61435 2.95795 2.53394 3.30405 2.4874C3.66632 2.4387 4.15199 2.4375 4.875 2.4375C5.59801 2.4375 6.08368 2.4387 6.44596 2.4874C6.79205 2.53394 6.94018 2.61435 7.03791 2.71209C7.13565 2.80983 7.21607 2.95795 7.2626 3.30405C7.31131 3.66632 7.3125 4.15199 7.3125 4.875C7.3125 5.59801 7.31131 6.08368 7.2626 6.44596C7.21607 6.79205 7.13565 6.94018 7.03791 7.03791C6.94018 7.13565 6.79205 7.21607 6.44596 7.2626C6.08368 7.31131 5.59801 7.3125 4.875 7.3125C4.15199 7.3125 3.66632 7.31131 3.30405 7.2626C2.95795 7.21607 2.80983 7.13565 2.71209 7.03791C2.61435 6.94018 2.53394 6.79205 2.4874 6.44596C2.4387 6.08368 2.4375 5.59801 2.4375 4.875C2.4375 4.15199 2.4387 3.66632 2.4874 3.30405C2.53394 2.95795 2.61435 2.80983 2.71209 2.71209Z"
                          fill=""
                        />
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M13.086 9.5625C12.4121 9.56248 11.8502 9.56246 11.4041 9.62244C10.9333 9.68574 10.5082 9.82499 10.1666 10.1666C9.82499 10.5082 9.68574 10.9333 9.62244 11.4041C9.56246 11.8502 9.56248 12.4121 9.5625 13.086V13.164C9.56248 13.8379 9.56246 14.3998 9.62244 14.8459C9.68574 15.3167 9.82499 15.7418 10.1666 16.0834C10.5082 16.425 10.9333 16.5643 11.4041 16.6276C11.8502 16.6875 12.4121 16.6875 13.0859 16.6875H13.164C13.8378 16.6875 14.3998 16.6875 14.8459 16.6276C15.3167 16.5643 15.7418 16.425 16.0834 16.0834C16.425 15.7418 16.5643 15.3167 16.6276 14.8459C16.6875 14.3998 16.6875 13.8379 16.6875 13.1641V13.086C16.6875 12.4122 16.6875 11.8502 16.6276 11.4041C16.5643 10.9333 16.425 10.5082 16.0834 10.1666C15.7418 9.82499 15.3167 9.68574 14.8459 9.62244C14.3998 9.56246 13.8379 9.56248 13.164 9.5625H13.086ZM10.9621 10.9621C11.0598 10.8644 11.208 10.7839 11.554 10.7374C11.9163 10.6887 12.402 10.6875 13.125 10.6875C13.848 10.6875 14.3337 10.6887 14.696 10.7374C15.0421 10.7839 15.1902 10.8644 15.2879 10.9621C15.3857 11.0598 15.4661 11.208 15.5126 11.554C15.5613 11.9163 15.5625 12.402 15.5625 13.125C15.5625 13.848 15.5613 14.3337 15.5126 14.696C15.4661 15.0421 15.3857 15.1902 15.2879 15.2879C15.1902 15.3857 15.0421 15.4661 14.696 15.5126C14.3337 15.5613 13.848 15.5625 13.125 15.5625C12.402 15.5625 11.9163 15.5613 11.554 15.5126C11.208 15.4661 11.0598 15.3857 10.9621 15.2879C10.8644 15.1902 10.7839 15.0421 10.7374 14.696C10.6887 14.3337 10.6875 13.848 10.6875 13.125C10.6875 12.402 10.6887 11.9163 10.7374 11.554C10.7839 11.208 10.8644 11.0598 10.9621 10.9621Z"
                          fill=""
                        />
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M4.836 9.5625H4.914C5.58786 9.56248 6.14978 9.56246 6.59586 9.62244C7.06671 9.68574 7.49181 9.82499 7.83341 10.1666C8.17501 10.5082 8.31427 10.9333 8.37757 11.4041C8.43754 11.8502 8.43752 12.4121 8.4375 13.086V13.164C8.43752 13.8378 8.43754 14.3998 8.37757 14.8459C8.31427 15.3167 8.17501 15.7418 7.83341 16.0834C7.49181 16.425 7.06671 16.5643 6.59586 16.6276C6.14979 16.6875 5.58789 16.6875 4.91405 16.6875H4.83601C4.16217 16.6875 3.60022 16.6875 3.15414 16.6276C2.6833 16.5643 2.2582 16.425 1.91659 16.0834C1.57499 15.7418 1.43574 15.3167 1.37244 14.8459C1.31246 14.3998 1.31248 13.8379 1.3125 13.164V13.086C1.31248 12.4122 1.31246 11.8502 1.37244 11.4041C1.43574 10.9333 1.57499 10.5082 1.91659 10.1666C2.2582 9.82499 2.6833 9.68574 3.15414 9.62244C3.60023 9.56246 4.16214 9.56248 4.836 9.5625ZM3.30405 10.7374C2.95795 10.7839 2.80983 10.8644 2.71209 10.9621C2.61435 11.0598 2.53394 11.208 2.4874 11.554C2.4387 11.9163 2.4375 12.402 2.4375 13.125C2.4375 13.848 2.4387 14.3337 2.4874 14.696C2.53394 15.0421 2.61435 15.1902 2.71209 15.2879C2.80983 15.3857 2.95795 15.4661 3.30405 15.5126C3.66632 15.5613 4.15199 15.5625 4.875 15.5625C5.59801 15.5625 6.08368 15.5613 6.44596 15.5126C6.79205 15.4661 6.94018 15.3857 7.03791 15.2879C7.13565 15.1902 7.21607 15.0421 7.2626 14.696C7.31131 14.3337 7.3125 13.848 7.3125 13.125C7.3125 12.402 7.31131 11.9163 7.2626 11.554C7.21607 11.208 7.13565 11.0598 7.03791 10.9621C6.94018 10.8644 6.79205 10.7839 6.44596 10.7374C6.08368 10.6887 5.59801 10.6875 4.875 10.6875C4.15199 10.6875 3.66632 10.6887 3.30405 10.7374Z"
                          fill=""
                        />
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M13.086 1.3125C12.4122 1.31248 11.8502 1.31246 11.4041 1.37244C10.9333 1.43574 10.5082 1.57499 10.1666 1.91659C9.82499 2.2582 9.68574 2.6833 9.62244 3.15414C9.56246 3.60023 9.56248 4.16214 9.5625 4.836V4.914C9.56248 5.58786 9.56246 6.14978 9.62244 6.59586C9.68574 7.06671 9.82499 7.49181 10.1666 7.83341C10.5082 8.17501 10.9333 8.31427 11.4041 8.37757C11.8502 8.43754 12.4121 8.43752 13.086 8.4375H13.164C13.8378 8.43752 14.3998 8.43754 14.8459 8.37757C15.3167 8.31427 15.7418 8.17501 16.0834 7.83341C16.425 7.49181 16.5643 7.06671 16.6276 6.59586C16.6875 6.14978 16.6875 5.58787 16.6875 4.91402V4.83601C16.6875 4.16216 16.6875 3.60022 16.6276 3.15414C16.5643 2.6833 16.425 2.2582 16.0834 1.91659C15.7418 1.57499 15.3167 1.43574 14.8459 1.37244C14.3998 1.31246 13.8379 1.31248 13.164 1.3125H13.086ZM10.9621 2.71209C11.0598 2.61435 11.208 2.53394 11.554 2.4874C11.9163 2.4387 12.402 2.4375 13.125 2.4375C13.848 2.4375 14.3337 2.4387 14.696 2.4874C15.0421 2.53394 15.1902 2.61435 15.2879 2.71209C15.3857 2.80983 15.4661 2.95795 15.5126 3.30405C15.5613 3.66632 15.5625 4.15199 15.5625 4.875C15.5625 5.59801 15.5613 6.08368 15.5126 6.44596C15.4661 6.79205 15.3857 6.94018 15.2879 7.03791C15.1902 7.13565 15.0421 7.21607 14.696 7.2626C14.3337 7.31131 13.848 7.3125 13.125 7.3125C12.402 7.3125 11.9163 7.31131 11.554 7.2626C11.208 7.21607 11.0598 7.13565 10.9621 7.03791C10.8644 6.94018 10.7839 6.79205 10.7374 6.44596C10.6887 6.08368 10.6875 5.59801 10.6875 4.875C10.6875 4.15199 10.6887 3.66632 10.7374 3.30405C10.7839 2.95795 10.8644 2.80983 10.9621 2.71209Z"
                          fill=""
                        />
                      </svg>
                    </button>

                    <button
                      onClick={() => setProductStyle("list")}
                      aria-label="button for product list tab"
                      className={`${
                        productStyle === "list"
                          ? "bg-blue border-blue text-white"
                          : "text-dark bg-gray-1 border-gray-3"
                      } flex items-center justify-center w-10.5 h-9 rounded-[5px] border ease-out duration-200 hover:bg-blue hover:border-blue hover:text-white`}
                    >
                      <svg
                        className="fill-current"
                        width="18"
                        height="18"
                        viewBox="0 0 18 18"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M4.4234 0.899903C3.74955 0.899882 3.18763 0.899864 2.74155 0.959838C2.2707 1.02314 1.8456 1.16239 1.504 1.504C1.16239 1.8456 1.02314 2.2707 0.959838 2.74155C0.899864 3.18763 0.899882 3.74953 0.899903 4.42338V4.5014C0.899882 5.17525 0.899864 5.73718 0.959838 6.18326C1.02314 6.65411 1.16239 7.07921 1.504 7.42081C1.8456 7.76241 2.2707 7.90167 2.74155 7.96497C3.18763 8.02495 3.74953 8.02493 4.42339 8.02491H4.5014C5.17525 8.02493 14.7372 8.02495 15.1833 7.96497C15.6541 7.90167 16.0792 7.76241 16.4208 7.42081C16.7624 7.07921 16.9017 6.65411 16.965 6.18326C17.0249 5.73718 17.0249 5.17527 17.0249 4.50142V4.42341C17.0249 3.74956 17.0249 3.18763 16.965 2.74155C16.9017 2.2707 16.7624 1.8456 16.4208 1.504C16.0792 1.16239 15.6541 1.02314 15.1833 0.959838C14.7372 0.899864 5.17528 0.899882 4.50142 0.899903H4.4234ZM2.29949 2.29949C2.39723 2.20175 2.54535 2.12134 2.89145 2.07481C3.25373 2.0261 3.7394 2.0249 4.4624 2.0249C5.18541 2.0249 14.6711 2.0261 15.0334 2.07481C15.3795 2.12134 15.5276 2.20175 15.6253 2.29949C15.7231 2.39723 15.8035 2.54535 15.85 2.89145C15.8987 3.25373 15.8999 3.7394 15.8999 4.4624C15.8999 5.18541 15.8987 5.67108 15.85 6.03336C15.8035 6.37946 15.7231 6.52758 15.6253 6.62532C15.5276 6.72305 15.3795 6.80347 15.0334 6.85C14.6711 6.89871 5.18541 6.8999 4.4624 6.8999C3.7394 6.8999 3.25373 6.89871 2.89145 6.85C2.54535 6.80347 2.39723 6.72305 2.29949 6.62532C2.20175 6.52758 2.12134 6.37946 2.07481 6.03336C2.0261 5.67108 2.0249 5.18541 2.0249 4.4624C2.0249 3.7394 2.0261 3.25373 2.07481 2.89145C2.12134 2.54535 2.20175 2.39723 2.29949 2.29949Z"
                          fill=""
                        />
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M4.4234 9.1499H4.5014C5.17526 9.14988 14.7372 9.14986 15.1833 9.20984C15.6541 9.27314 16.0792 9.41239 16.4208 9.754C16.7624 10.0956 16.9017 10.5207 16.965 10.9915C17.0249 11.4376 17.0249 11.9995 17.0249 12.6734V12.7514C17.0249 13.4253 17.0249 13.9872 16.965 14.4333C16.9017 14.9041 16.7624 15.3292 16.4208 15.6708C16.0792 16.0124 15.6541 16.1517 15.1833 16.215C14.7372 16.2749 5.17529 16.2749 4.50145 16.2749H4.42341C3.74957 16.2749 3.18762 16.2749 2.74155 16.215C2.2707 16.1517 1.8456 16.0124 1.504 15.6708C1.16239 15.3292 1.02314 14.9041 0.959838 14.4333C0.899864 13.9872 0.899882 13.4253 0.899903 12.7514V12.6734C0.899882 11.9996 0.899864 11.4376 0.959838 10.9915C1.02314 10.5207 1.16239 10.0956 1.504 9.754C1.8456 9.41239 2.2707 9.27314 2.74155 9.20984C3.18763 9.14986 3.74955 9.14988 4.4234 9.1499ZM2.89145 10.3248C2.54535 10.3713 2.39723 10.4518 2.29949 10.5495C2.20175 10.6472 2.12134 10.7954 2.07481 11.1414C2.0261 11.5037 2.0249 11.9894 2.0249 12.7124C2.0249 13.4354 2.0261 13.9211 2.07481 14.2834C2.12134 14.6295 2.20175 14.7776 2.29949 14.8753C2.39723 14.9731 2.54535 15.0535 2.89145 15.1C3.25373 15.1487 3.7394 15.1499 4.4624 15.1499C5.18541 15.1499 14.6711 15.1487 15.0334 15.1C15.3795 15.0535 15.5276 14.9731 15.6253 14.8753C15.7231 14.7776 15.8035 14.6295 15.85 14.2834C15.8987 13.9211 15.8999 13.4354 15.8999 12.7124C15.8999 11.9894 15.8987 11.5037 15.85 11.1414C15.8035 10.7954 15.7231 10.6472 15.6253 10.5495C15.5276 10.4518 15.3795 10.3713 15.0334 10.3248C14.6711 10.2761 5.18541 10.2749 4.4624 10.2749C3.7394 10.2749 3.25373 10.2761 2.89145 10.3248Z"
                          fill=""
                        />
                      </svg>
                    </button>
                  </div> : null}
                </div>
              </div>

              {/* <!-- Products Grid Tab Content Start --> */}
              <div
                className={`${
                  productStyle === "grid"
                    ? `grid grid-cols-2 gap-x-3.5 gap-y-8 sm:gap-x-7.5 sm:gap-y-9 ${gridColumnClass}`
                    : "flex flex-col gap-7.5"
                }`}
                style={{ display: gridEnabled ? undefined : "none", order: sectionOrder(gridSectionType) }}
                aria-busy={isNavigating}
                aria-label={isNavigating ? "Actualizando productos" : undefined}
              >
                {isNavigating
                  ? Array.from({ length: productStyle === "grid" ? 6 : 4 }).map((_, index) => (
                      <ProductLoadingSkeleton key={`filter-skeleton-${index}`} list={productStyle === "list"} />
                    ))
                  : loadedItems.map((item, index) =>
                      productStyle === "grid" ? (
                        <SingleGridItem
                          item={item}
                          key={item.publishedProductId || item.id}
                          preload={index === 0}
                          deferRendering={index >= 4}
                        />
                      ) : (
                        <SingleListItem item={item} key={item.publishedProductId || item.id} />
                      )
                    )}
              </div>
              {!isNavigating && !loadedItems.length && !isLoadingMore ? (
                <div className="mt-8 rounded-lg bg-white px-6 py-12 text-center shadow-1" role="status" style={{ order: sectionOrder(gridSectionType) }}>
                  <h2 className="font-semibold text-xl text-dark">{templateContent.empty_title}</h2>
                  <p className="mt-2 text-dark-4">{templateContent.empty_description}</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    {searchTerm?.trim() ? (
                      <button type="button" onClick={() => navigateTo(`${pathname}?q=${encodeURIComponent(searchTerm)}`)} className="min-h-11 rounded-md border border-gray-3 px-4 py-2 text-sm font-medium text-dark hover:border-blue hover:text-blue">Editar búsqueda</button>
                    ) : null}
                    <button type="button" onClick={() => navigateTo("/products")} className="min-h-11 rounded-md bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark">Explorar catálogo</button>
                  </div>
                </div>
              ) : null}
              {/* <!-- Products Grid Tab Content End --> */}

              {isLoadingMore && (
                <div
                  className={`mt-9 ${
                    productStyle === "grid"
                      ? "grid grid-cols-2 gap-x-3.5 gap-y-8 sm:gap-x-7.5 sm:gap-y-9 lg:grid-cols-3"
                      : "flex flex-col gap-7.5"
                  }`}
                  style={{ display: gridEnabled ? undefined : "none", order: sectionOrder(gridSectionType) }}
                  aria-label="Cargando más productos"
                >
                  {Array.from({ length: productStyle === "grid" ? 3 : 2 }).map((_, index) => (
                    <ProductLoadingSkeleton key={index} list={productStyle === "list"} />
                  ))}
                </div>
              )}

              <div ref={loadMoreRef} className="mt-10 flex min-h-16 items-center justify-center" style={{ display: gridEnabled ? undefined : "none", order: sectionOrder(gridSectionType) }}>
                {loadError ? (
                  <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-dark-4" role="alert">
                    <span>{loadError}</span>
                    <button
                      type="button"
                      onClick={() => void loadNextBatch()}
                      className="rounded-md border border-blue px-3 py-1.5 font-medium text-blue transition hover:bg-blue hover:text-white"
                    >
                      Reintentar
                    </button>
                  </div>
                ) : !hasMoreItems && loadedItems.length ? (
                  <p className="text-sm text-dark-4" aria-live="polite">
                    Has llegado al final del catálogo.
                  </p>
                ) : null}
              </div>

            </div>
            {/* // <!-- Content End --> */}
          </div>
        </div>

        {filtersEnabled && showMobileFilterButton ? <button
          type="button"
          ref={mobileFilterTriggerRef}
          aria-expanded={productSidebar}
          onClick={() => setProductSidebar(true)}
          className="fixed bottom-6 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-blue px-4 py-3 text-sm font-medium text-white shadow-2 xl:hidden"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M2.25 4.5H15.75"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M4.5 9H13.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M6.75 13.5H11.25"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          {templateContent.filters_label}
        </button> : null}
      </section>
    </>
  );
};

export default ShopWithSidebar;
