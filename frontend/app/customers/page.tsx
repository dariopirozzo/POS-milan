"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  FileDown,
  Minus,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  type CreateCustomerInput,
  type Customer,
  type InvoiceType,
  type PaymentMethod,
  type Product,
} from "@/lib/api";
import {
  useCreateCustomer,
  useCustomers,
  useDeleteCustomer,
  useUpdateCustomer,
} from "@/lib/hooks/use-customers";
import { useProducts } from "@/lib/hooks/use-products";
import { useCreateSale, useRetrySaleBilling, useSales } from "@/lib/hooks/use-sales";
import { downloadSaleReceiptPdf } from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

const DOCUMENT_TYPES = [
  { value: "80", label: "CUIT" },
  { value: "86", label: "CUIL" },
  { value: "96", label: "DNI" },
] as const;

const IVA_CONDITIONS = [
  { value: "1", label: "IVA Responsable Inscripto", shortLabel: "Resp. Inscripto" },
  { value: "6", label: "Responsable Monotributo", shortLabel: "Monotributo" },
  { value: "4", label: "IVA Sujeto Exento", shortLabel: "Exento" },
  { value: "5", label: "Consumidor Final", shortLabel: "Consumidor final" },
  { value: "15", label: "IVA No Alcanzado", shortLabel: "No alcanzado" },
] as const;

const PAYMENT_METHODS: Array<{ value: Exclude<PaymentMethod, "mixed">; label: string }> = [
  { value: "cash", label: "Efectivo" },
  { value: "transfer", label: "Transferencia" },
  { value: "debit_card", label: "Débito" },
  { value: "credit_card", label: "Crédito" },
];

type CustomerFormState = {
  name: string;
  email: string;
  phone: string;
  documentType: string;
  documentNumber: string;
  conditionIvaReceptorId: string;
  address: string;
  notes: string;
};

type CustomerCartItem = {
  product: Product;
  quantity: number;
  price: number;
};

type FiscalFilter = "all" | "invoice_a" | "complete" | "missing";
type SalesFilter = "all" | "with_sales" | "without_sales";

const EMPTY_CUSTOMERS: Customer[] = [];
const EMPTY_PRODUCTS: Product[] = [];

const emptyCustomerForm: CustomerFormState = {
  name: "",
  email: "",
  phone: "",
  documentType: "80",
  documentNumber: "",
  conditionIvaReceptorId: "1",
  address: "",
  notes: "",
};

function normalizeSearch(value: string) {
  return value.trim().toLowerCase();
}

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

function documentTypeLabel(documentType?: number | null) {
  return DOCUMENT_TYPES.find((entry) => Number(entry.value) === documentType)?.label ?? "DOC";
}

function ivaConditionLabel(conditionId?: number | null) {
  return (
    IVA_CONDITIONS.find((entry) => Number(entry.value) === conditionId)?.shortLabel ??
    "Sin condición"
  );
}

function isInvoiceAProfile(customer: Customer) {
  return customer.documentType === 80 && customer.conditionIvaReceptorId === 1;
}

function isFiscalReady(customer: Customer) {
  const hasDocument = Boolean(customer.documentType && customer.documentNumber.trim());
  const hasAddress = Boolean(customer.address.trim());

  if (isInvoiceAProfile(customer)) {
    return onlyDigits(customer.documentNumber).length >= 11 && hasAddress;
  }

  return hasDocument && hasAddress;
}

function customerMatchesSearch(customer: Customer, search: string) {
  const needle = normalizeSearch(search);

  if (!needle) {
    return true;
  }

  return [
    customer.name,
    customer.email,
    customer.phone,
    customer.documentNumber,
    customer.address,
    customer.notes,
  ]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function productMatchesSearch(product: Product, search: string) {
  const needle = normalizeSearch(search);

  if (!needle) {
    return true;
  }

  return [product.name, product.barcode ?? "", product.category ?? "", product.supplier ?? ""]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function customerToForm(customer: Customer): CustomerFormState {
  return {
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    documentType: customer.documentType ? String(customer.documentType) : "80",
    documentNumber: customer.documentNumber,
    conditionIvaReceptorId: String(customer.conditionIvaReceptorId ?? 1),
    address: customer.address,
    notes: customer.notes,
  };
}

function validateCustomerForm(form: CustomerFormState) {
  if (form.name.trim().length < 2) {
    return "El nombre o razón social es obligatorio.";
  }

  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    return "El email no tiene un formato válido.";
  }

  if (Number(form.conditionIvaReceptorId) === 1) {
    if (Number(form.documentType) !== 80) {
      return "Para Factura A el cliente debe tener CUIT.";
    }

    if (onlyDigits(form.documentNumber).length < 11) {
      return "Para Factura A cargá un CUIT válido.";
    }

    if (!form.address.trim()) {
      return "Para Factura A cargá el domicilio fiscal.";
    }
  }

  return null;
}

function buildCustomerPayload(form: CustomerFormState): CreateCustomerInput {
  return {
    name: form.name,
    email: form.email,
    phone: form.phone,
    documentType: Number(form.documentType),
    documentNumber: form.documentNumber,
    conditionIvaReceptorId: Number(form.conditionIvaReceptorId),
    address: form.address,
    notes: form.notes,
  };
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}

export default function CustomersPage() {
  const customersQuery = useCustomers();
  const productsQuery = useProducts();
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const deleteCustomer = useDeleteCustomer();
  const createSale = useCreateSale();
  const retrySaleBilling = useRetrySaleBilling();
  const salesQuery = useSales(100);

  const [search, setSearch] = useState("");
  const [fiscalFilter, setFiscalFilter] = useState<FiscalFilter>("all");
  const [salesFilter, setSalesFilter] = useState<SalesFilter>("all");
  const [customerForm, setCustomerForm] = useState<CustomerFormState>(emptyCustomerForm);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [saleCustomer, setSaleCustomer] = useState<Customer | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [cart, setCart] = useState<CustomerCartItem[]>([]);
  const [invoiceType, setInvoiceType] = useState<InvoiceType>("fiscal_ticket");
  const [paymentMethod, setPaymentMethod] = useState<Exclude<PaymentMethod, "mixed">>("cash");

  const customers = customersQuery.data ?? EMPTY_CUSTOMERS;
  const products = productsQuery.data ?? EMPTY_PRODUCTS;
  const pendingCustomerInvoices = useMemo(
    () =>
      (salesQuery.data ?? []).filter(
        (sale) =>
          sale.status === "pending_billing" &&
          sale.invoiceType === "fiscal_ticket" &&
          sale.billingStatus === "pending" &&
          Boolean(sale.customer),
      ),
    [salesQuery.data],
  );

  const stats = useMemo(
    () => ({
      total: customers.length,
      fiscalReady: customers.filter(isFiscalReady).length,
    }),
    [customers],
  );

  const filteredCustomers = useMemo(
    () =>
      customers.filter((customer) => {
        if (!customerMatchesSearch(customer, search)) {
          return false;
        }

        if (fiscalFilter === "invoice_a" && !isInvoiceAProfile(customer)) {
          return false;
        }

        if (fiscalFilter === "complete" && !isFiscalReady(customer)) {
          return false;
        }

        if (fiscalFilter === "missing" && isFiscalReady(customer)) {
          return false;
        }

        if (salesFilter === "with_sales" && customer.purchasesCount === 0) {
          return false;
        }

        if (salesFilter === "without_sales" && customer.purchasesCount > 0) {
          return false;
        }

        return true;
      }),
    [customers, fiscalFilter, salesFilter, search],
  );

  const visibleProducts = useMemo(
    () =>
      products
        .filter((product) => productMatchesSearch(product, productSearch))
        .slice(0, 10),
    [productSearch, products],
  );

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity * item.price, 0),
    [cart],
  );

  const saleFiscalMessage =
    saleCustomer && invoiceType === "fiscal_ticket" && !isFiscalReady(saleCustomer)
      ? "Completá documento, condición IVA y domicilio fiscal antes de facturar a nombre del cliente."
      : null;

  const openCreateCustomerModal = () => {
    setEditingCustomer(null);
    setCustomerForm(emptyCustomerForm);
    setIsCustomerModalOpen(true);
  };

  const openEditCustomerModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setCustomerForm(customerToForm(customer));
    setIsCustomerModalOpen(true);
  };

  const openSaleModal = (customer: Customer) => {
    setSaleCustomer(customer);
    setCart([]);
    setProductSearch("");
    setInvoiceType("fiscal_ticket");
    setPaymentMethod("cash");
  };

  const closeCustomerModal = () => {
    setIsCustomerModalOpen(false);
    setEditingCustomer(null);
    setCustomerForm(emptyCustomerForm);
  };

  const closeSaleModal = () => {
    setSaleCustomer(null);
    setCart([]);
    setProductSearch("");
  };

  const handleCustomerSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const validation = validateCustomerForm(customerForm);

    if (validation) {
      toast.error(validation);
      return;
    }

    try {
      const payload = buildCustomerPayload(customerForm);

      if (editingCustomer) {
        await updateCustomer.mutateAsync({ id: editingCustomer.id, payload });
        toast.success("Cliente actualizado.");
      } else {
        await createCustomer.mutateAsync(payload);
        toast.success("Cliente agregado.");
      }

      closeCustomerModal();
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo guardar el cliente"));
    }
  };

  const handleDeleteCustomer = async (customer: Customer) => {
    const confirmed = window.confirm(
      `¿Eliminar a ${customer.name}? Las ventas ya emitidas conservan los datos fiscales guardados.`,
    );

    if (!confirmed) {
      return;
    }

    try {
      await deleteCustomer.mutateAsync(customer.id);
      toast.success("Cliente eliminado.");
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo eliminar el cliente"));
    }
  };

  const handleRetryPendingInvoice = async (saleId: string) => {
    try {
      const sale = await retrySaleBilling.mutateAsync(saleId);

      if (sale.status === "completed" && sale.billingStatus === "billed") {
        await downloadSaleReceiptPdf(sale);
        toast.success("Factura autorizada. Venta confirmada y stock descontado.");
      } else {
        toast.warning(sale.billingError ?? "La factura sigue pendiente de ARCA.");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo reintentar la factura"));
    }
  };

  const addProduct = (product: Product) => {
    if (product.stock <= 0) {
      toast.error(`${product.name} no tiene stock disponible.`);
      return;
    }

    setCart((current) => {
      const existing = current.find((item) => item.product.id === product.id);

      if (!existing) {
        return [...current, { product, quantity: 1, price: product.price }];
      }

      if (existing.quantity + 1 > product.stock) {
        toast.error(`${product.name} solo tiene ${product.stock} unidades disponibles.`);
        return current;
      }

      return current.map((item) =>
        item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item,
      );
    });
  };

  const updateQuantity = (productId: string, quantity: number) => {
    setCart((current) =>
      current.map((item) => {
        if (item.product.id !== productId) {
          return item;
        }

        const nextQuantity = Math.max(1, Math.min(quantity, item.product.stock));

        if (nextQuantity !== quantity) {
          toast.error(`${item.product.name} solo tiene ${item.product.stock} unidades disponibles.`);
        }

        return { ...item, quantity: nextQuantity };
      }),
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((current) => current.filter((item) => item.product.id !== productId));
  };

  const handleCreateSale = async () => {
    if (!saleCustomer) {
      return;
    }

    if (!cart.length) {
      toast.error("Agregá al menos un producto.");
      return;
    }

    if (saleFiscalMessage) {
      toast.error(saleFiscalMessage);
      return;
    }

    try {
      const result = await createSale.mutateAsync({
        customerId: saleCustomer.id,
        invoiceType,
        paymentMethod,
        printRequested: true,
        items: cart.map((item) => ({
          productId: item.product.id,
          quantity: item.quantity,
          price: item.price,
        })),
      });

      closeSaleModal();

      if (result.sale.status === "pending_billing" || result.sale.billingStatus === "pending") {
        toast.warning(
          result.sale.billingError ??
            "La factura quedó pendiente. No se descontó stock ni se confirmó la venta.",
        );
      } else {
        await downloadSaleReceiptPdf(result.sale);
        toast.success("Venta creada. Se descargó la factura.");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo crear la venta"));
    }
  };

  return (
    <AppShell
      title="Clientes"
      subtitle="Relaciones, datos fiscales e historial comercial"
      headerVariant="customers"
      headerBadge={`${stats.total} clientes`}
      headerBadgeTooltip="Cantidad total de clientes registrados en la base, sin considerar los filtros aplicados al listado."
    >
      <div className="space-y-5">
        <section className="rounded-3xl border border-[var(--whole-wheat)] bg-[linear-gradient(145deg,#ffffff,var(--eucalyptus-soft))] p-5 shadow-[var(--shadow-lg)]">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--eucalyptus-soft)] text-[var(--success)]">
                <UsersRound className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                  Estado de la cartera
                </p>
                <h2 className="mt-1 text-xl font-semibold text-[var(--foreground)]">
                  Base de clientes organizada
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge variant="secondary" tooltip="Cantidad total de clientes guardados en la base.">{stats.total} registrados</Badge>
                  <Badge variant="success" tooltip="Clientes que tienen documento, condición fiscal y domicilio suficientes para facturar."><ShieldCheck className="mr-1 h-3.5 w-3.5" />{stats.fiscalReady} completos</Badge>
                  <Badge variant="warning" tooltip="Clientes a los que les falta completar algún dato necesario para la facturación.">{Math.max(stats.total - stats.fiscalReady, 0)} requieren datos</Badge>
                </div>
              </div>
            </div>
            <Button className="h-12 gap-2 bg-[var(--success)] px-5 hover:bg-[#325544]" onClick={openCreateCustomerModal}>
              <UserPlus className="h-4 w-4" />
              Agregar cliente
            </Button>
          </div>
        </section>

        {pendingCustomerInvoices.length ? (
          <Card className="border-[rgba(255,179,0,0.32)] bg-[rgba(255,179,0,0.08)]">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardDescription>Atención</CardDescription>
                  <CardTitle>Facturas pendientes</CardTitle>
                </div>
                <Badge variant="warning" tooltip="Facturas que todavía no fueron autorizadas por ARCA y requieren revisión o reintento.">{pendingCustomerInvoices.length} pendientes</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingCustomerInvoices.map((sale) => {
                const customer = sale.customer
                  ? customers.find((entry) => entry.id === sale.customer?.id) ?? null
                  : null;

                return (
                  <div
                    key={sale.id}
                    className="grid gap-3 rounded-[20px] border border-[rgba(255,179,0,0.28)] bg-white/84 p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--foreground)]">
                          {sale.customer?.name ?? "Cliente"}
                        </span>
                        <Badge variant="outline" tooltip="Importe total de la venta cuya facturación está pendiente.">{formatCurrency(sale.total)}</Badge>
                        <span className="text-xs text-[var(--muted)]">
                          {new Date(sale.createdAt).toLocaleString("es-AR", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-[var(--secondary)]">
                        {sale.billingError || "ARCA todavía no autorizó esta factura."}
                      </p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        La venta no descontó stock ni impactó caja.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      {customer ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-2"
                          onClick={() => openEditCustomerModal(customer)}
                        >
                          <Pencil className="h-4 w-4" />
                          Editar cliente
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        className="gap-2"
                        onClick={() => void handleRetryPendingInvoice(sale.id)}
                        disabled={retrySaleBilling.isPending}
                      >
                        <ReceiptText className="h-4 w-4" />
                        {retrySaleBilling.isPending && retrySaleBilling.variables === sale.id
                          ? "Reintentando..."
                          : "Reintentar"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}

        <Card className="border-[var(--whole-wheat)] bg-white/95">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--eucalyptus-soft)] text-[var(--success)]">
                  <UsersRound className="h-5 w-5" />
                </span>
                <div>
                  <CardDescription>Listado</CardDescription>
                  <CardTitle>Base de clientes</CardTitle>
                  <p className="mt-1 text-xs text-[var(--muted)]">{filteredCustomers.length} de {stats.total} resultados</p>
                </div>
              </div>
              <div className="grid gap-2 md:grid-cols-[minmax(260px,1fr)_210px_180px] xl:min-w-[720px]">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar por nombre, email, CUIT o teléfono"
                    className="pl-11"
                  />
                </div>
                <Select
                  aria-label="Filtro fiscal"
                  value={fiscalFilter}
                  onChange={(event) => setFiscalFilter(event.target.value as FiscalFilter)}
                >
                  <option value="all">Todos los perfiles</option>
                  <option value="invoice_a">Perfil Factura A</option>
                  <option value="complete">Datos fiscales completos</option>
                  <option value="missing">Datos incompletos</option>
                </Select>
                <Select
                  aria-label="Filtro de ventas"
                  value={salesFilter}
                  onChange={(event) => setSalesFilter(event.target.value as SalesFilter)}
                >
                  <option value="all">Todas las ventas</option>
                  <option value="with_sales">Con ventas</option>
                  <option value="without_sales">Sin ventas</option>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-[24px] border border-[var(--border)] bg-white/76">
              <div className="overflow-x-auto">
                <Table className="min-w-[920px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead className="text-center">Cantidad de ventas</TableHead>
                      <TableHead className="text-center">Cantidad Facturas A</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customersQuery.isLoading ? (
                      Array.from({ length: 6 }).map((_, index) => (
                        <TableRow key={index}>
                          <TableCell colSpan={5}>
                            <Skeleton className="h-12" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : filteredCustomers.length ? (
                      filteredCustomers.map((customer) => (
                        <TableRow key={customer.id}>
                          <TableCell>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-[var(--foreground)]">
                                  {customer.name}
                                </span>
                                {isInvoiceAProfile(customer) ? (
                                  <Badge variant="default" tooltip="El perfil fiscal del cliente permite emitir comprobantes de tipo Factura A.">Factura A</Badge>
                                ) : null}
                                {!isFiscalReady(customer) ? (
                                  <Badge variant="warning" tooltip="Falta documento, condición de IVA o domicilio fiscal para facturar correctamente.">Datos incompletos</Badge>
                                ) : null}
                              </div>
                              <p className="mt-1 text-xs text-[var(--muted)]">
                                {customer.documentNumber
                                  ? `${documentTypeLabel(customer.documentType)} ${customer.documentNumber} · ${ivaConditionLabel(customer.conditionIvaReceptorId)}`
                                  : "Sin documento fiscal"}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="text-sm text-[var(--secondary)]">
                              {customer.email || "Sin email"}
                            </span>
                          </TableCell>
                          <TableCell className="text-center font-semibold">
                            {customer.purchasesCount}
                          </TableCell>
                          <TableCell className="text-center font-semibold text-[var(--foreground)]">
                            {customer.invoiceACount}
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-end gap-2">
                              <Button
                                size="icon"
                                variant="outline"
                                title="Editar cliente"
                                aria-label={`Editar ${customer.name}`}
                                onClick={() => openEditCustomerModal(customer)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="outline"
                                title="Eliminar cliente"
                                aria-label={`Eliminar ${customer.name}`}
                                onClick={() => void handleDeleteCustomer(customer)}
                                disabled={deleteCustomer.isPending}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                title="Generar venta"
                                aria-label={`Generar venta para ${customer.name}`}
                                onClick={() => openSaleModal(customer)}
                              >
                                <ReceiptText className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={5}>
                          <div className="py-14 text-center">
                            <p className="text-base font-semibold text-[var(--foreground)]">
                              No hay clientes para esos filtros
                            </p>
                            <p className="mt-2 text-sm text-[var(--muted)]">
                              Probá otra búsqueda o agregá un cliente nuevo.
                            </p>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {isCustomerModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(28,39,39,0.32)] p-4 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-3xl rounded-[28px] border border-[var(--border)] bg-[rgba(248,251,248,0.98)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  {editingCustomer ? "Editar cliente" : "Alta de cliente"}
                </p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
                  {editingCustomer ? editingCustomer.name : "Nuevo cliente"}
                </h3>
              </div>
              <Button variant="ghost" size="icon" onClick={closeCustomerModal} aria-label="Cerrar">
                <X className="h-5 w-5" />
              </Button>
            </div>

            <form className="mt-5 grid gap-4 md:grid-cols-2" onSubmit={handleCustomerSubmit}>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="customer-name">Nombre o razón social</Label>
                <Input
                  id="customer-name"
                  value={customerForm.name}
                  onChange={(event) =>
                    setCustomerForm((current) => ({ ...current, name: event.target.value }))
                  }
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="customer-email">Email</Label>
                <Input
                  id="customer-email"
                  type="email"
                  value={customerForm.email}
                  onChange={(event) =>
                    setCustomerForm((current) => ({ ...current, email: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="customer-phone">Teléfono</Label>
                <Input
                  id="customer-phone"
                  value={customerForm.phone}
                  onChange={(event) =>
                    setCustomerForm((current) => ({ ...current, phone: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="customer-document-type">Tipo de documento</Label>
                <Select
                  id="customer-document-type"
                  value={customerForm.documentType}
                  onChange={(event) =>
                    setCustomerForm((current) => ({ ...current, documentType: event.target.value }))
                  }
                >
                  {DOCUMENT_TYPES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="customer-document-number">Número fiscal</Label>
                <Input
                  id="customer-document-number"
                  value={customerForm.documentNumber}
                  onChange={(event) =>
                    setCustomerForm((current) => ({
                      ...current,
                      documentNumber: event.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="customer-iva-condition">Condición IVA</Label>
                <Select
                  id="customer-iva-condition"
                  value={customerForm.conditionIvaReceptorId}
                  onChange={(event) =>
                    setCustomerForm((current) => ({
                      ...current,
                      conditionIvaReceptorId: event.target.value,
                    }))
                  }
                >
                  {IVA_CONDITIONS.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="customer-address">Domicilio fiscal</Label>
                <Input
                  id="customer-address"
                  value={customerForm.address}
                  onChange={(event) =>
                    setCustomerForm((current) => ({ ...current, address: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="customer-notes">Notas</Label>
                <Textarea
                  id="customer-notes"
                  value={customerForm.notes}
                  onChange={(event) =>
                    setCustomerForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  className="min-h-24"
                />
              </div>

              <div className="flex flex-col-reverse gap-2 md:col-span-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={closeCustomerModal}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={createCustomer.isPending || updateCustomer.isPending}>
                  {createCustomer.isPending || updateCustomer.isPending
                    ? "Guardando..."
                    : editingCustomer
                      ? "Guardar cambios"
                      : "Agregar cliente"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {saleCustomer ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(28,39,39,0.32)] p-4 backdrop-blur-sm">
          <div className="w-full max-w-6xl rounded-[28px] border border-[var(--border)] bg-[rgba(248,251,248,0.98)] p-5 shadow-2xl">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  Nueva venta
                </p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
                  {saleCustomer.name}
                </h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {isInvoiceAProfile(saleCustomer) ? <Badge tooltip="Este cliente tiene un perfil fiscal habilitado para Factura A.">Factura A</Badge> : null}
                  <Badge
                    variant={isFiscalReady(saleCustomer) ? "success" : "warning"}
                    tooltip={isFiscalReady(saleCustomer) ? "El cliente tiene los datos necesarios para emitir un comprobante fiscal." : "Faltan datos fiscales obligatorios antes de poder emitir el comprobante."}
                  >
                    {isFiscalReady(saleCustomer) ? "Datos fiscales completos" : "Datos incompletos"}
                  </Badge>
                  <Badge variant="outline" tooltip="Documento fiscal asociado al cliente seleccionado.">
                    {saleCustomer.documentNumber
                      ? `${documentTypeLabel(saleCustomer.documentType)} ${saleCustomer.documentNumber}`
                      : "Sin documento"}
                  </Badge>
                </div>
              </div>
              <div className="flex gap-2">
                {!isFiscalReady(saleCustomer) ? (
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={() => {
                      closeSaleModal();
                      openEditCustomerModal(saleCustomer);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                    Completar datos
                  </Button>
                ) : null}
                <Button variant="ghost" size="icon" onClick={closeSaleModal} aria-label="Cerrar">
                  <X className="h-5 w-5" />
                </Button>
              </div>
            </div>

            {saleFiscalMessage ? (
              <div className="mt-4 flex items-start gap-3 rounded-[20px] border border-[rgba(255,179,0,0.32)] bg-[rgba(255,179,0,0.14)] p-4 text-sm text-[#6f4a00]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{saleFiscalMessage}</span>
              </div>
            ) : null}

            <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <Input
                    value={productSearch}
                    onChange={(event) => setProductSearch(event.target.value)}
                    placeholder="Buscar producto por nombre o código"
                    className="pl-11"
                  />
                </div>

                <div className="max-h-[560px] overflow-y-auto rounded-[24px] border border-[var(--border)] bg-white/74">
                  {productsQuery.isLoading ? (
                    <div className="space-y-2 p-3">
                      {Array.from({ length: 6 }).map((_, index) => (
                        <Skeleton key={index} className="h-16" />
                      ))}
                    </div>
                  ) : visibleProducts.length ? (
                    visibleProducts.map((product) => (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-3 border-b border-[var(--border)]/70 p-3 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                            {product.name}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            Stock {product.stock} · {formatCurrency(product.price)}
                          </p>
                        </div>
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label={`Agregar ${product.name}`}
                          onClick={() => addProduct(product)}
                          disabled={product.stock <= 0}
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    ))
                  ) : (
                    <div className="p-10 text-center text-sm text-[var(--muted)]">
                      No se encontraron productos.
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4 rounded-[24px] border border-[var(--border)] bg-white/78 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="sale-invoice-type">Comprobante</Label>
                    <Select
                      id="sale-invoice-type"
                      value={invoiceType}
                      onChange={(event) => setInvoiceType(event.target.value as InvoiceType)}
                    >
                      <option value="fiscal_ticket">Factura fiscal</option>
                      <option value="consumer_final">Consumidor final</option>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sale-payment-method">Pago</Label>
                    <Select
                      id="sale-payment-method"
                      value={paymentMethod}
                      onChange={(event) =>
                        setPaymentMethod(event.target.value as Exclude<PaymentMethod, "mixed">)
                      }
                    >
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method.value} value={method.value}>
                          {method.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="max-h-[340px] space-y-3 overflow-y-auto pr-1">
                  {cart.length ? (
                    cart.map((item) => (
                      <div
                        key={item.product.id}
                        className="rounded-[20px] border border-[var(--border)] bg-[var(--card)] p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                              {item.product.name}
                            </p>
                            <p className="mt-1 text-xs text-[var(--muted)]">
                              {formatCurrency(item.price)} por unidad
                            </p>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Quitar ${item.product.name}`}
                            onClick={() => removeFromCart(item.product.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-1 rounded-2xl border border-[var(--border)] bg-white p-1">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 rounded-xl"
                              aria-label={`Restar ${item.product.name}`}
                              onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <span className="w-8 text-center text-sm font-semibold">
                              {item.quantity}
                            </span>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 rounded-xl"
                              aria-label={`Sumar ${item.product.name}`}
                              onClick={() => updateQuantity(item.product.id, item.quantity + 1)}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                          </div>
                          <p className="font-semibold text-[var(--foreground)]">
                            {formatCurrency(item.price * item.quantity)}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-[20px] border border-dashed border-[var(--border-strong)] bg-white/62 p-8 text-center text-sm text-[var(--muted)]">
                      La venta todavía no tiene productos.
                    </div>
                  )}
                </div>

                <div className="border-t border-[var(--border)] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--muted)]">Total</span>
                    <span className="text-2xl font-semibold text-[var(--primary-strong)]">
                      {formatCurrency(cartTotal)}
                    </span>
                  </div>
                  <Button
                    className="mt-4 w-full gap-2"
                    onClick={() => void handleCreateSale()}
                    disabled={!cart.length || createSale.isPending || Boolean(saleFiscalMessage)}
                  >
                    {createSale.isPending ? (
                      "Creando venta..."
                    ) : (
                      <>
                        <FileDown className="h-4 w-4" />
                        Crear venta y descargar factura
                      </>
                    )}
                  </Button>
                  <div className="mt-3 flex items-center gap-2 text-xs text-[var(--muted)]">
                    <ShoppingCart className="h-4 w-4" />
                    <span>La factura se genera con los datos fiscales guardados del cliente.</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
