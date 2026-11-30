// middleware/tienda.js
// Determina en qué tienda está trabajando cada petición (req.tiendaId).
//
// - Admin: elige la tienda con el encabezado X-Tienda-Id (selector del menú).
//          Sin encabezado o con "all" => req.tiendaId = null (todas las tiendas, solo consulta).
// - Cajero / otros roles: SIEMPRE su tienda asignada en la BD. El encabezado se ignora,
//          así nadie puede ver o vender en otra tienda cambiando el frontend.
var db = require('../db/db');

var parseTiendaId = function parseTiendaId(raw) {
    if (raw === undefined || raw === null || raw === '' || raw === 'all') return null;
    var n = parseInt(raw, 10);
    return isNaN(n) ? null : n;
};

var resolveTienda = async function resolveTienda(req) {
    var rol = (req.user && req.user.rol ? req.user.rol : '').toLowerCase();

    if (rol === 'admin') {
        req.tiendaId = parseTiendaId(req.headers['x-tienda-id']);
        return;
    }

    var result = await db.query('SELECT tienda_id FROM usuarios WHERE id = $1', [req.user.userId]);
    var asignada = result.rows[0] ? result.rows[0].tienda_id : null;
    req.tiendaId = asignada || 1;
};

// Para operaciones que mueven stock o dinero: exige una tienda concreta y activa.
var requireTienda = async function requireTienda(req, res, next) {
    if (!req.tiendaId) {
        return res.status(400).json({ error: 'Selecciona una tienda específica en el menú lateral para realizar esta operación.' });
    }
    try {
        var result = await db.query('SELECT activa FROM tiendas WHERE id = $1', [req.tiendaId]);
        if (result.rows.length === 0) return res.status(400).json({ error: 'La tienda seleccionada no existe.' });
        if (!result.rows[0].activa) return res.status(400).json({ error: 'La tienda seleccionada está desactivada.' });
        return next();
    } catch (err) {
        console.error('Error validando tienda:', err);
        return res.status(500).json({ error: 'Error validando la tienda.' });
    }
};

module.exports = {
    resolveTienda: resolveTienda,
    requireTienda: requireTienda
};
