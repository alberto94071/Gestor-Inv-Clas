// gestor-inventario-ropa/middleware/logMiddleware.js
var db = require('../db/db');

/**
 * Middleware para registrar acciones importantes en la base de datos.
 * @param {string} accionBase - Descripción de la acción base (ej: 'Creación de Producto').
 * @param {string} entidad_afectada - Tabla o recurso afectado (ej: 'productos').
 */
var logActivity = function logActivity(accionBase, entidad_afectada) {
    return function logActivityMiddleware(req, res, next) {
        // Interceptamos el final de la petición para asegurarnos de que la acción fue exitosa
        var originalSend = res.send;

        res.send = function patchedSend(body) {
            // Solo registramos si la respuesta es exitosa (códigos 200-299)
            if (res.statusCode >= 200 && res.statusCode < 300 && req.user) {
                var detalle = req.logDetail ? ': ' + req.logDetail : '';
                var accionFinal = accionBase + detalle;

                db.query(
                    'INSERT INTO log_actividad (user_id, username, rol, accion, entidad_afectada, tienda_id) VALUES ($1, $2, $3, $4, $5, $6)',
                    [req.user.userId, req.user.nombre, req.user.rol, accionFinal, entidad_afectada, req.tiendaId || null]
                ).catch(function onLogError(error) {
                    console.error('Error al registrar actividad en el Log:', error);
                });
            }
            // Volvemos a la función original para enviar la respuesta al cliente
            return originalSend.call(this, body);
        };

        next();
    };
};

module.exports = logActivity;
