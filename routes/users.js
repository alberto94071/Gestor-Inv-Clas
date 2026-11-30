// backend/routes/users.js
var express = require('express');
var router = express.Router();
var db = require('../db/db');
var bcrypt = require('bcrypt');
var authenticateToken = require('../middleware/auth');
var checkAdminRole = require('../middleware/adminMiddleware');
var logActivity = require('../middleware/logMiddleware');

// Admin puede no tener tienda (= todas). Cualquier otro rol necesita una.
var normalizarTienda = function normalizarTienda(rol, tienda_id) {
    var n = parseInt(tienda_id, 10);
    if (!isNaN(n)) return n;
    return (rol || '').toLowerCase() === 'admin' ? null : 1;
};

// 1. OBTENER USUARIOS
router.get('/', authenticateToken, async function getUsers(req, res) {
    try {
        var result = await db.query(
            'SELECT u.id, u.nombre, u.email, u.rol, u.tienda_id, t.nombre AS tienda ' +
            'FROM usuarios u LEFT JOIN tiendas t ON t.id = u.tienda_id ORDER BY u.id DESC'
        );
        return res.json(result.rows);
    } catch (err) {
        console.error('Error al obtener usuarios:', err.message);
        return res.status(500).json({ error: 'Error al obtener la lista' });
    }
});

// 2. REGISTRAR USUARIO
router.post('/register',
    authenticateToken,
    checkAdminRole,
    function setTarget(req, res, next) {
        req.logDetail = req.body.nombre;
        next();
    },
    logActivity('Registro de Nuevo Usuario', 'usuarios'),
    async function registerUser(req, res) {
        var b = req.body;
        var rol = b.rol || 'cajero';
        try {
            var salt = await bcrypt.genSalt(10);
            var hashedPassword = await bcrypt.hash(b.password, salt);

            var result = await db.query(
                'INSERT INTO usuarios (nombre, email, password_hash, rol, tienda_id) VALUES ($1, $2, $3, $4, $5) ' +
                'RETURNING id, nombre, email, rol, tienda_id',
                [b.nombre, b.email, hashedPassword, rol, normalizarTienda(rol, b.tienda_id)]
            );
            return res.status(201).json({ message: 'Usuario creado', usuario: result.rows[0] });
        } catch (err) {
            if (err.code === '23505') return res.status(400).json({ error: 'El email ya está registrado' });
            return res.status(500).json({ error: 'Error al registrar' });
        }
    }
);

// 3. ACTUALIZAR USUARIO
router.put('/:id',
    authenticateToken,
    checkAdminRole,
    async function setTarget(req, res, next) {
        var user = await db.query('SELECT nombre FROM usuarios WHERE id = $1', [req.params.id]);
        req.logDetail = user.rows[0] ? user.rows[0].nombre : 'ID: ' + req.params.id;
        next();
    },
    logActivity('Edición de Usuario', 'usuarios'),
    async function updateUser(req, res) {
        var id = req.params.id;
        var b = req.body;
        var tiendaId = normalizarTienda(b.rol, b.tienda_id);
        try {
            var query;
            var params;
            if (b.password && b.password.trim() !== '') {
                var salt = await bcrypt.genSalt(10);
                var hashedPassword = await bcrypt.hash(b.password, salt);
                query = 'UPDATE usuarios SET nombre=$1, email=$2, password_hash=$3, rol=$4, tienda_id=$5 WHERE id=$6';
                params = [b.nombre, b.email, hashedPassword, b.rol, tiendaId, id];
            } else {
                query = 'UPDATE usuarios SET nombre=$1, email=$2, rol=$3, tienda_id=$4 WHERE id=$5';
                params = [b.nombre, b.email, b.rol, tiendaId, id];
            }
            await db.query(query, params);
            return res.json({ message: 'Usuario actualizado' });
        } catch (err) {
            if (err.code === '23505') return res.status(400).json({ error: 'El email ya está registrado' });
            return res.status(500).json({ error: 'Error al actualizar' });
        }
    }
);

// 4. ELIMINAR USUARIO
router.delete('/:id',
    authenticateToken,
    checkAdminRole,
    async function setTarget(req, res, next) {
        var user = await db.query('SELECT nombre FROM usuarios WHERE id = $1', [req.params.id]);
        req.logDetail = user.rows[0] ? user.rows[0].nombre : 'ID: ' + req.params.id;
        next();
    },
    logActivity('Eliminación de Usuario', 'usuarios'),
    async function deleteUser(req, res) {
        try {
            await db.query('DELETE FROM usuarios WHERE id = $1', [req.params.id]);
            return res.json({ message: 'Usuario eliminado' });
        } catch (err) {
            if (err.code === '23503') return res.status(400).json({ error: 'No se puede eliminar: el usuario tiene ventas registradas.' });
            return res.status(500).json({ error: 'Error al eliminar' });
        }
    }
);

module.exports = router;
