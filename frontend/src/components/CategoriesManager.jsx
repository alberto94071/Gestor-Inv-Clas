// src/components/CategoriesManager.jsx
// Categorías y tallas: se eligen géneros con botones y las tallas con grupos listos
// (S–XL, 28–40, niños, calzado...). Ya no hay que escribir ningún formato especial.
import React, { useState, useEffect } from 'react';
import {
    Paper, Typography, Box, TextField, Button, Table, TableBody, TableCell,
    TableHead, TableRow, IconButton, Dialog, DialogTitle, DialogContent, DialogActions,
    Chip, Divider, Alert, Tooltip
} from '@mui/material';
import { Edit, Delete, Add, ContentCopy, ClearAll, CheckCircle } from '@mui/icons-material';
import API from '../api/axiosInstance';

// Géneros que se pueden elegir con un clic (se pueden agregar otros)
var GENEROS_BASE = ['Hombre', 'Mujer', 'Niño', 'Niña', 'Unisex', 'Bebé'];

// Grupos de tallas listos para agregar de un clic
var GRUPOS_TALLAS = [
    { nombre: 'Letras XS–XXL', tallas: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] },
    { nombre: 'Cintura 28–40', tallas: ['28', '30', '32', '34', '36', '38', '40'] },
    { nombre: 'Dama 0–16', tallas: ['0', '2', '4', '6', '8', '10', '12', '14', '16'] },
    { nombre: 'Niños 2–16', tallas: ['2', '4', '6', '8', '10', '12', '14', '16'] },
    { nombre: 'Bebé 0–24M', tallas: ['0-3M', '3-6M', '6-9M', '9-12M', '12-18M', '18-24M'] },
    { nombre: 'Calzado 35–44', tallas: ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44'] },
    { nombre: 'Calzado niño 18–34', tallas: ['18', '20', '22', '24', '26', '28', '30', '32', '34'] },
    { nombre: 'Unitalla', tallas: ['Unitalla'] }
];

// Sugerencia de grupo según el género (solo para resaltar el botón)
var SUGERENCIA = {
    'Hombre': 'Letras XS–XXL', 'Mujer': 'Letras XS–XXL', 'Unisex': 'Letras XS–XXL',
    'Niño': 'Niños 2–16', 'Niña': 'Niños 2–16', 'Bebé': 'Bebé 0–24M'
};

var unir = function unir(actuales, nuevas) {
    var resultado = actuales.slice();
    nuevas.forEach(function agregar(t) {
        if (resultado.indexOf(t) === -1) resultado.push(t);
    });
    return resultado;
};

var resumenTallas = function resumenTallas(lista) {
    if (!lista || lista.length === 0) return 'sin tallas';
    if (lista.length <= 4) return lista.join(', ');
    return lista[0] + ' – ' + lista[lista.length - 1] + ' (' + lista.length + ')';
};

var CategoriesManager = function CategoriesManager(props) {
    var token = props.token;
    var setMsg = props.setMsg;

    var catsState = useState([]); var categories = catsState[0]; var setCategories = catsState[1];
    var openState = useState(false); var openDialog = openState[0]; var setOpenDialog = openState[1];
    var editState = useState(null); var editingCat = editState[0]; var setEditingCat = editState[1];

    // Formulario
    var nombreState = useState(''); var nombre = nombreState[0]; var setNombre = nombreState[1];
    var generosState = useState([]); var generos = generosState[0]; var setGeneros = generosState[1];
    var tallasState = useState({}); var tallas = tallasState[0]; var setTallas = tallasState[1];
    var otroState = useState(''); var otroGenero = otroState[0]; var setOtroGenero = otroState[1];
    var inputsState = useState({}); var inputsTalla = inputsState[0]; var setInputsTalla = inputsState[1];
    var errorState = useState(''); var error = errorState[0]; var setError = errorState[1];

    var headers = { headers: { Authorization: 'Bearer ' + token } };

    var loadCategories = function loadCategories() {
        API.get('/inventory/config/categorias', headers)
            .then(function ok(res) { setCategories(res.data || []); })
            .catch(function fallo(e) { console.error('Error cargando categorías:', e); });
    };

    useEffect(function init() { loadCategories(); }, []);

    var avisar = function avisar(type, text) {
        setMsg({ type: type, text: text });
        setTimeout(function limpiar() { setMsg(null); }, 3000);
    };

    // ---------------- ABRIR / CERRAR ----------------
    var handleOpen = function handleOpen(cat) {
        setError('');
        setOtroGenero('');
        setInputsTalla({});
        if (cat) {
            setEditingCat(cat);
            setNombre(cat.nombre || '');
            setGeneros(Array.isArray(cat.generos) ? cat.generos.slice() : []);
            setTallas(cat.tallas && typeof cat.tallas === 'object' ? JSON.parse(JSON.stringify(cat.tallas)) : {});
        } else {
            setEditingCat(null);
            setNombre('');
            setGeneros([]);
            setTallas({});
        }
        setOpenDialog(true);
    };

    // ---------------- GÉNEROS ----------------
    var toggleGenero = function toggleGenero(g) {
        if (generos.indexOf(g) >= 0) {
            setGeneros(generos.filter(function otro(x) { return x !== g; }));
        } else {
            setGeneros(generos.concat([g]));
            if (!tallas[g]) {
                var copia = Object.assign({}, tallas);
                copia[g] = [];
                setTallas(copia);
            }
        }
    };

    var agregarOtroGenero = function agregarOtroGenero() {
        var g = otroGenero.trim();
        if (!g) return;
        var existente = generos.filter(function igual(x) { return x.toLowerCase() === g.toLowerCase(); })[0];
        if (!existente) toggleGenero(g);
        setOtroGenero('');
    };

    // ---------------- TALLAS ----------------
    var setTallasDe = function setTallasDe(g, lista) {
        var copia = Object.assign({}, tallas);
        copia[g] = lista;
        setTallas(copia);
    };

    var agregarGrupo = function agregarGrupo(g, grupo) {
        setTallasDe(g, unir(tallas[g] || [], grupo.tallas));
    };

    var agregarTallaEscrita = function agregarTallaEscrita(g) {
        var texto = (inputsTalla[g] || '').trim();
        if (!texto) return;
        // Permite escribir varias separadas por coma: "S, M, L"
        var nuevas = texto.split(',').map(function limpiar(t) { return t.trim(); }).filter(Boolean);
        setTallasDe(g, unir(tallas[g] || [], nuevas));
        var inputs = Object.assign({}, inputsTalla);
        inputs[g] = '';
        setInputsTalla(inputs);
    };

    var quitarTalla = function quitarTalla(g, t) {
        setTallasDe(g, (tallas[g] || []).filter(function otra(x) { return x !== t; }));
    };

    var copiarATodos = function copiarATodos(g) {
        var copia = Object.assign({}, tallas);
        generos.forEach(function aplicar(otro) {
            if (otro !== g) copia[otro] = (tallas[g] || []).slice();
        });
        setTallas(copia);
    };

    // ---------------- GUARDAR ----------------
    var handleSave = function handleSave() {
        var nombreLimpio = nombre.trim();
        if (!nombreLimpio) { setError('Escribe el nombre de la categoría.'); return; }
        if (generos.length === 0) { setError('Elige al menos un género.'); return; }

        var repetida = categories.filter(function igual(c) {
            return c.nombre.trim().toLowerCase() === nombreLimpio.toLowerCase() && (!editingCat || c.id !== editingCat.id);
        })[0];
        if (repetida) { setError('Ya existe una categoría llamada "' + repetida.nombre + '".'); return; }

        var sinTallas = generos.filter(function vacio(g) { return !tallas[g] || tallas[g].length === 0; });
        if (sinTallas.length > 0) { setError('Agrega al menos una talla para: ' + sinTallas.join(', ') + '.'); return; }

        // Solo guardamos las tallas de los géneros elegidos
        var tallasFinales = {};
        generos.forEach(function copiar(g) { tallasFinales[g] = tallas[g]; });

        API.post('/inventory/config/categorias', {
            id: editingCat ? editingCat.id : null,
            nombre: nombreLimpio,
            generos: generos,
            tallas: tallasFinales
        }, headers).then(function ok() {
            avisar('success', 'Categoría guardada correctamente');
            setOpenDialog(false);
            loadCategories();
        }).catch(function fallo() {
            setError('Error al guardar la categoría. Intenta de nuevo.');
        });
    };

    var handleDelete = function handleDelete(cat) {
        if (!window.confirm('¿Seguro que deseas eliminar la categoría "' + cat.nombre + '"?\nLos productos ya registrados no se borran; conservan su categoría.')) return;
        API.delete('/inventory/config/categorias/' + cat.id, headers)
            .then(function ok() { avisar('success', 'Categoría eliminada'); loadCategories(); })
            .catch(function fallo() { avisar('error', 'Error al eliminar'); });
    };

    var renombrando = editingCat && nombre.trim() && nombre.trim() !== editingCat.nombre;
    var generosExtra = generos.filter(function noBase(g) { return GENEROS_BASE.indexOf(g) === -1; });

    return (
        <Paper sx={{ p: 3, mb: 3, borderRadius: 3 }}>
            <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
                <Typography variant="h6" fontWeight="bold">🏷️ Gestión de Categorías y Tallas</Typography>
                <Button variant="contained" color="primary" startIcon={<Add />} onClick={function nueva() { handleOpen(null); }}>
                    Nueva Categoría
                </Button>
            </Box>
            <Divider sx={{ mb: 2 }} />

            <Table size="small">
                <TableHead>
                    <TableRow>
                        <TableCell><strong>Categoría</strong></TableCell>
                        <TableCell><strong>Géneros y tallas</strong></TableCell>
                        <TableCell align="right"><strong>Acciones</strong></TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {categories.map(function fila(cat) {
                        var gs = Array.isArray(cat.generos) ? cat.generos : [];
                        return (
                            <TableRow key={cat.id}>
                                <TableCell sx={{ fontWeight: 'bold' }}>{cat.nombre}</TableCell>
                                <TableCell>
                                    {gs.map(function chip(g) {
                                        var lista = cat.tallas && cat.tallas[g] ? cat.tallas[g] : [];
                                        return (
                                            <Tooltip key={g} title={lista.length ? lista.join(', ') : 'Sin tallas'}>
                                                <Chip label={g + ': ' + resumenTallas(lista)} size="small" sx={{ mr: 0.5, mb: 0.5 }} />
                                            </Tooltip>
                                        );
                                    })}
                                </TableCell>
                                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                    <IconButton color="primary" onClick={function editar() { handleOpen(cat); }}><Edit /></IconButton>
                                    <IconButton color="error" onClick={function borrar() { handleDelete(cat); }}><Delete /></IconButton>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                    {categories.length === 0 && (
                        <TableRow><TableCell colSpan={3} align="center">No hay categorías configuradas.</TableCell></TableRow>
                    )}
                </TableBody>
            </Table>

            {/* ================= DIÁLOGO ================= */}
            <Dialog open={openDialog} onClose={function cerrar() { setOpenDialog(false); }} maxWidth="md" fullWidth>
                <DialogTitle sx={{ fontWeight: 'bold' }}>{editingCat ? 'Editar Categoría' : 'Nueva Categoría'}</DialogTitle>
                <DialogContent dividers>
                    {/* PASO 1 */}
                    <Typography variant="subtitle2" fontWeight="bold" sx={{ mb: 1 }}>1. Nombre</Typography>
                    <TextField
                        fullWidth autoFocus
                        label="Nombre de la categoría"
                        placeholder="Ej: Pantalones, Shorts, Gorras"
                        value={nombre}
                        onChange={function escribir(e) { setNombre(e.target.value); setError(''); }}
                    />
                    {renombrando && (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                            {'Los productos que ya tienen la categoría "' + editingCat.nombre + '" la conservarán con ese nombre. Revísalos en Inventario si quieres que pasen a "' + nombre.trim() + '".'}
                        </Alert>
                    )}

                    {/* PASO 2 */}
                    <Typography variant="subtitle2" fontWeight="bold" sx={{ mt: 3, mb: 1 }}>2. ¿Para quién es? (toca para elegir)</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                        {GENEROS_BASE.concat(generosExtra).map(function boton(g) {
                            var activo = generos.indexOf(g) >= 0;
                            return (
                                <Chip
                                    key={g}
                                    label={g}
                                    icon={activo ? <CheckCircle /> : undefined}
                                    color={activo ? 'primary' : 'default'}
                                    variant={activo ? 'filled' : 'outlined'}
                                    onClick={function alternar() { toggleGenero(g); setError(''); }}
                                    sx={{ fontSize: '0.95rem', py: 2, px: 0.5 }}
                                />
                            );
                        })}
                        <TextField
                            size="small" placeholder="Otro..." value={otroGenero} sx={{ width: 130 }}
                            onChange={function escribir(e) { setOtroGenero(e.target.value); }}
                            onKeyDown={function tecla(e) { if (e.key === 'Enter') { e.preventDefault(); agregarOtroGenero(); } }}
                        />
                        {otroGenero.trim() && <Button size="small" onClick={agregarOtroGenero}>Agregar</Button>}
                    </Box>

                    {/* PASO 3 */}
                    {generos.length > 0 && (
                        <>
                            <Typography variant="subtitle2" fontWeight="bold" sx={{ mt: 3, mb: 1 }}>3. Tallas de cada uno</Typography>
                            {generos.map(function bloque(g) {
                                var lista = tallas[g] || [];
                                return (
                                    <Paper key={g} variant="outlined" sx={{ p: 2, mb: 1.5, borderRadius: 2, borderColor: lista.length ? '#c8e6c9' : '#ffcc80' }}>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                            <Typography fontWeight="bold">{g}</Typography>
                                            <Box>
                                                {generos.length > 1 && lista.length > 0 && (
                                                    <Button size="small" startIcon={<ContentCopy />} onClick={function copiar() { copiarATodos(g); }}>
                                                        Usar estas tallas en todos
                                                    </Button>
                                                )}
                                                {lista.length > 0 && (
                                                    <Button size="small" color="inherit" startIcon={<ClearAll />} onClick={function vaciar() { setTallasDe(g, []); }}>
                                                        Limpiar
                                                    </Button>
                                                )}
                                            </Box>
                                        </Box>

                                        {/* Tallas actuales */}
                                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1.5, minHeight: 32 }}>
                                            {lista.length === 0 && (
                                                <Typography variant="body2" color="textSecondary" sx={{ py: 0.5 }}>
                                                    Todavía no hay tallas. Toca un grupo de abajo o escribe una.
                                                </Typography>
                                            )}
                                            {lista.map(function talla(t) {
                                                return <Chip key={t} label={t} color="success" variant="outlined" onDelete={function quitar() { quitarTalla(g, t); }} />;
                                            })}
                                        </Box>

                                        {/* Grupos listos */}
                                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
                                            {GRUPOS_TALLAS.map(function grupo(gr) {
                                                var sugerido = SUGERENCIA[g] === gr.nombre;
                                                return (
                                                    <Tooltip key={gr.nombre} title={gr.tallas.join(', ')}>
                                                        <Chip
                                                            label={(sugerido ? '★ ' : '+ ') + gr.nombre}
                                                            size="small"
                                                            variant="outlined"
                                                            color={sugerido ? 'primary' : 'default'}
                                                            sx={sugerido ? { fontWeight: 'bold', borderWidth: 2 } : undefined}
                                                            onClick={function agregar() { agregarGrupo(g, gr); setError(''); }}
                                                        />
                                                    </Tooltip>
                                                );
                                            })}
                                        </Box>

                                        {/* Escribir una talla */}
                                        <Box sx={{ display: 'flex', gap: 1 }}>
                                            <TextField
                                                size="small" fullWidth
                                                placeholder="Escribe una talla y presiona Enter (ej: 3XL, o varias: 42, 44)"
                                                value={inputsTalla[g] || ''}
                                                onChange={function escribir(e) {
                                                    var inputs = Object.assign({}, inputsTalla);
                                                    inputs[g] = e.target.value;
                                                    setInputsTalla(inputs);
                                                }}
                                                onKeyDown={function tecla(e) { if (e.key === 'Enter') { e.preventDefault(); agregarTallaEscrita(g); setError(''); } }}
                                            />
                                            <Button variant="outlined" onClick={function agregar() { agregarTallaEscrita(g); setError(''); }}>Agregar</Button>
                                        </Box>
                                    </Paper>
                                );
                            })}
                        </>
                    )}

                    {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
                </DialogContent>
                <DialogActions sx={{ px: 3, py: 2 }}>
                    <Button onClick={function cerrar() { setOpenDialog(false); }}>Cancelar</Button>
                    <Button variant="contained" color="primary" onClick={handleSave}>Guardar categoría</Button>
                </DialogActions>
            </Dialog>
        </Paper>
    );
};

export default CategoriesManager;
