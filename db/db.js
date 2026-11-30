// db/db.js
var Pool = require('pg').Pool;
require('dotenv').config();

// Detectamos si estamos en producción (Render) verificando si existe la variable DATABASE_URL
var isProduction = !!process.env.DATABASE_URL;

var connectionConfig = {
    // 1. Prioridad: Usar la URL completa de conexión que nos da Render
    connectionString: process.env.DATABASE_URL,

    // 2. SSL: Obligatorio para Render, pero lo desactivamos en local para evitar errores
    ssl: isProduction ? { rejectUnauthorized: false } : false,

    // 3. Respaldo (Fallback): Si no hay connectionString, usa tus variables locales
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
};

var pool = new Pool(connectionConfig);

// =====================================================================
// TRANSACCIONES REALES
// Una transacción debe correr SIEMPRE sobre el mismo cliente (conexión).
// pool.query('BEGIN') no sirve: cada query puede caer en otra conexión.
// =====================================================================
var withTransaction = async function withTransaction(fn) {
    var client = await pool.connect();
    try {
        await client.query('BEGIN');
        var result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (e) { /* ignorar */ }
        throw err;
    } finally {
        client.release();
    }
};

// =====================================================================
// STOCK: sumar (o restar con cantidad negativa) en una tienda.
// Si el producto aún no tiene fila en esa tienda, la crea.
// Usar dentro de withTransaction. Devuelve la nueva cantidad.
// =====================================================================
var sumarStock = async function sumarStock(client, productoId, tiendaId, cantidad) {
    var upd = await client.query(
        'UPDATE inventario SET cantidad = cantidad + $1, ultima_actualizacion = CURRENT_TIMESTAMP ' +
        'WHERE id = (SELECT id FROM inventario WHERE producto_id = $2 AND tienda_id = $3 ORDER BY id LIMIT 1) ' +
        'RETURNING cantidad',
        [cantidad, productoId, tiendaId]
    );
    if (upd.rows.length) return upd.rows[0].cantidad;

    var ins = await client.query(
        'INSERT INTO inventario (producto_id, tienda_id, cantidad) VALUES ($1, $2, $3) RETURNING cantidad',
        [productoId, tiendaId, cantidad]
    );
    return ins.rows[0].cantidad;
};

// Lee (y bloquea) el stock de un producto en una tienda. 0 si no existe la fila.
var leerStockParaActualizar = async function leerStockParaActualizar(client, productoId, tiendaId) {
    var r = await client.query(
        'SELECT cantidad FROM inventario WHERE producto_id = $1 AND tienda_id = $2 ORDER BY id LIMIT 1 FOR UPDATE',
        [productoId, tiendaId]
    );
    return r.rows.length ? r.rows[0].cantidad : 0;
};

// =====================================================================
// MIGRACIONES AUTOMÁTICAS (idempotentes: se pueden correr muchas veces)
// =====================================================================
var DEFAULT_CATS = [
    {
        nombre: 'Playeras / Camisas',
        generos: '["Hombre", "Mujer", "Niño", "Niña", "Unisex"]',
        tallas: '{"Hombre": ["S", "M", "L", "XL"], "Mujer": ["XS", "S", "M", "L", "XL"], "Unisex": ["S", "M", "L"], "Niño": ["2", "4", "6", "8", "10", "12", "14"], "Niña": ["2", "4", "6", "8", "10", "12", "14"]}'
    },
    {
        nombre: 'Pantalones / Jeans',
        generos: '["Hombre", "Mujer", "Niño", "Niña"]',
        tallas: '{"Hombre": ["28", "30", "32", "34", "36", "38"], "Mujer": ["0", "2", "4", "6", "8", "10", "12"], "Niño": ["2", "4", "6", "8", "10", "12", "14"], "Niña": ["2", "4", "6", "8", "10", "12", "14"]}'
    },
    {
        nombre: 'Calzado / Tenis',
        generos: '["Hombre", "Mujer", "Niño", "Niña", "Unisex"]',
        tallas: '{"Hombre": ["38", "39", "40", "41", "42", "43", "44"], "Mujer": ["35", "36", "37", "38", "39", "40"], "Unisex": ["36", "37", "38", "39", "40"], "Niño": ["20", "22", "24", "26", "28", "30", "32"], "Niña": ["20", "22", "24", "26", "28", "30", "32"]}'
    },
    {
        nombre: 'Vestidos / Faldas',
        generos: '["Mujer", "Niña"]',
        tallas: '{"Mujer": ["XS", "S", "M", "L", "XL"], "Niña": ["2", "4", "6", "8", "10", "12", "14"]}'
    },
    {
        nombre: 'Sudaderas / Suéteres',
        generos: '["Hombre", "Mujer", "Niño", "Niña", "Unisex"]',
        tallas: '{"Hombre": ["S", "M", "L", "XL"], "Mujer": ["XS", "S", "M", "L", "XL"], "Unisex": ["S", "M", "L", "XL"], "Niño": ["4", "6", "8", "10", "12", "14"], "Niña": ["4", "6", "8", "10", "12", "14"]}'
    },
    {
        nombre: 'Accesorios',
        generos: '["Hombre", "Mujer", "Unisex"]',
        tallas: '{"Hombre": ["Unitalla"], "Mujer": ["Unitalla"], "Unisex": ["Unitalla"]}'
    }
];

var runBaseMigrations = async function runBaseMigrations() {
    await pool.query(
        'CREATE TABLE IF NOT EXISTS configuracion_categorias (' +
        '  id SERIAL PRIMARY KEY,' +
        '  nombre VARCHAR(100) NOT NULL,' +
        "  generos JSONB NOT NULL DEFAULT '[]'," +
        "  tallas JSONB NOT NULL DEFAULT '{}'" +
        ');'
    );

    await pool.query(
        'ALTER TABLE productos ' +
        "ADD COLUMN IF NOT EXISTS categoria VARCHAR(100) DEFAULT 'Sin Categoría', " +
        "ADD COLUMN IF NOT EXISTS genero VARCHAR(50) DEFAULT 'General', " +
        'ADD COLUMN IF NOT EXISTS imagen_url TEXT, ' +
        'ADD COLUMN IF NOT EXISTS precio_oferta NUMERIC(10,2) NULL;'
    );

    console.log('Verificando categorías por defecto...');
    for (var i = 0; i < DEFAULT_CATS.length; i++) {
        var cat = DEFAULT_CATS[i];
        var exists = await pool.query('SELECT 1 FROM configuracion_categorias WHERE nombre = $1', [cat.nombre]);
        if (exists.rows.length === 0) {
            await pool.query(
                'INSERT INTO configuracion_categorias (nombre, generos, tallas) VALUES ($1, $2, $3)',
                [cat.nombre, cat.generos, cat.tallas]
            );
        }
    }
    console.log('✅ Categorías por defecto verificadas/insertadas.');
};

// ---------------------------------------------------------------------
// MULTI-TIENDA
// La tienda que ya existe queda como id = 1 ("Tienda Principal") y todos
// los datos actuales (stock, ventas, ticket, cajeros) quedan asignados a ella.
// ---------------------------------------------------------------------
var runMultiTiendaMigrations = async function runMultiTiendaMigrations() {
    await withTransaction(async function migrate(client) {
        // 1. Tabla de tiendas
        await client.query(
            'CREATE TABLE IF NOT EXISTS tiendas (' +
            '  id SERIAL PRIMARY KEY,' +
            '  nombre VARCHAR(100) NOT NULL,' +
            '  direccion VARCHAR(255),' +
            '  telefono VARCHAR(50),' +
            '  activa BOOLEAN NOT NULL DEFAULT TRUE,' +
            '  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP' +
            ');'
        );
        await client.query("INSERT INTO tiendas (id, nombre) VALUES (1, 'Tienda Principal') ON CONFLICT (id) DO NOTHING;");
        await client.query("SELECT setval(pg_get_serial_sequence('tiendas', 'id'), GREATEST((SELECT MAX(id) FROM tiendas), 1));");

        // 2. Stock por tienda
        await client.query('ALTER TABLE inventario ADD COLUMN IF NOT EXISTS tienda_id INTEGER NOT NULL DEFAULT 1 REFERENCES tiendas(id);');

        var idxCheck = await client.query("SELECT 1 FROM pg_indexes WHERE tablename = 'inventario' AND indexname = 'inventario_producto_tienda_uk'");
        if (idxCheck.rows.length === 0) {
            // Quitamos cualquier UNIQUE que solo cubra producto_id (impediría tener el producto en 2 tiendas)
            await client.query(
                'DO $$ DECLARE r record; col smallint; BEGIN ' +
                "  SELECT attnum INTO col FROM pg_attribute WHERE attrelid = 'inventario'::regclass AND attname = 'producto_id'; " +
                "  FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = 'inventario'::regclass AND contype = 'u' " +
                '           AND array_length(conkey, 1) = 1 AND conkey[1] = col LOOP ' +
                "    EXECUTE format('ALTER TABLE inventario DROP CONSTRAINT %I', r.conname); " +
                '  END LOOP; ' +
                "  FOR r IN SELECT indexrelid::regclass::text AS idx FROM pg_index WHERE indrelid = 'inventario'::regclass " +
                '           AND indisunique AND NOT indisprimary AND indnatts = 1 AND indkey[0] = col LOOP ' +
                "    EXECUTE 'DROP INDEX ' || r.idx; " +
                '  END LOOP; ' +
                'END $$;'
            );

            // NUNCA borramos datos. Si hubiera filas duplicadas del mismo producto,
            // solo avisamos y no creamos el índice (el sistema funciona igual sin él).
            var dup = await client.query(
                'SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM inventario GROUP BY producto_id, tienda_id HAVING COUNT(*) > 1) d'
            );
            if (dup.rows[0].n > 0) {
                console.warn('⚠️ Hay ' + dup.rows[0].n + ' productos con filas duplicadas en inventario. No se modificó nada; revisar manualmente.');
            } else {
                await client.query('CREATE UNIQUE INDEX inventario_producto_tienda_uk ON inventario (producto_id, tienda_id);');
            }
        }

        // 3. Ventas por tienda
        await client.query('ALTER TABLE historial_ventas ADD COLUMN IF NOT EXISTS tienda_id INTEGER NOT NULL DEFAULT 1 REFERENCES tiendas(id);');
        await client.query('CREATE INDEX IF NOT EXISTS historial_ventas_tienda_fecha_idx ON historial_ventas (tienda_id, fecha_venta);');

        // 4. Auditoría por tienda (NULL = acción global)
        await client.query('ALTER TABLE log_actividad ADD COLUMN IF NOT EXISTS tienda_id INTEGER REFERENCES tiendas(id);');

        // 5. Usuarios con tienda asignada (admin puede quedar en NULL = todas)
        await client.query('ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS tienda_id INTEGER REFERENCES tiendas(id);');
        await client.query("UPDATE usuarios SET tienda_id = 1 WHERE tienda_id IS NULL AND LOWER(rol) <> 'admin';");

        // 6. Configuración de ticket por tienda
        await client.query(
            'CREATE TABLE IF NOT EXISTS configuracion (' +
            '  id SERIAL PRIMARY KEY,' +
            '  nombre_empresa VARCHAR(150),' +
            '  direccion VARCHAR(255),' +
            '  mensaje_final TEXT,' +
            '  whatsapp VARCHAR(50),' +
            '  instagram_url TEXT,' +
            '  logo_url TEXT,' +
            '  tipo_papel VARCHAR(20)' +
            ');'
        );
        await client.query('ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS tienda_id INTEGER REFERENCES tiendas(id);');
        await client.query(
            'UPDATE configuracion SET tienda_id = 1 ' +
            'WHERE tienda_id IS NULL AND id = (SELECT MIN(id) FROM configuracion) ' +
            'AND NOT EXISTS (SELECT 1 FROM configuracion WHERE tienda_id = 1);'
        );
        await client.query('CREATE UNIQUE INDEX IF NOT EXISTS configuracion_tienda_uk ON configuracion (tienda_id);');

        // 7. Traslados entre tiendas
        await client.query(
            'CREATE TABLE IF NOT EXISTS traslados (' +
            '  id SERIAL PRIMARY KEY,' +
            '  producto_id INTEGER NOT NULL REFERENCES productos(id),' +
            '  tienda_origen INTEGER NOT NULL REFERENCES tiendas(id),' +
            '  tienda_destino INTEGER NOT NULL REFERENCES tiendas(id),' +
            '  cantidad INTEGER NOT NULL CHECK (cantidad > 0),' +
            '  user_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,' +
            '  nota VARCHAR(255),' +
            '  fecha TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP' +
            ');'
        );
    });
    console.log('✅ Migración multi-tienda verificada.');
};

var runMigrations = async function runMigrations() {
    await runBaseMigrations();
    await runMultiTiendaMigrations();
    console.log('✅ Migraciones de base de datos verificadas y ejecutadas.');
};

// Promesa que el servidor espera antes de aceptar peticiones
var ready = pool.query('SELECT 1')
    .then(function onConnected() {
        console.log('✅ Conexión exitosa a PostgreSQL!');
        console.log(isProduction ? '✅ Modo: Producción (Render)' : '✅ Modo: Local');
        return runMigrations();
    });

module.exports = {
    query: function query(text, params) { return pool.query(text, params); },
    pool: pool,
    withTransaction: withTransaction,
    sumarStock: sumarStock,
    leerStockParaActualizar: leerStockParaActualizar,
    ready: ready
};
