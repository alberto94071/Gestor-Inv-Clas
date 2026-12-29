// src/components/SizeSalesBreakdown.jsx
// Desglose por talla: para una categoría, cuántas prendas de cada talla se vendieron por género.
// Ej: Pantalones — Hombre: 28 → 3, 30 → 5, 32 → 10 ...
import React, { useState, useEffect, useMemo } from 'react';
import {
    Box, Typography, FormControl, InputLabel, Select, MenuItem, Table, TableHead, TableRow,
    TableCell, TableBody, TableContainer, Alert, Tooltip
} from '@mui/material';
import { Straighten } from '@mui/icons-material';
import API from '../api/axiosInstance';

// Orden natural de tallas de letra
var ORDEN_LETRAS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', 'UNITALLA'];
var ORDEN_GENEROS = ['Hombre', 'Mujer', 'Niño', 'Niña', 'Unisex', 'Bebé', 'Sin género'];

// "l " -> "L", "" -> "Sin talla"
export var normalizarTalla = function normalizarTalla(t) {
    var limpia = (t === null || t === undefined ? '' : String(t)).trim().toUpperCase();
    // Sin letras ni números (ej. ".", "-") = no se registró talla
    if (!/[A-Z0-9ÁÉÍÓÚÑ]/.test(limpia)) return 'SIN TALLA';
    return limpia;
};

export var nombreGenero = function nombreGenero(g) {
    if (!g || g === 'General') return 'Sin género';
    return g;
};

var formatQ = function formatQ(n) {
    return 'Q' + (Number(n) || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

// Orden de respaldo cuando la talla no está en la configuración de la categoría
var compararTallas = function compararTallas(a, b) {
    if (a === 'SIN TALLA') return 1;
    if (b === 'SIN TALLA') return -1;
    var ia = ORDEN_LETRAS.indexOf(a); var ib = ORDEN_LETRAS.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    var na = parseFloat(a); var nb = parseFloat(b);
    var aNum = !isNaN(na) && /^\d/.test(a); var bNum = !isNaN(nb) && /^\d/.test(b);
    if (aNum && bNum) return na - nb || a.localeCompare(b);
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    if (aNum) return -1;
    if (bNum) return 1;
    return a.localeCompare(b);
};

var ordenarGeneros = function ordenarGeneros(a, b) {
    var ia = ORDEN_GENEROS.indexOf(a); var ib = ORDEN_GENEROS.indexOf(b);
    if (ia === -1) ia = 50; if (ib === -1) ib = 50;
    return ia === ib ? a.localeCompare(b) : ia - ib;
};

var SizeSalesBreakdown = function SizeSalesBreakdown(props) {
    var salesHistory = props.salesHistory || [];
    var adjustDate = props.adjustDate;
    var year = props.year;
    var month = props.month;           // 0-11 o 'all'
    var metrica = props.metrica;       // 'prendas' | 'total'
    var categorias = props.categorias || [];   // categorías con ventas en el periodo, de mayor a menor
    var nombrePeriodo = props.nombrePeriodo;

    var catState = useState(''); var categoria = catState[0]; var setCategoria = catState[1];
    var configState = useState([]); var config = configState[0]; var setConfig = configState[1];

    // Configuración de categorías: da el orden "oficial" de las tallas (S, M, L / 28, 30, 32 ...)
    useEffect(function cargarConfig() {
        API.get('/inventory/config/categorias', { headers: { Authorization: 'Bearer ' + localStorage.getItem('authToken') } })
            .then(function ok(res) { setConfig(res.data || []); })
            .catch(function fallo() { setConfig([]); });
    }, []);

    // Si la categoría elegida no tiene ventas en el periodo, usamos la que más vendió
    var categoriaActiva = categorias.indexOf(categoria) >= 0 ? categoria : (categorias[0] || '');

    var tabla = useMemo(function calcular() {
        if (!categoriaActiva) return null;
        var celdas = {};      // celdas[genero][talla] = { prendas, total }
        var tallasSet = {};

        salesHistory.forEach(function porVenta(sale) {
            if ((sale.categoria || 'Sin Categoría') !== categoriaActiva) return;
            var raw = sale.fecha_hora || sale.fecha_venta;
            if (!raw) return;
            var d = adjustDate(raw);
            if (d.getFullYear() !== year) return;
            if (month !== 'all' && d.getMonth() !== month) return;

            var gen = nombreGenero(sale.genero);
            var talla = normalizarTalla(sale.talla);
            var cant = parseInt(sale.cantidad, 10) || 0;
            var monto = (parseFloat(sale.precio_unitario) || 0) * cant;

            tallasSet[talla] = true;
            if (!celdas[gen]) celdas[gen] = {};
            if (!celdas[gen][talla]) celdas[gen][talla] = { prendas: 0, total: 0 };
            celdas[gen][talla].prendas += cant;
            celdas[gen][talla].total += monto;
        });

        // Orden de tallas: primero el de la configuración de la categoría, luego el resto
        var cfg = config.filter(function igual(c) { return c.nombre === categoriaActiva; })[0];
        var ordenCfg = [];
        if (cfg && cfg.tallas) {
            Object.keys(cfg.tallas).forEach(function g(k) {
                (cfg.tallas[k] || []).forEach(function t(x) {
                    var n = normalizarTalla(x);
                    if (ordenCfg.indexOf(n) === -1) ordenCfg.push(n);
                });
            });
        }
        var tallas = Object.keys(tallasSet).sort(function orden(a, b) {
            var ia = ordenCfg.indexOf(a); var ib = ordenCfg.indexOf(b);
            if (ia >= 0 && ib >= 0) {
                // Si ambas son números, el orden numérico es más confiable que el de la config combinada
                var na = parseFloat(a); var nb = parseFloat(b);
                if (!isNaN(na) && !isNaN(nb) && /^\d+$/.test(a) && /^\d+$/.test(b)) return na - nb;
                return ia - ib;
            }
            if (ia >= 0) return -1;
            if (ib >= 0) return 1;
            return compararTallas(a, b);
        });

        var generos = Object.keys(celdas).sort(ordenarGeneros);
        var filas = generos.map(function fila(g) {
            var prendas = 0; var total = 0; var top = null; var empate = false;
            tallas.forEach(function sumar(t) {
                var c = celdas[g][t];
                if (!c) return;
                prendas += c.prendas;
                total += c.total;
                var valor = metrica === 'prendas' ? c.prendas : c.total;
                if (!top || valor > top.valor) { top = { talla: t, valor: valor }; empate = false; }
                else if (valor === top.valor) { empate = true; }
            });
            // Solo resaltamos si una talla gana claramente (sin empates)
            return { genero: g, celdas: celdas[g], prendas: prendas, total: total, top: top && !empate ? top.talla : null };
        });

        var totalesTalla = {};
        tallas.forEach(function tot(t) {
            totalesTalla[t] = { prendas: 0, total: 0 };
            filas.forEach(function sumar(f) {
                if (f.celdas[t]) {
                    totalesTalla[t].prendas += f.celdas[t].prendas;
                    totalesTalla[t].total += f.celdas[t].total;
                }
            });
        });
        var granPrendas = filas.reduce(function s(a, f) { return a + f.prendas; }, 0);
        var granTotal = filas.reduce(function s(a, f) { return a + f.total; }, 0);

        return { tallas: tallas, filas: filas, totalesTalla: totalesTalla, granPrendas: granPrendas, granTotal: granTotal };
    }, [salesHistory, categoriaActiva, year, month, metrica, config]);

    var mostrar = function mostrar(c) {
        if (!c || (c.prendas === 0 && c.total === 0)) return '—';
        return metrica === 'prendas' ? String(c.prendas) : formatQ(c.total);
    };

    if (categorias.length === 0) return null;

    return (
        <Box sx={{ mb: 4 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
                <Typography variant="subtitle1" fontWeight="bold" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Straighten color="primary" /> {'Por talla — ' + nombrePeriodo}
                </Typography>
                <FormControl size="small" sx={{ minWidth: 220 }}>
                    <InputLabel>Categoría</InputLabel>
                    <Select value={categoriaActiva} label="Categoría" onChange={function cambiar(e) { setCategoria(e.target.value); }}>
                        {categorias.map(function op(c) { return <MenuItem key={c} value={c}>{c}</MenuItem>; })}
                    </Select>
                </FormControl>
            </Box>

            {tabla && tabla.filas.length > 0 ? (
                <>
                    <TableContainer sx={{ overflowX: 'auto' }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 'bold' }}>Género</TableCell>
                                    {tabla.tallas.map(function col(t) {
                                        return <TableCell key={t} align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{t === 'SIN TALLA' ? 'Sin talla' : t}</TableCell>;
                                    })}
                                    <TableCell align="right" sx={{ fontWeight: 'bold' }}>Total</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {tabla.filas.map(function fila(f) {
                                    return (
                                        <TableRow key={f.genero} hover>
                                            <TableCell sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{f.genero}</TableCell>
                                            {tabla.tallas.map(function celda(t) {
                                                var c = f.celdas[t];
                                                var vacia = !c || (c.prendas === 0 && c.total === 0);
                                                var esTop = f.top === t && !vacia;
                                                var contenido = (
                                                    <TableCell key={t} align="right" sx={{
                                                        whiteSpace: 'nowrap',
                                                        color: vacia ? '#bbb' : (esTop ? '#1b5e20' : 'inherit'),
                                                        fontWeight: esTop ? 'bold' : 'normal',
                                                        bgcolor: esTop ? '#e8f5e9' : 'inherit'
                                                    }}>
                                                        {mostrar(c)}
                                                    </TableCell>
                                                );
                                                if (vacia) return contenido;
                                                return (
                                                    <Tooltip key={t} title={c.prendas + ' prendas · ' + formatQ(c.total)}>
                                                        {contenido}
                                                    </Tooltip>
                                                );
                                            })}
                                            <TableCell align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                                {metrica === 'prendas' ? f.prendas : formatQ(f.total)}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 'bold' }}>TOTAL</TableCell>
                                    {tabla.tallas.map(function celda(t) {
                                        return <TableCell key={t} align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{mostrar(tabla.totalesTalla[t])}</TableCell>;
                                    })}
                                    <TableCell align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                        {metrica === 'prendas' ? tabla.granPrendas : formatQ(tabla.granTotal)}
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </TableContainer>
                    <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 1 }}>
                        En verde, la talla que más se vendió de cada género (si hay empate no se marca). Pasa el cursor sobre una celda para ver prendas y quetzales.
                    </Typography>
                </>
            ) : (
                <Alert severity="info">{'No hay ventas de ' + categoriaActiva + ' en ' + nombrePeriodo + '.'}</Alert>
            )}
        </Box>
    );
};

export default SizeSalesBreakdown;
