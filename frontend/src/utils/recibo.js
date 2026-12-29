// src/utils/recibo.js
// Cálculos de descuento y de cambio, y los bloques HTML del recibo con esos datos.
// Se usa en el Punto de Venta (venta nueva) y en Reportes (reimpresión).
//
// Regla: solo se muestra descuento cuando el precio vendido es MENOR al precio normal.
// Si se vendió igual o más caro, el recibo sale como siempre.

// Trabajamos en centavos para evitar errores de redondeo (0.1 + 0.2 ...)
var aCentavos = function aCentavos(n) {
    return Math.round((Number(n) || 0) * 100);
};

export var formatQ = function formatQ(n) {
    return 'Q' + (Number(n) || 0).toFixed(2);
};

/**
 * @param {Array<{normal:number, vendido:number, cantidad:number}>} items
 * @returns {{subtotal:number, descuento:number, total:number, detalles:Array}}
 *  subtotal  = lo que costaría todo a precio normal
 *  descuento = cuánto se rebajó en total
 *  total     = lo que paga el cliente
 *  detalles[i] = { tieneDescuento, normal, vendido, rebajaUnitaria, rebajaTotal, porcentaje }
 */
export var calcularDescuentos = function calcularDescuentos(items) {
    var subtotal = 0;
    var descuento = 0;
    var total = 0;

    var detalles = (items || []).map(function calcularItem(it) {
        var vendido = aCentavos(it.vendido);
        var normal = it.normal === null || it.normal === undefined || it.normal === '' ? vendido : aCentavos(it.normal);
        var cantidad = parseInt(it.cantidad, 10) || 0;
        var tieneDescuento = normal > vendido;
        var rebajaUnit = tieneDescuento ? normal - vendido : 0;

        subtotal += (tieneDescuento ? normal : vendido) * cantidad;
        descuento += rebajaUnit * cantidad;
        total += vendido * cantidad;

        return {
            tieneDescuento: tieneDescuento,
            normal: normal / 100,
            vendido: vendido / 100,
            rebajaUnitaria: rebajaUnit / 100,
            rebajaTotal: (rebajaUnit * cantidad) / 100,
            porcentaje: tieneDescuento && normal > 0 ? Math.round((rebajaUnit / normal) * 100) : 0
        };
    });

    return {
        subtotal: subtotal / 100,
        descuento: descuento / 100,
        total: total / 100,
        detalles: detalles
    };
};

/**
 * Cambio a devolver. Devuelve { cambio, falta } en quetzales.
 */
export var calcularCambio = function calcularCambio(total, pagoCon) {
    var t = aCentavos(total);
    var p = aCentavos(pagoCon);
    return {
        cambio: p >= t ? (p - t) / 100 : 0,
        falta: p < t ? (t - p) / 100 : 0
    };
};

// ---------------------------------------------------------------------
// BLOQUES HTML PARA EL TICKET 80mm
// ---------------------------------------------------------------------

// Fila extra debajo de un producto con descuento (va dentro del <tbody>)
export var filaDescuento80mm = function filaDescuento80mm(detalle, cantidad) {
    if (!detalle || !detalle.tieneDescuento) return '';
    var texto = 'Normal ' + formatQ(detalle.normal) + (cantidad > 1 ? ' c/u' : '') +
        ' &nbsp;Desc. -' + formatQ(detalle.rebajaTotal);
    return '<tr><td colspan="3" style="font-size:10px; padding:0 0 3px 6px;">' + texto + '</td></tr>';
};

// Bloque de totales: Precio normal / Descuento / TOTAL / Pagó con / Cambio
export var totales80mm = function totales80mm(resumen, pago) {
    var html = '';
    if (resumen.descuento > 0) {
        html +=
            '<div class="info-row"><span>PRECIO NORMAL:</span> <span>' + formatQ(resumen.subtotal) + '</span></div>' +
            '<div class="info-row"><span>DESCUENTO:</span> <span>-' + formatQ(resumen.descuento) + '</span></div>';
    }
    html += '<div class="info-row bold" style="font-size: 14px; margin-top: 5px;"><span>TOTAL:</span> <span>' + formatQ(resumen.total) + '</span></div>';

    if (pago && pago.metodo === 'efectivo' && pago.pagoCon) {
        html +=
            '<div class="info-row" style="margin-top: 4px;"><span>EFECTIVO:</span> <span>' + formatQ(pago.pagoCon) + '</span></div>' +
            '<div class="info-row bold"><span>CAMBIO:</span> <span>' + formatQ(pago.cambio) + '</span></div>';
    } else if (pago && pago.metodo) {
        html += '<div class="info-row" style="margin-top: 4px;"><span>PAGO:</span> <span>' + etiquetaMetodo(pago.metodo) + '</span></div>';
    }

    if (resumen.descuento > 0) {
        html +=
            '<div class="center bold" style="margin-top: 8px; padding: 4px; border: 1px dashed #000; font-size: 12px;">' +
            '¡USTED AHORRÓ ' + formatQ(resumen.descuento) + '!</div>';
    }
    return html;
};

// ---------------------------------------------------------------------
// BLOQUES HTML PARA EL RECIBO TAMAÑO CARTA
// ---------------------------------------------------------------------
export var notaDescuentoCarta = function notaDescuentoCarta(detalle) {
    if (!detalle || !detalle.tieneDescuento) return '';
    return '<div style="font-size: 12px; color: #c62828;">Precio normal ' + formatQ(detalle.normal) +
        ' — descuento -' + formatQ(detalle.rebajaTotal) + ' (' + detalle.porcentaje + '%)</div>';
};

export var totalesCarta = function totalesCarta(resumen, pago) {
    var fila = function fila(etiqueta, valor, estilo) {
        return '<div style="display:flex; justify-content:flex-end; gap:30px; font-size:16px; margin-top:6px;' + (estilo || '') + '">' +
            '<span>' + etiqueta + '</span><span style="min-width:120px; text-align:right;">' + valor + '</span></div>';
    };
    var html = '';
    if (resumen.descuento > 0) {
        html += fila('Precio normal:', formatQ(resumen.subtotal));
        html += fila('Descuento:', '-' + formatQ(resumen.descuento), ' color:#c62828;');
    }
    html += fila('TOTAL:', formatQ(resumen.total), ' font-size:22px; font-weight:bold;');
    if (pago && pago.metodo === 'efectivo' && pago.pagoCon) {
        html += fila('Efectivo:', formatQ(pago.pagoCon));
        html += fila('Cambio:', formatQ(pago.cambio), ' font-weight:bold;');
    } else if (pago && pago.metodo) {
        html += fila('Pago:', etiquetaMetodo(pago.metodo));
    }
    if (resumen.descuento > 0) {
        html += '<div style="text-align:right; margin-top:10px; font-size:18px; font-weight:bold; color:#2e7d32;">¡Usted ahorró ' + formatQ(resumen.descuento) + '!</div>';
    }
    return html;
};

var etiquetaMetodo = function etiquetaMetodo(metodo) {
    if (metodo === 'tarjeta') return 'Tarjeta';
    if (metodo === 'transferencia') return 'Transferencia';
    return 'Efectivo';
};
