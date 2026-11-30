var express = require('express');
var router = express.Router();
var db = require('../db/db');
var authenticateToken = require('../middleware/auth');
var checkAdminRole = require('../middleware/adminMiddleware');
var logActivity = require('../middleware/logMiddleware');
var requireTienda = require('../middleware/tienda').requireTienda;
var generateUniqueBarcode = require('../utils/barcodeGenerator').generateUniqueBarcode;

// ---------------------------------------------------------------------
// Helper: JOIN de stock según la tienda activa.
//  - Con tienda: stock de esa tienda.
//  - Sin tienda (admin en "Todas"): suma de todas las tiendas.
// Devuelve { join, params } para usar con alias "i" y parámetro $1.
// ---------------------------------------------------------------------
var stockJoin = function stockJoin(tiendaId) {
    if (tiendaId) {
        return {
            join: 'LEFT JOIN (SELECT producto_id, SUM(cantidad)::int AS cantidad FROM inventario WHERE tienda_id = $1 GROUP BY producto_id) i ON i.producto_id = p.id',
            params: [tiendaId]
        };
    }
    return {
        join: 'LEFT JOIN (SELECT producto_id, SUM(cantidad)::int AS cantidad FROM inventario GROUP BY producto_id) i ON i.producto_id = p.id',
        params: []
    };
};

// Stock de cada tienda para un producto (útil para saber si hay en la otra tienda)
var STOCK_POR_TIENDA_SQL =
    "(SELECT COALESCE(json_agg(json_build_object('tienda_id', x.tienda_id, 'tienda', t.nombre, 'cantidad', x.cantidad) ORDER BY x.tienda_id), '[]'::json) " +
    ' FROM inventario x JOIN tiendas t ON t.id = x.tienda_id WHERE x.producto_id = p.id) AS stock_por_tienda';

// =====================================================================
// 1. REGISTRAR PRODUCTO (el stock inicial entra a la tienda activa)
// =====================================================================
router.post('/products', authenticateToken, requireTienda, logActivity('Creación de Producto', 'productos'), async function createProduct(req, res) {
    var body = req.body;
    var nombre = body.nombre;
    var precio_venta = body.precio_venta;

    if (!nombre || !precio_venta) {
        return res.status(400).json({ error: 'Nombre y Precio de Venta son obligatorios.' });
    }

    var codigoLimpio = body.codigo_barras ? String(body.codigo_barras).trim() : '';
    var finalCode = codigoLimpio || generateUniqueBarcode();

    var cantidadInicial = 1;
    if (body.stock_inicial !== undefined && body.stock_inicial !== '' && body.stock_inicial !== null) {
        var parsed = parseInt(body.stock_inicial, 10);
        if (!isNaN(parsed)) cantidadInicial = parsed;
    }

    try {
        var newProductId = await db.withTransaction(async function tx(client) {
            var productResult = await client.query(
                'INSERT INTO productos ' +
                '(nombre, marca, descripcion, precio_venta, talla, color, codigo_barras, imagen_url, categoria, genero) ' +
                'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id',
                [nombre, body.marca, body.descripcion, precio_venta, body.talla, body.color, finalCode,
                    body.imagen_url || null, body.categoria || 'Sin Categoría', body.genero || 'General']
            );
            var id = productResult.rows[0].id;

            await db.sumarStock(client, id, req.tiendaId, cantidadInicial);
            return id;
        });

        return res.status(201).json({
            message: 'Producto registrado con éxito.',
            id: newProductId,
            stock: cantidadInicial
        });
    } catch (error) {
        console.error('Error al registrar:', error);
        if (error.code === '23505') {
            return res.status(400).json({ error: 'El código de barras ya existe.' });
        }
        return res.status(500).json({ error: 'Error al registrar el producto.' });
    }
});

// =====================================================================
// 2. CONSULTAR INVENTARIO (catálogo compartido + stock de la tienda activa)
// =====================================================================
router.get('/inventory', authenticateToken, async function getInventory(req, res) {
    try {
        var sj = stockJoin(req.tiendaId);
        var query =
            'SELECT ' +
            '  p.id, p.nombre, p.marca, p.descripcion, p.precio_venta, p.precio_oferta, ' +
            '  p.talla, p.color, p.codigo_barras, p.imagen_url, p.fecha_creacion, ' +
            '  p.categoria, p.genero, ' +
            '  COALESCE(i.cantidad, 0) AS cantidad, ' +
            '  ' + STOCK_POR_TIENDA_SQL + ' ' +
            'FROM productos p ' +
            sj.join + ' ' +
            'ORDER BY p.id DESC;';
        var result = await db.query(query, sj.params);
        return res.json(result.rows);
    } catch (error) {
        console.error('Error inventory:', error);
        return res.status(500).json({ error: 'Error al obtener el inventario' });
    }
});

// =====================================================================
// 3. EDITAR PRODUCTO (catálogo compartido: afecta a todas las tiendas)
// =====================================================================
router.put('/products/:id', authenticateToken, checkAdminRole, logActivity('Edición de Producto', 'productos'), async function updateProduct(req, res) {
    var id = req.params.id;
    var b = req.body;

    try {
        var result = await db.query(
            'UPDATE productos ' +
            'SET nombre=$1, marca=$2, descripcion=$3, precio_venta=$4, talla=$5, color=$6, codigo_barras=$7, imagen_url=$8, categoria=$9, genero=$10, precio_oferta=NULL ' +
            'WHERE id=$11 RETURNING *',
            [b.nombre, b.marca, b.descripcion, b.precio_venta, b.talla, b.color, b.codigo_barras,
                b.imagen_url || null, b.categoria || 'Sin Categoría', b.genero || 'General', id]
        );

        if (result.rowCount === 0) return res.status(404).json({ error: 'Producto no encontrado' });

        return res.json({ message: 'Producto actualizado correctamente', producto: result.rows[0] });
    } catch (err) {
        console.error('Error al editar:', err);
        if (err.code === '23505') {
            return res.status(400).json({ error: 'El código de barras ya existe.' });
        }
        return res.status(500).json({ error: 'Error al actualizar el producto' });
    }
});

// =====================================================================
// 4. SUMAR STOCK (en la tienda activa)
// =====================================================================
router.post('/add-stock', authenticateToken, requireTienda, async function addStock(req, res) {
    var producto_id = req.body.producto_id;
    var cantidad = parseInt(req.body.cantidad, 10);

    if (!producto_id || isNaN(cantidad)) return res.status(400).json({ error: 'Datos insuficientes' });

    try {
        var nuevoStock = await db.withTransaction(function tx(client) {
            return db.sumarStock(client, producto_id, req.tiendaId, cantidad);
        });

        return res.json({ message: 'Stock actualizado', nuevo_stock: nuevoStock });
    } catch (err) {
        console.error('Error stock:', err);
        if (err.code === '23503') return res.status(404).json({ error: 'Producto no encontrado' });
        return res.status(500).json({ error: 'Error interno' });
    }
});

// =====================================================================
// 5. REGISTRAR VENTA (scan-out) — descuenta de la tienda activa
// =====================================================================
var VentaError = function VentaError(status, message) {
    this.status = status;
    this.message = message;
};

router.post('/scan-out', authenticateToken, requireTienda, async function scanOut(req, res) {
    var cantidad = parseInt(req.body.cantidad, 10) || 1;
    var precio_venta = req.body.precio_venta;
    var userId = req.user ? req.user.userId : null;
    var codigoLimpio = req.body.codigo_barras ? String(req.body.codigo_barras).trim() : '';

    if (cantidad <= 0) return res.status(400).json({ error: 'Cantidad inválida.' });

    try {
        var nuevaCantidad = await db.withTransaction(async function tx(client) {
            var prod = await client.query(
                'SELECT id, nombre, precio_venta FROM productos WHERE codigo_barras = $1',
                [codigoLimpio]
            );
            if (prod.rows.length === 0) throw new VentaError(404, 'Producto no encontrado.');

            var producto = prod.rows[0];

            // FOR UPDATE: bloquea la fila para que dos cajas no vendan la misma última unidad
            var stockActual = await db.leerStockParaActualizar(client, producto.id, req.tiendaId);

            if (stockActual < cantidad) {
                throw new VentaError(400, 'Stock insuficiente de ' + producto.nombre + ' en esta tienda (disponible: ' + stockActual + ').');
            }

            var precioFinal = precio_venta ? parseFloat(precio_venta) : parseFloat(producto.precio_venta);

            var nuevaCant = await db.sumarStock(client, producto.id, req.tiendaId, -cantidad);

            if (userId) {
                await client.query(
                    'INSERT INTO historial_ventas (producto_id, cantidad, precio_unitario, total_venta, user_id, tienda_id, fecha_venta) ' +
                    'VALUES ($1, $2, $3, $4, $5, $6, NOW())',
                    [producto.id, cantidad, precioFinal, precioFinal * cantidad, userId, req.tiendaId]
                );
            }

            return nuevaCant;
        });

        return res.json({ message: 'Venta registrada.', nueva_cantidad: nuevaCantidad });
    } catch (error) {
        if (error instanceof VentaError) {
            return res.status(error.status).json({ error: error.message });
        }
        console.error('Error en scan-out:', error);
        return res.status(500).json({ error: 'Error al procesar la venta.' });
    }
});

// =====================================================================
// 6. ELIMINAR PRODUCTO (del catálogo: lo quita de todas las tiendas)
// =====================================================================
router.delete('/products/:id', authenticateToken, checkAdminRole, logActivity('Eliminación de Producto', 'productos'), async function deleteProduct(req, res) {
    var id = req.params.id;

    try {
        var deleted = await db.withTransaction(async function tx(client) {
            await client.query('DELETE FROM inventario WHERE producto_id = $1', [id]);
            var result = await client.query('DELETE FROM productos WHERE id = $1 RETURNING *', [id]);
            if (result.rowCount === 0) throw new VentaError(404, 'Producto no encontrado.');
            return result.rows[0];
        });

        return res.json({ message: 'Producto eliminado correctamente.', producto: deleted });
    } catch (error) {
        if (error instanceof VentaError) {
            return res.status(error.status).json({ error: error.message });
        }
        console.error('Error delete:', error);
        if (error.code === '23503') {
            return res.status(400).json({ error: 'No se puede eliminar: El producto tiene historial de ventas.' });
        }
        return res.status(500).json({ error: 'Error interno al eliminar.' });
    }
});

// =====================================================================
// 7. REPORTES Y CONFIGURACIÓN
// =====================================================================

// --- Categorías Dinámicas (compartidas) ---
router.get('/config/categorias', authenticateToken, async function getCategorias(req, res) {
    try {
        var result = await db.query('SELECT * FROM configuracion_categorias ORDER BY nombre ASC');
        return res.json(result.rows);
    } catch (error) {
        console.error('Error obteniendo categorias:', error);
        return res.json([]);
    }
});

router.post('/config/categorias', authenticateToken, checkAdminRole, async function saveCategoria(req, res) {
    var id = req.body.id;
    var nombre = req.body.nombre;
    var generos = JSON.stringify(req.body.generos || []);
    var tallas = JSON.stringify(req.body.tallas || {});
    try {
        if (id) {
            var upd = await db.query(
                'UPDATE configuracion_categorias SET nombre=$1, generos=$2, tallas=$3 WHERE id=$4 RETURNING *',
                [nombre, generos, tallas, id]
            );
            return res.json({ message: 'Categoría actualizada', categoria: upd.rows[0] });
        }
        var ins = await db.query(
            'INSERT INTO configuracion_categorias (nombre, generos, tallas) VALUES ($1, $2, $3) RETURNING *',
            [nombre, generos, tallas]
        );
        return res.status(201).json({ message: 'Categoría creada', categoria: ins.rows[0] });
    } catch (error) {
        console.error('Error guardando categoria:', error);
        return res.status(500).json({ error: 'Error guardando categoría.' });
    }
});

router.delete('/config/categorias/:id', authenticateToken, checkAdminRole, async function deleteCategoria(req, res) {
    try {
        await db.query('DELETE FROM configuracion_categorias WHERE id = $1', [req.params.id]);
        return res.json({ message: 'Categoría eliminada' });
    } catch (error) {
        return res.status(500).json({ error: 'Error eliminando categoría.' });
    }
});

// --- Configuración del Ticket (una por tienda) ---
// Si la tienda aún no tiene la suya, usa la de la Tienda Principal (id 1).
router.get('/config/ticket', authenticateToken, async function getTicket(req, res) {
    var tiendaId = req.tiendaId || 1;
    try {
        var result = await db.query(
            'SELECT c.*, t.nombre AS tienda_nombre FROM configuracion c ' +
            'LEFT JOIN tiendas t ON t.id = $1 ' +
            'WHERE c.tienda_id = $1 OR c.tienda_id = 1 ' +
            'ORDER BY (c.tienda_id = $1) DESC LIMIT 1',
            [tiendaId]
        );
        var row = result.rows[0] || {};
        row.es_propia = row.tienda_id === tiendaId;
        return res.json(row);
    } catch (error) {
        console.error('Error config ticket:', error);
        return res.json({});
    }
});

router.post('/config/ticket', authenticateToken, checkAdminRole, requireTienda, async function saveTicket(req, res) {
    var b = req.body;
    var params = [b.nombre_empresa, b.direccion, b.mensaje_final, b.whatsapp, b.instagram_url, b.logo_url, b.tipo_papel, req.tiendaId];
    try {
        var upd = await db.query(
            'UPDATE configuracion SET nombre_empresa=$1, direccion=$2, mensaje_final=$3, whatsapp=$4, instagram_url=$5, logo_url=$6, tipo_papel=$7 ' +
            'WHERE tienda_id = $8',
            params
        );
        if (upd.rowCount === 0) {
            await db.query(
                'INSERT INTO configuracion (nombre_empresa, direccion, mensaje_final, whatsapp, instagram_url, logo_url, tipo_papel, tienda_id) ' +
                'VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
                params
            );
        }
        return res.json({ message: 'Configuración guardada' });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Error guardando configuración.' });
    }
});

// =====================================================================
// 8. HISTORIAL DE VENTAS (filtrado por tienda activa)
// =====================================================================
router.get('/sales-history', authenticateToken, async function salesHistory(req, res) {
    try {
        var where = req.tiendaId ? 'WHERE h.tienda_id = $1' : '';
        var params = req.tiendaId ? [req.tiendaId] : [];
        var query =
            'SELECT ' +
            '  h.id, ' +
            '  h.fecha_venta AS "fecha_hora", ' +
            '  h.cantidad, ' +
            '  h.precio_unitario AS "precio_unitario", ' +
            '  h.total_venta AS "totalVenta", ' +
            '  p.nombre AS producto, ' +
            '  p.codigo_barras AS codigo, ' +
            '  p.imagen_url, p.marca, p.talla, p.color, ' +
            "  COALESCE(u.nombre, 'Sistema') AS vendedor, " +
            '  h.tienda_id, t.nombre AS tienda ' +
            'FROM historial_ventas h ' +
            'JOIN productos p ON h.producto_id = p.id ' +
            'LEFT JOIN usuarios u ON h.user_id = u.id ' +
            'LEFT JOIN tiendas t ON h.tienda_id = t.id ' +
            where + ' ' +
            'ORDER BY h.fecha_venta DESC';

        var result = await db.query(query, params);
        return res.json(result.rows);
    } catch (err) {
        console.error('Error al obtener historial:', err);
        if (!res.headersSent) {
            return res.status(500).json({ error: 'Error del servidor al cargar historial' });
        }
    }
});

// =====================================================================
// 9. RUTAS PARA ADMIN TOOLS
// =====================================================================

// Productos estancados con stock en la tienda activa (o en todas)
router.get('/reports/stagnant', authenticateToken, async function stagnant(req, res) {
    var mesIngreso = parseInt(req.query.mes_ingreso, 10);
    var anioIngreso = parseInt(req.query.anio_ingreso, 10);
    var mesesParam = parseInt(req.query.meses, 10);

    try {
        var sj = stockJoin(req.tiendaId);
        var n = sj.params.length;
        var filtro;
        var params = sj.params.slice();

        if (!isNaN(mesIngreso) && !isNaN(anioIngreso)) {
            filtro = 'EXTRACT(MONTH FROM p.fecha_creacion) = $' + (n + 1) + ' AND EXTRACT(YEAR FROM p.fecha_creacion) = $' + (n + 2);
            params.push(mesIngreso, anioIngreso);
        } else {
            var meses = Number.isInteger(mesesParam) && mesesParam > 0 ? mesesParam : 3;
            filtro = "p.fecha_creacion < NOW() - ($" + (n + 1) + "::text || ' months')::interval";
            params.push(meses);
        }

        var query =
            'SELECT ' +
            '  p.id, p.nombre, p.marca, p.imagen_url, p.precio_venta, p.precio_oferta, ' +
            '  p.fecha_creacion, i.cantidad, p.categoria, p.genero, ' +
            '  FLOOR(EXTRACT(EPOCH FROM (NOW() - p.fecha_creacion)) / 2592000)::int AS meses_en_stock ' +
            'FROM productos p ' +
            sj.join + ' ' +
            'WHERE ' + filtro + ' AND i.cantidad > 0 ' +
            'ORDER BY p.fecha_creacion ASC';

        var result = await db.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Error reporte stagnant:', err.message);
        res.json([]);
    }
});

// Limpieza de historial antiguo (de la tienda activa, o de todas)
router.delete('/sales/cleanup', authenticateToken, checkAdminRole, async function cleanup(req, res) {
    try {
        if (req.tiendaId) {
            await db.query("DELETE FROM historial_ventas WHERE fecha_venta < NOW() - INTERVAL '1 month' AND tienda_id = $1", [req.tiendaId]);
        } else {
            await db.query("DELETE FROM historial_ventas WHERE fecha_venta < NOW() - INTERVAL '1 month'");
        }
        res.json({ message: 'Limpieza completada' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Error al limpiar base de datos' });
    }
});

// =====================================================================
// 10. APLICAR / QUITAR DESCUENTO (REMATE)
// El precio es del catálogo compartido: aplica en todas las tiendas.
// =====================================================================
router.post('/discount', authenticateToken, checkAdminRole, logActivity('Aplicar Descuento', 'productos'), async function applyDiscount(req, res) {
    var producto_ids = req.body.producto_ids;

    if (!Array.isArray(producto_ids) || producto_ids.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos un producto.' });
    }
    var pct = parseFloat(req.body.porcentaje);
    if (isNaN(pct) || pct <= 0 || pct >= 100) {
        return res.status(400).json({ error: 'El porcentaje debe estar entre 1 y 99.' });
    }

    try {
        var result = await db.query(
            'UPDATE productos SET precio_oferta = ROUND(precio_venta * (1 - $1 / 100.0), 2) ' +
            'WHERE id = ANY($2::int[]) RETURNING id, precio_venta, precio_oferta',
            [pct, producto_ids]
        );
        return res.json({ message: 'Descuento aplicado.', productos: result.rows });
    } catch (error) {
        console.error('Error al aplicar descuento:', error);
        return res.status(500).json({ error: 'Error al aplicar el descuento.' });
    }
});

router.delete('/discount', authenticateToken, checkAdminRole, logActivity('Quitar Descuento', 'productos'), async function removeDiscount(req, res) {
    var producto_ids = req.body.producto_ids;

    if (!Array.isArray(producto_ids) || producto_ids.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos un producto.' });
    }

    try {
        var result = await db.query(
            'UPDATE productos SET precio_oferta = NULL WHERE id = ANY($1::int[]) RETURNING id',
            [producto_ids]
        );
        return res.json({ message: 'Descuento eliminado.', productos: result.rows });
    } catch (error) {
        console.error('Error al quitar descuento:', error);
        return res.status(500).json({ error: 'Error al quitar el descuento.' });
    }
});

module.exports = router;
