// src/components/PaymentDialog.jsx
// Ventana de cobro: el cajero escribe (o toca) con cuánto pagó el cliente
// y el sistema calcula el cambio al instante.
import React, { useState, useEffect, useRef } from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField,
    Typography, Box, ToggleButton, ToggleButtonGroup, InputAdornment, CircularProgress
} from '@mui/material';
import { Payments, CreditCard, AccountBalance } from '@mui/icons-material';
import { calcularCambio, formatQ } from '../utils/recibo';

// Billetes de Guatemala más usados
var BILLETES = [5, 10, 20, 50, 100, 200];

var PaymentDialog = function PaymentDialog(props) {
    var open = props.open;
    var total = Number(props.total) || 0;
    var descuento = Number(props.descuento) || 0;
    var loading = props.loading;
    var onClose = props.onClose;
    var onConfirm = props.onConfirm;

    var metodoState = useState('efectivo'); var metodo = metodoState[0]; var setMetodo = metodoState[1];
    var pagoState = useState(''); var pagoCon = pagoState[0]; var setPagoCon = pagoState[1];
    var inputRef = useRef(null);

    // Al abrir: limpiar y poner el cursor en "Pagó con"
    useEffect(function alAbrir() {
        if (open) {
            setMetodo('efectivo');
            setPagoCon('');
            setTimeout(function enfocar() { if (inputRef.current) inputRef.current.focus(); }, 150);
        }
    }, [open]);

    var montoPagado = pagoCon === '' ? 0 : Number(pagoCon);
    var calculo = calcularCambio(total, montoPagado);
    var esEfectivo = metodo === 'efectivo';
    var puedeCobrar = !loading && (!esEfectivo || (pagoCon !== '' && calculo.falta === 0));

    var confirmar = function confirmar() {
        if (!puedeCobrar) return;
        onConfirm(esEfectivo
            ? { metodo: 'efectivo', pagoCon: montoPagado, cambio: calculo.cambio }
            : { metodo: metodo, pagoCon: null, cambio: 0 });
    };

    var handleKeyDown = function handleKeyDown(e) {
        if (e.key === 'Enter' || e.key === 'F9') {
            e.preventDefault();
            confirmar();
        }
    };

    // Solo billetes que alcanzan a cubrir el total (y no demasiados)
    var billetesUtiles = BILLETES.filter(function sirve(b) { return b >= total; }).slice(0, 4);
    if (billetesUtiles.length === 0) billetesUtiles = [Math.ceil(total / 100) * 100];

    return (
        <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="xs" fullWidth onKeyDown={handleKeyDown}>
            <DialogTitle sx={{ fontWeight: 'bold', pb: 1 }}>Cobrar venta</DialogTitle>
            <DialogContent>
                <Box sx={{ textAlign: 'center', bgcolor: '#e3f2fd', borderRadius: 2, py: 1.5, mb: 2 }}>
                    <Typography variant="body2" color="textSecondary">Total a pagar</Typography>
                    <Typography variant="h3" fontWeight="bold" color="primary">{formatQ(total)}</Typography>
                    {descuento > 0 && (
                        <Typography variant="body2" sx={{ color: '#2e7d32', fontWeight: 'bold' }}>
                            El cliente ahorra {formatQ(descuento)}
                        </Typography>
                    )}
                </Box>

                <ToggleButtonGroup
                    value={metodo} exclusive fullWidth size="small" sx={{ mb: 2 }}
                    onChange={function cambiar(e, v) { if (v) setMetodo(v); }}
                >
                    <ToggleButton value="efectivo"><Payments fontSize="small" sx={{ mr: 0.5 }} /> Efectivo</ToggleButton>
                    <ToggleButton value="tarjeta"><CreditCard fontSize="small" sx={{ mr: 0.5 }} /> Tarjeta</ToggleButton>
                    <ToggleButton value="transferencia"><AccountBalance fontSize="small" sx={{ mr: 0.5 }} /> Transf.</ToggleButton>
                </ToggleButtonGroup>

                {esEfectivo && (
                    <>
                        <TextField
                            inputRef={inputRef}
                            label="Pagó con"
                            type="number"
                            fullWidth
                            value={pagoCon}
                            onChange={function escribir(e) { setPagoCon(e.target.value); }}
                            onFocus={function seleccionar(e) { e.target.select(); }}
                            inputProps={{ min: 0, step: '0.01', style: { fontSize: '1.6rem', fontWeight: 'bold' } }}
                            InputProps={{ startAdornment: <InputAdornment position="start">Q</InputAdornment> }}
                        />

                        <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
                            <Button variant="outlined" size="small" onClick={function exacto() { setPagoCon(total.toFixed(2)); }}>
                                Exacto
                            </Button>
                            {billetesUtiles.map(function boton(b) {
                                return (
                                    <Button key={b} variant="outlined" size="small" onClick={function elegir() { setPagoCon(String(b)); }}>
                                        {'Q' + b}
                                    </Button>
                                );
                            })}
                        </Box>

                        <Box sx={{
                            mt: 2, py: 2, borderRadius: 2, textAlign: 'center',
                            bgcolor: calculo.falta > 0 && pagoCon !== '' ? '#ffebee' : '#e8f5e9',
                            border: '2px solid',
                            borderColor: calculo.falta > 0 && pagoCon !== '' ? '#ef9a9a' : '#a5d6a7'
                        }}>
                            {calculo.falta > 0 && pagoCon !== '' ? (
                                <>
                                    <Typography variant="body1" sx={{ color: '#c62828' }}>Falta</Typography>
                                    <Typography variant="h3" fontWeight="bold" sx={{ color: '#c62828' }}>{formatQ(calculo.falta)}</Typography>
                                </>
                            ) : (
                                <>
                                    <Typography variant="body1" sx={{ color: '#2e7d32' }}>Cambio a entregar</Typography>
                                    <Typography variant="h3" fontWeight="bold" sx={{ color: '#1b5e20' }}>
                                        {pagoCon === '' ? '—' : formatQ(calculo.cambio)}
                                    </Typography>
                                </>
                            )}
                        </Box>
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} disabled={loading}>Cancelar</Button>
                <Button
                    variant="contained" color="success" size="large" onClick={confirmar} disabled={!puedeCobrar}
                    sx={{ fontWeight: 'bold', minWidth: 180 }}
                >
                    {loading ? <CircularProgress size={24} color="inherit" /> : 'Confirmar (Enter)'}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default PaymentDialog;
