export const profileTextFields = [
  'code', 'mobile', 'city', 'province', 'postalCode', 'saleTerms', 'priceList',
  'seller', 'transport', 'zone', 'parentAccount', 'creditClassification',
  'grossIncomeCondition', 'birthDate',
] as const;

export const profileNumberFields = ['creditAmount', 'discountPercentage', 'billingPercentage'] as const;

export type CustomerProfile =
  Partial<Record<(typeof profileTextFields)[number], string>> &
  Partial<Record<(typeof profileNumberFields)[number], number | null>>;

const textSources = {
  code: 'Codigo', mobile: 'Celular', city: 'Localidad', province: 'Provincia', postalCode: 'CodPostal',
  saleTerms: 'CondicionVenta', priceList: 'ListaPrecios', seller: 'Vendedor', transport: 'Transporte',
  zone: 'Zona', parentAccount: 'Cabecera', creditClassification: 'ClasificacionCredito',
  grossIncomeCondition: 'CondIIBB', birthDate: 'FecNacimiento',
} as const;

const numberSources = {
  creditAmount: 'Credito', discountPercentage: 'Descuento', billingPercentage: 'PorFacturacion',
} as const;

export function legacyCustomerProfile(source?: Record<string, unknown>): CustomerProfile {
  const profile: CustomerProfile = {};
  for (const key of profileTextFields) {
    const value = source?.[textSources[key]];
    if (typeof value === 'string' && value.trim()) profile[key] = value.trim();
  }
  for (const key of profileNumberFields) {
    const value = source?.[numberSources[key]];
    if (typeof value === 'number') profile[key] = value;
  }
  return profile;
}
