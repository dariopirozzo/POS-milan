export type VatTreatment = 0 | 2.5 | 5 | 10.5 | 21 | 27 | "exempt" | "untaxed";

export type Product = {
  id: string;
  createdAt?: string;
  updatedAt?: string;
  name: string;
  barcode?: string;
  alternateBarcodes?: string[];
  price: number;
  cost: number;
  profitPercentage: number;
  stock: number;
  category?: string;
  supplier?: string;
  supplierId?: string | null;
  minimumStock: number;
  soldCount: number;
  vatTreatment?: VatTreatment | null;
};

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  username?: string;
  role: "admin" | "employee";
  businessId: string;
  createdAt: string;
};

export type AuthSession = {
  token: string;
  user: AuthUser;
};

export type LoginInput = {
  identifier: string;
  password: string;
};

export type DashboardMetrics = {
  todaySales: number;
  monthSales: number;
  lowStockProducts: number;
  topSellingProduct: string;
  cashPeriodSales: number;
  salesCountToday: number;
  productsSoldToday: number;
  averageTicket: number;
  hasOpenCashRegister: boolean;
};

export type SalesByDay = {
  day: string;
  amount: number;
};

export type ProductPerformance = {
  product: string;
  amount: number;
};

export type AnalyticsResponse = {
  metrics: DashboardMetrics;
  salesByDay: SalesByDay[];
  topProducts: ProductPerformance[];
  profitMargins: ProductPerformance[];
};

export type SalesInsightsRange = {
  from: string;
  to: string;
  salesCount: number;
  totalSales: number;
  topProduct: {
    productId: string;
    name: string;
    quantitySold: number;
    totalRevenue: number;
  } | null;
};

export type CartItem = {
  product: Product;
  quantity: number;
  price: number;
};

export type InvoiceType = "consumer_final" | "fiscal_ticket";
export type SinglePaymentMethod = "cash" | "transfer" | "credit_card" | "debit_card";
export type PaymentMethod = SinglePaymentMethod | "mixed";
export type TicketStatus = "not_requested" | "ready" | "printed";
export type BillingStatus = "not_applicable" | "pending" | "billed";
export type SaleStatus = "completed" | "pending_billing" | "cancelled";

export type InvoiceLetter = "A" | "B";

export type FiscalRecipientInput = {
  name?: string;
  address?: string;
  documentType: number;
  documentNumber: string;
  conditionIvaReceptorId: number;
};

export type SaleInvoiceSelection = {
  invoiceLetter: InvoiceLetter;
  fiscalRecipient?: FiscalRecipientInput | null;
};

export type PaymentAllocation = {
  method: SinglePaymentMethod;
  amount: number;
};

export type CreateSaleInput = {
  clientReference?: string;
  invoiceType?: InvoiceType;
  invoiceLetter?: InvoiceLetter;
  fiscalRecipient?: FiscalRecipientInput | null;
  paymentMethod: PaymentMethod;
  initialPayment?: number;
  paymentBreakdown?: PaymentAllocation[];
  discountPercentage?: number;
  printRequested?: boolean;
  customerId?: string;
  items: Array<{
    productId: string;
    quantity: number;
    price: number;
  }>;
};

export type SaleSessionSummary = {
  id: string;
  status: "open" | "closed";
  openedAt: string;
  closedAt: string | null;
};

export type FiscalInvoiceData = {
  provider: "arca";
  issuerCuit?: number;
  issuerName?: string;
  issuerGrossIncomeRegistration?: string;
  issuerActivityStartDate?: string;
  issuerVatLabel?: string;
  netAmount?: number;
  vatAmount?: number;
  vatBreakdown?: Array<{ rate: number; netAmount: number; vatAmount: number }>;
  fiscalDate?: string;
  legend?: string;
  observations?: Array<{ code?: number; message?: string }>;
  pointOfSale: number;
  voucherType: number;
  voucherNumber: number;
  cae: string;
  caeDueDate: string;
  documentType: number;
  documentNumber: number;
  total: number;
  currency: string;
  pdfUrl?: string | null;
};

export type SaleCustomer = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  documentType?: number | null;
  documentNumber?: string | null;
  conditionIvaReceptorId?: number | null;
  address?: string | null;
};

export type FiscalCreditNoteData = FiscalInvoiceData & { reason: string };

export type SaleSummary = {
  paymentMethodCount?: number;
  id: string;
  status: SaleStatus;
  ticketNumber: number | null;
  subtotal: number;
  discountPercentage: number;
  discountAmount: number;
  total: number;
  createdAt: string;
  invoiceType: InvoiceType;
  paymentMethod: PaymentMethod;
  paymentBreakdown: PaymentAllocation[];
  initialPayment?: number | null;
  itemCount: number;
  ticketStatus: TicketStatus;
  billingStatus: BillingStatus;
  billingError: string | null;
  fiscalInvoice: FiscalInvoiceData | null;
  soldBy: CashRegisterOperator | null;
  customer: SaleCustomer | null;
  cashRegisterSession: SaleSessionSummary | null;
  ticketPayload: Record<string, unknown> | null;
};

export type SaleDetailItem = {
  stockAfterSale?: number;
  id: string;
  productId: string;
  name: string;
  barcode?: string;
  quantity: number;
  price: number;
  total: number;
};

export type SaleDetail = SaleSummary & {
  hasCustomer?: boolean;
  fiscalReference?: Pick<FiscalInvoiceData, "voucherNumber" | "cae"> | null;
  requiresIdentification?: boolean;
  creditNote?: FiscalCreditNoteData | null;
  creditNotePending?: boolean;
  creditNoteReason?: string;
  accountReceipts?: Array<{
    reference: string;
    method: SinglePaymentMethod;
    amount: number;
    sessionId: string;
    userId: string;
    createdAt: string;
  }>;
  items: SaleDetailItem[];
};

export type CashPaymentTotals = Record<SinglePaymentMethod, number>;

export type CashRegisterOperator = {
  id: string;
  name: string;
  email: string;
};

export type CashRegisterSession = {
  id: string;
  status: "open" | "closed";
  openingCash: number;
  expectedCash: number;
  actualCash: number | null;
  difference: number | null;
  salesCount: number;
  salesTotal: number;
  paymentTotals: CashPaymentTotals;
  supplierPaymentTotals: CashPaymentTotals;
  supplierPayments: SupplierPayment[];
  openedAt: string;
  closedAt: string | null;
  closureTicketPayload: Record<string, unknown> | null;
};

export type CashRegisterClosure = CashRegisterSession & {
  openedBy: CashRegisterOperator | null;
  closedBy: CashRegisterOperator | null;
};

export type CashRegisterClosureDetail = CashRegisterClosure & {
  sales: Array<{
    id: string;
    ticketNumber: number | null;
    customerName: string | null;
    total: number;
    discountAmount: number;
    paymentBreakdown: PaymentAllocation[];
    createdAt: string;
    items: Array<Pick<SaleDetailItem, "id" | "name" | "quantity" | "price" | "total">>;
  }>;
  accountReceipts: Array<{
    reference: string;
    saleId: string;
    ticketNumber: number | null;
    customerName: string | null;
    amount: number;
    method: SinglePaymentMethod;
    createdAt: string;
  }>;
};

export type CashRegisterSessionSummary = {
  openedAt: string | null;
  salesCount: number;
  salesTotal: number;
  paymentTotals: CashPaymentTotals;
  supplierPaymentTotals: CashPaymentTotals;
  openingCash: number;
  expectedCash: number;
};

export type CashRegisterOverview = {
  currentSession: CashRegisterSession | null;
  currentSessionSummary: CashRegisterSessionSummary;
};

export type CashRegisterRangeSummary = {
  from: string;
  to: string;
  salesTotal: number;
  salesCount: number;
  openingTotal: number;
  incomeTotal: number;
  expenseTotal: number;
  paymentTotals: CashPaymentTotals;
  supplierPaymentTotals: CashPaymentTotals;
  cashNet: number;
  salesWithoutSession?: { count: number; total: number };
  closedCashTotal?: number;
  closedCashCount?: number;
  historicalCash?: {
    openingTotal: number;
    closedTotal: number;
    closedCount: number;
    salesTotal: number;
    salesCount: number;
    orders: { count: number; total: number };
    orderSeries?: { series: string | null; count: number; total: number; withCustomer: number }[];
    ordersWithCustomer: { count: number; total: number };
    payments: { code: string; label: string; amount: number }[];
  };
  incomes: Array<{
    id: string;
    type: "sale" | "opening";
    title: string;
    subtitle: string;
    amount: number;
    createdAt: string;
  }>;
  expenses: Array<{
    id: string;
    type: "supplier_payment";
    title: string;
    subtitle: string;
    amount: number;
    createdAt: string;
    note: string | null;
  }>;
  closures: CashRegisterClosure[];
};

export type OpenCashRegisterInput = {
  openingCash?: number;
  trigger?: "manual" | "automatic";
};

export type CloseCashRegisterInput = {
  actualCash?: number;
};

export type SupplierPayment = {
  id: string;
  supplierName: string;
  amount: number;
  paymentMethod: SinglePaymentMethod;
  note: string | null;
  createdAt: string;
  createdByUserId: string;
};

export type RegisterSupplierPaymentInput = {
  supplierName?: string;
  amount: number;
  paymentMethod: SinglePaymentMethod;
  note?: string;
};

export type UpdateSupplierPaymentInput = RegisterSupplierPaymentInput;

export type SettingsProfile = {
  id: string;
  name: string;
  email: string;
  username?: string;
  role: "admin" | "employee";
  createdAt: string;
};

export type SettingsBusiness = {
  id: string;
  name: string;
  address: string;
  taxRate: number;
  arcaCuil: string;
  arcaEnvironment: "homologation" | "production";
  createdAt: string;
  updatedAt: string;
};

export type SettingsResponse = {
  profile: SettingsProfile;
  business: SettingsBusiness;
};

export type ArcaDiagnosticResponse = {
  environment: "homologation" | "production";
  cuit: number;
  pointOfSale: number | null;
  pointsOfSale?: { pos: number; customers: number };
  activePoints: number[];
  certificateExpiresAt: string;
  status: { appServer: string; dbServer: string; authServer: string };
};

export type AfipTestTicketResponse = {
  environment: "homologation";
  fiscalInvoice: FiscalInvoiceData;
};

export type CustomerProfile = {
  code?: string;
  mobile?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  saleTerms?: string;
  priceList?: string;
  seller?: string;
  transport?: string;
  zone?: string;
  parentAccount?: string;
  creditClassification?: string;
  grossIncomeCondition?: string;
  birthDate?: string;
  creditAmount?: number | null;
  discountPercentage?: number | null;
  billingPercentage?: number | null;
};

export type Customer = {
  id: string;
  name: string;
  email: string;
  phone: string;
  documentType: number | null;
  documentNumber: string;
  conditionIvaReceptorId: number;
  address: string;
  notes: string;
  profile?: CustomerProfile;
  createdByName?: string | null;
  dsiId?: number | null;
  dsiArchivedAt?: string | null;
  inactive?: boolean;
  purchasesCount: number;
  invoiceACount: number;
  totalSpent: number;
  outstandingBalance: number;
  lastPurchaseAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateCustomerInput = {
  name: string;
  email?: string;
  phone?: string;
  documentType?: number;
  documentNumber?: string;
  conditionIvaReceptorId?: number;
  address?: string;
  notes?: string;
  profile?: CustomerProfile;
};

export type NotificationSeverity = "info" | "warning" | "critical" | "success";

export type BillingFailureNotification = {
  id: string;
  type: "billing_failure";
  severity: "critical";
  title: string;
  body: string;
  createdAt: string;
  saleId: string;
  total: number;
  invoiceType: InvoiceType;
};

export type LowStockNotification = {
  id: string;
  type: "low_stock";
  severity: "warning";
  title: string;
  body: string;
  createdAt: string;
  productId: string;
  stock: number;
  minimumStock: number;
  shortage: number;
};

export type OverduePurchaseOrderNotification = {
  id: string;
  type: "overdue_purchase_payment_order";
  severity: "warning";
  title: string;
  body: string;
  createdAt: string;
  purchaseId: string;
  source: "local" | "dsi";
};

export type SettingsChangeNotification = {
  id: string;
  type: "settings_change";
  severity: "info";
  title: string;
  body: string;
  createdAt: string;
};

export type DeveloperMessageNotification = {
  id: string;
  type: "developer_message";
  severity: NotificationSeverity;
  title: string;
  body: string;
  createdAt: string;
  startsAt: string;
  expiresAt: string | null;
  sentBy: string;
  actionLabel: string | null;
  actionPath: string | null;
  businessId: string | null;
};

export type SystemEventNotification = {
  id: string;
  type: "system_event";
  severity: NotificationSeverity;
  title: string;
  body: string;
  createdAt: string;
  actionLabel: string | null;
  actionPath: string | null;
  category: "cash_register";
};

export type NotificationsResponse = {
  generatedAt: string;
  summary: {
    total: number;
    billingFailures: number;
    lowStockProducts: number;
    overduePurchaseOrders: number;
    settingsChanges: number;
    developerMessages: number;
    systemEvents: number;
  };
  sections: {
    billingFailures: BillingFailureNotification[];
    lowStock: LowStockNotification[];
    overduePurchaseOrders: OverduePurchaseOrderNotification[];
    settingsChanges: SettingsChangeNotification[];
    developerMessages: DeveloperMessageNotification[];
    systemEvents: SystemEventNotification[];
  };
};

export type UpdateProfileInput = {
  name?: string;
  email?: string;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type UpdateBusinessSettingsInput = {
  taxRate?: number;
  arcaCuil?: string;
};

export type CreatePurchaseInput = {
  supplier: string;
  products: string;
  quantity: number;
  price: number;
  invoiceImageUrl?: string;
};

export type InvoiceOcrItem = {
  description: string;
  quantity?: number;
  unitPrice?: number;
  totalPrice?: number;
};

export type InvoiceOcrResponse = {
  supplier?: string;
  invoiceNumber?: string;
  date?: string;
  subtotal?: number;
  tax?: number;
  total?: number;
  items?: InvoiceOcrItem[];
  detectedBarcodes?: string[];
  rawText?: string;
};

export type BarcodeDetectionResponse = {
  barcode?: string;
  barcodes?: string[];
};

export type LiveSaleEvent = {
  type: "sale.created";
  payload: {
    amount: number;
    saleId?: string;
    productIds?: string[];
  };
};

export type LiveStockEvent = {
  type: "stock.updated";
  payload: {
    productId: string;
    stock: number;
  };
};

export type LiveEvent = LiveSaleEvent | LiveStockEvent;
