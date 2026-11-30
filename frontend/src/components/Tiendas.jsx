// src/components/Tiendas.jsx — Administración de tiendas y traslados de mercadería
import React, { useState, useEffect } from 'react';
import API from '../api/axiosInstance';
import {
    Container, Typography, Paper, Tabs, Tab, Box, Button, Table, TableHead, TableRow,
    TableCell, TableBody, TableContainer, Chip, IconButton, Dialog, DialogTitle,
    DialogContent, DialogActions, TextField, Switch, FormControlLabel, Grid, MenuItem,
    Autocomplete, Alert, Snackbar, CircularProgress
} from '@mui/material';
import { Store, Add, Edit, SwapHoriz, LocalShipping } from '@mui/icons-material';

var authHeader = function authHeader() {
    return { headers: { Authorization: 'Bearer ' + localStorage.getItem('authToken') } };
};

var formatFecha = function formatFecha(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString('es-GT', { timeZone: 'America/Guatemala', dateStyle: 'short', timeStyle: 'short' });
};

var stockEn = function stockEn(producto, tiendaId) {
    if (!producto || !producto.stock_por_tienda) return 0;
    var fila = producto.stock_por_tienda.filter(function porTienda(s) { return String(s.tienda_id) === String(tiendaId); })[0];
    return fila ? fila.cantidad : 0;
};

var etiquetaProducto = function etiquetaProducto(p) {
    if (!p) return '';
    var partes = [p.nombre, p.marca, p.talla, p.color].filter(Boolean);
    return partes.join(' · ') + ' (' + p.codigo_barras + ')';
};

var Tiendas = function Tiendas() {
    var tabState = useState(0); var tab = tabState[0]; var setTab = tabState[1];
    var tiendasState = useState([]); var tiendas = tiendasState[0]; var setTiendas = tiendasState[1];
    var productosState = useState([]); var productos = productosState[0]; var setProductos = productosState[1];
    var trasladosState = useState([]); var traslados = trasladosState[0]; var setTraslados = trasladosState[1];
    var loadingState = useState(true); var loading = loadingState[0]; var setLoading = loadingState[1];
    var toastState = useState({ open: false, msg: '', severity: 'success' }); var toast = toastState[0]; var setToast = toastState[1];

    // Diálogo de tienda
    var dialogState = useState(false); var openDialog = dialogState[0]; var setOpenDialog = dialogState[1];
    var formState = useState({ id: null, nombre: '', direccion: '', telefono: '', activa: true });
    var form = formState[0]; var setForm = formState[1];

    // Formulario de traslado
    var trasladoState = useState({ producto: null, origen: '', destino: '', cantidad: 1, nota: '' });
    var traslado = trasladoState[0]; var setTraslado = trasladoState[1];
    var savingState = useState(false); var saving = savingState[0]; var setSaving = savingState[1];

    var showToast = function showToast(msg, severity) {
        setToast({ open: true, msg: msg, severity: severity || 'success' });
    };

    var cargarTodo = function cargarTodo() {
        return Promise.all([
            API.get('/tiendas', authHeader()),
            API.get('/inventory/inventory', authHeader()),
            API.get('/tiendas/traslados', authHeader())
        ]).then(function onOk(res) {
            setTiendas(res[0].data || []);
            setProductos(res[1].data || []);
            setTraslados(res[2].data || []);
        }).catch(function onErr(err) {
            console.error(err);
            showToast('Error al cargar los datos de tiendas', 'error');
        }).finally(function fin() {
            setLoading(false);
        });
    };

    useEffect(function init() { cargarTodo(); }, []);

    // ---------------- TIENDAS ----------------
    var abrirDialogo = function abrirDialogo(t) {
        if (t) {
            setForm({ id: t.id, nombre: t.nombre || '', direccion: t.direccion || '', telefono: t.telefono || '', activa: t.activa });
        } else {
            setForm({ id: null, nombre: '', direccion: '', telefono: '', activa: true });
        }
        setOpenDialog(true);
    };

    var guardarTienda = function guardarTienda() {
        if (!form.nombre.trim()) {
            showToast('El nombre es obligatorio', 'warning');
            return;
        }
        var req = form.id
            ? API.put('/tiendas/' + form.id, form, authHeader())
            : API.post('/tiendas', form, authHeader());

        req.then(function onOk() {
            showToast(form.id ? 'Tienda actualizada' : 'Tienda creada');
            setOpenDialog(false);
            cargarTodo();
        }).catch(function onErr(err) {
            showToast((err.response && err.response.data && err.response.data.error) || 'Error al guardar', 'error');
        });
    };

    // ---------------- TRASLADOS ----------------
    var tiendasActivas = tiendas.filter(function soloActivas(t) { return t.activa; });
    var disponibleOrigen = traslado.producto && traslado.origen ? stockEn(traslado.producto, traslado.origen) : null;

    var registrarTraslado = function registrarTraslado() {
        if (!traslado.producto || !traslado.origen || !traslado.destino) {
            showToast('Elige producto, tienda de origen y destino', 'warning');
            return;
        }
        if (String(traslado.origen) === String(traslado.destino)) {
            showToast('Origen y destino deben ser distintos', 'warning');
            return;
        }
        var cant = parseInt(traslado.cantidad, 10);
        if (isNaN(cant) || cant <= 0) {
            showToast('La cantidad debe ser mayor a 0', 'warning');
            return;
        }

        setSaving(true);
        API.post('/tiendas/traslados', {
            producto_id: traslado.producto.id,
            tienda_origen: traslado.origen,
            tienda_destino: traslado.destino,
            cantidad: cant,
            nota: traslado.nota
        }, authHeader()).then(function onOk() {
            showToast('Traslado registrado');
            setTraslado({ producto: null, origen: traslado.origen, destino: traslado.destino, cantidad: 1, nota: '' });
            cargarTodo();
        }).catch(function onErr(err) {
            showToast((err.response && err.response.data && err.response.data.error) || 'Error al registrar el traslado', 'error');
        }).finally(function fin() {
            setSaving(false);
        });
    };

    if (loading) {
        return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>;
    }

    return (
        <Container maxWidth="lg" sx={{ mt: 4, mb: 6 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
                <Store fontSize="large" color="primary" />
                <Typography variant="h4" fontWeight="bold">Tiendas y Traslados</Typography>
            </Box>

            <Paper sx={{ mb: 3, borderRadius: 2 }}>
                <Tabs value={tab} onChange={function cambiar(e, v) { setTab(v); }} indicatorColor="primary" textColor="primary">
                    <Tab icon={<Store />} label="Tiendas" />
                    <Tab icon={<SwapHoriz />} label="Traslados" />
                </Tabs>
            </Paper>

            {/* ================= TAB TIENDAS ================= */}
            {tab === 0 && (
                <Paper elevation={3} sx={{ p: 3, borderRadius: 4 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                        <Typography variant="h6" fontWeight="bold">Mis tiendas</Typography>
                        <Button variant="contained" startIcon={<Add />} onClick={function nueva() { abrirDialogo(null); }}>
                            Nueva tienda
                        </Button>
                    </Box>
                    <Alert severity="info" sx={{ mb: 2 }}>
                        Todas las tiendas comparten el mismo catálogo de productos y precios. Cada una tiene su propio stock,
                        ventas, cajeros y datos de ticket (configúralo en Herramientas de Administrador con la tienda seleccionada).
                    </Alert>
                    <TableContainer>
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableCell>Tienda</TableCell>
                                    <TableCell>Dirección</TableCell>
                                    <TableCell>Teléfono</TableCell>
                                    <TableCell align="right">Unidades en stock</TableCell>
                                    <TableCell align="right">Usuarios</TableCell>
                                    <TableCell align="center">Estado</TableCell>
                                    <TableCell align="center">Editar</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {tiendas.map(function fila(t) {
                                    return (
                                        <TableRow key={t.id}>
                                            <TableCell sx={{ fontWeight: 'bold' }}>{t.nombre}</TableCell>
                                            <TableCell>{t.direccion || '—'}</TableCell>
                                            <TableCell>{t.telefono || '—'}</TableCell>
                                            <TableCell align="right">{t.unidades_en_stock}</TableCell>
                                            <TableCell align="right">{t.usuarios}</TableCell>
                                            <TableCell align="center">
                                                <Chip size="small" label={t.activa ? 'Activa' : 'Inactiva'} color={t.activa ? 'success' : 'default'} />
                                            </TableCell>
                                            <TableCell align="center">
                                                <IconButton color="primary" onClick={function editar() { abrirDialogo(t); }}><Edit /></IconButton>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </Paper>
            )}

            {/* ================= TAB TRASLADOS ================= */}
            {tab === 1 && (
                <>
                    <Paper elevation={3} sx={{ p: 3, borderRadius: 4, mb: 3 }}>
                        <Typography variant="h6" fontWeight="bold" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                            <LocalShipping color="primary" /> Nuevo traslado
                        </Typography>
                        {tiendasActivas.length < 2 ? (
                            <Alert severity="warning">Necesitas al menos dos tiendas activas para hacer traslados.</Alert>
                        ) : (
                            <Grid container spacing={2}>
                                <Grid size={12}>
                                    <Autocomplete
                                        options={productos}
                                        value={traslado.producto}
                                        getOptionLabel={etiquetaProducto}
                                        isOptionEqualToValue={function igual(a, b) { return a.id === b.id; }}
                                        onChange={function elegir(e, v) { setTraslado(Object.assign({}, traslado, { producto: v })); }}
                                        renderInput={function input(params) {
                                            return <TextField {...params} label="Producto (busca por nombre o código de barras)" />;
                                        }}
                                    />
                                </Grid>
                                <Grid size={{ xs: 12, sm: 4 }}>
                                    <TextField
                                        select fullWidth label="Desde (origen)" value={traslado.origen}
                                        onChange={function cambiar(e) { setTraslado(Object.assign({}, traslado, { origen: e.target.value })); }}
                                        helperText={disponibleOrigen !== null ? 'Disponible: ' + disponibleOrigen : ' '}
                                    >
                                        {tiendasActivas.map(function op(t) {
                                            return <MenuItem key={t.id} value={t.id}>{t.nombre}</MenuItem>;
                                        })}
                                    </TextField>
                                </Grid>
                                <Grid size={{ xs: 12, sm: 4 }}>
                                    <TextField
                                        select fullWidth label="Hacia (destino)" value={traslado.destino}
                                        onChange={function cambiar(e) { setTraslado(Object.assign({}, traslado, { destino: e.target.value })); }}
                                        helperText={traslado.producto && traslado.destino ? 'Tiene: ' + stockEn(traslado.producto, traslado.destino) : ' '}
                                    >
                                        {tiendasActivas.map(function op(t) {
                                            return <MenuItem key={t.id} value={t.id} disabled={String(t.id) === String(traslado.origen)}>{t.nombre}</MenuItem>;
                                        })}
                                    </TextField>
                                </Grid>
                                <Grid size={{ xs: 12, sm: 4 }}>
                                    <TextField
                                        type="number" fullWidth label="Cantidad" value={traslado.cantidad}
                                        inputProps={{ min: 1, max: disponibleOrigen || undefined }}
                                        onChange={function cambiar(e) { setTraslado(Object.assign({}, traslado, { cantidad: e.target.value })); }}
                                    />
                                </Grid>
                                <Grid size={{ xs: 12, sm: 9 }}>
                                    <TextField
                                        fullWidth label="Nota (opcional)" value={traslado.nota}
                                        onChange={function cambiar(e) { setTraslado(Object.assign({}, traslado, { nota: e.target.value })); }}
                                    />
                                </Grid>
                                <Grid size={{ xs: 12, sm: 3 }}>
                                    <Button
                                        fullWidth variant="contained" size="large" sx={{ height: '56px' }}
                                        startIcon={saving ? <CircularProgress size={20} color="inherit" /> : <SwapHoriz />}
                                        disabled={saving} onClick={registrarTraslado}
                                    >
                                        Trasladar
                                    </Button>
                                </Grid>
                            </Grid>
                        )}
                    </Paper>

                    <Paper elevation={3} sx={{ p: 3, borderRadius: 4 }}>
                        <Typography variant="h6" fontWeight="bold" sx={{ mb: 2 }}>Historial de traslados</Typography>
                        {traslados.length === 0 ? (
                            <Alert severity="info">Todavía no hay traslados registrados.</Alert>
                        ) : (
                            <TableContainer sx={{ maxHeight: 500 }}>
                                <Table stickyHeader size="small">
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>Fecha</TableCell>
                                            <TableCell>Producto</TableCell>
                                            <TableCell>Origen → Destino</TableCell>
                                            <TableCell align="right">Cant.</TableCell>
                                            <TableCell>Usuario</TableCell>
                                            <TableCell>Nota</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {traslados.map(function fila(tr) {
                                            return (
                                                <TableRow key={tr.id}>
                                                    <TableCell>{formatFecha(tr.fecha)}</TableCell>
                                                    <TableCell>{etiquetaProducto(Object.assign({}, tr, { nombre: tr.producto }))}</TableCell>
                                                    <TableCell>{tr.origen + ' → ' + tr.destino}</TableCell>
                                                    <TableCell align="right">{tr.cantidad}</TableCell>
                                                    <TableCell>{tr.usuario}</TableCell>
                                                    <TableCell>{tr.nota || ''}</TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )}
                    </Paper>
                </>
            )}

            {/* ================= DIÁLOGO TIENDA ================= */}
            <Dialog open={openDialog} onClose={function cerrar() { setOpenDialog(false); }} fullWidth maxWidth="sm">
                <DialogTitle>{form.id ? 'Editar tienda' : 'Nueva tienda'}</DialogTitle>
                <DialogContent>
                    <TextField label="Nombre" fullWidth margin="dense" value={form.nombre}
                        onChange={function cambiar(e) { setForm(Object.assign({}, form, { nombre: e.target.value })); }} />
                    <TextField label="Dirección" fullWidth margin="dense" value={form.direccion}
                        onChange={function cambiar(e) { setForm(Object.assign({}, form, { direccion: e.target.value })); }} />
                    <TextField label="Teléfono" fullWidth margin="dense" value={form.telefono}
                        onChange={function cambiar(e) { setForm(Object.assign({}, form, { telefono: e.target.value })); }} />
                    {form.id && form.id !== 1 && (
                        <FormControlLabel
                            sx={{ mt: 1 }}
                            control={<Switch checked={form.activa} onChange={function cambiar(e) { setForm(Object.assign({}, form, { activa: e.target.checked })); }} />}
                            label={form.activa ? 'Tienda activa' : 'Tienda desactivada (no se puede vender ni trasladar)'}
                        />
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={function cerrar() { setOpenDialog(false); }}>Cancelar</Button>
                    <Button variant="contained" onClick={guardarTienda}>Guardar</Button>
                </DialogActions>
            </Dialog>

            <Snackbar open={toast.open} autoHideDuration={3500} onClose={function cerrar() { setToast(Object.assign({}, toast, { open: false })); }}>
                <Alert severity={toast.severity}>{toast.msg}</Alert>
            </Snackbar>
        </Container>
    );
};

export default Tiendas;
