import {
  ClipboardList,
  Cog,
  HandCoins,
  LayoutDashboard,
  Package,
  Tags,
  ReceiptText,
  ShoppingCart,
  ShoppingBasket,
  Truck,
  Users,
} from "lucide-react";

export const NAV_ITEMS = [
  { label: "Inicio", href: "/dashboard", icon: LayoutDashboard },
  { label: "Punto de venta", href: "/pos", icon: ShoppingCart },
  { label: "Productos", href: "/products", icon: Package },
  { label: "Categorías", href: "/products/categories", icon: Tags },
  { label: "Clientes Saphirus", href: "/customers", icon: Users },
  { label: "Proveedores", href: "/suppliers", icon: Truck },
  { label: "Pedidos", href: "/purchase-orders", icon: ClipboardList },
  { label: "Compras", href: "/purchases", icon: ShoppingBasket },
  { label: "Ventas", href: "/sales", icon: ReceiptText },
  { label: "Caja", href: "/cash-register", icon: HandCoins },
  { label: "Configuración", href: "/settings", icon: Cog },
] as const;
