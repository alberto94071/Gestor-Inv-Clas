// src/components/CategorySalesReport.jsx
// Reporte: cuánto se vendió de cada categoría por mes (Q, unidades y %).
import React, { useState, useMemo } from 'react';
import {
    Paper, Box, Typography, FormControl, InputLabel, Select, MenuItem, Divider, Grid,
    Card, CardContent, Table, TableHead, TableRow, TableCell, TableBody, TableContainer,
    LinearProgress, Alert, Chip, ToggleButton, ToggleButtonGroup, Button
} from '@mui/material';
import { Category, EmojiEvents, Wc, Download } from '@mui/icons-material';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Cell
} from 'recharts';
import SizeSalesBreakdown, { normalizarTalla } from './SizeSalesBreakdown';

var COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#ff5722', '#3f51b5', '#e91e63', '#009688', '#795548'];
var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
var MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

var nombreGenero = function nombreGenero(g) {
    if (!g || g === 'General') return 'Sin género';
    return g;
};

// Orden preferido de columnas de género
var ORDEN_GENEROS = ['Hombre', 'Mujer', 'Niño', 'Niña', 'Unisex', 'Bebé', 'Sin género'];
var ordenarGeneros = function ordenarGeneros(a, b) {
    var ia = ORDEN_GENEROS.indexOf(a); var ib = ORDEN_GENEROS.indexOf(b);
    if (ia === -1) ia = 50; if (ib === -1) ib = 50;
    return ia === ib ? a.localeCompare(b) : ia - ib;
};

// Descarga un CSV que Excel abre directamente (con acentos correctos)
var descargarCSV = function descargarCSV(nombreArchivo, filas) {
    var escapar = function escapar(v) {
        var t = v === null || v === undefined ? '' : String(v);
        return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    var contenido = filas.map(function linea(f) { return f.map(escapar).join(','); }).join('\r\n');
    var blob = new Blob(['\uFEFF' + contenido], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

var formatQ = function formatQ(n) {
    return 'Q' + (Number(n) || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

var CategorySalesReport = function CategorySalesReport(props) {
    var salesHistory = props.salesHistory || [];
    var adjustDate = props.adjustDate;
    var hoy = new Date();

    var yearState = useState(hoy.getFullYear()); var year = yearState[0]; var setYear = yearState[1];
    var monthState = useState(hoy.getMonth()); var month = monthState[0]; var setMonth = monthState[1];
    var metricaState = useState('prendas'); var metrica = metricaState[0]; var setMetrica = metricaState[1];

    var datos = useMemo(function calcular() {
        // matriz[categoria] = { total: [12], unidades: [12] }
        var matriz = {};
        var totalesMes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        // Detalle categoría × género × mes (para el desglose por género y el Excel)
        var detalleGenero = {};
        // Detalle categoría × género × talla × mes (solo para el Excel)
        var detalleTalla = {};
        var years = {};
        years[hoy.getFullYear()] = true;

        salesHistory.forEach(function porVenta(sale) {
            var raw = sale.fecha_hora || sale.fecha_venta;
            if (!raw) return;
            var d = adjustDate(raw);
            years[d.getFullYear()] = true;
            if (d.getFullYear() !== year) return;

            var cat = sale.categoria || 'Sin Categoría';
            var m = d.getMonth();
            var cant = parseInt(sale.cantidad, 10) || 0;
            var monto = (parseFloat(sale.precio_unitario) || 0) * cant;

            if (!matriz[cat]) {
                matriz[cat] = { total: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], unidades: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
            }
            matriz[cat].total[m] += monto;
            matriz[cat].unidades[m] += cant;
            totalesMes[m] += monto;

            var gen = nombreGenero(sale.genero);
            var clave = cat + '||' + gen;
            if (!detalleGenero[clave]) {
                detalleGenero[clave] = { categoria: cat, genero: gen, total: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], unidades: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
            }
            detalleGenero[clave].total[m] += monto;
            detalleGenero[clave].unidades[m] += cant;

            var talla = normalizarTalla(sale.talla);
            var claveT = clave + '||' + talla;
            if (!detalleTalla[claveT]) {
                detalleTalla[claveT] = { categoria: cat, genero: gen, talla: talla === 'SIN TALLA' ? 'Sin talla' : talla, total: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], unidades: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
            }
            detalleTalla[claveT].total[m] += monto;
            detalleTalla[claveT].unidades[m] += cant;
        });

        var categorias = Object.keys(matriz).map(function fila(cat) {
            var t = matriz[cat].total;
            var u = matriz[cat].unidades;
            var sumar = function sumar(arr) { return arr.reduce(function s(a, b) { return a + b; }, 0); };
            return { categoria: cat, porMes: t, unidadesPorMes: u, totalAnio: sumar(t), unidadesAnio: sumar(u) };
        });

        // Mes elegido ('all' = todo el año)
        var esAnio = month === 'all';
        var totalPeriodo = esAnio
            ? totalesMes.reduce(function s(a, b) { return a + b; }, 0)
            : totalesMes[month];

        var periodo = categorias
            .map(function enPeriodo(c) {
                var total = esAnio ? c.totalAnio : c.porMes[month];
                var unidades = esAnio ? c.unidadesAnio : c.unidadesPorMes[month];
                return {
                    categoria: c.categoria,
                    total: total,
                    unidades: unidades,
                    porcentaje: totalPeriodo > 0 ? (total / totalPeriodo) * 100 : 0
                };
            })
            .filter(function conVentas(c) { return c.total > 0 || c.unidades > 0; })
            .sort(function porTotal(a, b) { return b.total - a.total; });

        // Categoría que más vendió en cada mes (para resaltar en la tabla anual)
        var topPorMes = totalesMes.map(function top(_, m) {
            var mejor = null;
            categorias.forEach(function cmp(c) {
                if (c.porMes[m] > 0 && (!mejor || c.porMes[m] > mejor.porMes[m])) mejor = c;
            });
            return mejor ? mejor.categoria : null;
        });

        categorias.sort(function porAnio(a, b) { return b.totalAnio - a.totalAnio; });

        // --- Desglose por género del periodo elegido ---
        var detalles = Object.keys(detalleGenero).map(function d(k) { return detalleGenero[k]; });
        var sumaPeriodo = function sumaPeriodo(arr) {
            return esAnio ? arr.reduce(function s(a, b) { return a + b; }, 0) : arr[month];
        };
        var generosSet = {};
        var porCatGen = {};
        detalles.forEach(function acumular(d) {
            var u = sumaPeriodo(d.unidades);
            var q = sumaPeriodo(d.total);
            if (u === 0 && q === 0) return;
            generosSet[d.genero] = true;
            if (!porCatGen[d.categoria]) porCatGen[d.categoria] = {};
            porCatGen[d.categoria][d.genero] = { prendas: u, total: q };
        });
        var generosPeriodo = Object.keys(generosSet).sort(ordenarGeneros);
        var filasGenero = periodo.map(function fila(c) {
            return { categoria: c.categoria, celdas: porCatGen[c.categoria] || {}, prendas: c.unidades, total: c.total };
        });
        var totalesGenero = {};
        generosPeriodo.forEach(function tot(g) {
            totalesGenero[g] = { prendas: 0, total: 0 };
            filasGenero.forEach(function sumar(f) {
                if (f.celdas[g]) {
                    totalesGenero[g].prendas += f.celdas[g].prendas;
                    totalesGenero[g].total += f.celdas[g].total;
                }
            });
        });

        return {
            detalles: detalles,
            detallesTalla: Object.keys(detalleTalla).map(function d(k) { return detalleTalla[k]; }),
            generosPeriodo: generosPeriodo,
            filasGenero: filasGenero,
            totalesGenero: totalesGenero,
            categorias: categorias,
            totalesMes: totalesMes,
            periodo: periodo,
            totalPeriodo: totalPeriodo,
            topPorMes: topPorMes,
            years: Object.keys(years).map(Number).sort(function desc(a, b) { return b - a; })
        };
    }, [salesHistory, year, month]);

    var top = datos.periodo[0];
    var unidadesPeriodo = datos.periodo.reduce(function s(a, c) { return a + c.unidades; }, 0);
    var nombrePeriodo = month === 'all' ? 'todo ' + year : MESES[month] + ' ' + year;

    // Excel del año completo: una fila por mes, categoría y género, más totales del año
    var descargarAnio = function descargarAnio() {
        var ordenar = function ordenar(a, b) {
            return a.categoria.localeCompare(b.categoria) || ordenarGeneros(a.genero, b.genero) || a.talla.localeCompare(b.talla, 'es', { numeric: true });
        };
        var filas = [['Año', 'Mes', 'Categoría', 'Género', 'Talla', 'Prendas', 'Total (Q)']];
        for (var m = 0; m < 12; m++) {
            datos.detallesTalla
                .filter(function conVenta(d) { return d.unidades[m] > 0 || d.total[m] > 0; })
                .sort(ordenar)
                .forEach(function fila(d) {
                    filas.push([year, MESES[m], d.categoria, d.genero, d.talla, d.unidades[m], d.total[m].toFixed(2)]);
                });
        }
        filas.push([]);
        filas.push(['TOTAL DEL AÑO ' + year]);
        filas.push(['Categoría', 'Género', 'Talla', 'Prendas', 'Total (Q)']);
        datos.detallesTalla
            .slice()
            .sort(ordenar)
            .forEach(function fila(d) {
                var u = d.unidades.reduce(function s(a, b) { return a + b; }, 0);
                var q = d.total.reduce(function s(a, b) { return a + b; }, 0);
                if (u > 0 || q > 0) filas.push([d.categoria, d.genero, d.talla, u, q.toFixed(2)]);
            });
        descargarCSV('ventas-por-categoria-genero-talla-' + year + '.csv', filas);
    };

    var celdaGenero = function celdaGenero(c) {
        if (!c || (c.prendas === 0 && c.total === 0)) return '—';
        return metrica === 'prendas' ? String(c.prendas) : formatQ(c.total);
    };

    return (
        <Paper elevation={3} sx={{ p: 3, borderRadius: 4 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 3 }}>
                <Typography variant="h6" sx={{ fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Category color="primary" /> Ventas por Categoría
                </Typography>
                <Box sx={{ display: 'flex', gap: 2 }}>
                    <FormControl size="small" sx={{ minWidth: 110 }}>
                        <InputLabel>Año</InputLabel>
                        <Select value={year} label="Año" onChange={function cambiar(e) { setYear(e.target.value); }}>
                            {datos.years.map(function op(y) { return <MenuItem key={y} value={y}>{y}</MenuItem>; })}
                        </Select>
                    </FormControl>
                    <FormControl size="small" sx={{ minWidth: 160 }}>
                        <InputLabel>Mes</InputLabel>
                        <Select value={month} label="Mes" onChange={function cambiar(e) { setMonth(e.target.value); }}>
                            <MenuItem value="all">Todo el año</MenuItem>
                            {MESES.map(function op(m, i) { return <MenuItem key={i} value={i}>{m}</MenuItem>; })}
                        </Select>
                    </FormControl>
                </Box>
            </Box>
            <Divider sx={{ mb: 3 }} />

            {/* --- RESUMEN DEL PERIODO --- */}
            <Grid container spacing={2} sx={{ mb: 3 }}>
                <Grid size={{ xs: 12, md: 4 }}>
                    <Card variant="outlined" sx={{ borderRadius: 2, bgcolor: '#e3f2fd' }}>
                        <CardContent>
                            <Typography variant="body2" color="textSecondary">{'Vendido en ' + nombrePeriodo}</Typography>
                            <Typography variant="h5" fontWeight="bold" color="primary">{formatQ(datos.totalPeriodo)}</Typography>
                            <Typography variant="caption" color="textSecondary">{unidadesPeriodo + ' prendas'}</Typography>
                        </CardContent>
                    </Card>
                </Grid>
                <Grid size={{ xs: 12, md: 8 }}>
                    <Card variant="outlined" sx={{ borderRadius: 2, bgcolor: '#fff8e1' }}>
                        <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                            <EmojiEvents sx={{ fontSize: 44, color: '#f9a825' }} />
                            <Box>
                                <Typography variant="body2" color="textSecondary">Lo que más se vendió</Typography>
                                {top ? (
                                    <>
                                        <Typography variant="h5" fontWeight="bold">{top.categoria}</Typography>
                                        <Typography variant="body2">
                                            {formatQ(top.total) + ' · ' + top.unidades + ' prendas · ' + top.porcentaje.toFixed(1) + '% del total'}
                                        </Typography>
                                    </>
                                ) : (
                                    <Typography variant="h6">Sin ventas en este periodo</Typography>
                                )}
                            </Box>
                        </CardContent>
                    </Card>
                </Grid>
            </Grid>

            {datos.periodo.length === 0 ? (
                <Alert severity="info" sx={{ mb: 3 }}>{'No hay ventas registradas en ' + nombrePeriodo + '.'}</Alert>
            ) : (
                <Grid container spacing={3} sx={{ mb: 4 }}>
                    {/* --- GRÁFICA --- */}
                    <Grid size={{ xs: 12, lg: 6 }}>
                        <Box sx={{ width: '100%', height: Math.max(220, datos.periodo.length * 48) }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={datos.periodo} layout="vertical" margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                                    <XAxis type="number" tick={{ fontSize: 12 }} />
                                    <YAxis type="category" dataKey="categoria" width={150} tick={{ fontSize: 12 }} />
                                    <RechartsTooltip formatter={function fmt(v) { return [formatQ(v), 'Vendido']; }} contentStyle={{ borderRadius: '12px' }} />
                                    <Bar dataKey="total" radius={[0, 5, 5, 0]} barSize={28}>
                                        {datos.periodo.map(function color(e, i) { return <Cell key={i} fill={COLORS[i % COLORS.length]} />; })}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </Box>
                    </Grid>

                    {/* --- TABLA DEL PERIODO --- */}
                    <Grid size={{ xs: 12, lg: 6 }}>
                        <TableContainer>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        <TableCell sx={{ fontWeight: 'bold' }}>Categoría</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 'bold' }}>Prendas</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 'bold' }}>Vendido</TableCell>
                                        <TableCell sx={{ fontWeight: 'bold', width: '30%' }}>% del total</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {datos.periodo.map(function fila(c, i) {
                                        return (
                                            <TableRow key={c.categoria}>
                                                <TableCell>
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: COLORS[i % COLORS.length] }} />
                                                        {c.categoria}
                                                    </Box>
                                                </TableCell>
                                                <TableCell align="right">{c.unidades}</TableCell>
                                                <TableCell align="right" sx={{ fontWeight: 'bold' }}>{formatQ(c.total)}</TableCell>
                                                <TableCell>
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                        <LinearProgress variant="determinate" value={c.porcentaje}
                                                            sx={{ flexGrow: 1, height: 8, borderRadius: 4 }} />
                                                        <Typography variant="caption" sx={{ minWidth: 42, textAlign: 'right' }}>{c.porcentaje.toFixed(1) + '%'}</Typography>
                                                    </Box>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                    <TableRow>
                                        <TableCell sx={{ fontWeight: 'bold' }}>TOTAL</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 'bold' }}>{unidadesPeriodo}</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 'bold' }}>{formatQ(datos.totalPeriodo)}</TableCell>
                                        <TableCell>100%</TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Grid>
                </Grid>
            )}

            {/* --- DESGLOSE POR GÉNERO --- */}
            {datos.filasGenero.length > 0 && (
                <Box sx={{ mb: 4 }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
                        <Typography variant="subtitle1" fontWeight="bold" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Wc color="primary" /> {'Por género — ' + nombrePeriodo}
                        </Typography>
                        <ToggleButtonGroup size="small" exclusive value={metrica} onChange={function cambiar(e, v) { if (v) setMetrica(v); }}>
                            <ToggleButton value="prendas">Prendas</ToggleButton>
                            <ToggleButton value="total">Quetzales</ToggleButton>
                        </ToggleButtonGroup>
                    </Box>
                    <TableContainer sx={{ overflowX: 'auto' }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 'bold' }}>Categoría</TableCell>
                                    {datos.generosPeriodo.map(function col(g) {
                                        return <TableCell key={g} align="right" sx={{ fontWeight: 'bold' }}>{g}</TableCell>;
                                    })}
                                    <TableCell align="right" sx={{ fontWeight: 'bold' }}>Total</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {datos.filasGenero.map(function fila(f) {
                                    return (
                                        <TableRow key={f.categoria} hover>
                                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{f.categoria}</TableCell>
                                            {datos.generosPeriodo.map(function celda(g) {
                                                var c = f.celdas[g];
                                                var vacia = !c || (c.prendas === 0 && c.total === 0);
                                                return <TableCell key={g} align="right" sx={{ whiteSpace: 'nowrap', color: vacia ? '#bbb' : 'inherit' }}>{celdaGenero(c)}</TableCell>;
                                            })}
                                            <TableCell align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                                {metrica === 'prendas' ? f.prendas : formatQ(f.total)}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 'bold' }}>TOTAL</TableCell>
                                    {datos.generosPeriodo.map(function celda(g) {
                                        return <TableCell key={g} align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{celdaGenero(datos.totalesGenero[g])}</TableCell>;
                                    })}
                                    <TableCell align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                        {metrica === 'prendas' ? unidadesPeriodo : formatQ(datos.totalPeriodo)}
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </TableContainer>
                    {datos.generosPeriodo.indexOf('Sin género') >= 0 && (
                        <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 1 }}>
                            "Sin género" son productos registrados sin género. Puedes asignárselo editándolos en Inventario.
                        </Typography>
                    )}
                </Box>
            )}

            {/* --- DESGLOSE POR TALLA --- */}
            <SizeSalesBreakdown
                salesHistory={salesHistory}
                adjustDate={adjustDate}
                year={year}
                month={month}
                metrica={metrica}
                categorias={datos.periodo.map(function n(c) { return c.categoria; })}
                nombrePeriodo={nombrePeriodo}
            />

            {/* --- TABLA ANUAL: CATEGORÍA × MES --- */}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
                <Typography variant="subtitle1" fontWeight="bold">{'Resumen ' + year + ' por mes'}</Typography>
                <Button variant="outlined" size="small" startIcon={<Download />} onClick={descargarAnio} disabled={datos.detalles.length === 0}>
                    {'Descargar Excel ' + year + ' (categoría, género y talla)'}
                </Button>
            </Box>
            <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mb: 1 }}>
                En verde, la categoría que más vendió cada mes. Haz clic en un mes para ver su detalle arriba.
            </Typography>
            {datos.categorias.length === 0 ? (
                <Alert severity="info">{'No hay ventas registradas en ' + year + '.'}</Alert>
            ) : (
                <TableContainer sx={{ overflowX: 'auto' }}>
                    <Table size="small" sx={{ minWidth: 1100 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={{ fontWeight: 'bold' }}>Categoría</TableCell>
                                {MESES_CORTOS.map(function col(m, i) {
                                    return (
                                        <TableCell key={m} align="right"
                                            onClick={function elegir() { setMonth(i); }}
                                            sx={{ fontWeight: 'bold', cursor: 'pointer', bgcolor: month === i ? '#e3f2fd' : 'inherit' }}>
                                            {m}
                                        </TableCell>
                                    );
                                })}
                                <TableCell align="right" sx={{ fontWeight: 'bold' }}>Total</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {datos.categorias.map(function fila(c) {
                                return (
                                    <TableRow key={c.categoria} hover>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{c.categoria}</TableCell>
                                        {c.porMes.map(function celda(v, i) {
                                            var esTop = datos.topPorMes[i] === c.categoria;
                                            return (
                                                <TableCell key={i} align="right" sx={{
                                                    whiteSpace: 'nowrap',
                                                    color: v === 0 ? '#bbb' : (esTop ? '#1b5e20' : 'inherit'),
                                                    fontWeight: esTop ? 'bold' : 'normal',
                                                    bgcolor: esTop ? '#e8f5e9' : (month === i ? '#f5faff' : 'inherit')
                                                }}>
                                                    {v === 0 ? '—' : formatQ(v)}
                                                </TableCell>
                                            );
                                        })}
                                        <TableCell align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{formatQ(c.totalAnio)}</TableCell>
                                    </TableRow>
                                );
                            })}
                            <TableRow>
                                <TableCell sx={{ fontWeight: 'bold' }}>TOTAL</TableCell>
                                {datos.totalesMes.map(function celda(v, i) {
                                    return <TableCell key={i} align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{v === 0 ? '—' : formatQ(v)}</TableCell>;
                                })}
                                <TableCell align="right" sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                    <Chip color="primary" size="small" label={formatQ(datos.totalesMes.reduce(function s(a, b) { return a + b; }, 0))} />
                                </TableCell>
                            </TableRow>
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </Paper>
    );
};

export default CategorySalesReport;
