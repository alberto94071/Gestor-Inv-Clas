// src/components/TiendaSelector.jsx
// Admin: elige con qué tienda trabaja (o "Todas" para consultar).
// Cajero: solo ve el nombre de su tienda.
import React, { useState, useEffect } from 'react';
import { Box, Typography, Select, MenuItem } from '@mui/material';
import { Store } from '@mui/icons-material';
import API from '../api/axiosInstance';

var TiendaSelector = function TiendaSelector(props) {
    var user = props.user;
    var isAdmin = (user && user.rol ? user.rol : '').toLowerCase() === 'admin';

    var tiendasState = useState([]);
    var tiendas = tiendasState[0];
    var setTiendas = tiendasState[1];

    var activa = localStorage.getItem('tiendaActiva') || '1';

    useEffect(function cargarTiendas() {
        API.get('/tiendas', { headers: { Authorization: 'Bearer ' + localStorage.getItem('authToken') } })
            .then(function onOk(res) { setTiendas(res.data || []); })
            .catch(function onErr(err) { console.error('Error cargando tiendas', err); });
    }, []);

    var handleChange = function handleChange(e) {
        localStorage.setItem('tiendaActiva', String(e.target.value));
        // Recargamos para que todas las pantallas vuelvan a pedir sus datos con la nueva tienda
        window.location.reload();
    };

    var nombreTienda = function nombreTienda(id) {
        var t = tiendas.filter(function porId(x) { return String(x.id) === String(id); })[0];
        return t ? t.nombre : (user && user.tienda_nombre) || 'Tienda';
    };

    var boxSx = { px: 2, py: 1.5, borderBottom: '1px solid #2d3748' };

    if (!isAdmin) {
        return (
            <Box sx={boxSx}>
                <Typography variant="caption" sx={{ color: '#a0aec0', display: 'block' }}>Tienda</Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Store fontSize="small" sx={{ color: '#63b3ed' }} />
                    <Typography variant="body2" fontWeight="bold" noWrap>{nombreTienda(activa)}</Typography>
                </Box>
            </Box>
        );
    }

    var activas = tiendas.filter(function soloActivas(t) { return t.activa || String(t.id) === activa; });

    return (
        <Box sx={boxSx}>
            <Typography variant="caption" sx={{ color: '#a0aec0', display: 'block', mb: 0.5 }}>Trabajando en</Typography>
            <Select
                value={tiendas.length ? activa : ''}
                onChange={handleChange}
                size="small"
                fullWidth
                displayEmpty
                renderValue={function render(v) {
                    if (v === '') return 'Cargando...';
                    return v === 'all' ? 'Todas las tiendas' : nombreTienda(v);
                }}
                sx={{
                    color: 'white',
                    bgcolor: '#2d3748',
                    fontSize: '0.9rem',
                    '.MuiOutlinedInput-notchedOutline': { borderColor: '#4a5568' },
                    '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#63b3ed' },
                    '.MuiSvgIcon-root': { color: 'white' }
                }}
            >
                {activas.map(function item(t) {
                    return <MenuItem key={t.id} value={String(t.id)}>{t.nombre}</MenuItem>;
                })}
                <MenuItem value="all">Todas las tiendas (solo consulta)</MenuItem>
            </Select>
            {activa === 'all' && (
                <Typography variant="caption" sx={{ color: '#f6ad55', display: 'block', mt: 0.5 }}>
                    Para vender o cargar stock, elige una tienda.
                </Typography>
            )}
        </Box>
    );
};

export default TiendaSelector;
