import {
  Cog,
  HandCoins,
  LayoutDashboard,
  Package,
  ReceiptText,
  ShoppingCart,
  Users,
} from "lucide-react";

export const NAV_ITEMS = [
  { label: "Inicio", href: "/dashboard", icon: LayoutDashboard },
  { label: "Punto de venta", href: "/pos", icon: ShoppingCart },
  { label: "Productos", href: "/products", icon: Package },
  { label: "Clientes", href: "/customers", icon: Users },
  { label: "Ventas", href: "/purchases", icon: ReceiptText },
  { label: "Caja", href: "/cash-register", icon: HandCoins },
  { label: "Configuración", href: "/settings", icon: Cog },
] as const;
