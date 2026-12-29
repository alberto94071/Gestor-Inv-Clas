// src/components/PendingSalesBanner.jsx
// Aviso de ventas guardadas sin internet que aún no llegan al servidor.
import React, { useState, useEffect } from 'react';
import { Alert, Button, Box, Typography, Collapse, IconButton, Tooltip } from '@mui/material';
import { CloudOff, Sync, Delete, ExpandMore, ExpandLess } from '@mui/icons-material';
import {
    listarPendientes, alCambiarPendientes, sincronizarPendientes, descartarPendiente
} from '../utils/ventasPendientes';

var formatQ = function formatQ(n) { return 'Q' + (Number(n) || 0).toFixed(2); };

var PendingSalesBanner = function PendingSalesBanner(props) {
    var isAdmin = props.isAdmin;
    var onSincronizado = props.onSincronizado;

    var listaState = useState(listarPendientes()); var lista = listaState[0]; var setLista = listaState[1];
    var abiertoState = useState(false); var abierto = abiertoState[0]; var setAbierto = abiertoState[1];
    var enviandoState = useState(false); var enviando = enviandoState[0]; var setEnviando = enviandoState[1];

    useEffect(function suscribir() {
        var antes = listarPendientes().length;
        var quitar = alCambiarPendientes(function actualizar() {
            var nueva = listarPendientes();
            setLista(nueva);
            // Si se vació la cola, avisamos para recargar el inventario
            if (nueva.length < antes && onSincronizado) onSincronizado();
            antes = nueva.length;
        });
        return quitar;
    }, []);

    if (lista.length === 0) return null;

    var pendientes = lista.filter(function p(v) { return v.estado === 'pendiente'; });
    var conError = lista.filter(function e(v) { return v.estado === 'error'; });

    var reintentar = function reintentar() {
        setEnviando(true);
        sincronizarPendientes().finally(function fin() { setEnviando(false); });
    };

    var descartar = function descartar(v) {
        var ok = window.confirm(
            '¿Descartar esta venta de ' + formatQ(v.total) + '?\n\n' +
            'No se registrará en el sistema ni se descontará del inventario.\n' +
            'Hazlo solo si la vas a registrar de nuevo a mano.'
        );
        if (ok) descartarPendiente(v.venta_id);
    };

    return (
        <Alert
            severity={conError.length ? 'error' : 'warning'}
            icon={<CloudOff />}
            sx={{ mb: 1, alignItems: 'flex-start' }}
            action={
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    {pendientes.length > 0 && (
                        <Button color="inherit" size="small" startIcon={<Sync />} onClick={reintentar} disabled={enviando}>
                            {enviando ? 'Enviando...' : 'Reintentar'}
                        </Button>
                    )}
                    <IconButton color="inherit" size="small" onClick={function alternar() { setAbierto(!abierto); }}>
                        {abierto ? <ExpandLess /> : <ExpandMore />}
                    </IconButton>
                </Box>
            }
        >
            <Typography variant="body2" fontWeight="bold">
                {pendientes.length > 0 && (pendientes.length === 1 ? '1 venta guardada sin conexión. ' : pendientes.length + ' ventas guardadas sin conexión. ')}
                {pendientes.length > 0 && 'Se enviarán solas cuando vuelva el internet (no se cobrarán dos veces).'}
                {conError.length > 0 && ' ' + conError.length + (conError.length === 1 ? ' venta no se pudo registrar.' : ' ventas no se pudieron registrar.')}
            </Typography>
            <Collapse in={abierto}>
                <Box sx={{ mt: 1 }}>
                    {lista.map(function fila(v) {
                        var hora = new Date(v.fecha_venta).toLocaleString('es-GT', { dateStyle: 'short', timeStyle: 'short' });
                        return (
                            <Box key={v.venta_id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5, borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                                <Typography variant="body2" sx={{ flexGrow: 1 }}>
                                    {hora + ' · ' + v.items.length + ' producto(s) · ' + formatQ(v.total) + ' · ' + (v.vendedor || '')}
                                    {v.estado === 'error' && (
                                        <Typography component="span" variant="body2" sx={{ display: 'block', color: '#c62828' }}>
                                            {'Motivo: ' + (v.error || 'rechazada por el servidor')}
                                        </Typography>
                                    )}
                                    {v.estado === 'pendiente' && v.intentos > 0 && (
                                        <Typography component="span" variant="caption" sx={{ display: 'block' }}>
                                            {'Intentos: ' + v.intentos + (v.error ? ' — ' + v.error : '')}
                                        </Typography>
                                    )}
                                </Typography>
                                {isAdmin && v.estado === 'error' && (
                                    <Tooltip title="Descartar (no se registra)">
                                        <IconButton size="small" color="inherit" onClick={function quitar() { descartar(v); }}><Delete fontSize="small" /></IconButton>
                                    </Tooltip>
                                )}
                            </Box>
                        );
                    })}
                    {conError.length > 0 && (
                        <Typography variant="caption" sx={{ display: 'block', mt: 1 }}>
                            Las ventas con error no se registraron (por ejemplo, porque ya no había stock en el sistema). El producto sí salió de la tienda: revisa el stock y regístrala de nuevo; luego un administrador puede descartarla de esta lista.
                        </Typography>
                    )}
                </Box>
            </Collapse>
        </Alert>
    );
};

export default PendingSalesBanner;
