// src/api/axiosInstance.js
import axios from 'axios';

// URL del backend. Se puede cambiar con VITE_API_URL sin tocar código.
var API = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'https://inventario-pos-api.onrender.com/api',
    headers: {
        'Content-Type': 'application/json',
    },
});

// Tienda activa: el admin la elige en el menú lateral. El backend la usa para
// filtrar stock, ventas, ticket, etc. (a un cajero el backend le impone la suya).
API.interceptors.request.use(function addTienda(config) {
    var tienda = localStorage.getItem('tiendaActiva');
    if (tienda) {
        config.headers['X-Tienda-Id'] = tienda;
    }
    return config;
});

export default API;
