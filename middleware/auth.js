// gestor-inventario-ropa/middleware/auth.js
var jwt = require('jsonwebtoken');
var resolveTienda = require('./tienda').resolveTienda;

var authenticateToken = function authenticateToken(req, res, next) {
    var authHeader = req.headers['authorization'];
    // Extrae solo el TOKEN (después de 'Bearer ')
    var token = authHeader && authHeader.split(' ')[1];

    // 1. No hay token (401)
    if (token == null) {
        return res.status(401).json({ error: 'No hay token, permiso denegado.' });
    }

    // 2. Verificar el token (mismo secreto que usa routes/auth.js al firmarlo)
    jwt.verify(token, process.env.JWT_SECRET || 'secreto_super_seguro', function onVerified(err, user) {
        // 3. Token Inválido o Expirado (403)
        if (err) {
            console.error('JWT Verification Error:', err.message);
            return res.status(403).json({ error: 'Token inválido o expirado.' });
        }

        // 4. Token Válido: adjuntar usuario (id, rol, nombre)
        req.user = user;

        // 5. Determinar la tienda de esta petición (req.tiendaId)
        resolveTienda(req)
            .then(function onResolved() { next(); })
            .catch(function onError(e) {
                console.error('Error resolviendo tienda:', e);
                res.status(500).json({ error: 'Error al determinar la tienda.' });
            });
    });
};

module.exports = authenticateToken;
