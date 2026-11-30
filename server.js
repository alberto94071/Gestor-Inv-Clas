var express = require('express');
var dotenv = require('dotenv');
var cors = require('cors');

// --- Cargar variables de entorno ---
dotenv.config();
var PORT = process.env.PORT || 3000;

var db = require('./db/db');
var authRoutes = require('./routes/auth');
var inventoryRoutes = require('./routes/inventory');
var reportRoutes = require('./routes/reports');
var usersRoutes = require('./routes/users');
var tiendasRoutes = require('./routes/tiendas');

// --- Inicializar la aplicación ---
var app = express();

// --- 1. Configuración de CORS ---
// CORS_ORIGIN permite agregar más dominios separados por coma (ej. para pruebas locales).
var allowedOrigins = (process.env.CORS_ORIGIN || 'https://gestor-inv-clas.pages.dev')
    .split(',')
    .map(function trim(o) { return o.trim(); })
    .filter(Boolean);

app.use(cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Tienda-Id']
}));

// --- Middlewares ---
app.use(express.json());

// --- 2. Rutas de la API ---
app.use('/api/auth', authRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/tiendas', tiendasRoutes);

// --- Manejo de la Raíz ---
app.get('/', function root(req, res) {
    res.send('Servidor de Gestión de Inventario de Ropa (Backend activo)');
});

// =====================================================
// RUTA PARA EL CRON-JOB (Keep-Alive)
// cron-job.org despierta al servidor cada 14 min
// =====================================================
app.get('/health', function health(req, res) {
    console.log('Ping de reactivación recibido 🤖');
    res.status(200).send('El servidor está despierto y listo 🚀');
});

// --- 3. Iniciar el Servidor (después de conectar y migrar la BD) ---
db.ready
    .then(function start() {
        app.listen(PORT, function onListen() {
            console.log('Servidor Express corriendo en el puerto: ' + PORT);
        });
    })
    .catch(function onError(err) {
        console.error('❌ Error al conectar/migrar PostgreSQL. El servidor no se inició:', err);
        process.exit(1);
    });
