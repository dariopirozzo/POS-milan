"use client";

import { MAX_SALE_UNITS } from "@/lib/sale-limits";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Minus,
  Pencil,
  Percent,
  Plus,
  Printer,
  Download,
  ReceiptText,
  Search,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useRole } from "@/lib/auth/access";
import { getSaleForReprint } from "@/lib/api/sales";
import { OutstandingSales } from "./outstanding-sales";
import { CustomerAccount } from "@/components/customer-account";
import { ExistingSaleInvoiceDialog, InvoiceCheckoutDialog } from "@/components/invoice-checkout-dialog";
import { SaleCreditNoteButton } from "@/components/sale-credit-note";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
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
  type CustomerProfile,
  type PaymentMethod,
  type Product,
  type SaleDetail,
  type SaleInvoiceSelection,
} from "@/lib/api";
import { INVOICE_A_CONDITIONS, isFiscalRecipientRejection, storedInvoiceLetter } from "@/lib/invoice-checkout";
import {
  useCreateCustomer,
  useCustomers,
  useDeactivateCustomer,
  useUpdateCustomer,
} from "@/lib/hooks/use-customers";
import { useProducts } from "@/lib/hooks/use-products";
import { isSaphirusProduct, matchesBarcode } from "@/lib/api/products";
import { useCreateSale, useRetrySaleBilling, useSales } from "@/lib/hooks/use-sales";
import { buildMonthlySalesPdf, type MonthlySalesReport } from "@/lib/printing/monthly-sales";
import { buildDeliveryNotePdf } from "@/lib/printing/delivery-note";
import { apiRequest } from "@/lib/api/client";
import { formatCurrency } from "@/lib/utils";

const DOCUMENT_TYPES = [
  { value: "80", label: "CUIT" },
  { value: "86", label: "CUIL" },
  { value: "87", label: "CDI" },
  { value: "91", label: "Cédula extranjera" },
  { value: "94", label: "Pasaporte" },
  { value: "96", label: "DNI" },
] as const;

const IVA_CONDITIONS = [
  { value: "1", label: "IVA Responsable Inscripto", shortLabel: "Resp. Inscripto" },
  { value: "6", label: "Responsable Monotributo", shortLabel: "Monotributo" },
  { value: "13", label: "Monotributista Social", shortLabel: "Monotributo social" },
  { value: "16", label: "Monotributo Trabajador Independiente Promovido", shortLabel: "Monotributo promovido" },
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

const contactProfileFields = {
  mobile: "Celular",
  city: "Localidad",
  province: "Provincia",
  postalCode: "Código postal",
  birthDate: "Fecha de nacimiento",
} as const;

const commercialProfileFields = {
  code: "Código de cliente",
  saleTerms: "Condición de venta",
  priceList: "Lista de precios",
  seller: "Vendedor",
  transport: "Transporte",
  zone: "Zona",
  parentAccount: "Cabecera",
  creditClassification: "Clasificación de crédito",
  grossIncomeCondition: "Condición IIBB",
} as const;

const numericProfileFields = {
  creditAmount: "Crédito registrado",
  discountPercentage: "Descuento (%)",
  billingPercentage: "Facturación (%)",
} as const;

type CustomerFormState = {
  name: string;
  email: string;
  phone: string;
  documentType: string;
  documentNumber: string;
  conditionIvaReceptorId: string;
  address: string;
  notes: string;
  profile: Partial<Record<keyof CustomerProfile, string>>;
};

type CustomerCartItem = {
  product: Product;
  quantity: number;
  price: number;
};

type SalesFilter = "all" | "with_sales" | "without_sales";

const EMPTY_CUSTOMERS: Customer[] = [];
const EMPTY_PRODUCTS: Product[] = [];

const emptyCustomerForm: CustomerFormState = {
  name: "",
  email: "",
  phone: "",
  documentType: "80",
  documentNumber: "",
  conditionIvaReceptorId: "5",
  address: "",
  notes: "",
  profile: {},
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
  return customer.documentType === 80 && INVOICE_A_CONDITIONS.some(option => option.value === customer.conditionIvaReceptorId);
}

function isFiscalReady(customer: Customer) {
  return Boolean(storedInvoiceLetter(customer));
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

  return matchesBarcode(product, needle) || [product.name, product.category ?? "", product.supplier ?? ""]
    .join(" ").toLowerCase().includes(needle);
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
    profile: Object.fromEntries(Object.entries(customer.profile ?? {}).map(([field, value]) => [field, value == null ? "" : String(value)])),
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
    profile: {
      ...Object.fromEntries(Object.keys({ ...contactProfileFields, ...commercialProfileFields })
        .map(field => [field, form.profile[field as keyof CustomerProfile] ?? ""])),
      ...Object.fromEntries(Object.keys(numericProfileFields).map(field => {
        const value = form.profile[field as keyof CustomerProfile];
        return [field, value ? Number(value) : null];
      })),
    },
  };
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}

type MonthlySale = {
  id: string;
  customerId: string;
  customerName: string;
  createdAt: string;
  ticketNumber: number | null;
  total?: number;
  paid?: number;
  balance: number;
  invoiceType: "consumer_final" | "fiscal_ticket";
  voucherType: number | null;
  voucherNumber: number | null;
};

type PendingCustomerInvoice = {
  id: string;
  createdAt: string;
  status: string;
  customer?: { id: string; name: string } | null;
  total?: number;
  billingError?: string | null;
};

export default function CustomersPage() {
  const admin = useRole() === "admin";
  const customersQuery = useCustomers("", true);
  const [customerToDeactivate, setCustomerToDeactivate] = useState<Customer | null>(null);
  const [accountCustomer, setAccountCustomer] = useState<Customer | null>(null);
  const [accountSaleId, setAccountSaleId] = useState<string>();
  const [onAccount, setOnAccount] = useState(false);
  const [initialPayment, setInitialPayment] = useState("0");
  const [saleReference, setSaleReference] = useState("");
  const productsQuery = useProducts();
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const deactivateCustomer = useDeactivateCustomer();
  const createSale = useCreateSale();
  const retrySaleBilling = useRetrySaleBilling();
  const salesQuery = useSales(100, admin);

  const [search, setSearch] = useState("");
  const [salesFilter, setSalesFilter] = useState<SalesFilter>("all");
  const [customersTab, setCustomersTab] = useState<"customers" | "sales" | "arca" | "pending-invoices">("customers");
  const [commissionFrom, setCommissionFrom] = useState("");
  const [commissionTo, setCommissionTo] = useState("");
  const [customerForm, setCustomerForm] = useState<CustomerFormState>(emptyCustomerForm);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [saleStep, setSaleStep] = useState<"products" | "payment">("products");
  const [saleCustomer, setSaleCustomer] = useState<Customer | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [cart, setCart] = useState<CustomerCartItem[]>([]);
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [showInvoiceDialog, setShowInvoiceDialog] = useState(false);
  const [invoiceSaleId, setInvoiceSaleId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<Exclude<PaymentMethod, "mixed">>("cash");
  const [preparingReport, setPreparingReport] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<{ title: string; url: string; fileName: string } | null>(null);
  const pdfFrameRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => () => { if (pdfPreview) URL.revokeObjectURL(pdfPreview.url); }, [pdfPreview]);

  const customers = customersQuery.data ?? EMPTY_CUSTOMERS;
  const products = productsQuery.data ?? EMPTY_PRODUCTS;
  const commissionQuery = useQuery<{
    percentage: number;
    salesTotal: number;
    commission: number;
    salesCount: number;
    units: number;
    from: string;
    to: string;
    sales: MonthlySale[];
  }>({
    enabled: admin,
    queryKey: ["customers", "commission", commissionFrom, commissionTo],
    queryFn: () => apiRequest(
      `/customers/commission?${new URLSearchParams({
        ...(commissionFrom ? { from: commissionFrom } : {}),
        ...(commissionTo ? { to: commissionTo } : {}),
      })}`,
    ),
  });
  const operationalSalesQuery = useQuery({
    enabled: !admin && (customersTab === "sales" || customersTab === "arca"),
    queryKey: ["customers", "operational-sales"],
    queryFn: ({ signal }) => apiRequest<{ from: string; to: string; sales: MonthlySale[]; pending: PendingCustomerInvoice[] }>(
      "/customers/operational-sales", { signal },
    ),
  });
  const monthlySalesQuery = admin ? commissionQuery : operationalSalesQuery;
  const adminPendingInvoices = useMemo(
    () =>
      (salesQuery.data ?? []).filter(
        (sale) =>
          sale.invoiceType === "fiscal_ticket" &&
          sale.billingStatus === "pending" &&
          Boolean(sale.customer),
      ),
    [salesQuery.data],
  );

  const pendingCustomerInvoices: PendingCustomerInvoice[] = admin ? adminPendingInvoices : operationalSalesQuery.data?.pending ?? [];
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

        if (salesFilter === "with_sales" && customer.purchasesCount === 0) {
          return false;
        }

        if (salesFilter === "without_sales" && customer.purchasesCount > 0) {
          return false;
        }

        return true;
      }),
    [customers, salesFilter, search],
  );

  const visibleProducts = useMemo(
    () =>
      products
        .filter(isSaphirusProduct)
        .filter((product) => productMatchesSearch(product, productSearch)),
    [productSearch, products],
  );

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity * item.price, 0),
    [cart],
  );

  const cartUnits = cart.reduce((total, item) => total + item.quantity, 0);
  const paidNow = initialPayment.trim() ? Number(initialPayment) : 0;
  const invalidAdvance = onAccount && (!Number.isFinite(paidNow) || paidNow < 0 || paidNow > Math.round(cartTotal * 100) / 100);

  const requiresFiscalInvoice = paymentMethod !== "cash" && (!onAccount || Number(paidNow.toFixed(2)) > 0);
  const savedInvoiceLetter = storedInvoiceLetter(saleCustomer);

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
    setSaleStep("products");
    setSaleReference(crypto.randomUUID());
    setOnAccount(false);
    setInitialPayment("0");
    setCart([]);
    setProductSearch("");
    setPaymentMethod("cash");
  };

  const closeCustomerModal = () => {
    setIsCustomerModalOpen(false);
    setEditingCustomer(null);
    setCustomerForm(emptyCustomerForm);
  };

  const closeSaleModal = () => {
    setShowInvoiceDialog(false);
    setSaleCustomer(null);
    setCart([]);
    setProductSearch("");
  };

  const renderProfileFields = (fields: Partial<Record<keyof CustomerProfile, string>>, numeric = false) =>
    Object.entries(fields).map(([field, label]) => {
      const key = field as keyof CustomerProfile;
      return (
        <div key={key} className="space-y-2">
          <Label htmlFor={`customer-profile-${key}`}>{label}</Label>
          <Input id={`customer-profile-${key}`} type={numeric ? "number" : key === "birthDate" ? "date" : "text"}
            min={numeric ? 0 : undefined}
            max={numeric && key !== "creditAmount" ? 100 : undefined}
            step={numeric ? 0.01 : undefined}
            maxLength={numeric ? undefined : 200}
            value={customerForm.profile[key] ?? ""}
            onChange={event => {
              const value = event.target.value;
              setCustomerForm(current => ({ ...current, profile: { ...current.profile, [key]: value } }));
            }}
          />
        </div>
      );
    });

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

  const confirmCustomerDeactivation = async () => {
    if (!customerToDeactivate) return;
    try {
      await deactivateCustomer.mutateAsync(customerToDeactivate.id);
      setCustomerToDeactivate(null);
      toast.success("Cliente dado de baja.");
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo dar de baja al cliente"));
    }
  };

  const reactivateCustomer = async () => {
    if (!editingCustomer) return;
    try {
      const customer = await updateCustomer.mutateAsync({ id: editingCustomer.id, payload: { inactive: false } });
      setEditingCustomer(customer);
      toast.success("Cliente dado de alta.");
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo dar de alta al cliente"));
    }
  };

  const previewMonthlySales = async () => {
    setPreparingReport(true);
    try {
      const report = await apiRequest<MonthlySalesReport>("/customers/monthly-sales-print");
      if (!report.sales.length) {
        toast.info("Todavía no hay ventas Saphirus este mes.");
        return;
      }
      const { pdf, fileName } = buildMonthlySalesPdf(report);
      setPdfPreview({ title: "Ventas del mes · Clientes Saphirus", url: URL.createObjectURL(pdf.output("blob")), fileName });
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo generar el listado de ventas."));
    } finally {
      setPreparingReport(false);
    }
  };

  const previewDeliveryNote = async (sale: SaleDetail) => {
    try {
      // Billing retries can return only the operational summary for employees.
      const printable = Array.isArray(sale.items) ? sale : await getSaleForReprint(sale.id);
      const { pdf, fileName } = buildDeliveryNotePdf(printable);
      setPdfPreview({ title: "Vista previa del remito", url: URL.createObjectURL(pdf.output("blob")), fileName });
    } catch {
      toast.warning("Venta registrada. Podés descargar el remito desde la cuenta del cliente.");
    }
  };

  const handleRetryPendingInvoice = async (saleId: string) => {
    try {
      const sale = await retrySaleBilling.mutateAsync(saleId);

      if (sale.status === "completed" && sale.billingStatus === "billed") {
        await previewDeliveryNote(sale);
        toast.success("Factura autorizada. Venta confirmada y stock descontado.");
      } else {
        toast.warning(sale.billingError ?? "La factura sigue pendiente de ARCA.");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo reintentar la factura"));
    }
  };

  const addProduct = (product: Product) => {
    setCart((current) => {
      const existing = current.find((item) => item.product.id === product.id);

      if (!existing) {
        return [...current, { product, quantity: 1, price: product.price }];
      }

      return current.map((item) =>
        item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item,
      );
    });
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (!Number.isSafeInteger(quantity) || quantity < 1) return;
    setCart((current) => current.map((item) =>
      item.product.id === productId ? { ...item, quantity } : item,
    ));
  };

  const updatePrice = (productId: string, price: number) => {
    setCart((current) => current.map((item) =>
      item.product.id === productId ? { ...item, price } : item,
    ));
  };

  const removeFromCart = (productId: string) => {
    setCart((current) => current.filter((item) => item.product.id !== productId));
  };

  const handleCreateSale = async (invoice?: SaleInvoiceSelection) => {
    if (!saleCustomer || createSale.isPending || invalidAdvance) {
      return false;
    }

    if (!cart.length) {
      toast.error("Agregá al menos un producto.");
      return false;
    }

    try {
      const result = await createSale.mutateAsync({
        ...invoice,
        customerId: saleCustomer.id,
        clientReference: saleReference,
        ...(onAccount ? { initialPayment: paidNow } : {}),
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
        await previewDeliveryNote(result.sale);
        toast.success(onAccount
          ? `Venta a cuenta registrada. Saldo pendiente: ${formatCurrency(cartTotal - paidNow)}.`
          : "Venta registrada.");
      }
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudo crear la venta"));
      return false;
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
        {admin && <Card className="overflow-hidden border-[rgba(48,89,75,0.32)] bg-[linear-gradient(120deg,var(--eucalyptus-soft),white_58%,var(--cream-soft))]">
          <CardContent className="p-4 sm:p-5">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--success)] text-white">
                  <Percent className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold">Comisión ventas de Clientes</h2>
                  </div>
                  {commissionQuery.isPending ? (
                    <p className="mt-1 text-sm text-[var(--muted)]">Calculando ventas del período…</p>
                  ) : commissionQuery.isError ? (
                    <p className="mt-1 text-sm text-[var(--danger)]">No se pudo calcular la comisión.</p>
                  ) : (
                    <>
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        Ventas realizadas desde Clientes: {formatCurrency(commissionQuery.data.salesTotal)}
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        {commissionQuery.data.salesCount} ventas · {commissionQuery.data.units} unidades · Puesto de venta 012
                      </p>
                    </>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="space-y-1">
                  <Label htmlFor="commission-from" className="text-xs">Desde</Label>
                  <Input id="commission-from" className="h-10 w-36 bg-white" type="date" value={commissionFrom} max={commissionTo || undefined} onChange={event => setCommissionFrom(event.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="commission-to" className="text-xs">Hasta</Label>
                  <Input id="commission-to" className="h-10 w-36 bg-white" type="date" value={commissionTo} min={commissionFrom || undefined} onChange={event => setCommissionTo(event.target.value)} />
                </div>
                <div className="rounded-xl bg-white px-4 py-2 text-right shadow-[var(--shadow-sm)]">
                  <p className="text-xs font-semibold text-[var(--muted)]">Comisión acumulada</p>
                  <p className="text-2xl font-bold text-[var(--success)]">{commissionQuery.data ? formatCurrency(commissionQuery.data.commission) : "—"}</p>
                  {commissionQuery.data && (
                    <p className="text-xs text-[var(--muted)]">
                      {(commissionFrom || commissionTo) ? "Período filtrado" : "Mes actual"}
                      {" · "}{new Date(`${commissionQuery.data.from}T12:00:00-03:00`).toLocaleDateString("es-AR")} a {new Date(`${commissionQuery.data.to}T12:00:00-03:00`).toLocaleDateString("es-AR")}
                    </p>
                  )}
                </div>
                {(commissionFrom || commissionTo) && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => {
                    setCommissionFrom("");
                    setCommissionTo("");
                  }}>
                    Limpiar
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>}

        <div className="flex w-fit max-w-full flex-wrap rounded-2xl border bg-white p-1 shadow-[var(--shadow-sm)]">
          <button
            type="button"
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${customersTab === "customers" ? "bg-[var(--primary-strong)] text-white" : "text-[var(--muted)]"}`}
            onClick={() => setCustomersTab("customers")}
          >
            Clientes
          </button>
          <button
            type="button"
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${customersTab === "sales" ? "bg-[var(--primary-strong)] text-white" : "text-[var(--muted)]"}`}
            onClick={() => setCustomersTab("sales")}
          >
            Ventas del mes
            {commissionQuery.data && <span className="ml-2 rounded-full bg-black/10 px-2 py-0.5 text-xs">{commissionQuery.data.salesCount}</span>}
          </button>
          <button
            type="button"
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${customersTab === "pending-invoices" ? "bg-[var(--primary-strong)] text-white" : "text-[var(--muted)]"}`}
            onClick={() => setCustomersTab("pending-invoices")}
          >
            Facturas pendientes
          </button>
          <button
            type="button"
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${customersTab === "arca" ? "bg-[var(--tertiary)] text-[#402800]" : "text-[var(--muted)]"}`}
            onClick={() => setCustomersTab("arca")}
          >
            Pendientes ARCA
            {admin && pendingCustomerInvoices.length > 0 && (
              <span className="ml-2 rounded-full bg-white/70 px-2 py-0.5 text-xs">{pendingCustomerInvoices.length}</span>
            )}
          </button>
        </div>

        {customersTab === "sales" && (
          <Card className="overflow-hidden border-[var(--whole-wheat)] bg-white/95">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <CardDescription>Puesto de venta 012</CardDescription>
                  <CardTitle>Ventas a clientes</CardTitle>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {monthlySalesQuery.data
                      ? `${new Date(`${monthlySalesQuery.data.from}T12:00:00-03:00`).toLocaleDateString("es-AR")} al ${new Date(`${monthlySalesQuery.data.to}T12:00:00-03:00`).toLocaleDateString("es-AR")}`
                      : "Cargando período…"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {admin && <Badge variant="outline">{commissionQuery.data?.salesCount ?? 0} ventas</Badge>}
                  <Button type="button" onClick={previewMonthlySales} disabled={preparingReport}>
                    <Printer className="h-4 w-4" />
                    {preparingReport ? "Preparando listado…" : "Imprimir ventas del mes"}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {monthlySalesQuery.isPending ? (
                <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
              ) : monthlySalesQuery.isError ? (
                <Button variant="outline" onClick={() => monthlySalesQuery.refetch()}>Reintentar consulta</Button>
              ) : !monthlySalesQuery.data?.sales.length ? (
                <div className="rounded-2xl border border-dashed p-10 text-center">
                  <p className="font-semibold">No hay ventas a clientes en este período.</p>
                  <p className="mt-2 text-sm text-[var(--muted)]">Las nuevas ventas creadas desde Clientes aparecerán acá.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border">
                  <Table className="min-w-[900px] [&_td]:py-4 [&_th]:py-4">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Venta / comprobante</TableHead>
                        {admin && <><TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Cobrado</TableHead></>}
                        <TableHead className="text-right">Saldo</TableHead>
                        <TableHead className="text-right">Cuenta</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {monthlySalesQuery.data.sales.map(sale => {
                        const customer = customers.find(item => item.id === sale.customerId);
                        const document = sale.voucherType && sale.voucherNumber
                          ? `Factura ${sale.voucherType === 1 ? "A" : sale.voucherType === 6 ? "B" : sale.voucherType === 11 ? "C" : sale.voucherType} ${String(sale.voucherNumber).padStart(8, "0")}`
                          : sale.invoiceType === "fiscal_ticket" ? "Factura pendiente" : "Registro interno";
                        return (
                          <TableRow key={sale.id}>
                            <TableCell>
                              <span className="whitespace-nowrap text-sm">
                                {new Date(sale.createdAt).toLocaleString("es-AR", {
                                  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
                                  timeZone: "America/Argentina/Buenos_Aires",
                                })}
                              </span>
                            </TableCell>
                            <TableCell className="font-semibold">{sale.customerName}</TableCell>
                            <TableCell>
                              <div>Venta #{sale.ticketNumber ?? sale.id.slice(-6)}</div>
                              <div className="mt-1 text-xs text-[var(--muted)]">{document}</div>
                            </TableCell>
                            {admin && <><TableCell className="text-right font-semibold">{formatCurrency(sale.total ?? 0)}</TableCell>
                            <TableCell className="text-right">{formatCurrency(sale.paid ?? 0)}</TableCell></>}
                            <TableCell className="text-right">
                              <Badge variant={sale.balance > 0 ? "destructive" : "success"} className="tabular-nums">
                                {formatCurrency(sale.balance)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                {admin && sale.voucherNumber && [1, 6, 11, 51].includes(sale.voucherType ?? 0) ? (
                                  <SaleCreditNoteButton saleId={sale.id} />
                                ) : null}
                                <Button size="sm" variant="outline" disabled={!customer} onClick={() => customer && setAccountCustomer(customer)}>
                                  Ver cuenta
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {customersTab === "pending-invoices" && (
          <OutstandingSales
            customers={customers}
            onOpen={(customer, saleId) => {
              setAccountSaleId(saleId);
              setAccountCustomer(customer);
            }}
          />
        )}

        {customersTab === "arca" && (
          <Card className="border-[rgba(255,179,0,0.32)] bg-[rgba(255,179,0,0.08)]">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardDescription>Atención</CardDescription>
                  <CardTitle>Autorizaciones pendientes de ARCA</CardTitle>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Ventas de Clientes que todavía no tienen un comprobante autorizado por ARCA.
                  </p>
                </div>
                {admin && <Badge variant="warning">{pendingCustomerInvoices.length} pendientes</Badge>}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {!admin && operationalSalesQuery.isPending ? <p>Cargando facturas…</p> : !admin && operationalSalesQuery.isError ? (
                <Button variant="outline" onClick={() => operationalSalesQuery.refetch()}>Reintentar consulta</Button>
              ) : !pendingCustomerInvoices.length ? (
                <div className="rounded-2xl border border-dashed border-[rgba(255,179,0,0.35)] bg-white/70 p-10 text-center">
                  <p className="font-semibold">No hay autorizaciones pendientes.</p>
                  <p className="mt-2 text-sm text-[var(--muted)]">Todas las facturas de Clientes autorizadas están al día.</p>
                </div>
              ) : pendingCustomerInvoices.map((sale) => {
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
                        {admin && <Badge variant="outline">{formatCurrency(sale.total ?? 0)}</Badge>}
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
                        {sale.status === "pending_billing"
                          ? "La venta no descontó stock ni impactó caja."
                          : "La venta ya estaba registrada; falta completar la autorización fiscal."}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      {admin && customer ? (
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
                        onClick={() => {
                          if (!admin || isFiscalRecipientRejection(sale.billingError)) setInvoiceSaleId(sale.id);
                          else void handleRetryPendingInvoice(sale.id);
                        }}
                        disabled={retrySaleBilling.isPending}
                      >
                        <ReceiptText className="h-4 w-4" />
                        {retrySaleBilling.isPending && retrySaleBilling.variables === sale.id
                          ? "Generando..."
                          : isFiscalRecipientRejection(sale.billingError) ? "Corregir datos fiscales" : "Generar factura"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        {customersTab === "customers" && <Card className="border-[var(--whole-wheat)] bg-white/95">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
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
                <Button className="gap-2 bg-[var(--success)] hover:bg-[#325544]" onClick={openCreateCustomerModal}>
                  <UserPlus className="h-4 w-4" />
                  Agregar cliente
                </Button>
              </div>
              <div className={admin ? "grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.45fr)]" : "grid min-w-0 gap-2"}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar por nombre, email, CUIT o teléfono"
                    className="pl-11"
                  />
                </div>
                {admin && <Select
                  aria-label="Filtro de ventas"
                  value={salesFilter}
                  onChange={(event) => setSalesFilter(event.target.value as SalesFilter)}
                >
                  <option value="all">Todas las ventas</option>
                  <option value="with_sales">Con ventas</option>
                  <option value="without_sales">Sin ventas</option>
                </Select>}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 md:grid-cols-2 lg:hidden">
              {customersQuery.isLoading ? (
                Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-36" />)
              ) : filteredCustomers.length ? (
                filteredCustomers.map((customer) => (
                  <article
                    key={customer.id}
                    className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-sm)]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words font-semibold text-[var(--foreground)]">{customer.name}</span>
                      {customer.inactive && <Badge variant="secondary">Baja</Badge>}
                      {isInvoiceAProfile(customer) ? <Badge variant="default">Factura A</Badge> : null}
                      {!isFiscalReady(customer) ? <Badge variant="warning">Datos incompletos</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {customer.documentNumber
                        ? `${documentTypeLabel(customer.documentType)} ${customer.documentNumber} · ${ivaConditionLabel(customer.conditionIvaReceptorId)}`
                        : "Sin documento fiscal"}
                    </p>
                    <p className="mt-1 break-all text-sm text-[var(--secondary)]">{customer.email || "Sin email"}</p>

                    <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                      {admin && <div className="rounded-xl bg-[var(--background)] p-2.5 text-center">
                        <p className="text-xs text-[var(--muted)]">Ventas</p>
                        <p className="mt-0.5 font-semibold">{customer.purchasesCount}</p>
                      </div>}
                      <div className="rounded-xl bg-[var(--background)] p-2.5 text-center">
                        <p className="text-xs text-[var(--muted)]">Saldo pendiente</p>
                        <Badge variant={customer.outstandingBalance > 0 ? "destructive" : "success"} className="mt-0.5 tabular-nums">
                          {formatCurrency(customer.outstandingBalance)}
                        </Badge>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3">
                      <Button
                        className="col-span-2"
                        aria-label={`Nueva venta para ${customer.name}`}
                        onClick={() => openSaleModal(customer)}
                        disabled={Boolean(customer.inactive)}
                      >
                        <ReceiptText className="h-4 w-4" />
                        Nueva venta
                      </Button>
                      <Button variant="outline" onClick={() => setAccountCustomer(customer)}>Ver cuenta</Button>
                      {admin && <>
                      <Button
                        variant="outline"
                        aria-label={`Editar ${customer.name}`}
                        onClick={() => openEditCustomerModal(customer)}
                      >
                        <Pencil className="h-4 w-4" />
                        Editar
                      </Button>
                      <Button
                        variant="outline"
                        aria-label={`Dar de baja a ${customer.name}`}
                        onClick={() => setCustomerToDeactivate(customer)}
                        disabled={Boolean(customer.inactive) || deactivateCustomer.isPending}
                      >
                        <Trash2 className="h-4 w-4" />
                        Dar de baja
                      </Button>
                      </>}
                    </div>
                  </article>
                ))
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center md:col-span-2">
                  <p className="text-base font-semibold text-[var(--foreground)]">No hay clientes para esos filtros</p>
                  <p className="mt-2 text-sm text-[var(--muted)]">Probá otra búsqueda o agregá un cliente nuevo.</p>
                </div>
              )}
            </div>

            <div className="hidden overflow-hidden rounded-[24px] border border-[var(--border)] bg-white/76 lg:block">
              <div className="w-full">
                <Table className="w-full table-fixed [&_td]:px-2.5 [&_td]:py-3 [&_th]:px-2.5 [&_th]:py-3">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[25%]">Nombre</TableHead>
                      <TableHead className="w-[16%]">Email</TableHead>
                      {admin && <TableHead className="w-[14%] text-center">Cantidad de ventas</TableHead>}
                      <TableHead className="w-[15%] text-center">Saldo pendiente</TableHead>
                      <TableHead className="w-[14%] text-center">Crear venta</TableHead>
                      <TableHead className="w-[16%] text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customersQuery.isLoading ? (
                      Array.from({ length: 6 }).map((_, index) => (
                        <TableRow key={index}>
                          <TableCell colSpan={admin ? 6 : 5}>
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
                                {customer.inactive && <Badge variant="secondary">Baja</Badge>}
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
                            <span className="block break-all text-sm text-[var(--secondary)]">
                              {customer.email || "Sin email"}
                            </span>
                          </TableCell>
                          {admin && <TableCell className="text-center font-semibold">
                            {customer.purchasesCount}
                          </TableCell>}
                          <TableCell className="text-center">
                            <Badge variant={customer.outstandingBalance > 0 ? "destructive" : "success"} className="tabular-nums">
                              {formatCurrency(customer.outstandingBalance)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-center">
                            <Button
                              size="sm"
                              className="whitespace-nowrap"
                              aria-label={`Agregar venta para ${customer.name}`}
                              onClick={() => openSaleModal(customer)}
                              disabled={Boolean(customer.inactive)}
                            >
                              <ReceiptText className="h-4 w-4" />
                              Crear venta
                            </Button>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center justify-end gap-1.5">
                              <Button size="sm" variant="outline" className="px-2" onClick={() => setAccountCustomer(customer)}>Cuenta</Button>
                              {admin && <>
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
                                title="Dar de baja al cliente"
                                aria-label={`Dar de baja a ${customer.name}`}
                                onClick={() => setCustomerToDeactivate(customer)}
                                disabled={Boolean(customer.inactive) || deactivateCustomer.isPending}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                              </>}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={admin ? 6 : 5}>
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
        </Card>}
      </div>

      {customerToDeactivate && (
        <Modal label="Dar de baja al cliente" onClose={() => { if (!deactivateCustomer.isPending) setCustomerToDeactivate(null); }}>
          <ModalPanel className="max-w-md space-y-4 p-4 sm:p-6">
            <h2 className="text-xl font-semibold">Dar de baja a {customerToDeactivate.name}</h2>
            <p className="text-sm">El cliente seguirá en el listado con su historial y quedará inhabilitado para nuevas ventas.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button autoFocus variant="outline" disabled={deactivateCustomer.isPending} onClick={() => setCustomerToDeactivate(null)}>Cancelar</Button>
              <Button variant="destructive" disabled={deactivateCustomer.isPending} onClick={() => void confirmCustomerDeactivation()}>
                {deactivateCustomer.isPending ? "Guardando…" : "Dar de baja"}
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      )}

      {accountCustomer && (
        <CustomerAccount
          admin={admin}
          customer={accountCustomer}
          onIssued={previewDeliveryNote}
          initialSaleId={accountSaleId}
          onClose={() => { setAccountCustomer(null); setAccountSaleId(undefined); }}
          onNewSale={() => {
            const selectedCustomer = accountCustomer;
            setAccountSaleId(undefined);
            setAccountCustomer(null);
            openSaleModal(selectedCustomer);
          }}
        />
      )}

      {isCustomerModalOpen ? (
        <Modal label="Ficha del cliente" onClose={closeCustomerModal}>
          <ModalPanel className="max-w-3xl p-3 sm:p-5">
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

            {editingCustomer?.inactive && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                <Badge variant="secondary">Baja</Badge>
                <Button variant="outline" disabled={updateCustomer.isPending} onClick={() => void reactivateCustomer()}>
                  Dar de alta
                </Button>
              </div>
            )}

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

              {renderProfileFields(contactProfileFields)}

              <fieldset className="grid min-w-0 gap-4 rounded-xl border p-3 md:col-span-2 md:grid-cols-2">
                <legend className="px-2 font-semibold">Datos comerciales</legend>
                {renderProfileFields(commercialProfileFields)}
                {renderProfileFields(numericProfileFields, true)}
              </fieldset>

              {editingCustomer && (
                <p className="text-sm text-[var(--muted)] md:col-span-2">
                  Alta {new Date(editingCustomer.createdAt).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}
                  {editingCustomer.createdByName && ` · Operador: ${editingCustomer.createdByName}`}
                </p>
              )}

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="customer-notes">Notas y observaciones de facturación</Label>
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
          </ModalPanel>
        </Modal>
      ) : null}

      {saleCustomer ? (

        <Modal label="Nueva venta para cliente" onClose={() => { if (!createSale.isPending) closeSaleModal(); }}>
          <ModalPanel className="max-w-5xl">
            <div className="flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-6">
              <div>
                <h2 className="text-xl font-semibold">Nueva venta</h2>
                <p className="mt-1 break-words text-sm text-[var(--muted)]">{saleCustomer.name}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={closeSaleModal} disabled={createSale.isPending} aria-label="Cerrar venta">
                <X className="h-5 w-5" />
              </Button>
            </div>

            <ol aria-label="Pasos de la venta" className="flex flex-wrap gap-2 px-4 pt-4 text-sm sm:px-6">
              <li aria-current={saleStep === "products" ? "step" : undefined} className={saleStep === "products" ? "font-bold" : "text-[var(--muted)]"}>1. Productos</li>
              <li aria-hidden="true">›</li>
              <li aria-current={saleStep === "payment" ? "step" : undefined} className={saleStep === "payment" ? "font-bold" : "text-[var(--muted)]"}>2. Cobro y comprobante</li>
            </ol>

            {saleStep === "products" ? (
              <div className="grid min-w-0 gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:px-6">
                <section className="min-w-0 space-y-3">
                  <Label htmlFor="customer-sale-product-search">Buscar producto</Label>
                  <p className="-mt-2 text-xs text-[var(--muted)]">
                    {visibleProducts.length} productos Saphirus encontrados
                  </p>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <Input id="customer-sale-product-search" value={productSearch}
                      onChange={event => setProductSearch(event.target.value)}
                      placeholder="Nombre o código de barras" className="pl-11" />
                  </div>
                  <div className="max-h-64 overflow-y-auto overscroll-contain rounded-xl border md:max-h-[26rem]">
                    {productsQuery.isLoading ? (
                      <div className="space-y-2 p-3"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
                    ) : visibleProducts.length ? visibleProducts.map(product => {
                      const inCart = cart.find(item => item.product.id === product.id)?.quantity ?? 0;
                      return (
                        <div key={product.id} className="flex items-center justify-between gap-2 border-b p-3 last:border-b-0">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold">{product.name}</p>
                            <p className="text-xs text-[var(--muted)]">
                              {formatCurrency(product.price)} · {product.stock <= 0
                                ? <span className="font-semibold text-[var(--danger)]">Sin stock</span>
                                : `${product.stock} en stock`}
                              {inCart > 0 && ` · ${inCart} en carrito`}
                            </p>
                          </div>
                          <Button variant="outline" onClick={() => addProduct(product)}
                            aria-label={`Agregar ${product.name}`}><Plus className="h-4 w-4" /> Agregar</Button>
                        </div>
                      );
                    }) : <p className="p-4 text-sm text-[var(--muted)]">No se encontraron productos Saphirus con esa búsqueda.</p>}
                  </div>
                </section>
                <section className="min-w-0 space-y-3">
                  <h3 className="font-semibold">Carrito · {cartUnits} {cartUnits === 1 ? "unidad" : "unidades"}</h3>
                <div className="space-y-2">
                  {cart.length ? (
                    cart.map((item) => (
                      <div
                        key={item.product.id}
                        className="rounded-[20px] border border-[var(--border)] bg-[var(--card)] p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-[var(--foreground)]">
                              {item.product.name}
                            </p>
                            {item.quantity > item.product.stock && (
                              <p role="status" className="mt-1 text-xs font-semibold text-amber-800">
                                {item.product.stock <= 0 ? "Sin stock" : "Stock insuficiente"} · Stock registrado: {item.product.stock}
                              </p>
                            )}
                            <label className="mt-2 flex max-w-56 items-center gap-2 text-xs text-[var(--muted)]">
                              <span className="shrink-0">Precio unitario</span>
                              <span className="relative min-w-0 flex-1">
                                <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-sm">$</span>
                                <Input
                                  type="text"
                                  inputMode="decimal"
                                  value={priceDrafts[item.product.id] ?? String(item.price)}
                                  onChange={(event) => setPriceDrafts((current) => ({
                                    ...current,
                                    [item.product.id]: event.target.value,
                                  }))}
                                  onBlur={(event) => {
                                    const rawPrice = event.currentTarget.value.trim().replace(/\s/g, "");
                                    const normalizedPrice = rawPrice.includes(",")
                                      ? rawPrice.replace(/\./g, "").replace(",", ".")
                                      : rawPrice;
                                    const parsedPrice = Number(normalizedPrice);
                                    if (rawPrice && Number.isFinite(parsedPrice) && parsedPrice >= 0) {
                                      updatePrice(item.product.id, parsedPrice);
                                    }
                                    setPriceDrafts((current) => {
                                      const next = { ...current };
                                      delete next[item.product.id];
                                      return next;
                                    });
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") event.currentTarget.blur();
                                  }}
                                  onFocus={(event) => event.currentTarget.select()}
                                  className="h-8 w-full rounded-lg px-2 pl-6 text-sm font-medium tabular-nums shadow-none"
                                  aria-label={`Precio unitario de ${item.product.name}`}
                                />
                              </span>
                            </label>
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
                              disabled={item.quantity <= 1}
                              onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <Input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              step={1}
                              value={quantityDrafts[item.product.id] ?? String(item.quantity)}
                              onChange={(event) => setQuantityDrafts((current) => ({
                                ...current,
                                [item.product.id]: event.target.value,
                              }))}
                              onBlur={(event) => {
                                const parsed = Number.parseInt(event.currentTarget.value, 10);
                                if (Number.isInteger(parsed) && parsed > 0) {
                                  updateQuantity(item.product.id, parsed);
                                }
                                setQuantityDrafts((current) => {
                                  const next = { ...current };
                                  delete next[item.product.id];
                                  return next;
                                });
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") event.currentTarget.blur();
                              }}
                              onClick={(event) => event.stopPropagation()}
                              className="quantity-input h-8 w-12 border-0 bg-transparent p-0 text-center text-sm font-semibold shadow-none focus-visible:ring-0"
                              aria-label={`Cantidad de ${item.product.name}`}
                            />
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
                </section>
              </div>
            ) : (
              <div className="grid min-w-0 gap-4 p-4 md:grid-cols-2 sm:px-6">
                <fieldset disabled={createSale.isPending} className="min-w-0 space-y-3 rounded-xl border p-3">
                  <legend className="px-1 font-semibold">Forma de cobro</legend>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant={onAccount ? "outline" : "default"} aria-pressed={!onAccount} onClick={() => setOnAccount(false)}>Pago completo</Button>
                    <Button variant={onAccount ? "default" : "outline"} aria-pressed={onAccount} onClick={() => setOnAccount(true)}>A cuenta</Button>
                  </div>
                  {onAccount && (
                    <div className="space-y-2">
                      <Label htmlFor="sale-initial-payment">Anticipo</Label>
                      <Input id="sale-initial-payment" type="number" min={0} max={Math.round(cartTotal * 100) / 100} step={0.01}
                        value={initialPayment} onChange={event => setInitialPayment(event.target.value)} aria-invalid={invalidAdvance} />
                      {invalidAdvance ? <p role="alert" className="text-sm text-[var(--danger)]">Ingresá un importe entre cero y el total.</p>
                        : <p className="text-sm">Saldo pendiente <strong>{formatCurrency(cartTotal - paidNow)}</strong></p>}
                    </div>
                  )}
                  {(!onAccount || paidNow > 0) && (
                    <div className="space-y-2">
                      <Label htmlFor="sale-payment-method">{onAccount ? "Medio del anticipo" : "Medio de pago"}</Label>
                      <Select id="sale-payment-method" value={paymentMethod}
                        onChange={event => setPaymentMethod(event.target.value as Exclude<PaymentMethod, "mixed">)}>
                        {PAYMENT_METHODS.map(method => <option key={method.value} value={method.value}>{method.label}</option>)}
                      </Select>
                    </div>
                  )}
                </fieldset>

                <fieldset disabled={createSale.isPending} className="min-w-0 space-y-3 rounded-xl border p-3">
                  <legend className="px-1 font-semibold">Comprobante</legend>
                  <p aria-live="polite" className="font-medium">
                    {requiresFiscalInvoice
                      ? savedInvoiceLetter ? `Factura ${savedInvoiceLetter} por ARCA` : "Factura por ARCA"
                      : "Ticket interno"}
                  </p>
                  <p className="text-sm text-[var(--muted)]">
                    {onAccount && requiresFiscalInvoice ? "La factura se emite por el total de la venta." : "El comprobante se asocia al cliente seleccionado."}
                  </p>
                </fieldset>
              </div>
            )}

            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-white px-4 py-3 sm:px-6">
              <div aria-live="polite">
                <p className="text-sm text-[var(--muted)]">{cartUnits} {cartUnits === 1 ? "unidad" : "unidades"}</p>
                <p className="text-xl font-semibold tabular-nums">{formatCurrency(cartTotal)}</p>
              </div>
              {saleStep === "products" ? (
                <Button disabled={!cart.length} onClick={event => {
                  if (cartUnits > MAX_SALE_UNITS) {
                    toast.error(`Máximo de ${MAX_SALE_UNITS} unidades por venta.`);
                    return;
                  }
                  event.currentTarget.closest("[tabindex='0']")?.scrollTo({ top: 0 });
                  setSaleStep("payment");
                }}>Continuar al cobro</Button>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={createSale.isPending} onClick={() => setSaleStep("products")}>Volver a productos</Button>
                  <Button onClick={() => {
                    if (requiresFiscalInvoice && savedInvoiceLetter !== "B") {
                      setShowInvoiceDialog(true);
                    } else {
                      void handleCreateSale(requiresFiscalInvoice && savedInvoiceLetter ? { invoiceLetter: savedInvoiceLetter } : undefined);
                    }
                  }}
                    disabled={!cart.length || createSale.isPending || invalidAdvance}>
                    {createSale.isPending ? "Guardando…" : onAccount ? "Registrar venta a cuenta" : "Confirmar cobro"}
                  </Button>
                </div>
              )}
            </div>
          </ModalPanel>
        </Modal>
      ) : null}
      {saleCustomer && showInvoiceDialog && (
        <InvoiceCheckoutDialog
          customer={saleCustomer}
          total={cartTotal}
          initialLetter={savedInvoiceLetter === "A" ? "A" : undefined}
          onClose={() => setShowInvoiceDialog(false)}
          onConfirm={handleCreateSale}
        />
      )}
      {invoiceSaleId && (
        <ExistingSaleInvoiceDialog saleId={invoiceSaleId} onClose={() => setInvoiceSaleId(null)}
          onIssued={previewDeliveryNote} />
      )}
      {pdfPreview && (
        <Modal label={pdfPreview.title} onClose={() => setPdfPreview(null)}>
          <ModalPanel className="flex h-full max-w-5xl flex-col overflow-hidden">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-3 sm:px-5 sm:py-4">
              <p className="font-semibold">{pdfPreview.title}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => {
                  try {
                    const frame = pdfFrameRef.current?.contentWindow;
                    if (!frame) throw new Error();
                    frame.focus();
                    frame.print();
                  } catch {
                    toast.error("No se pudo abrir la impresión. Descargá el PDF para imprimirlo.");
                  }
                }}><Printer className="h-4 w-4" /> Imprimir</Button>
                <Button type="button" variant="outline" onClick={() => {
                  const link = document.createElement("a");
                  link.href = pdfPreview.url;
                  link.download = pdfPreview.fileName;
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                }}><Download className="h-4 w-4" /> Descargar PDF</Button>
                <Button type="button" onClick={() => setPdfPreview(null)}>Cerrar</Button>
              </div>
            </div>
            <iframe ref={pdfFrameRef} title={pdfPreview.title} src={pdfPreview.url} className="min-h-0 w-full flex-1 border-0" />
          </ModalPanel>
        </Modal>
      )}
    </AppShell>
  );
}
