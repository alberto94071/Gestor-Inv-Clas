// routes/tiendas.js — Tiendas y traslados de mercadería entre ellas
var express = require('express');
var router = express.Router();
var db = require('../db/db');
var authenticateToken = require('../middleware/auth');
var checkAdminRole = require('../middleware/adminMiddleware');
var logActivity = require('../middleware/logMiddleware');

var HttpError = function HttpError(status, message) {
    this.status = status;
    this.message = message;
};

// =====================================================================
// 1. LISTAR TIENDAS (para el selector del menú y formularios)
// =====================================================================
router.get('/', authenticateToken, async function listTiendas(req, res) {
    try {
        var result = await db.query(
            'SELECT t.*, ' +
            '  (SELECT COALESCE(SUM(cantidad), 0)::int FROM inventario i WHERE i.tienda_id = t.id) AS unidades_en_stock, ' +
            '  (SELECT COUNT(*)::int FROM usuarios u WHERE u.tienda_id = t.id) AS usuarios ' +
            'FROM tiendas t ORDER BY t.id ASC'
        );
        return res.json(result.rows);
    } catch (err) {
        console.error('Error listando tiendas:', err);
        return res.status(500).json({ error: 'Error al obtener las tiendas.' });
    }
});

// =====================================================================
// 2. CREAR TIENDA
// =====================================================================
router.post('/', authenticateToken, checkAdminRole,
    function setDetail(req, res, next) { req.logDetail = req.body.nombre; next(); },
    logActivity('Creación de Tienda', 'tiendas'),
    async function createTienda(req, res) {
        var nombre = (req.body.nombre || '').trim();
        if (!nombre) return res.status(400).json({ error: 'El nombre de la tienda es obligatorio.' });

        try {
            var result = await db.query(
                'INSERT INTO tiendas (nombre, direccion, telefono) VALUES ($1, $2, $3) RETURNING *',
                [nombre, req.body.direccion || null, req.body.telefono || null]
            );
            return res.status(201).json({ message: 'Tienda creada', tienda: result.rows[0] });
        } catch (err) {
            console.error('Error creando tienda:', err);
            return res.status(500).json({ error: 'Error al crear la tienda.' });
        }
    }
);

// =====================================================================
// 3. EDITAR / ACTIVAR / DESACTIVAR TIENDA
// (No se borran: tienen ventas e historial asociados)
// =====================================================================
router.put('/:id', authenticateToken, checkAdminRole,
    function setDetail(req, res, next) { req.logDetail = req.body.nombre || ('ID: ' + req.params.id); next(); },
    logActivity('Edición de Tienda', 'tiendas'),
    async function updateTienda(req, res) {
        var id = parseInt(req.params.id, 10);
        var nombre = (req.body.nombre || '').trim();
        var activa = req.body.activa !== false;

        if (!nombre) return res.status(400).json({ error: 'El nombre de la tienda es obligatorio.' });
        if (id === 1 && !activa) return res.status(400).json({ error: 'La Tienda Principal no se puede desactivar.' });

        try {
            var result = await db.query(
                'UPDATE tiendas SET nombre=$1, direccion=$2, telefono=$3, activa=$4 WHERE id=$5 RETURNING *',
                [nombre, req.body.direccion || null, req.body.telefono || null, activa, id]
            );
            if (result.rowCount === 0) return res.status(404).json({ error: 'Tienda no encontrada.' });
            return res.json({ message: 'Tienda actualizada', tienda: result.rows[0] });
        } catch (err) {
            console.error('Error editando tienda:', err);
            return res.status(500).json({ error: 'Error al actualizar la tienda.' });
        }
    }
);

// =====================================================================
// 4. HISTORIAL DE TRASLADOS
// =====================================================================
router.get('/traslados', authenticateToken, checkAdminRole, async function listTraslados(req, res) {
    try {
        var where = req.tiendaId ? 'WHERE tr.tienda_origen = $1 OR tr.tienda_destino = $1' : '';
        var params = req.tiendaId ? [req.tiendaId] : [];
        var result = await db.query(
            'SELECT tr.id, tr.fecha, tr.cantidad, tr.nota, ' +
            '  p.id AS producto_id, p.nombre AS producto, p.marca, p.talla, p.color, p.codigo_barras, ' +
            '  tr.tienda_origen, o.nombre AS origen, tr.tienda_destino, d.nombre AS destino, ' +
            "  COALESCE(u.nombre, 'Sistema') AS usuario " +
            'FROM traslados tr ' +
            'JOIN productos p ON p.id = tr.producto_id ' +
            'JOIN tiendas o ON o.id = tr.tienda_origen ' +
            'JOIN tiendas d ON d.id = tr.tienda_destino ' +
            'LEFT JOIN usuarios u ON u.id = tr.user_id ' +
            where + ' ' +
            'ORDER BY tr.fecha DESC LIMIT 200',
            params
        );
        return res.json(result.rows);
    } catch (err) {
        console.error('Error listando traslados:', err);
        return res.status(500).json({ error: 'Error al obtener los traslados.' });
    }
});

// =====================================================================
// 5. REGISTRAR TRASLADO (resta en origen y suma en destino, todo o nada)
// =====================================================================
router.post('/traslados', authenticateToken, checkAdminRole, logActivity('Traslado entre Tiendas', 'traslados'), async function createTraslado(req, res) {
    var productoId = parseInt(req.body.producto_id, 10);
    var origen = parseInt(req.body.tienda_origen, 10);
    var destino = parseInt(req.body.tienda_destino, 10);
    var cantidad = parseInt(req.body.cantidad, 10);
    var nota = req.body.nota ? String(req.body.nota).slice(0, 255) : null;

    if (isNaN(productoId) || isNaN(origen) || isNaN(destino)) {
        return res.status(400).json({ error: 'Faltan datos del traslado.' });
    }
    if (origen === destino) return res.status(400).json({ error: 'La tienda de origen y destino deben ser distintas.' });
    if (isNaN(cantidad) || cantidad <= 0) return res.status(400).json({ error: 'La cantidad debe ser mayor a 0.' });

    try {
        var resultado = await db.withTransaction(async function tx(client) {
            var tiendas = await client.query('SELECT id, nombre, activa FROM tiendas WHERE id = ANY($1::int[])', [[origen, destino]]);
            if (tiendas.rows.length !== 2) throw new HttpError(400, 'Una de las tiendas no existe.');
            var inactiva = tiendas.rows.filter(function esInactiva(t) { return !t.activa; })[0];
            if (inactiva) throw new HttpError(400, 'La tienda ' + inactiva.nombre + ' está desactivada.');

            var prod = await client.query('SELECT nombre FROM productos WHERE id = $1', [productoId]);
            if (prod.rows.length === 0) throw new HttpError(404, 'Producto no encontrado.');

            var disponible = await db.leerStockParaActualizar(client, productoId, origen);
            if (disponible < cantidad) {
                throw new HttpError(400, 'Stock insuficiente en la tienda de origen (disponible: ' + disponible + ').');
            }

            var stockOrigen = await db.sumarStock(client, productoId, origen, -cantidad);
            var stockDestino = await db.sumarStock(client, productoId, destino, cantidad);
            var traslado = await client.query(
                'INSERT INTO traslados (producto_id, tienda_origen, tienda_destino, cantidad, user_id, nota) ' +
                'VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
                [productoId, origen, destino, cantidad, req.user.userId || null, nota]
            );

            var nombreDe = function nombreDe(id) {
                return tiendas.rows.filter(function porId(t) { return t.id === id; })[0].nombre;
            };
            req.logDetail = cantidad + ' x ' + prod.rows[0].nombre + ' (' + nombreDe(origen) + ' → ' + nombreDe(destino) + ')';

            return {
                traslado: traslado.rows[0],
                stock_origen: stockOrigen,
                stock_destino: stockDestino
            };
        });

        return res.status(201).json({ message: 'Traslado registrado.', resultado: resultado });
    } catch (err) {
        if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
        console.error('Error en traslado:', err);
        return res.status(500).json({ error: 'Error al registrar el traslado.' });
    }
});

module.exports = router;
