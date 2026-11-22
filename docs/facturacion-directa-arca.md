# Facturación directa con ARCA para POS Milan

Relevamiento del 19 de noviembre de 2026. Destinatarios: titular del comercio, contador y equipo de desarrollo.

## Decisión propuesta

Conectar el backend de Milan a WSAA para autenticarse y a WSFEv1 para solicitar autorización electrónica con CAE. La caja puede conservar el botón «Ticket fiscal». El POS guarda el detalle de artículos, transmite los importes fiscales agrupados y genera el comprobante imprimible. Esta conexión elimina la dependencia comercial de Afip SDK para esas operaciones. El comercio asume el mantenimiento de la integración, los certificados y la disponibilidad del backend. El historial reciente de DSI promedia 1.235 facturas por mes. [Servicios de facturación de ARCA](https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp)

El alcance inicial propuesto son ventas locales de bienes en pesos y sus notas de crédito. El titular debe confirmar con su contador las habilitaciones y regímenes aplicables antes de activar producción. La decisión de desarrollar y probar puede tomarse ahora.

## Qué tiene Milan y qué falta

| Tema | Evidencia del relevamiento | Pendiente y responsable |
|---|---|---|
| Emisor | DSI identifica a PELLINI FABIAN HORACIO, CUIT 20-14948522-9, nombre comercial Milán y condición RI. En el documento del comercio de Mongo falta el CUIT fiscal. | Titular/contador: confirmar constancia vigente, domicilio comercial, IIBB, inicio de actividades, condición de IVA y clase A autorizada con sus posibles leyendas. Desarrollo: registrar el perfil fiscal del emisor. |
| Punto de venta | Los números históricos de facturas B tienen prefijos 0007 y 0012. La configuración local del POS usa punto 1 en pruebas. | Titular: consultar los puntos habilitados para factura electrónica por web services, su domicilio y qué sistema usa cada uno. Preferencia operativa: punto exclusivo de Milan si DSI sigue emitiendo. |
| Credenciales | El backend local está en modo pruebas. En las variables y rutas configuradas para el SDK no se encontraron un certificado y una clave utilizables. | Titular o representante autorizado: gestionar la autorización por ambiente. Desarrollo: instalar el par correspondiente y verificar vencimiento y coincidencia entre clave y certificado. |
| Ventas e impresión | El POS guarda ventas, CAE, vencimiento, tipo, número y receptor. Ya tiene generación de QR e impresión. El proveedor actual consulta el último número, pide el CAE y genera el PDF. | Desarrollo: sustituir el cliente del proveedor, generar el PDF localmente y persistir la respuesta fiscal antes de imprimir. |
| IVA del catálogo | DSI registra 8.425 artículos activos al 21 % y uno al 0 %, código 77967572. El catálogo operativo usa una tasa general del comercio. | Contador: revisar ese artículo y confirmar el tratamiento. Desarrollo: guardar la categoría fiscal de cada producto y copiarla a cada renglón al vender. Distinguir tasa cero, exento y no gravado. |
| Recuperación | La venta admite reintento. La emisión y la escritura del CAE en Mongo son operaciones separadas. El borrado de ventas actual puede revertir caja y eliminar renglones. | Desarrollo: registrar el intento antes del envío, recuperar autorizaciones ante fallos y preservar las ventas con comprobante fiscal. Una devolución necesita su documento asociado. |

## Trámites y accesos

1. **Homologación.** El titular o representante accede con clave fiscal al autoservicio WSASS. Desarrollo genera un par de claves y una solicitud de certificado (CSR). Entregar el CSR al responsable del trámite. Obtener el certificado X.509 de pruebas y autorizar el servicio de negocio **wsfe** para el CUIT representado. El titular puede realizar las acciones desde su propia sesión. [WSAA y gestión por ambiente](https://www.arca.gob.ar/ws/documentacion/wsaa.asp)
2. **Producción.** Generar el par de producción, tramitar el certificado en **Administrador de Certificados Digitales** y asociar el computador fiscal al servicio de facturación en **Administrador de Relaciones de Clave Fiscal**. Si actúa un tercero, verificar la delegación y el CUIT representado. Conservar la clave privada en el backend con acceso restringido. Registrar vencimiento, responsable de renovación y procedimiento de reemplazo. [Obtención del certificado](https://www.arca.gob.ar/ws/WSAA/wsaa_obtener_certificado_produccion.pdf) · [Asociación al servicio](https://www.arca.gob.ar/ws/WSAA/wsaa_asociar_certificado_a_wsn_produccion.pdf)
3. **Punto de venta.** Verificar o dar de alta la modalidad correspondiente a RI que emite por web services y asociar el domicilio. Confirmar si corresponde adhesión adicional según el régimen. Anotar el punto, el CUIT y quién puede emitir por esa serie. En el corte de DSI, contrastar su último comprobante con lo que devuelve ARCA por punto y tipo. [Guía de habilitación](https://www.arca.gob.ar/fe/documentos/AccionesarealizarparaconsumirunWebservicedeFacturaElectr.pdf) · [Modalidades de punto de venta](https://www.arca.gob.ar/facturacion/documentos/puntos-de-venta.pdf)

## Contrato técnico del backend

| Ambiente | WSAA · LoginCms | WSFEv1 · SOAP |
|---|---|---|
| Homologación | `https://wsaahomo.afip.gov.ar/ws/services/LoginCms` | `https://wswhomo.afip.gov.ar/wsfev1/service.asmx` |
| Producción | `https://wsaa.afip.gov.ar/ws/services/LoginCms` | `https://servicios1.afip.gov.ar/wsfev1/service.asmx` |

Consultar los contratos WSDL de cada ambiente y verificar los dominios al desplegar. El índice oficial consultado identifica la versión 4.7 del manual WSFEv1. El servidor necesita reloj sincronizado, resolución DNS y salida HTTPS con validación de certificados. [Endpoints WSAA](https://www.arca.gob.ar/ws/documentacion/wsaa.asp) · [Manual WSFEv1](https://www.arca.gob.ar/ws/documentacion/manuales/manual-desarrollador-ARCA-COMPG.pdf)

**Autenticación.** Construir el Ticket de Requerimiento de Acceso con identificador, fechas de generación y expiración y servicio `wsfe`. Firmarlo con la clave privada y el certificado como CMS, enviar el CMS en Base64 a `loginCms` y leer `token`, `sign` y vencimiento del Ticket de Acceso. Reutilizar el ticket por ambiente, identidad y servicio hasta su renovación, con una sola renovación simultánea. En WSFEv1 enviar `Auth.Token`, `Auth.Sign` y `Auth.Cuit` del emisor representado. Los registros de diagnóstico deben omitir credenciales, CMS y tickets de acceso. [Especificación técnica WSAA](https://www.arca.gob.ar/ws/WSAA/Especificacion_Tecnica_WSAA_1.2.2.pdf)

| Paso | Operación | Comprobación |
|---|---|---|
| Diagnóstico | `FEDummy` | Disponibilidad del servicio. Para comprobar permisos reales, ejecutar también una consulta autenticada. |
| Configuración | `FEParamGetPtosVenta`, `FEParamGetTiposCbte`, `FEParamGetTiposDoc`, `FEParamGetTiposIva`, `FEParamGetCondicionIvaReceptor` | Confirmar punto autorizado y traducir los códigos de Milan a las tablas vigentes. |
| Numeración | `FECompUltimoAutorizado` | Consultar por CUIT, punto y tipo, con emisión serializada por serie. |
| Autorización | `FECAESolicitar` | Para el primer alcance, una venta por solicitud. Validar resultado de detalle, número autorizado, CAE y vencimiento. Guardar observaciones aunque el resultado sea aprobado. |
| Recuperación | `FECompConsultar` | Consultar el número exacto tras una respuesta incierta, comparar receptor, importes, fecha y tipo con el intento guardado y recuperar el CAE. |

El contrato de emisión incluye cabecera con cantidad, punto y tipo. En el detalle se informan concepto, documento y condición de IVA del receptor, numeración, fecha, moneda y cotización, neto, exento, no gravado, tributos, IVA y total según la operación. Usar decimales o centavos y reconciliar redondeos tras descuentos por grupo de alícuota. Para notas de crédito, incluir el comprobante asociado y persistir el vínculo con la venta original. [Operaciones, campos y validaciones](https://www.arca.gob.ar/ws/documentacion/manuales/manual-desarrollador-ARCA-COMPG.pdf)

## Reglas de caja e impresión

- **Factura B.** Para un emisor RI, venta local a consumidor final o exento. La B ordinaria usa tipo 6. Una venta gravada por $121 al 21 % debe producir $100 de neto y $21 de IVA. Para una venta mixta hay que calcular cada grupo por separado. [Clases de comprobante](https://www.arca.gob.ar/facturacion/regimen-general/comprobantes.asp) · [Manual técnico](https://www.arca.gob.ar/ws/documentacion/manuales/manual-desarrollador-ARCA-COMPG.pdf)
- **Factura A.** Para cliente RI o monotributista, aplicar la modalidad autorizada al emisor y las leyendas correspondientes. Validar documento y condición del receptor antes del envío. La presencia de un CUIT por sí sola no determina la letra. [Régimen general y modalidades de A](https://www.arca.gob.ar/facturacion/regimen-general/comprobantes.asp)
- **Consumidor final identificado.** La página oficial consultada fija identificación a partir de $10.000.000 inclusive. Contemplar también la identificación a pedido del receptor para el supuesto previsto en la RG 5824/2026. Parametrizar la regla con su vigencia y comprobarla al pasar a producción. [Datos del comprobante](https://www.arca.gob.ar/fe/emision-autorizacion/datos-comprobantes.asp) · [RG 5824/2026](https://biblioteca.arca.gob.ar/search/query/norma.aspx?p=t%3ARAG%7Cn%3A5824%7Co%3A9%7Ca%3A2026%7Cf%3A12%2F02%2F2026)
- **Comprobante entregado.** Generar ticket o PDF desde los datos inmutables autorizados. Incluir identidad fiscal del emisor y receptor según corresponda, fecha argentina, letra, punto y número, detalle comercial, impuestos, total, CAE, vencimiento y QR. Aplicar la presentación del IVA contenido y demás impuestos que correspondan a consumidor final. Probar que el QR reproduzca la fecha fiscal incluso si en UTC ya cambió el día. [Especificación del QR](https://arca.gob.ar/fe/qr/documentos/QRespecificaciones.pdf) · [Transparencia fiscal](https://biblioteca.arca.gob.ar/search/query/norma.aspx?p=t%3ARAG%7Cn%3A5614%7Co%3A9%7Ca%3A2024%7Cf%3A12%2F12%2F2024)

## Cambios concretos en el monorepo

| Código actual | Trabajo previsto |
|---|---|
| `backend/src/services/afip-billing.service.ts` | Implementar WSAA y WSFEv1 detrás de la operación de facturación. Hoy el tipo fijo 11 prevalece y el cálculo de IVA desglosado contempla A. Quitar el valor de prueba y el CUIT de desarrollo como alternativas automáticas en producción. |
| `backend/src/models/Business.ts`, `Product.ts`, `Customer.ts`, `SaleItem.ts` | Guardar perfil fiscal del negocio, referencia al certificado, ambiente, punto, condición del cliente y alícuota de cada línea. Conciliar artículos existentes con DSI antes de empezar a facturar. |
| `backend/src/services/sales.service.ts`, `backend/src/models/Sale.ts` | Persistir el intento, los datos enviados y el resultado. Aplicar la confirmación de stock y caja una sola vez según el flujo de venta. Restringir el borrado de ventas fiscales y diseñar notas de crédito. Mantener el historial DSI en lectura. |
| `backend/src/utils/arca-qr.ts`, `backend/src/utils/receipt.ts`, `frontend/lib/printing/sale-receipt.ts` | Reutilizar generación de QR y plantillas. Incorporar B, alícuotas múltiples, leyendas y fecha fiscal. Generar PDF local después de guardar el CAE. Reimprimir sin solicitar otra autorización. |
| `frontend/app/settings/page.tsx`, `backend/scripts/` | Sustituir campos y procedimientos exclusivos de Afip SDK. Mostrar ambiente, emisor, punto, vencimiento del certificado y último diagnóstico. El diagnóstico de producción debe usar consultas de lectura. |

**Reintentos y concurrencia.** Propuesta para Mongo: guardar una operación fiscal única por venta y finalidad, y una clave única por ambiente, CUIT, punto, tipo y número asignado. Adquirir exclusión por serie entre procesos y persistir solicitud y número antes del envío. Una respuesta perdida deja el intento pendiente de consulta. Si ARCA devuelve el comprobante esperado, guardar el CAE y completar la venta una sola vez. Ante otro contenido, detener esa serie y conciliar. Si ARCA confirma que el número no existe, verificar el último autorizado y reintentar la misma operación bajo exclusión. Mantener el resultado rechazado y su motivo para corregir los datos. La impresión, el doble clic, la cola offline y el reinicio del proceso deben reutilizar el mismo intento. El modo offline registra el estado pendiente de autorización y debe acompañarse del procedimiento de contingencia fiscal aplicable al comercio. [Consulta y recuperación de comprobantes](https://www.arca.gob.ar/ws/documentacion/manuales/manual-desarrollador-ARCA-COMPG.pdf) · [Emisión y contingencias](https://www.arca.gob.ar/fe/emision-autorizacion/datos-comprobantes.asp)

## Plan de implementación y evidencia de aceptación

| Etapa | Entrega verificable |
|---|---|
| 1. Acceso de pruebas | El titular habilita WSASS y desarrollo verifica ticket de acceso, consulta autenticada, punto y catálogos. Registrar ambiente y vencimientos. |
| 2. Primera venta fiscal | Emitir B en homologación y comparar venta, comprobante consultado en ARCA y ticket impreso. Probar A a RI y a monotributista según habilitación, identificación por monto, descuentos, IVA mixto y nota de crédito asociada. |
| 3. Fallos y operación | Probar dos cajas simultáneas, doble clic, desconexión antes y después del envío, caída después del CAE y antes de guardar en Mongo, rechazo fiscal, certificado vencido y fallo de impresora. Por venta aprobada debe existir un solo CAE, un único impacto operativo y una reimpresión idéntica. |
| 4. Salida a producción | Titular y contador confirman emisor, modalidad y punto. Instalar credenciales productivas y comprobar permisos mediante lectura. Acordar el corte con DSI, registrar últimos números por serie, emitir la primera venta real y cotejar CAE, QR y totales. Si se interrumpe el cambio, conciliar los intentos enviados antes de volver a habilitar otro emisor sobre la misma serie. |

**Primer paso ejecutable:** solicitar certificado y autorización de homologación para `wsfe`. En paralelo, desarrollo puede preparar el cliente SOAP, las pruebas con respuestas simuladas y el modelo fiscal por producto. La habilitación vigente del CUIT y de sus puntos debe verificarse en la cuenta de ARCA del titular.
