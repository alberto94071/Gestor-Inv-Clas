const express = require('express');
const router = express.Router();
const db = require('../db/db'); 
const authenticateToken = require('../middleware/auth');
const checkAdminRole = require('../middleware/adminMiddleware');
const logActivity = require('../middleware/logMiddleware');
const { generateUniqueBarcode } = require('../utils/barcodeGenerator');

// =====================================================================
// 1. REGISTRAR PRODUCTO
// =====================================================================
router.post('/products', authenticateToken, logActivity('Creación de Producto', 'productos'), async (req, res) => {
    const { 
        nombre, marca, descripcion, precio_venta, 
        talla, color, codigo_barras, imagen_url, stock_inicial,
        categoria, genero
    } = req.body;

    if (!nombre || !precio_venta) {
        return res.status(400).json({ error: 'Nombre y Precio de Venta son obligatorios.' });
    }

    const codigoLimpio = codigo_barras ? codigo_barras.trim() : '';
    const finalCode = codigoLimpio || generateUniqueBarcode();

    let cantidadInicial = 1;
    if (stock_inicial !== undefined && stock_inicial !== '' && stock_inicial !== null) {
        const parsed = parseInt(stock_inicial);
        if (!isNaN(parsed)) cantidadInicial = parsed;
    }

    try {
        await db.query('BEGIN');

        const productResult = await db.query(
            `INSERT INTO productos 
            (nombre, marca, descripcion, precio_venta, talla, color, codigo_barras, imagen_url, categoria, genero) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
            [nombre, marca, descripcion, precio_venta, talla, color, finalCode, imagen_url || null, categoria || 'Sin Categoría', genero || 'General']
        );
        const newProductId = productResult.rows[0].id;

        await db.query(
            'INSERT INTO inventario (producto_id, cantidad) VALUES ($1, $2)',
            [newProductId, cantidadInicial]
        );

        await db.query('COMMIT');
        return res.status(201).json({ 
            message: 'Producto registrado con éxito.', 
            id: newProductId,
            stock: cantidadInicial
        });

    } catch (error) {
        await db.query('ROLLBACK');
        console.error('Error al registrar:', error);
        
        if (error.code === '23505') {
            return res.status(400).json({ error: 'El código de barras ya existe.' });
        }
        return res.status(500).json({ error: 'Error al registrar el producto.' });
    }
});

// =====================================================================
// 2. CONSULTAR INVENTARIO
// =====================================================================
router.get('/inventory', authenticateToken, async (req, res) => {
    try {
        const query = `
            SELECT
                p.id, p.nombre, p.marca, p.descripcion, p.precio_venta, p.precio_oferta,
                p.talla, p.color, p.codigo_barras, p.imagen_url, p.fecha_creacion,
                p.categoria, p.genero,
                COALESCE(i.cantidad, 0) as cantidad
            FROM productos p
            LEFT JOIN inventario i ON p.id = i.producto_id
            ORDER BY p.id DESC;
        `;
        const result = await db.query(query);
        return res.json(result.rows);
    } catch (error) {
        console.error('Error inventory:', error);
        return res.status(500).json({ error: 'Error al obtener el inventario' });
    }
});

// =====================================================================
// 3. EDITAR PRODUCTO
// =====================================================================
router.put('/products/:id', authenticateToken, checkAdminRole, logActivity('Edición de Producto', 'productos'), async (req, res) => {
    const { id } = req.params;
    const { nombre, marca, descripcion, precio_venta, talla, color, codigo_barras, imagen_url, categoria, genero } = req.body;

    try {
        const result = await db.query(
            `UPDATE productos
             SET nombre=$1, marca=$2, descripcion=$3, precio_venta=$4, talla=$5, color=$6, codigo_barras=$7, imagen_url=$8, categoria=$9, genero=$10, precio_oferta=NULL
             WHERE id=$11 RETURNING *`,
            [nombre, marca, descripcion, precio_venta, talla, color, codigo_barras, imagen_url || null, categoria || 'Sin Categoría', genero || 'General', id]
        );

        if (result.rowCount === 0) return res.status(404).json({ error: "Producto no encontrado" });
        
        return res.json({ message: "Producto actualizado correctamente", producto: result.rows[0] });
    } catch (err) {
        console.error("Error al editar:", err);
        return res.status(500).json({ error: "Error al actualizar el producto" });
    }
});

// =====================================================================
// 4. SUMAR STOCK
// =====================================================================
router.post('/add-stock', authenticateToken, async (req, res) => {
    const { producto_id, cantidad } = req.body;

    if (!producto_id || cantidad === undefined) return res.status(400).json({ error: "Datos insuficientes" });

    try {
        const check = await db.query('SELECT * FROM inventario WHERE producto_id = $1', [producto_id]);

        let result;
        if (check.rows.length > 0) {
            result = await db.query(
                'UPDATE inventario SET cantidad = cantidad + $1 WHERE producto_id = $2 RETURNING cantidad',
                [cantidad, producto_id]
            );
        } else {
            result = await db.query(
                'INSERT INTO inventario (producto_id, cantidad) VALUES ($1, $2) RETURNING cantidad',
                [producto_id, cantidad]
            );
        }

        return res.json({ message: "Stock actualizado", nuevo_stock: result.rows[0].cantidad });
    } catch (err) {
        console.error("Error stock:", err);
        return res.status(500).json({ error: "Error interno" });
    }
});

// =====================================================================
// 5. REGISTRAR VENTAS — a prueba de fallos de internet
// =====================================================================
// Error "esperado" (stock, producto inexistente): se responde con su código y mensaje
function VentaError(status, message) {
    this.status = status;
    this.message = message;
}

// Resta stock SOLO si alcanza (en una sola instrucción atómica: nunca queda en negativo).
// Devuelve la nueva cantidad o null si no alcanzó.
var descontarStock = async function descontarStock(client, productoId, cantidad) {
    var upd = await client.query(
        'UPDATE inventario SET cantidad = cantidad - $1 ' +
        'WHERE id = (SELECT id FROM inventario WHERE producto_id = $2 ORDER BY id LIMIT 1) AND cantidad >= $1 ' +
        'RETURNING cantidad',
        [cantidad, productoId]
    );
    return upd.rows.length ? upd.rows[0].cantidad : null;
};

var stockActualDe = async function stockActualDe(client, productoId) {
    var r = await client.query('SELECT cantidad FROM inventario WHERE producto_id = $1 ORDER BY id LIMIT 1', [productoId]);
    return r.rows.length ? r.rows[0].cantidad : 0;
};

// Fecha de la venta: si la venta estuvo en cola (sin internet), usamos la hora en que se hizo,
// siempre que sea razonable (últimos 7 días, no en el futuro). Si no, la hora del servidor.
var fechaVentaSegura = function fechaVentaSegura(valor) {
    if (!valor) return null;
    var d = new Date(valor);
    if (isNaN(d.getTime())) return null;
    var ahora = Date.now();
    if (d.getTime() > ahora + 5 * 60 * 1000) return null;
    if (d.getTime() < ahora - 7 * 24 * 60 * 60 * 1000) return null;
    return d.toISOString();
};

// ---------------------------------------------------------------------
// 5a. COBRAR UNA VENTA COMPLETA (POST /checkout)
// - venta_id: código único generado en la caja. Si la misma venta llega dos veces
//   (por ejemplo, se reintentó después de que se fue el internet) la segunda NO se registra.
// - Todo o nada: si un producto no tiene stock, no se registra ninguno.
// ---------------------------------------------------------------------
router.post('/checkout', authenticateToken, async function checkout(req, res) {
    var ventaId = String(req.body.venta_id || '').trim();
    var items = req.body.items;
    var userId = req.user ? req.user.userId : null;
    var fechaVenta = fechaVentaSegura(req.body.fecha_venta);

    if (!/^[A-Za-z0-9-]{8,64}$/.test(ventaId)) {
        return res.status(400).json({ error: 'Código de venta inválido.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'La venta no tiene productos.' });
    }

    try {
        var resultado = await db.withTransaction(async function registrar(client) {
            // 1. "Reclamar" el código de la venta. Si ya existía, es un reintento: no hacer nada.
            var reclamo = await client.query(
                'INSERT INTO ventas_procesadas (venta_id, user_id, items, fecha_venta) ' +
                'VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW())) ' +
                'ON CONFLICT (venta_id) DO NOTHING RETURNING venta_id',
                [ventaId, userId, items.length, fechaVenta]
            );
            if (reclamo.rowCount === 0) {
                return { duplicada: true };
            }

            // 2. Registrar cada producto (descontando stock de forma segura)
            var total = 0;
            var detalle = [];
            for (var i = 0; i < items.length; i++) {
                var item = items[i];
                var codigo = item.codigo_barras ? String(item.codigo_barras).trim() : '';
                var cantidad = parseInt(item.cantidad, 10);
                if (!codigo || isNaN(cantidad) || cantidad <= 0) {
                    throw new VentaError(400, 'Producto o cantidad inválida en la venta.');
                }

                var prod = await client.query(
                    'SELECT id, nombre, precio_venta FROM productos WHERE codigo_barras = $1',
                    [codigo]
                );
                if (prod.rows.length === 0) throw new VentaError(404, 'Producto no encontrado: ' + codigo);
                var producto = prod.rows[0];

                var nuevaCantidad = await descontarStock(client, producto.id, cantidad);
                if (nuevaCantidad === null) {
                    var disponible = await stockActualDe(client, producto.id);
                    throw new VentaError(409, 'Stock insuficiente de ' + producto.nombre + ' (disponible: ' + disponible + ').');
                }

                var precioLista = parseFloat(producto.precio_venta);
                var precioFinal = item.precio_venta !== undefined && item.precio_venta !== null && item.precio_venta !== ''
                    ? parseFloat(item.precio_venta) : precioLista;
                if (isNaN(precioFinal) || precioFinal < 0) precioFinal = precioLista;
                var totalItem = precioFinal * cantidad;
                total += totalItem;

                await client.query(
                    'INSERT INTO historial_ventas (producto_id, cantidad, precio_unitario, total_venta, user_id, precio_lista, venta_id, fecha_venta) ' +
                    'VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))',
                    [producto.id, cantidad, precioFinal, totalItem, userId, precioLista, ventaId, fechaVenta]
                );
                detalle.push({ producto_id: producto.id, nueva_cantidad: nuevaCantidad });
            }

            await client.query('UPDATE ventas_procesadas SET total = $1 WHERE venta_id = $2', [total, ventaId]);
            return { duplicada: false, total: total, detalle: detalle };
        });

        if (resultado.duplicada) {
            return res.json({ message: 'Esta venta ya estaba registrada (no se cobró dos veces).', duplicada: true, venta_id: ventaId });
        }
        return res.json({ message: 'Venta registrada.', duplicada: false, venta_id: ventaId, total: resultado.total, detalle: resultado.detalle });
    } catch (error) {
        if (error instanceof VentaError) {
            return res.status(error.status).json({ error: error.message });
        }
        console.error('Error en checkout:', error);
        return res.status(500).json({ error: 'Error al procesar la venta.' });
    }
});

// ---------------------------------------------------------------------
// 5b. REGISTRAR UN SOLO PRODUCTO (scan-out) — se mantiene por compatibilidad,
// ahora con transacción real y sin permitir stock negativo.
// ---------------------------------------------------------------------
router.post('/scan-out', authenticateToken, async function scanOut(req, res) {
    var cantidad = parseInt(req.body.cantidad, 10) || 1;
    var precio_venta = req.body.precio_venta;
    var userId = req.user ? req.user.userId : null;
    var codigoLimpio = req.body.codigo_barras ? String(req.body.codigo_barras).trim() : '';

    if (cantidad <= 0) return res.status(400).json({ error: 'Cantidad inválida.' });

    try {
        var nuevaCantidad = await db.withTransaction(async function registrar(client) {
            var prod = await client.query('SELECT id, nombre, precio_venta FROM productos WHERE codigo_barras = $1', [codigoLimpio]);
            if (prod.rows.length === 0) throw new VentaError(404, 'Producto no encontrado.');
            var producto = prod.rows[0];

            var nueva = await descontarStock(client, producto.id, cantidad);
            if (nueva === null) throw new VentaError(400, 'Stock insuficiente de ' + producto.nombre + '.');

            var precioLista = parseFloat(producto.precio_venta);
            var precioFinal = precio_venta ? parseFloat(precio_venta) : precioLista;
            if (userId) {
                await client.query(
                    'INSERT INTO historial_ventas (producto_id, cantidad, precio_unitario, total_venta, user_id, precio_lista, fecha_venta) VALUES ($1, $2, $3, $4, $5, $6, NOW())',
                    [producto.id, cantidad, precioFinal, precioFinal * cantidad, userId, precioLista]
                );
            }
            return nueva;
        });
        return res.json({ message: 'Venta registrada.', nueva_cantidad: nuevaCantidad });
    } catch (error) {
        if (error instanceof VentaError) return res.status(error.status).json({ error: error.message });
        console.error('Error en scan-out:', error);
        return res.status(500).json({ error: 'Error al procesar la venta.' });
    }
});

// =====================================================================
// 6. ELIMINAR PRODUCTO
// =====================================================================
router.delete('/products/:id', authenticateToken, checkAdminRole, logActivity('Eliminación de Producto', 'productos'), async (req, res) => {
    const { id } = req.params;

    try {
        await db.query('BEGIN');
        await db.query('DELETE FROM inventario WHERE producto_id = $1', [id]);
        
        const result = await db.query('DELETE FROM productos WHERE id = $1 RETURNING *', [id]);

        if (result.rowCount === 0) {
            await db.query('ROLLBACK');
            return res.status(404).json({ error: 'Producto no encontrado.' });
        }

        await db.query('COMMIT');
        return res.json({ message: 'Producto eliminado correctamente.' });

    } catch (error) {
        await db.query('ROLLBACK');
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

// --- Categorías Dinámicas ---
router.get('/config/categorias', authenticateToken, async (req, res) => {
    try {
        const result = await db.query('SELECT * FROM configuracion_categorias ORDER BY nombre ASC');
        return res.json(result.rows);
    } catch (error) {
        console.error("Error obteniendo categorias:", error);
        return res.json([]); 
    }
});

router.post('/config/categorias', authenticateToken, checkAdminRole, async (req, res) => {
    const { id, nombre, generos, tallas } = req.body;
    try {
        if (id) {
            const result = await db.query(`
                UPDATE configuracion_categorias 
                SET nombre=$1, generos=$2, tallas=$3 
                WHERE id=$4 RETURNING *`,
                [nombre, JSON.stringify(generos || []), JSON.stringify(tallas || {}), id]
            );
            return res.json({ message: 'Categoría actualizada', categoria: result.rows[0] });
        } else {
            const result = await db.query(`
                INSERT INTO configuracion_categorias (nombre, generos, tallas)
                VALUES ($1, $2, $3) RETURNING *`,
                [nombre, JSON.stringify(generos || []), JSON.stringify(tallas || {})]
            );
            return res.status(201).json({ message: 'Categoría creada', categoria: result.rows[0] });
        }
    } catch (error) {
        console.error("Error guardando categoria:", error);
        return res.status(500).json({ error: 'Error guardando categoría.' });
    }
});

router.delete('/config/categorias/:id', authenticateToken, checkAdminRole, async (req, res) => {
    try {
        await db.query('DELETE FROM configuracion_categorias WHERE id = $1', [req.params.id]);
        return res.json({ message: 'Categoría eliminada' });
    } catch (error) {
        return res.status(500).json({ error: 'Error eliminando categoría.' });
    }
});

// --- Configuración General (Ticket) ---
router.get('/config/ticket', authenticateToken, async (req, res) => {
    try {
        const result = await db.query('SELECT * FROM configuracion LIMIT 1');
        return res.json(result.rows[0] || {});
    } catch (error) {
        return res.json({}); 
    }
});

router.post('/config/ticket', authenticateToken, checkAdminRole, async (req, res) => {
    const { nombre_empresa, direccion, mensaje_final, whatsapp, instagram_url, logo_url, tipo_papel } = req.body;
    try {
        const check = await db.query('SELECT id FROM configuracion LIMIT 1');
        if (check.rows.length > 0) {
            await db.query(`
                UPDATE configuracion SET nombre_empresa=$1, direccion=$2, mensaje_final=$3, whatsapp=$4, instagram_url=$5, logo_url=$6, tipo_papel=$7`,
                [nombre_empresa, direccion, mensaje_final, whatsapp, instagram_url, logo_url, tipo_papel]
            );
        } else {
            await db.query(`
                INSERT INTO configuracion (nombre_empresa, direccion, mensaje_final, whatsapp, instagram_url, logo_url, tipo_papel)
                VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [nombre_empresa, direccion, mensaje_final, whatsapp, instagram_url, logo_url, tipo_papel]
            );
        }
        return res.json({ message: 'Configuración guardada' });
    } catch (error) { 
        console.error(error);
        return res.status(500).json({ error: 'Error guardando configuración.' }); 
    }
});

// =====================================================================
// 8. HISTORIAL DE VENTAS (CORREGIDO Y OPTIMIZADO) 🟢
// =====================================================================
router.get('/sales-history', authenticateToken, async (req, res) => {
    try {
        // AHORA SÍ TRAEMOS: imagen_url, marca, talla, color
        const query = `
            SELECT 
                h.id,
                h.fecha_venta as "fecha_hora", 
                h.cantidad,
                h.precio_unitario as "precio_unitario",
                h.total_venta as "totalVenta",
                h.precio_lista,
                p.nombre as producto,
                COALESCE(NULLIF(p.categoria, ''), 'Sin Categoría') as categoria,
                p.genero,
                p.codigo_barras as codigo,
                p.imagen_url,   -- 🟢 NECESARIO PARA LA FOTO
                p.marca,        -- 🟢 NECESARIO PARA LA MARCA
                p.talla,        -- 🟢 NECESARIO PARA LA TALLA
                p.color,        -- 🟢 NECESARIO PARA EL COLOR
                COALESCE(u.nombre, 'Sistema') as vendedor
            FROM historial_ventas h
            JOIN productos p ON h.producto_id = p.id
            LEFT JOIN usuarios u ON h.user_id = u.id
            ORDER BY h.fecha_venta DESC
        `;
        
        const result = await db.query(query);
        return res.json(result.rows);
    } catch (err) {
        console.error("Error al obtener historial:", err);
        if (!res.headersSent) {
            return res.status(500).json({ error: "Error del servidor al cargar historial" });
        }
    }
});

// =====================================================================
// 9. RUTAS PARA ADMIN TOOLS
// =====================================================================

// Reporte de productos estancados (filtrable por cantidad de meses en stock o por mes especifico de ingreso)
router.get('/reports/stagnant', authenticateToken, async (req, res) => {
    // Si viene mes_ingreso y anio_ingreso, usamos lógica nueva
    const mesIngreso = parseInt(req.query.mes_ingreso);
    const anioIngreso = parseInt(req.query.anio_ingreso);
    
    // Si viene 'meses', es la lógica anterior, pero ya la reemplazamos en frontend. 
    // Mantenemos soporte dual temporalmente si hace falta.
    const mesesParam = parseInt(req.query.meses);

    try {
        let query;
        let params;

        if (!isNaN(mesIngreso) && !isNaN(anioIngreso)) {
            // NUEVA LÓGICA: Filtrar por mes y año de creación y que tengan stock
            query = `
                SELECT
                    p.id, p.nombre, p.marca, p.imagen_url, p.precio_venta, p.precio_oferta,
                    p.fecha_creacion, i.cantidad, p.categoria, p.genero,
                    FLOOR(EXTRACT(EPOCH FROM (NOW() - p.fecha_creacion)) / 2592000)::int AS meses_en_stock
                FROM productos p
                JOIN inventario i ON p.id = i.producto_id
                WHERE EXTRACT(MONTH FROM p.fecha_creacion) = $1
                  AND EXTRACT(YEAR FROM p.fecha_creacion) = $2
                  AND i.cantidad > 0
                ORDER BY p.fecha_creacion ASC
            `;
            params = [mesIngreso, anioIngreso];
        } else {
            // VIEJA LÓGICA: Antigüedad de N meses
            const meses = Number.isInteger(mesesParam) && mesesParam > 0 ? mesesParam : 3;
            query = `
                SELECT
                    p.id, p.nombre, p.marca, p.imagen_url, p.precio_venta, p.precio_oferta,
                    p.fecha_creacion, i.cantidad, p.categoria, p.genero,
                    FLOOR(EXTRACT(EPOCH FROM (NOW() - p.fecha_creacion)) / 2592000)::int AS meses_en_stock
                FROM productos p
                JOIN inventario i ON p.id = i.producto_id
                WHERE p.fecha_creacion < NOW() - ($1::text || ' months')::interval
                AND i.cantidad > 0
                ORDER BY p.fecha_creacion ASC
            `;
            params = [meses];
        }

        const result = await db.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error("Error reporte stagnant:", err.message);
        res.json([]);
    }
});

// Limpieza de historial antiguo
router.delete('/sales/cleanup', authenticateToken, checkAdminRole, async (req, res) => {
    try {
        await db.query("DELETE FROM historial_ventas WHERE fecha_venta < NOW() - INTERVAL '1 month'");
        res.json({ message: "Limpieza completada" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al limpiar base de datos" });
    }
});

// =====================================================================
// 10. APLICAR / QUITAR DESCUENTO (REMATE)
// =====================================================================
router.post('/discount', authenticateToken, checkAdminRole, logActivity('Aplicar Descuento', 'productos'), async (req, res) => {
    const { producto_ids, porcentaje } = req.body;

    if (!Array.isArray(producto_ids) || producto_ids.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos un producto.' });
    }
    const pct = parseFloat(porcentaje);
    if (isNaN(pct) || pct <= 0 || pct >= 100) {
        return res.status(400).json({ error: 'El porcentaje debe estar entre 1 y 99.' });
    }

    try {
        await db.query('BEGIN');

        const result = await db.query(
            `UPDATE productos
             SET precio_oferta = ROUND(precio_venta * (1 - $1 / 100.0), 2)
             WHERE id = ANY($2::int[])
             RETURNING id, precio_venta, precio_oferta`,
            [pct, producto_ids]
        );

        await db.query('COMMIT');
        return res.json({ message: 'Descuento aplicado.', productos: result.rows });
    } catch (error) {
        await db.query('ROLLBACK');
        console.error('Error al aplicar descuento:', error);
        return res.status(500).json({ error: 'Error al aplicar el descuento.' });
    }
});

router.delete('/discount', authenticateToken, checkAdminRole, logActivity('Quitar Descuento', 'productos'), async (req, res) => {
    const { producto_ids } = req.body;

    if (!Array.isArray(producto_ids) || producto_ids.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos un producto.' });
    }

    try {
        await db.query('BEGIN');

        const result = await db.query(
            `UPDATE productos
             SET precio_oferta = NULL
             WHERE id = ANY($1::int[])
             RETURNING id`,
            [producto_ids]
        );

        await db.query('COMMIT');
        return res.json({ message: 'Descuento eliminado.', productos: result.rows });
    } catch (error) {
        await db.query('ROLLBACK');
        console.error('Error al quitar descuento:', error);
        return res.status(500).json({ error: 'Error al quitar el descuento.' });
    }
});

module.exports = router;
