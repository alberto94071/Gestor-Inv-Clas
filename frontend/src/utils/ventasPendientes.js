// src/utils/ventasPendientes.js
// Cola de ventas que no se pudieron enviar (sin internet, servidor dormido, etc.).
//
// Cómo evita ventas dobles:
//  - Cada venta tiene un código único (venta_id).
//  - El servidor registra cada código UNA sola vez; si llega repetido, lo ignora.
//  - Por eso reintentar es seguro: aunque la primera vez sí se haya guardado, no se duplica.
import API from '../api/axiosInstance';

var CLAVE = 'pos_ventas_pendientes';
var EVENTO = 'ventas-pendientes-cambio';
var TIEMPO_ESPERA_MS = 20000;   // si el servidor no responde en 20 s, se considera sin conexión
var INTERVALO_MS = 30000;       // reintento automático cada 30 s

var sincronizando = false;

export var nuevoIdVenta = function nuevoIdVenta() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
    }
    return 'v-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
};

var leer = function leer() {
    try {
        var data = JSON.parse(localStorage.getItem(CLAVE) || '[]');
        return Array.isArray(data) ? data : [];
    } catch (e) {
        return [];
    }
};

var guardar = function guardar(lista) {
    localStorage.setItem(CLAVE, JSON.stringify(lista));
    window.dispatchEvent(new Event(EVENTO));
};

export var listarPendientes = function listarPendientes() {
    return leer();
};

export var agregarPendiente = function agregarPendiente(venta) {
    var lista = leer();
    if (lista.some(function igual(v) { return v.venta_id === venta.venta_id; })) return;
    lista.push(Object.assign({ estado: 'pendiente', intentos: 0, error: null }, venta));
    guardar(lista);
};

export var descartarPendiente = function descartarPendiente(ventaId) {
    guardar(leer().filter(function otra(v) { return v.venta_id !== ventaId; }));
};

export var alCambiarPendientes = function alCambiarPendientes(fn) {
    window.addEventListener(EVENTO, fn);
    window.addEventListener('storage', fn); // cambios desde otra pestaña
    return function quitar() {
        window.removeEventListener(EVENTO, fn);
        window.removeEventListener('storage', fn);
    };
};

/**
 * Envía una venta al servidor.
 */
export var enviarVenta = function enviarVenta(venta) {
    return API.post('/inventory/checkout', {
        venta_id: venta.venta_id,
        items: venta.items,
        fecha_venta: venta.fecha_venta
    }, {
        timeout: TIEMPO_ESPERA_MS,
        headers: { Authorization: 'Bearer ' + localStorage.getItem('authToken') }
    });
};

/**
 * ¿Qué hacer con un error?
 *  'reintentar' → sin internet, servidor caído o sesión vencida: la venta queda en cola.
 *  'rechazada'  → el servidor dijo que NO (sin stock, producto no existe): no se registró nada.
 */
export var clasificarError = function clasificarError(err) {
    if (!err || !err.response) return 'reintentar';
    var status = err.response.status;
    if (status >= 500 || status === 401 || status === 403 || status === 408 || status === 429) return 'reintentar';
    return 'rechazada';
};

export var mensajeError = function mensajeError(err) {
    if (err && err.response && err.response.data && err.response.data.error) return err.response.data.error;
    if (err && err.response && (err.response.status === 401 || err.response.status === 403)) return 'La sesión venció. Vuelve a iniciar sesión.';
    return 'Sin conexión con el servidor.';
};

/**
 * Intenta enviar todas las ventas pendientes, en orden.
 * Si no hay conexión, se detiene y lo intenta más tarde.
 */
export var sincronizarPendientes = async function sincronizarPendientes() {
    if (sincronizando) return;
    var lista = leer().filter(function porEnviar(v) { return v.estado === 'pendiente'; });
    if (lista.length === 0) return;
    if (!localStorage.getItem('authToken')) return;

    sincronizando = true;
    try {
        for (var i = 0; i < lista.length; i++) {
            var venta = lista[i];
            try {
                await enviarVenta(venta);
                descartarPendiente(venta.venta_id); // enviada (o ya estaba registrada): sale de la cola
            } catch (err) {
                var tipo = clasificarError(err);
                var actual = leer();
                actual.forEach(function marcar(v) {
                    if (v.venta_id === venta.venta_id) {
                        v.intentos = (v.intentos || 0) + 1;
                        v.error = mensajeError(err);
                        if (tipo === 'rechazada') v.estado = 'error';
                    }
                });
                guardar(actual);
                if (tipo === 'reintentar') break; // sigue sin conexión: no tiene caso probar las demás
            }
        }
    } finally {
        sincronizando = false;
    }
};

/**
 * Arranca los reintentos automáticos (al volver el internet y cada 30 s).
 * Devuelve una función para detenerlos.
 */
export var iniciarSincronizacion = function iniciarSincronizacion() {
    var alVolverInternet = function alVolverInternet() { sincronizarPendientes(); };
    window.addEventListener('online', alVolverInternet);
    var intervalo = setInterval(sincronizarPendientes, INTERVALO_MS);
    sincronizarPendientes();
    return function detener() {
        window.removeEventListener('online', alVolverInternet);
        clearInterval(intervalo);
    };
};
