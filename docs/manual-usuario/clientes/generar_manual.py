from pathlib import Path
from xml.sax.saxutils import escape
from PIL import Image as PILImage
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, Table, TableStyle
from reportlab.lib.styles import ParagraphStyle

ROOT=Path(__file__).resolve().parents[3]
SRC=Path(__file__).resolve().parent/'capturas'
TMP=ROOT/'tmp/pdfs/clientes'
OUT=ROOT/'output/pdf/manual-usuario-clientes-milan.pdf'
TMP.mkdir(parents=True,exist_ok=True);OUT.parent.mkdir(parents=True,exist_ok=True)
for name,file in [('Regular','Arial.ttf'),('Bold','Arial Bold.ttf')]:
    pdfmetrics.registerFont(TTFont(name,'/System/Library/Fonts/Supplemental/'+file))
pdfmetrics.registerFontFamily('Regular',normal='Regular',bold='Bold',italic='Regular',boldItalic='Bold')
W,H=A4; M=42; CW=W-2*M
ink=colors.HexColor('#30291F');green=colors.HexColor('#315D50'); muted=colors.HexColor('#6D716B');sand=colors.HexColor('#F5F1E9');line=colors.HexColor('#DCDDD5')
c=canvas.Canvas(str(OUT),pagesize=A4)
c.setTitle('Milan | Manual de usuario - Clientes');c.setAuthor('Milan');c.setSubject('Guía de operación para el encargado del local. Versión 1.0, 23/11/2026.')
y=0; page=0
styles={
 'body':ParagraphStyle('body',fontName='Regular',fontSize=10,leading=14,textColor=ink,spaceAfter=7),
 'small':ParagraphStyle('small',fontName='Regular',fontSize=8.5,leading=11.5,textColor=muted),
 'cell':ParagraphStyle('cell',fontName='Regular',fontSize=9,leading=12,textColor=ink),
 'label':ParagraphStyle('label',fontName='Bold',fontSize=10,leading=14,textColor=green),
}
def para(text,style='body',width=CW,x=M,top=None):
 global y
 p=Paragraph(text,styles[style]);_,h=p.wrap(width,H)
 t=y if top is None else top
 p.drawOn(c,x,t-h)
 if top is None:y-=h+7
 return h

def heading(text):
 global y
 y-=5;para(text,'label');y-=1

def begin(title,kicker):
 global y,page
 if page:
  if y<43:raise ValueError(f'Overflow on page {page}: {y}')
  c.showPage()
 page+=1
 c.setFillColor(green);c.rect(0,H-10,W,10,fill=1,stroke=0)
 c.setFillColor(muted);c.setFont('Bold',8);c.drawString(M,H-34,'MILAN  /  MANUAL DE USUARIO  /  CLIENTES')
 c.setFillColor(ink);c.setFont('Bold',23);c.drawString(M,H-72,title)
 c.setFillColor(muted);c.setFont('Regular',9);c.drawString(M,H-91,kicker)
 c.setStrokeColor(line);c.line(M,40,W-M,40)
 c.setFont('Regular',8);c.setFillColor(muted);c.drawString(M,26,'Versión 1.0 · 23/11/2026 · Capturas con datos de demostración')
 c.drawRightString(W-M,26,f'{page:02d} / 14')
 c.bookmarkPage(f'p{page}');c.addOutlineEntry(title,f'p{page}',level=0)
 y=H-115

def note(title,text):
 global y
 p=Paragraph('<b>'+title+'</b> '+text,styles['body']);_,h=p.wrap(CW-24,H)
 c.setFillColor(sand);c.roundRect(M,y-h-23,CW,h+18,7,fill=1,stroke=0)
 p.drawOn(c,M+12,y-h-10);y-=h+33

def crop(name,box):
 im=PILImage.open(SRC/(name+'.png')); target=TMP/(name+'-crop-'+'-'.join(map(str,box))+'.png'); im.crop(box).save(target);return target

def picture(name,caption,maxh=300,path=None):
 global y
 p=Path(path) if path else SRC/(name+'.png')
 im=PILImage.open(p);iw,ih=im.size
 scale=min(CW/iw,maxh/ih);w,h=iw*scale,ih*scale
 c.drawImage(str(p),M+(CW-w)/2,y-h,w,h,mask='auto')
 y-=h+6;para(caption,'small');y-=5

def table(rows,widths=None):
 global y
 widths=widths or [148,CW-148]
 header_style=ParagraphStyle('th',parent=styles['cell'],textColor=colors.white,fontName='Bold')
 vals=[[Paragraph(str(v),header_style if i==0 else styles['cell']) for v in row] for i,row in enumerate(rows)]
 t=Table(vals,colWidths=widths,hAlign='LEFT')
 t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('BACKGROUND',(0,0),(-1,0),green),('TEXTCOLOR',(0,0),(-1,0),colors.white),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,sand]),('LINEBELOW',(0,0),(-1,0),.5,green),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]))
 _,h=t.wrap(CW,H);t.drawOn(c,M,y-h);y-=h+12

def step(num,title,body):para(f'<b>{num}. {title}</b> {body}')

begin('Clientes','01 · Para qué sirve esta sección')
para('El centro de la relación con cada cliente: quién es, cómo se le factura, qué compró y qué saldo tiene en Milan. Desde una misma fila podés actualizar su ficha, iniciar una venta y consultar su cuenta.')
picture('01-clientes','Vista general de Clientes. Los nombres, documentos, productos e importes son ficticios.',maxh=300)
table([['El objetivo','Qué te permite resolver'],['Identificar y mantener','Registrar datos de contacto, fiscales y comerciales; editar la ficha y gestionar altas y bajas.'],['Vender y cobrar','Crear una venta para el cliente, cobrar el total o dejar un saldo a cuenta y registrar pagos posteriores.'],['Consultar y controlar','Revisar un estado de cuenta unificado, con movimientos migrados y nuevos, exportar información y atender facturas pendientes.']])
para('<b>Cómo entrar:</b> iniciá sesión y seleccioná <b>Clientes</b> en el menú lateral. En celular, abrí primero el menú. Los botones pueden distribuirse en tarjetas en lugar de filas.','small')
note('Sobre este manual.', 'Describe la versión local revisada el 23/11/2026. Las capturas muestran la interfaz real con datos de demostración; no se registraron ventas ni cobros reales para prepararlo.')

begin('Buscar y leer el listado','02 · Encontrar al cliente correcto antes de operar')
picture('01-clientes','Buscador, filtros y primeras filas del listado.',maxh=220,path=crop('01-clientes',(465,690,2110,1390)))
table([['Control o dato','Cómo se usa / qué significa'],['Buscador','Escribí nombre, email, CUIT o teléfono. También encuentra coincidencias en domicilio y notas. Filtra mientras escribís.'],['Todos los perfiles','Muestra todos. Podés elegir Perfil Factura A, Datos fiscales completos o Datos incompletos.'],['Filtro de ventas','Todas las ventas: no restringe. Con ventas: clientes con al menos una venta. Sin ventas: clientes sin movimientos.'],['N de N resultados','Indica cuántos clientes coinciden con la búsqueda y los filtros sobre el total de la base. La insignia del encabezado muestra el total sin filtrar.'],['Cantidad de ventas','Cantidad de ventas nuevas y migradas vinculadas al cliente.'],['Saldo pendiente','Saldo total que mantiene el cliente en Milan. Reúne movimientos nuevos y migrados.'],['Insignias de estado','Factura A: perfil CUIT + Responsable Inscripto. Datos incompletos: falta información para la facturación. Baja: cliente inhabilitado para nuevas ventas.']])
note('Si no encontrás al cliente.', 'Borrá el texto y volvé a Todos los perfiles y Todas las ventas. Revisá si ya existe antes de crear otra ficha. Si la tabla es más ancha que la pantalla, desplazala horizontalmente.')

begin('Qué hace cada acción','03 · Botones de la base de clientes')
picture('01-clientes','Acciones de una fila. El lápiz permite editar; el cesto permite dar de baja.',maxh=115,path=crop('01-clientes',(1660,1018,2050,1206)))
table([['Botón','Qué abre / qué resultado produce'],['Agregar cliente','Abre una ficha vacía. Todavía no guarda nada; el alta se concreta con Agregar cliente al pie del formulario.'],['Ver cuenta','Abre una ficha única con saldo, total vendido, cobrado y el detalle de todos los movimientos. Las ventas migradas aparecen integradas con las nuevas.'],['Lápiz / Editar','Abre los datos actuales del cliente para modificarlos. En celular aparece como Editar. Guardar cambios confirma la edición.'],['Nueva venta','Inicia el flujo de productos, cobro y comprobante con ese cliente ya seleccionado. Está deshabilitado si el cliente está de baja.'],['Cesto / Dar de baja','Abre una confirmación. Si confirmás, conserva la ficha y el historial, y bloquea nuevas ventas. En clientes de baja el botón queda deshabilitado.'],['Exportar Excel','Descarga un archivo con los clientes del listado filtrado, incluido el saldo unificado. No cambia la base.']])
heading('Botones de uso general')
para('<b>Cerrar / X:</b> cierra la ventana. <b>Cancelar:</b> sale sin guardar los cambios de ese formulario. En la venta, cerrar descarta el carrito sin registrar la operación. Usá el botón de confirmación solo después de revisar los datos.')
para('<b>Guardando… / Exportando… / Reintentando…:</b> la operación está en curso. Esperá el mensaje de resultado antes de volver a operar.','small')

begin('Agregar un cliente','04 · Identificación, contacto y datos fiscales')
picture('02-alta-datos','Parte superior de la ficha de alta. Desplazá la ventana para ver los demás campos.',maxh=265,path=crop('02-alta-datos',(0,0,1152,825)))
table([['Campo','Qué cargar'],['Nombre o razón social','Nombre de la persona o empresa. Es obligatorio y debe tener al menos 2 caracteres.'],['Email y teléfono','Datos de contacto. El email es opcional; si lo cargás, debe tener un formato válido.'],['Tipo y número fiscal','Elegí CUIT, CUIL o DNI y cargá el documento correspondiente al cliente.'],['Condición IVA','Elegí la condición informada: IVA Responsable Inscripto, Responsable Monotributo, IVA Sujeto Exento, Consumidor Final o IVA No Alcanzado.'],['Domicilio fiscal','Dirección del cliente que corresponde a sus datos fiscales.']])
step(1,'Abrí Agregar cliente.', 'Completá la identificación y los datos que tengas disponibles.')
step(2,'Revisá el perfil fiscal.', 'Para Responsable Inscripto la pantalla exige CUIT con al menos 11 dígitos y domicilio fiscal. Verificá que los datos sean correctos; la marca de completitud no acredita autorización de ARCA.')
step(3,'Guardá el alta.', 'Al pie, pulsá Agregar cliente. El mensaje Cliente agregado confirma el guardado. Cancelar o X cierran sin crear la ficha.')

begin('Completar la ficha','05 · Para qué sirve cada dato adicional')
table([['Campo','Uso en la ficha'],['Celular','Contacto móvil adicional al teléfono.'],['Localidad / Provincia / Código postal','Ubicación del cliente. Completan la dirección de contacto.'],['Fecha de nacimiento','Fecha de referencia del cliente, si corresponde.'],['Código de cliente','Identificador comercial interno del cliente.'],['Condición de venta','Describe el acuerdo comercial, por ejemplo contado o cuenta corriente.'],['Lista de precios','Referencia de la lista comercial asociada al cliente.'],['Vendedor','Persona o equipo que atiende comercialmente al cliente.'],['Transporte / Zona','Referencia de entrega o retiro y zona de atención.'],['Cabecera','Referencia de una cuenta principal o agrupación comercial, si se utiliza.'],['Clasificación de crédito','Categoría comercial para identificar el perfil crediticio registrado.'],['Condición IIBB','Referencia de la condición de Ingresos Brutos informada para el cliente.'],['Crédito registrado','Importe de referencia guardado en la ficha. No es el saldo de la cuenta.'],['Descuento (%) / Facturación (%)','Porcentajes registrados entre 0 y 100. En esta pantalla de venta no se aplican automáticamente desde la ficha.'],['Notas y observaciones de facturación','Texto libre para indicaciones de atención o facturación.']])
note('Datos de referencia.', 'En el flujo Nueva venta, la lista de precios, el crédito y los porcentajes de esta ficha no recalculan automáticamente el carrito ni determinan el saldo. Revisá el total de la operación y consultá Cuenta para los importes pendientes.')
para('Los campos comerciales están en la parte inferior del formulario, dentro de Datos comerciales. Crédito registrado admite valores no negativos. Los botones de guardado están al final.','small')

begin('Editar, dar de baja y reactivar','06 · Mantener la base sin perder antecedentes')
step(1,'Editar una ficha.', 'Pulsá el lápiz o Editar, modificá los campos y bajá hasta Guardar cambios. El mensaje Cliente actualizado confirma el resultado. La ficha también muestra la fecha de alta y el operador, cuando está disponible.')
picture('05-guardar-ficha','Parte inferior de la ficha: observaciones, Cancelar y Guardar cambios.',maxh=125,path=crop('05-guardar-ficha',(0,1100,1152,1452)))
step(2,'Dar de baja.', 'Pulsá el cesto de la fila y revisá a quién vas a dar de baja. El botón Dar de baja de la ventana confirma; Cancelar vuelve sin aplicar la baja.')
picture('12-confirmar-baja','La confirmación explica que el historial se conserva.',maxh=125)
step(3,'Dar de alta nuevamente.', 'Buscá al cliente con la insignia Baja y abrí Editar. Pulsá Dar de alta dentro de la ficha. Esta acción reactiva al cliente inmediatamente; no requiere Guardar cambios para confirmar la reactivación.')
picture('13-reactivar','El botón Dar de alta aparece al editar un cliente inactivo.',maxh=110,path=crop('13-reactivar',(0,0,1152,380)))
note('Qué se conserva.', 'La baja mantiene al cliente en el listado con todo su estado de cuenta. Mientras esté de baja, Nueva venta queda inhabilitado; podés seguir consultando y cobrando movimientos existentes.')

begin('Nueva venta: productos','07 · Armar el carrito del cliente')
picture('06-venta-productos','Ejemplo: 2 shampoos de $6.000 y 1 jabón de $1.500. Total: $13.500.',maxh=295)
table([['Control','Qué hace'],['Buscar producto','Busca por nombre o código de barras; también reconoce códigos alternativos, categoría y proveedor. Muestra hasta 10 coincidencias: afiná el texto si no ves el artículo.'],['Agregar','Suma una unidad del producto al carrito. No permite superar el stock disponible; un artículo sin stock no se puede agregar.'],['+ / - del carrito','Aumenta o reduce unidades. El mínimo es 1 y el máximo es el stock disponible. Para dejar de incluir un producto, usá su cesto.'],['Cesto del producto','Quita esa línea del carrito. No da de baja el producto del catálogo.'],['Unidades y total','Resume la cantidad de unidades y el importe acumulado. Revisá productos, cantidades y total antes de avanzar.'],['Continuar al cobro','Pasa a Cobro y comprobante. Se habilita al tener al menos un producto.'],['X / Cerrar venta','Cierra la venta y descarta el carrito sin registrar la operación.']])
para('El cliente se toma de la fila desde la que abriste Nueva venta. Si elegiste otro cliente por error, cerrá y volvé a empezar desde la fila correcta.','small')

begin('Cobrar el total','08 · Pago completo y elección del comprobante')
picture('07-pago-completo','Pago completo con factura fiscal seleccionada para el cliente de ejemplo.',maxh=260)
step(1,'Elegí Pago completo.', 'Todo el importe de la venta se considera cobrado al confirmar.')
step(2,'Seleccioná el medio de pago.', 'Opciones: Efectivo, Transferencia, Débito o Crédito. Este formulario utiliza un solo medio por operación.')
step(3,'Elegí el comprobante.', 'Ticket interno registra la venta sin emitir una factura fiscal. Factura fiscal solicita la autorización correspondiente a ARCA con los datos del cliente.')
table([['Botón final','Resultado'],['Confirmar cobro','Confirma la venta con ticket interno. Al completarse se intenta descargar el comprobante PDF.'],['Cobrar y facturar','Envía la venta para emitir la factura fiscal. Si se autoriza, confirma la operación y se intenta descargar el comprobante PDF.'],['Volver a productos','Regresa al carrito para revisar los artículos y las cantidades.']])
note('Revisá el resultado.', 'Venta registrada confirma el éxito. Si el comprobante no se descarga, podés buscarlo en Historial de ventas. Si aparece una factura pendiente, revisá la sección de pendientes antes de tratar la operación como confirmada.')
para('Con datos fiscales completos, Nueva venta propone Factura fiscal; con datos incompletos propone Ticket interno. Revisá siempre la selección antes de confirmar.','small')

begin('Vender a cuenta','09 · Registrar un anticipo y dejar saldo pendiente')
picture('08-venta-a-cuenta','Ejemplo: total $13.500, anticipo $3.500 y saldo pendiente $10.000.',maxh=280)
step(1,'Elegí A cuenta.', 'La venta queda asociada al cliente y puede tener un pago inicial.')
step(2,'Ingresá el Anticipo.', 'Acepta desde cero hasta el total de la venta. Cero deja todo el importe pendiente; un valor igual al total deja saldo cero.')
step(3,'Elegí el Medio del anticipo.', 'Aparece si el anticipo es mayor que cero. Opciones: Efectivo, Transferencia, Débito o Crédito. Para registrar un anticipo mayor que cero, la caja debe estar abierta.')
step(4,'Elegí el comprobante y confirmá.', 'Factura fiscal emite el comprobante por el total de la venta aunque haya saldo. Registro interno deja la venta sin factura; también se puede facturar más adelante desde Cuenta.')
step(5,'Pulsá Facturar venta a cuenta o Registrar venta a cuenta.', 'Guarda la venta y el pago inicial indicado. Si ARCA autoriza la factura, también se descarga el comprobante. Podés consultar el saldo y registrar pagos posteriores desde Cuenta.')
note('Comprobante de este flujo.', 'La factura representa el total de la venta. El anticipo figura como cobrado y la diferencia queda como saldo pendiente. Si elegís Registro interno, la venta se puede facturar después desde Cuenta.')
para('<b>Volver a productos</b> permite revisar el carrito. Si el anticipo es negativo o supera el total, la pantalla indica Ingresá un importe entre cero y el total y bloquea el registro.','small')

begin('Cuenta y registro de cobros','10 · Consultar lo vendido en Milan y cobrar un saldo')
picture('09-cuenta-cobro','Venta #125: total $15.000, cobrado $5.000 y saldo $10.000. El nuevo cobro de $4.000 aún no está confirmado.',maxh=285)
para('<b>Saldo de ventas Milan</b> suma los saldos de las ventas que muestra esta cuenta. Cada venta se puede desplegar con la flecha o tocando su encabezado. El detalle incluye lo cobrado, el pago inicial y los cobros posteriores con fecha, medio e importe.')
step(1,'Abrí Cuenta y desplegá la venta.', 'Identificá el número de operación, el tipo de comprobante y el saldo. Si es un registro interno, Facturar venta permite emitir la factura desde esta misma pantalla.')
step(2,'Pulsá Registrar cobro.', 'Solo aparece en ventas con saldo mayor a cero. Propone el saldo completo; podés cambiarlo para un pago parcial.')
step(3,'Indicá importe y medio.', 'El importe debe ser mayor que cero y no superar el saldo. Usá Efectivo, Transferencia, Débito o Crédito. La caja debe estar abierta.')
step(4,'Pulsá Confirmar cobro.', 'El mensaje Cobro registrado confirma el guardado. Se actualiza la cuenta y el movimiento impacta en la caja abierta según el medio de cobro.')
note('Ejemplo de pago parcial.', 'En esta captura, confirmar $4.000 dejaría $9.000 cobrados y $6.000 pendientes en la venta #125. Si cerrás la ventana antes de confirmar, el cobro no se registra.')

begin('Cuenta: documentos y Excel','11 · Compartir y controlar la información de Milan')
picture('09-cuenta-cobro','Controles de la cuenta y documentos de una venta.',maxh=205,path=crop('09-cuenta-cobro',(20,15,1130,490)))
table([['Botón o elemento','Qué hace / qué incluye'],['Encabezado de cada venta','Abre o contrae su detalle. Muestra el total de la venta y el saldo; dentro se ven cobrado, pago inicial y cobros posteriores.'],['Imprimir remito','Genera un remito A4 de la venta con emisor, destinatario, domicilio, productos, cantidades, importe, observaciones y firma. No tiene validez fiscal.'],['Imprimir factura','Aparece únicamente cuando la venta fue autorizada correctamente por ARCA, incluso después de un reintento. Abre la factura para imprimirla.'],['Exportar Excel','Descarga dos hojas: Cuenta Milan y Cobros. La primera incluye venta, fecha, total, cobrado, saldo y pago inicial. La segunda detalla referencia, fecha, medio e importe de los cobros posteriores.'],['Cerrar','Vuelve a Clientes. Si ingresaste un importe pero no pulsaste Confirmar cobro, ese pago no quedó guardado.'],['Reintentar','Aparece si falla la consulta de cuenta. Vuelve a solicitar la información; no registra un cobro.']])
heading('Cómo interpretar el saldo')
para('<b>Total de la venta - pago inicial - cobros posteriores = saldo.</b> Las ventas ya pagadas pueden aparecer con saldo cero. El botón Registrar cobro se ofrece cuando existe saldo pendiente.')
note('Un solo estado de cuenta.', 'Los comprobantes migrados se muestran dentro de la misma cuenta, junto con las ventas nuevas. La marca Migrada solo conserva trazabilidad del origen; no crea un segundo saldo ni una consulta paralela.')
para('Si el cliente no tiene ventas, la cuenta informa que aún no tiene movimientos. Si no tiene saldo pendiente, no hay un cobro que registrar.','small')

begin('Movimientos migrados','12 · Leer el origen histórico dentro de la cuenta Milan')
picture('10-dsi-ventas','Ficha DSI y un comprobante desplegado. La diferencia histórica se muestra por operación.',maxh=310)
table([['Control o dato','Cómo se interpreta'],['Marca Migrada','Identifica de manera discreta que el comprobante proviene del sistema anterior. Su importe participa del total, cobrado y saldo igual que una venta de Milan.'],['Comprobante','Muestra el número y tipo conservados del movimiento original.'],['Productos','Al desplegar la venta se ven sus líneas migradas con cantidades e importes.'],['Cobros aplicados','Aparecen en la misma sección Cobros, diferenciados como cobros o créditos migrados. Los nuevos cobros se agregan debajo.'],['Saldo','Es el total del comprobante menos los cobros vigentes, créditos y cobros registrados después en Milan.']])
para('<b>Anulado</b> identifica un comprobante con baja histórica. El total de comprobantes asociados corresponde a la serie elegida. Consultar estos datos no modifica el historial.','small')

begin('Cobrar movimientos migrados','13 · Usar el mismo flujo para el pasado y el presente')
picture('11-dsi-recibos','Serie Recibos del cliente. Desplegá el encabezado del recibo para consultar sus pagos.',maxh=250)
table([['Dato o botón','Qué significa / qué hace'],['Saldo de la cuenta','Suma todos los movimientos pendientes, sean nuevos o migrados.'],['Registrar cobro','Funciona sobre cualquier venta con saldo, incluida una venta migrada.'],['Confirmar cobro','Guarda el cobro de Milan, impacta la caja abierta y recalcula el saldo de ese comprobante.'],['Exportar Excel','Descarga una sola cuenta unificada con venta, fecha, comprobante, cobrado y saldo.'],['Historial de origen','Se conserva internamente para trazabilidad, pero no cambia la forma de operar.']])
note('Qué revisar antes de cobrar.', 'Verificá el número del comprobante, el total y el saldo visible. Después del cobro, la cuenta recalcula el pendiente inmediatamente, sin duplicar la venta.')

begin('Facturas pendientes y ayuda','14 · Qué hacer cuando una operación necesita revisión')
picture('01-clientes','El bloque Facturas pendientes aparece solo cuando hay operaciones pendientes asociadas a clientes.',maxh=110,path=crop('01-clientes',(465,312,2110,660)))
step(1,'Leé el motivo.', 'El bloque muestra cliente, total, fecha y el mensaje de facturación. Mientras esté pendiente, la venta no descontó stock ni impactó caja.')
step(2,'Revisá la ficha con Editar cliente.', 'Permite corregir la ficha para próximas operaciones. La venta pendiente conserva los datos tomados al crearla; el reintento actual no los reemplaza. Si el error es por datos del receptor, pedí revisión al administrador.')
step(3,'Pulsá Reintentar.', 'Vuelve a intentar la facturación de esa misma venta. Si ARCA la autoriza, se confirma la venta, se descuenta stock y se descarga el comprobante. Si sigue pendiente, revisá el mensaje antes de operar otra vez.')
picture('14-falta-datos','Aviso dentro de una venta con Factura fiscal y datos del cliente incompletos.',maxh=170)
table([['Situación','Cómo resolverla'],['Completar datos del cliente','Abre la edición desde la venta y cierra el carrito actual. Guardá la ficha y comenzá otra vez la venta con sus productos.'],['No deja registrar un cobro','Revisá el importe y el saldo. Si la caja está cerrada, abrila antes de registrar el cobro o un anticipo mayor a cero.'],['Error o espera al guardar','Esperá el resultado y revisá si la operación ya aparece antes de repetirla. Usá Reintentar sobre la factura pendiente, en vez de crear otra venta para el mismo intento.']])
para('El bloque de pendientes se arma con las últimas 100 ventas consultadas por esta pantalla; no es una auditoría completa del historial. Para revisar operaciones anteriores, consultá Historial de ventas.','small')

if page!=14:raise ValueError(page)
if y<43:raise ValueError(f'Overflow last page: {y}')
c.save()
print(OUT)
print('Pages:',page,'Last y:',round(y,1))
