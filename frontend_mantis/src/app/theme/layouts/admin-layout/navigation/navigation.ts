export interface NavigationItem {
  id: string;
  title: string;
  type: 'item' | 'collapse' | 'group';
  translate?: string;
  icon?: string;
  hidden?: boolean;
  url?: string;
  classes?: string;
  groupClasses?: string;
  exactMatch?: boolean;
  external?: boolean;
  target?: boolean;
  breadcrumbs?: boolean;
  children?: NavigationItem[];
  link?: string;
  description?: string;
  path?: string;
  permissions?: string[];
}

export const NavigationItems: NavigationItem[] = [
  // ──────────────────── Dashboard ────────────────────
  {
    id: 'dashboard',
    title: 'Inicio',
    type: 'group',
    icon: 'icon-navigation',
    children: [
      {
        id: 'default',
        title: 'Resumen',
        type: 'item',
        classes: 'nav-item',
        url: '/dashboard/default',
        icon: 'dashboard',
        breadcrumbs: false,
        permissions: ['view_dashboard']
      }
    ]
  },

  // ──────────────────── Super Admin ────────────────────
  {
    id: 'admin',
    title: 'Administración de Lumefy',
    type: 'group',
    icon: 'icon-navigation',
    permissions: ['manage_saas'],
    children: [
      {
        id: 'admin-dashboard',
        title: 'Resumen',
        type: 'item',
        url: '/admin/dashboard',
        breadcrumbs: false,
        classes: 'nav-item',
        icon: 'dashboard'
      },
      {
        id: 'companies',
        title: 'Empresas',
        type: 'item',
        url: '/admin/companies',
        classes: 'nav-item',
        icon: 'shop'
      },
      {
        id: 'plans',
        title: 'Planes',
        type: 'item',
        url: '/admin/plans',
        classes: 'nav-item',
        icon: 'appstore'
      },
      {
        id: 'billing',
        title: 'Cobros y renovaciones',
        type: 'item',
        url: '/admin/billing',
        classes: 'nav-item',
        icon: 'wallet'
      },
      {
        id: 'settings',
        title: 'Configuración',
        type: 'item',
        url: '/admin/settings',
        classes: 'nav-item',
        icon: 'setting'
      },
      {
        id: 'landing-cms',
        title: 'Landing pública',
        type: 'item',
        url: '/admin/landing-cms',
        classes: 'nav-item',
        icon: 'layout'
      },
      {
        id: 'global-users',
        title: 'Usuarios Globales',
        type: 'item',
        url: '/admin/users',
        classes: 'nav-item',
        icon: 'team'
      },
      {
        id: 'system-health-admin',
        title: 'Estado del sistema',
        type: 'item',
        url: '/settings/health',
        classes: 'nav-item',
        icon: 'safety-certificate'
      },
      {
        id: 'database-stats',
        title: 'Base de datos',
        type: 'item',
        url: '/settings/database',
        classes: 'nav-item',
        icon: 'database'
      },
      {
        id: 'notifications-admin',
        title: 'Notificaciones',
        type: 'collapse',
        icon: 'bell',
        children: [
          {
            id: 'templates',
            title: 'Plantillas',
            type: 'item',
            url: '/admin/notifications/templates'
          },
          {
            id: 'send-manual',
            title: 'Envío Manual',
            type: 'item',
            url: '/admin/notifications/send'
          }
        ]
      }
    ]
  },

  // ──────────────────── Catálogo (product master data) ────────────────────
  {
    id: 'catalog',
    title: 'Catálogo',
    type: 'group',
    icon: 'icon-navigation',
    children: [
      {
        id: 'products',
        title: 'Productos',
        type: 'item',
        classes: 'nav-item',
        url: '/products',
        icon: 'shopping-cart',
        permissions: ['view_products']
      },
      {
        id: 'catalog-configuration',
        title: 'Configuración de catálogo',
        type: 'collapse',
        icon: 'setting',
        children: [
          {
            id: 'categories',
            title: 'Categorías',
            type: 'item',
            classes: 'nav-item',
            url: '/categories',
            icon: 'gold',
            breadcrumbs: true,
            permissions: ['view_products']
          },
          {
            id: 'brands',
            title: 'Marcas',
            type: 'item',
            classes: 'nav-item',
            url: '/brands',
            icon: 'tags',
            breadcrumbs: true,
            permissions: ['view_products']
          },
          {
            id: 'units-of-measure',
            title: 'Unidades de medida',
            type: 'item',
            classes: 'nav-item',
            url: '/units-of-measure',
            icon: 'column-width',
            breadcrumbs: true,
            permissions: ['view_products']
          }
        ]
      }
    ]
  },

  // ──────────────────── Inventario (warehouse operations) ────────────────────
  {
    id: 'inventory',
    title: 'Inventario',
    type: 'group',
    icon: 'icon-navigation',
    permissions: ['view_inventory'],
    children: [
      {
        id: 'stock',
        title: 'Existencias',
        type: 'item',
        classes: 'nav-item',
        url: '/inventory',
        icon: 'database',
        breadcrumbs: true,
        permissions: ['view_inventory']
      },
      {
        id: 'inventory-lots',
        title: 'Lotes y números de serie',
        type: 'item',
        classes: 'nav-item',
        url: '/inventory/lots',
        icon: 'barcode',
        breadcrumbs: true,
        permissions: ['view_inventory']
      },
      {
        id: 'inventory-warehouses',
        title: 'Bodegas',
        type: 'item',
        classes: 'nav-item',
        url: '/inventory/warehouses',
        icon: 'home',
        breadcrumbs: true,
        permissions: ['view_inventory']
      },
      {
        id: 'inventory-transfers',
        title: 'Traslados',
        type: 'item',
        classes: 'nav-item',
        url: '/inventory/transfers',
        icon: 'truck',
        permissions: ['view_inventory']
      },
      {
        id: 'stock-take',
        title: 'Conteos de inventario',
        type: 'item',
        classes: 'nav-item',
        url: '/inventory/stock-take',
        icon: 'file-search',
        breadcrumbs: true,
        permissions: ['view_inventory']
      },
      {
        id: 'purchasing',
        title: 'Compras',
        type: 'collapse',
        icon: 'shopping-cart',
        children: [
          { id: 'suppliers', title: 'Proveedores', type: 'item', classes: 'nav-item', url: '/purchasing/suppliers', icon: 'team', permissions: ['view_products'] },
          { id: 'purchase-requests', title: 'Solicitudes y cotizaciones', type: 'item', classes: 'nav-item', url: '/purchasing/requests', icon: 'snippets', permissions: ['manage_inventory'] },
          { id: 'orders', title: 'Órdenes de compra', type: 'item', classes: 'nav-item', url: '/purchasing/orders', icon: 'file-text', permissions: ['view_inventory'] },
          { id: 'pricelists', title: 'Listas de precios', type: 'item', classes: 'nav-item', url: '/purchasing/pricelists', icon: 'tags', permissions: ['manage_inventory'] }
        ]
      }
    ]
  },
  {
    id: 'manufacturing',
    title: 'Producción',
    type: 'group',
    icon: 'icon-navigation',
    permissions: ['manage_inventory'],
    children: [
      { id: 'manufacturing-orders', title: 'Fabricación', type: 'item', classes: 'nav-item', url: '/manufacturing', icon: 'tool', permissions: ['manage_inventory'] }
    ]
  },

  // ──────────────────── Ventas ────────────────────
  {
    id: 'sales',
    title: 'Ventas',
    type: 'group',
    icon: 'icon-navigation',
    // A sales representative may manage orders without operating the POS.
    // Groups use "any" permission, so include every capability exposed below.
    permissions: ['pos_access', 'view_sales', 'manage_sales', 'manage_inventory', 'manage_company'],
    children: [
      {
        id: 'pos',
        title: 'Punto de venta',
        type: 'item',
        classes: 'nav-item',
        url: '/pos',
        icon: 'calculator',
        breadcrumbs: false,
        permissions: ['pos_access']
      },
      {
        id: 'sales-list',
        title: 'Pedidos y cotizaciones',
        type: 'item',
        classes: 'nav-item',
        url: '/sales',
        icon: 'solution',
        permissions: ['view_sales']
      },
      {
        id: 'returns-list',
        title: 'Devoluciones',
        type: 'item',
        classes: 'nav-item',
        url: '/returns',
        icon: 'rollback',
        permissions: ['manage_sales']
      },
      {
        id: 'invoices',
        title: 'Facturas y cartera',
        type: 'item',
        classes: 'nav-item',
        url: '/invoices',
        icon: 'file-done',
        permissions: ['manage_sales', 'manage_inventory', 'manage_company']
      },
      {
        id: 'logistics',
        title: 'Preparación y despacho',
        type: 'collapse',
        icon: 'truck',
        children: [
          { id: 'logistics-board', title: 'Pedidos por preparar', type: 'item', classes: 'nav-item', url: '/logistics/board', icon: 'layout', permissions: ['view_sales'] },
          { id: 'picking', title: 'Recolección de productos', type: 'item', classes: 'nav-item', url: '/logistics/picking', icon: 'carry-out', permissions: ['manage_sales'] },
          { id: 'package-types', title: 'Tipos de empaque', type: 'item', classes: 'nav-item', url: '/logistics/package-types', icon: 'container', permissions: ['manage_sales'] }
        ]
      }
    ]
  },

  // ──────────────────── Reportes ────────────────────
  {
    id: 'reports',
    title: 'Reportes',
    type: 'group',
    icon: 'icon-navigation',
    permissions: ['view_reports'],
    children: [
      {
        id: 'sales-report',
        title: 'Informe de ventas',
        type: 'item',
        classes: 'nav-item',
        url: '/reports',
        icon: 'bar-chart',
        breadcrumbs: false,
        permissions: ['view_reports']
      }
    ]
  },

  // ──────────────────── Canales de venta ────────────────────
  {
    id: 'sales-channels',
    title: 'Canales de venta',
    type: 'group',
    icon: 'icon-navigation',
    children: [
      {
        id: 'apps-ecommerce',
        title: 'Tienda online',
        type: 'collapse',
        icon: 'shop',
        url: '/apps/ecommerce',
        permissions: ['view_storefront'],
        children: [
          { id: 'commerce-overview', title: 'Resumen', type: 'item', classes: 'nav-item', url: '/apps/ecommerce', icon: 'dashboard', breadcrumbs: false, permissions: ['view_storefront'] },
          { id: 'commerce-store', title: 'Tienda', type: 'item', classes: 'nav-item', url: '/apps/ecommerce/store', icon: 'shop', breadcrumbs: false, permissions: ['manage_storefront'] },
          { id: 'commerce-collections', title: 'Colecciones', type: 'item', classes: 'nav-item', url: '/apps/ecommerce/collections', icon: 'tags', breadcrumbs: false, permissions: ['manage_storefront_content'] },
          { id: 'commerce-products', title: 'Productos de tienda', type: 'item', classes: 'nav-item', url: '/apps/ecommerce/products', icon: 'container', breadcrumbs: false, permissions: ['manage_storefront_content'] },
          { id: 'commerce-content', title: 'Diseño y contenido', type: 'collapse', icon: 'layout', permissions: ['manage_storefront_content'], children: [
            { id: 'commerce-branding', title: 'Marca y apariencia', type: 'item', url: '/apps/ecommerce/branding', icon: 'bg-colors', breadcrumbs: false, permissions: ['manage_storefront_content'] },
            { id: 'commerce-design', title: 'Editor visual', type: 'item', url: '/apps/ecommerce/design', icon: 'picture', breadcrumbs: false, permissions: ['manage_storefront_content'] },
            { id: 'commerce-menu', title: 'Menú de tienda', type: 'item', url: '/apps/ecommerce/navigation', icon: 'menu', breadcrumbs: false, permissions: ['manage_storefront_content'] },
            { id: 'commerce-seo', title: 'SEO', type: 'item', url: '/apps/ecommerce/seo', icon: 'global', breadcrumbs: false, permissions: ['manage_storefront_content'] }
          ]},
          { id: 'commerce-checkout', title: 'Cobros y checkout', type: 'collapse', icon: 'credit-card', permissions: ['manage_storefront_payments', 'manage_storefront_promotions'], children: [
            { id: 'commerce-checkout-rules', title: 'Checkout', type: 'item', url: '/apps/ecommerce/checkout', icon: 'setting', breadcrumbs: false, permissions: ['manage_storefront_payments'] },
            { id: 'commerce-payments', title: 'Métodos de pago', type: 'item', url: '/apps/ecommerce/payments', icon: 'credit-card', breadcrumbs: false, permissions: ['manage_storefront_payments'] },
            { id: 'commerce-coupons', title: 'Cupones', type: 'item', url: '/apps/ecommerce/coupons', icon: 'tags', breadcrumbs: false, permissions: ['manage_storefront_promotions'] },
            { id: 'commerce-promotions', title: 'Promociones', type: 'item', url: '/apps/ecommerce/promotions', icon: 'gift', breadcrumbs: false, permissions: ['manage_storefront_promotions'] }
          ]},
          { id: 'commerce-logistics', title: 'Envíos y entregas', type: 'item', url: '/apps/ecommerce/logistics', icon: 'truck', breadcrumbs: false, permissions: ['manage_storefront'] }
        ]
      }
    ]
  },

  // ──────────────────── Tienda de Apps ────────────────────
  {
    id: 'apps-platform',
    title: 'Aplicaciones',
    type: 'group',
    icon: 'icon-navigation',
    children: [
      {
        id: 'apps-store',
        title: 'Explorar aplicaciones',
        type: 'item',
        classes: 'nav-item',
        url: '/apps/store',
        icon: 'appstore',
        breadcrumbs: false,
        permissions: ['manage_company']
      },
      {
        id: 'apps-installed',
        title: 'Mis aplicaciones',
        type: 'collapse',
        icon: 'appstore',
        children: []
      },
      {
        id: 'apps-admin-catalog',
        title: 'Catálogo global',
        type: 'item',
        classes: 'nav-item',
        url: '/apps/admin',
        icon: 'setting',
        breadcrumbs: false,
        permissions: ['manage_saas']
      }
    ]
  },

  // ──────────────────── Gestión ────────────────────
  {
    id: 'management',
    title: 'Relación con clientes',
    type: 'group',
    icon: 'icon-navigation',
    children: [
      {
        id: 'clients',
        title: 'Clientes',
        type: 'item',
        classes: 'nav-item',
        url: '/clients',
        icon: 'user',
        breadcrumbs: false,
        permissions: ['view_clients', 'manage_clients']
      },
      {
        id: 'crm',
        title: 'CRM comercial',
        type: 'item',
        classes: 'nav-item',
        url: '/crm',
        icon: 'line-chart',
        breadcrumbs: false,
        permissions: ['manage_clients']
      }
    ]
  },
  {
    id: 'company-settings',
    title: 'Configuración',
    type: 'group',
    icon: 'icon-navigation',
    children: [
      {
        id: 'users',
        title: 'Usuarios',
        type: 'item',
        classes: 'nav-item',
        url: '/users',
        icon: 'team',
        breadcrumbs: false,
        permissions: ['manage_users', 'manage_company']
      },
      {
        id: 'roles',
        title: 'Roles y permisos',
        type: 'item',
        classes: 'nav-item',
        url: '/users/roles',
        icon: 'safety-certificate',
        breadcrumbs: false,
        permissions: ['manage_users']
      },
      {
        id: 'tenant-billing',
        title: 'Mi plan y cobros',
        type: 'item',
        classes: 'nav-item',
        url: '/billing',
        icon: 'credit-card',
        breadcrumbs: false,
        permissions: ['manage_company']
      },
      {
        id: 'company-profile',
        title: 'Mi empresa',
        type: 'item',
        classes: 'nav-item',
        url: '/company/profile',
        icon: 'shop',
        breadcrumbs: false,
        permissions: ['manage_company']
      },
      {
        id: 'branches',
        title: 'Sucursales',
        type: 'item',
        classes: 'nav-item',
        url: '/branches',
        icon: 'bank',
        breadcrumbs: false,
        permissions: ['manage_settings']
      },
      {
        id: 'audit',
        title: 'Auditoría',
        type: 'item',
        classes: 'nav-item',
        url: '/audit',
        icon: 'audit',
        breadcrumbs: false,
        permissions: ['view_reports']
      }
    ]
  }
];
