// gestor-inventario-ropa/routes/reports.js
var express = require('express');
var router = express.Router();
var db = require('../db/db');
var authenticateToken = require('../middleware/auth');
var checkAdminRole = require('../middleware/adminMiddleware');

// ---------------------------------------------------------------------
// 1. DASHBOARD STATS (de la tienda activa, o de todas)
// ---------------------------------------------------------------------
router.get('/dashboard-stats', authenticateToken, async function dashboardStats(req, res) {
    var params = req.tiendaId ? [req.tiendaId] : [];
    var andTienda = req.tiendaId ? ' AND tienda_id = $1' : '';

    try {
        var ventasHoy = await db.query(
            'SELECT SUM(total_venta) AS total FROM historial_ventas WHERE fecha_venta >= CURRENT_DATE' + andTienda,
            params
        );

        var stockBajo = await db.query(
            'SELECT COUNT(*) AS total FROM inventario WHERE cantidad < 5' + andTienda,
            params
        );

        var ventasSemana = await db.query(
            "SELECT TO_CHAR(fecha_venta, 'Dy') AS name, SUM(total_venta) AS ventas " +
            'FROM historial_ventas ' +
            "WHERE fecha_venta >= CURRENT_DATE - INTERVAL '6 days'" + andTienda + ' ' +
            "GROUP BY 1, DATE_TRUNC('day', fecha_venta) " +
            "ORDER BY DATE_TRUNC('day', fecha_venta) ASC",
            params
        );

        res.json({
            ventasHoy: ventasHoy.rows[0].total || 0,
            stockBajo: stockBajo.rows[0].total || 0,
            grafica: ventasSemana.rows
        });
    } catch (error) {
        console.error('Error stats:', error);
        res.status(500).json({ error: 'Error estadísticas' });
    }
});

// ---------------------------------------------------------------------
// 2. HISTORIAL DE VENTAS COMPLETO (GET /history)
// ---------------------------------------------------------------------
router.get('/history', authenticateToken, checkAdminRole, async function history(req, res) {
    try {
        var where = req.tiendaId ? 'WHERE h.tienda_id = $1' : '';
        var params = req.tiendaId ? [req.tiendaId] : [];
        var query =
            'SELECT ' +
            '  h.id, h.cantidad, h.precio_unitario, h.total_venta, h.fecha_venta, ' +
            '  p.nombre AS producto, p.codigo_barras AS codigo, ' +
            '  p.imagen_url, p.marca, p.talla, p.color, ' +
            '  u.nombre AS vendedor, ' +
            '  h.tienda_id, t.nombre AS tienda ' +
            'FROM historial_ventas h ' +
            'JOIN productos p ON h.producto_id = p.id ' +
            'JOIN usuarios u ON h.user_id = u.id ' +
            'LEFT JOIN tiendas t ON h.tienda_id = t.id ' +
            where + ' ' +
            'ORDER BY h.fecha_venta DESC;';
        var result = await db.query(query, params);
        res.json(result.rows);
    } catch (error) {
        console.error('Error historial:', error);
        res.status(500).json({ error: 'Error historial ventas' });
    }
});

// ---------------------------------------------------------------------
// 3. CONSULTAR LOG DE ACTIVIDAD (tienda activa + acciones globales)
// ---------------------------------------------------------------------
router.get('/audit-log', authenticateToken, checkAdminRole, async function auditLog(req, res) {
    try {
        var where = req.tiendaId ? 'WHERE l.tienda_id = $1 OR l.tienda_id IS NULL' : '';
        var params = req.tiendaId ? [req.tiendaId] : [];
        var result = await db.query(
            'SELECT l.*, t.nombre AS tienda FROM log_actividad l ' +
            'LEFT JOIN tiendas t ON t.id = l.tienda_id ' +
            where + ' ' +
            'ORDER BY l.fecha_registro DESC LIMIT 100',
            params
        );
        res.json(result.rows);
    } catch (error) {
        console.error('Error audit:', error);
        res.status(500).json({ error: 'Error log auditoría' });
    }
});

module.exports = router;
