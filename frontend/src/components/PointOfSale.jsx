import React, { useState, useEffect, useRef } from 'react';
// Copias locales para poder seguir vendiendo si se va el internet
const CACHE_INVENTARIO = 'pos_inventario_cache';
const CACHE_TICKET = 'pos_ticket_config_cache';
import { 
    Box, Paper, Typography, TextField, Button, 
    Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
    IconButton, Alert, CircularProgress, Avatar, InputAdornment, Tooltip, Chip
} from '@mui/material';
import { 
    Delete, RemoveCircleOutline, AddCircleOutline, 
    ShoppingCart, Print, RemoveShoppingCart, AdminPanelSettings
} from '@mui/icons-material';
import API from '../api/axiosInstance'; 
import PaymentDialog from './PaymentDialog';
import PendingSalesBanner from './PendingSalesBanner';
import { nuevoIdVenta, enviarVenta, agregarPendiente, clasificarError, mensajeError } from '../utils/ventasPendientes';
import { calcularDescuentos, filaDescuento80mm, totales80mm, notaDescuentoCarta, totalesCarta } from '../utils/recibo';

// Helper moneda
const formatCurrency = (amount) => `Q${Number(amount).toFixed(2)}`;

// URLs de iconos
const ICON_TIKTOK = "https://cdn-icons-png.flaticon.com/512/3046/3046121.png";
const ICON_FB = "https://cdn-icons-png.flaticon.com/512/124/124010.png";
const ICON_IG = "https://cdn-icons-png.flaticon.com/512/2111/2111463.png";
const ICON_WP = "https://cdn-icons-png.flaticon.com/512/733/733585.png";

const PointOfSale = () => {
    // --- ESTADOS ---
    const [inventory, setInventory] = useState([]);
    const [cart, setCart] = useState([]);
    const [barcode, setBarcode] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [successMsg, setSuccessMsg] = useState(null);
    const [ticketConfig, setTicketConfig] = useState({}); 
    
    // Guardar última venta
    const [lastSaleCart, setLastSaleCart] = useState(null);
    const [lastTicketId, setLastTicketId] = useState(null);
    const [lastSalePago, setLastSalePago] = useState(null);

    // Ventana de cobro (Pagó con / Cambio)
    const [pagoOpen, setPagoOpen] = useState(false);

    const inputRef = useRef(null);
    // Candado contra doble clic / doble Enter: solo una venta a la vez
    const enviandoRef = useRef(false);
    const [avisoOffline, setAvisoOffline] = useState(null);

    // =========================================================
    // 🟢 VALIDACIÓN DE ROL (BASADA EN STATSDASHBOARD)
    // =========================================================
    
    // 1. Obtenemos el objeto 'user' del localStorage (Igual que en tu Dashboard)
    const userStr = localStorage.getItem('user');
    let userRole = '';
    let userName = 'Cajero';

    if (userStr) {
        try {
            const userData = JSON.parse(userStr);
            // Extraemos el rol (propiedad 'rol')
            userRole = userData.rol || '';
            userName = userData.nombre || userData.username || 'Usuario';
        } catch (e) {
            console.error("Error al leer datos del usuario", e);
        }
    }

    // 2. Verificamos si es admin (convertimos a minúsculas por si acaso)
    const isAdmin = userRole.toLowerCase() === 'admin';

    // Precio normal (de catálogo) de un ítem del carrito.
    // Carritos guardados antes de este cambio no traen precio_normal: lo buscamos en el inventario.
    const precioNormalDe = (item) => {
        if (item.precio_normal !== undefined && item.precio_normal !== null) return Number(item.precio_normal);
        const prod = inventory.find(p => p.id === item.id);
        return prod ? Number(prod.precio_venta) : Number(item.precio_venta);
    };

    // Descuentos: solo cuenta cuando se vende MÁS BARATO que el precio normal
    const resumenDe = (items) => calcularDescuentos(items.map(item => ({
        normal: precioNormalDe(item),
        vendido: item.precio_venta,
        cantidad: item.qty
    })));

    // Total Dinámico
    const resumen = resumenDe(cart);
    const total = resumen.total;

    // --- 1. CARGA INICIAL ---
    const loadInventory = async () => {
        try {
            const token = localStorage.getItem('authToken');
            const response = await API.get('/inventory/inventory', {
                headers: { Authorization: `Bearer ${token}` }
            });
            setInventory(response.data);
            try { localStorage.setItem(CACHE_INVENTARIO, JSON.stringify(response.data)); } catch (e) { /* sin espacio */ }
        } catch (err) {
            console.error(err);
            // Sin conexión: usamos la última copia del inventario para poder seguir vendiendo
            const cache = localStorage.getItem(CACHE_INVENTARIO);
            if (cache) {
                setInventory(JSON.parse(cache));
                setAvisoOffline('Sin conexión: usando la última copia del inventario. Las ventas se guardarán y se enviarán al volver el internet.');
            } else {
                setError("Error al conectar con el inventario.");
            }
        }
    };

    const fetchTicketConfig = async () => {
        try {
            const token = localStorage.getItem('authToken');
            const res = await API.get('/inventory/config/ticket', { headers: { Authorization: `Bearer ${token}` } });
            setTicketConfig(res.data || {});
            try { localStorage.setItem(CACHE_TICKET, JSON.stringify(res.data || {})); } catch (e) { /* sin espacio */ }
        } catch (e) {
            console.error("Error cargando config ticket", e);
            const cache = localStorage.getItem(CACHE_TICKET);
            if (cache) setTicketConfig(JSON.parse(cache));
        }
    };

    useEffect(() => {
        loadInventory();
        fetchTicketConfig(); 
        focusInput();
        
        const savedCart = localStorage.getItem('pos_persistent_cart');
        let finalCart = savedCart ? JSON.parse(savedCart) : [];

        const incomingTempCart = localStorage.getItem('pos_cart_temp');
        if (incomingTempCart) {
            try {
                const newItems = JSON.parse(incomingTempCart);
                if (Array.isArray(newItems) && newItems.length > 0) {
                    newItems.forEach(newItem => {
                        const existingIndex = finalCart.findIndex(item => item.id === newItem.id);
                        if (existingIndex >= 0) {
                            finalCart[existingIndex].qty += newItem.qty;
                        } else {
                            finalCart.push(newItem);
                        }
                    });
                    setSuccessMsg("Productos agregados desde el Inventario");
                    localStorage.removeItem('pos_cart_temp');
                }
            } catch (e) { console.error(e); }
        }
        setCart(finalCart);
    }, []);

    useEffect(() => {
        localStorage.setItem('pos_persistent_cart', JSON.stringify(cart));
    }, [cart]);

    const focusInput = () => {
        setTimeout(() => { if (inputRef.current) inputRef.current.focus(); }, 100);
    };

    // --- LÓGICA DE CARRITO ---
    const addProductToCart = (code) => {
        setError(null);
        setSuccessMsg(null);
        const product = inventory.find(p => p.codigo_barras === code);
        
        if (!product) { setError("Producto no encontrado."); return; }
        if (product.cantidad <= 0) { setError(`¡Sin stock de ${product.nombre}!`); return; }

        const existingItem = cart.find(item => item.id === product.id);
        if (existingItem) {
            updateQuantity(existingItem.id, existingItem.qty + 1, product.cantidad);
        } else {
            const precioEfectivo = product.precio_oferta ? Number(product.precio_oferta) : Number(product.precio_venta);
            setCart([...cart, { ...product, precio_normal: Number(product.precio_venta), precio_venta: precioEfectivo, qty: 1 }]);
        }
    };

    const updateQuantity = (id, newQty, maxStock) => {
        if (newQty < 1) return;
        if (newQty > maxStock) { setError(`Stock insuficiente. Máx: ${maxStock}`); return; }
        setError(null);
        setCart(cart.map(item => item.id === id ? { ...item, qty: newQty } : item));
        focusInput();
    };

    const updatePrice = (id, newPrice) => {
        // Doble validación: solo permitimos cambiar si es admin
        if (!isAdmin) return; 
        setCart(cart.map(item => item.id === id ? { ...item, precio_venta: newPrice } : item));
    };

    const removeFromCart = (id) => setCart(cart.filter(item => item.id !== id));
    
    const handleScan = (e) => {
        if (e.key === 'Enter') {
            addProductToCart(barcode.trim());
            setBarcode(''); 
        }
    };

    const handleCancelSale = () => {
        if (cart.length === 0) return;
        if (window.confirm("¿Estás seguro de cancelar esta venta?")) {
            setCart([]);
            localStorage.removeItem('pos_persistent_cart');
            setSuccessMsg("Venta cancelada.");
            focusInput();
        }
    };

    // --- PROCESAR VENTA ---
    // 1) COBRAR abre la ventana de pago; 2) al confirmar se registra la venta.
    const handleCheckout = () => {
        if (cart.length === 0 || loading) return;
        setError(null);
        setPagoOpen(true);
    };

    const procesarVenta = async (pago) => {
        if (cart.length === 0) return;
        if (enviandoRef.current) return; // ya se está enviando: ignorar el segundo clic
        enviandoRef.current = true;
        setLoading(true);
        setError(null);

        // Una venta = un código único. Si el internet falla y se reintenta,
        // el servidor reconoce el código y NO la registra dos veces.
        const venta = {
            venta_id: nuevoIdVenta(),
            fecha_venta: new Date().toISOString(),
            vendedor: userName,
            total: total,
            items: cart.map(item => ({
                codigo_barras: item.codigo_barras,
                cantidad: item.qty,
                precio_venta: item.precio_venta,
                nombre: item.nombre
            }))
        };

        let enCola = false;
        try {
            await enviarVenta(venta);
        } catch (err) {
            if (clasificarError(err) === 'rechazada') {
                // El servidor dijo que no (ej. sin stock): no se registró nada, el carrito queda igual
                setError(mensajeError(err));
                setPagoOpen(false);
                setLoading(false);
                enviandoRef.current = false;
                focusInput();
                return;
            }
            // Sin internet / servidor no responde: la venta queda en cola y se enviará sola
            agregarPendiente(venta);
            enCola = true;
        }

        try {
            const currentCart = [...cart];
            const ticketId = Date.now();
            
            // Guardamos el precio normal en cada ítem para poder re-imprimir igual
            const cartConNormal = currentCart.map(item => ({ ...item, precio_normal: precioNormalDe(item) }));
            setLastSaleCart(cartConNormal);
            setLastTicketId(ticketId);
            setLastSalePago(pago);
            setPagoOpen(false);

            // Vaciar el carrito ANTES de imprimir: así no hay forma de volver a cobrar lo mismo
            setCart([]); 
            localStorage.removeItem('pos_persistent_cart');

            const cambioTxt = pago && pago.metodo === 'efectivo' && pago.cambio > 0 ? ` Cambio a entregar: ${formatCurrency(pago.cambio)}` : '';
            if (enCola) {
                // Descontamos de la copia local para no vender lo que ya no hay
                setInventory(prev => {
                    const nuevo = prev.map(p => {
                        const vendido = currentCart.find(i => i.id === p.id);
                        return vendido ? { ...p, cantidad: Number(p.cantidad) - vendido.qty } : p;
                    });
                    try { localStorage.setItem(CACHE_INVENTARIO, JSON.stringify(nuevo)); } catch (e) { /* sin espacio */ }
                    return nuevo;
                });
                setSuccessMsg(`Venta guardada SIN CONEXIÓN. Se enviará sola al volver el internet.${cambioTxt}`);
            } else {
                setSuccessMsg(`¡Venta registrada!${cambioTxt}`);
                loadInventory();
            }

            await handlePrintTicket(cartConNormal, ticketId, userName, pago);
        } finally {
            setLoading(false);
            enviandoRef.current = false;
            focusInput();
        }
    };

    // --- IMPRESIÓN ---
    const handlePrintTicket = async (cartToPrint = cart, ticketId = Date.now(), vendedorName = userName, pago = null) => {
        if (!cartToPrint || cartToPrint.length === 0) return;

        try {
            const config = ticketConfig; 
            const esCarta = (config.tipo_papel || '').toLowerCase() === 'carta';
            
            const printWindow = window.open('', '_blank');
            if (!printWindow) return alert("Permite ventanas emergentes para imprimir.");

            const resumenPrint = resumenDe(cartToPrint);
            const totalPrint = resumenPrint.total;
            const fechaActual = new Date();

            const qrUrl = config.instagram_url 
                ? `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(config.instagram_url)}`
                : '';

            // ================= ESTILOS 80MM =================
            const estilos80mm = `
                <style>
                    @page { size: 80mm auto; margin: 0; }
                    body { 
                        width: 72mm; margin: 0 auto; padding: 5px 2px; 
                        font-family: 'Courier New', Courier, monospace; font-size: 12px; color: #000; 
                    }
                    .center { text-align: center; } 
                    .bold { font-weight: bold; }
                    .divider { border-top: 1px dashed #000; margin: 6px 0; }
                    .info-row { display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 11px; }
                    
                    #logo-img { display: block; margin: 5px auto; width: 40mm; height: auto; object-fit: contain; }
                    
                    .socials-container { margin-top: 10px; padding-top: 5px; border-top: 1px dotted #000; }
                    .social-item-mini { display: flex; align-items: center; justify-content: center; margin-bottom: 3px; font-size: 10px; }
                    .social-icon-mini { width: 14px; height: 14px; margin-right: 5px; vertical-align: middle; }
                    .qr-mini { width: 35mm; height: 35mm; margin: 5px auto 0 auto; display: block; }
                    .wp-icon { width: 12px; height: 12px; vertical-align: middle; margin-right: 4px; }
                    
                    table { width: 100%; border-collapse: collapse; margin-top: 5px; margin-bottom: 5px; font-size: 11px; }
                    th { text-align: left; border-bottom: 1px dashed #000; padding: 3px 0; }
                    td { vertical-align: top; padding: 3px 0; }
                </style>
            `;

            const contenido80mm = `
                <div class="center">
                    ${config.logo_url ? `<img id="logo-img" src="${config.logo_url}" alt="LOGO" />` : ''}
                    <div class="bold" style="font-size: 15px; margin-top: 5px;">${config.nombre_empresa || "POTTER'S STORE"}</div>
                    <div style="font-size: 10px; margin-top: 4px;">${config.direccion || ''}</div>
                    ${config.whatsapp ? `<div style="font-size: 10px; margin-top: 2px;"><img src="${ICON_WP}" class="wp-icon"/>${config.whatsapp}</div>` : ''}
                </div>

                <div class="divider"></div>
                <div class="info-row"><span>FECHA:</span> <span>${fechaActual.toLocaleDateString()}</span></div>
                <div class="info-row"><span>HORA:</span> <span>${fechaActual.toLocaleTimeString()}</span></div>
                <div class="info-row"><span>REF:</span> <span>REF-${ticketId.toString().slice(-6)}</span></div>
                <div class="info-row bold"><span>VENDEDOR:</span> <span>${vendedorName}</span></div>

                <div class="divider"></div>
                <table>
                    <thead><tr><th align="left">PROD</th><th align="center">CANT</th><th align="right">TOTAL</th></tr></thead>
                    <tbody>
                        ${cartToPrint.map((item, i) => `
                            <tr>
                                <td>${item.nombre.substring(0,18)}</td>
                                <td align="center">${item.qty}</td>
                                <td align="right">Q${(Number(item.precio_venta) * item.qty).toFixed(2)}</td>
                            </tr>
                            ${filaDescuento80mm(resumenPrint.detalles[i], item.qty)}
                        `).join('')}
                    </tbody>
                </table>
                
                <div class="divider"></div>
                ${totales80mm(resumenPrint, pago)}
                
                <div class="socials-container center">
                    <div class="bold" style="font-size: 11px; margin-bottom: 4px;">¡SÍGUENOS!</div>
                    <div class="social-item-mini"><img src="${ICON_IG}" class="social-icon-mini"/> <span>@potters_store_</span></div>
                    <div class="social-item-mini"><img src="${ICON_FB}" class="social-icon-mini"/> <span>Potter's store</span></div>
                    <div class="social-item-mini"><img src="${ICON_TIKTOK}" class="social-icon-mini"/> <span>@potters_store</span></div>
                    
                    ${qrUrl ? `<div style="margin-top: 8px;"><img src="${qrUrl}" class="qr-mini"/><div style="font-size: 9px;">Escanea para Instagram</div></div>` : ''}
                </div>

                <div class="divider"></div>
                <div class="center bold" style="margin-top: 10px; font-size: 12px;">${config.mensaje_final || "¡GRACIAS!"}</div>
            `;

            const estilosCarta = `<style>body{font-family:sans-serif;padding:20px;} .header{display:flex;justify-content:space-between;border-bottom:2px solid #000;}</style>`;
            const contenidoCarta = `
                <div class="header"><h1>Recibo de Venta</h1></div>
                <p><strong>Vendedor:</strong> ${vendedorName}</p>
                <p><strong>Fecha:</strong> ${fechaActual.toLocaleString()}</p>
                <table style="width:100%; margin-top:20px;">
                    <thead><tr><th align="left">Producto</th><th>Cant.</th><th align="right">Total</th></tr></thead>
                    <tbody>
                        ${cartToPrint.map((item, i) => `<tr><td>${item.nombre}${notaDescuentoCarta(resumenPrint.detalles[i])}</td><td align="center">${item.qty}</td><td align="right">Q${(item.precio_venta * item.qty).toFixed(2)}</td></tr>`).join('')}
                    </tbody>
                </table>
                <div style="margin-top:20px;">${totalesCarta(resumenPrint, pago)}</div>
            `;

            const html = `<html><head><title>Ticket ${ticketId}</title><style>${esCarta ? estilosCarta : estilos80mm}</style></head><body>${esCarta ? contenidoCarta : contenido80mm}</body></html>`;

            printWindow.document.write(html);
            printWindow.document.close();

            const waitForImagesAndPrint = () => {
                const images = printWindow.document.images;
                const totalImages = images.length;
                let loadedCount = 0;

                if (totalImages === 0) {
                    printWindow.print();
                    printWindow.close();
                    return;
                }

                const checkAllLoaded = () => {
                    loadedCount++;
                    if (loadedCount >= totalImages) {
                        printWindow.focus();
                        printWindow.print();
                        printWindow.close();
                    }
                };

                for (let i = 0; i < totalImages; i++) {
                    if (images[i].complete) {
                        checkAllLoaded();
                    } else {
                        images[i].onload = checkAllLoaded;
                        images[i].onerror = checkAllLoaded;
                    }
                }
            };

            setTimeout(waitForImagesAndPrint, 100);

            setTimeout(() => {
                if (!printWindow.closed) {
                    printWindow.focus();
                    printWindow.print();
                    printWindow.close();
                }
            }, 3000);

        } catch (e) {
            console.error(e);
            alert("No se pudo generar el ticket.");
        }
    };

    // Atajos
    useEffect(() => {
        const handleKeyDown = (event) => {
            if (pagoOpen) return; // La ventana de cobro maneja sus propias teclas
            if (document.activeElement.tagName === 'INPUT' && document.activeElement !== inputRef.current) return;
            if (event.key === 'F2') { event.preventDefault(); if (inputRef.current) inputRef.current.focus(); }
            if (event.key === 'F9') { event.preventDefault(); handleCheckout(); }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [cart, pagoOpen, loading]); 

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', p: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="h4" gutterBottom sx={{ fontWeight: 'bold', color: '#2c3e50' }}>
                    🛒 Punto de Venta
                </Typography>
                
                {/* 🟢 DEBUGGER VISUAL DE ROL (Puedes quitarlo luego) */}
                <Chip 
                    icon={<AdminPanelSettings />} 
                    label={`Usuario: ${userName} | Rol: ${userRole || 'N/A'} `} 
                    color={isAdmin ? "success" : "default"} 
                    variant="outlined" 
                    sx={{ fontWeight: 'bold' }}
                />

                {lastSaleCart && (
                    <Button 
                        startIcon={<Print />} 
                        onClick={() => handlePrintTicket(lastSaleCart, lastTicketId, userName, lastSalePago)}
                        variant="outlined" size="small" color="secondary"
                    >
                        Re-imprimir Ticket
                    </Button>
                )}
            </Box>

            <Box sx={{ display: 'flex', gap: 2, flexGrow: 1, overflow: 'hidden', pb: 1 }}>
                <Paper elevation={3} sx={{ p: 3, flexGrow: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <TextField
                        inputRef={inputRef}
                        autoFocus fullWidth
                        label="Escanear Código (Enter o F2)" variant="outlined"
                        value={barcode} onChange={(e) => setBarcode(e.target.value)} onKeyDown={handleScan}
                        sx={{ mb: 2 }}
                    />
                    
                    <PendingSalesBanner isAdmin={isAdmin} onSincronizado={() => { setAvisoOffline(null); loadInventory(); }} />
                    {avisoOffline && <Alert severity="warning" sx={{ mb: 1 }} onClose={() => setAvisoOffline(null)}>{avisoOffline}</Alert>}
                    {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                    {successMsg && <Alert severity="success" sx={{ mb: 1 }}>{successMsg}</Alert>}
                    
                    <Box sx={{ mt: 1, flexGrow: 1, overflowY: 'auto', pr: 1 }}>
                        {cart.slice().reverse().map((item, index) => (
                            <Box key={index} sx={{ p: 1, borderBottom: '1px solid #eee', display: 'flex', alignItems: 'center', gap: 2 }}>
                                <Avatar src={item.imagen_url} variant="rounded" sx={{ width: 40, height: 40 }}>{item.nombre.charAt(0)}</Avatar>
                                <Box sx={{ flexGrow: 1 }}>
                                    <Typography fontWeight="bold" color="green">{item.nombre}</Typography>
                                    <Typography variant="caption" display="block">{item.qty} x Q{item.precio_venta}</Typography>
                                </Box>
                                <Typography fontWeight="bold">{formatCurrency(item.precio_venta * item.qty)}</Typography>
                            </Box>
                        ))}
                    </Box>
                </Paper>

                <Paper elevation={3} sx={{ p: 2, width: '55%', minWidth: '550px', display: 'flex', flexDirection: 'column', bgcolor: '#f8f9fa', overflow: 'hidden' }}>
                    <Typography variant="h6" sx={{ borderBottom: '1px solid #ccc', pb: 1, flexShrink: 0 }}>Detalle de Venta</Typography>

                    <TableContainer sx={{ flexGrow: 1, overflowY: 'auto' }}>
                        <Table size="small" stickyHeader>
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 'bold' }}>Producto</TableCell>
                                    <TableCell align="center" sx={{ fontWeight: 'bold' }}>Cant.</TableCell>
                                    <TableCell align="center" sx={{ fontWeight: 'bold', width: '100px' }}>Precio</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 'bold' }}>Subtotal</TableCell>
                                    <TableCell></TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {cart.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell>
                                            <Box display="flex" alignItems="center" gap={1}>
                                                <Avatar src={item.imagen_url} sx={{ width: 30, height: 30 }} />
                                                <Box>
                                                    <Typography variant="body2" fontWeight="bold">{item.nombre}</Typography>
                                                    <Typography variant="caption" color="textSecondary">{item.marca} - {item.talla}</Typography>
                                                </Box>
                                            </Box>
                                        </TableCell>
                                        <TableCell align="center">
                                            <Box display="flex" alignItems="center" justifyContent="center">
                                                <IconButton size="small" onClick={() => updateQuantity(item.id, item.qty - 1, item.cantidad)} color="primary"><RemoveCircleOutline /></IconButton>
                                                <Typography sx={{ mx: 1, fontWeight: 'bold', minWidth: '20px', textAlign: 'center' }}>{item.qty}</Typography>
                                                <IconButton size="small" onClick={() => updateQuantity(item.id, item.qty + 1, item.cantidad)} color="primary"><AddCircleOutline /></IconButton>
                                            </Box>
                                        </TableCell>
                                        <TableCell align="center">
                                            {/* 🟢 CONDICIÓN: Verifica si es Admin usando la nueva lógica */}
                                            {isAdmin ? (
                                                <TextField 
                                                    type="number" variant="standard"
                                                    value={item.precio_venta}
                                                    onChange={(e) => updatePrice(item.id, e.target.value)}
                                                    InputProps={{
                                                        startAdornment: <InputAdornment position="start" sx={{mr:0}}><Typography variant="caption">Q</Typography></InputAdornment>,
                                                        disableUnderline: true,
                                                        style: { fontWeight: 'bold', color: '#2e7d32', fontSize: '14px' }
                                                    }}
                                                    sx={{ width: '70px' }}
                                                    onClick={(e) => e.target.select()}
                                                />
                                            ) : (
                                                <Typography sx={{ fontWeight: 'bold', color: '#2e7d32', fontSize: '14px', py: 1 }}>
                                                    {formatCurrency(item.precio_venta)}
                                                </Typography>
                                            )}
                                        </TableCell>
                                        <TableCell align="right">
                                            {formatCurrency(item.precio_venta * item.qty)}
                                            {(() => {
                                                const normal = precioNormalDe(item);
                                                if (!(normal > Number(item.precio_venta))) return null;
                                                return (
                                                    <Box>
                                                        <Typography variant="caption" sx={{ textDecoration: 'line-through', color: '#999', display: 'block' }}>
                                                            {formatCurrency(normal * item.qty)}
                                                        </Typography>
                                                        <Chip size="small" color="error" variant="outlined"
                                                            label={`-${formatCurrency((normal - Number(item.precio_venta)) * item.qty)}`}
                                                            sx={{ height: 18, fontSize: '0.65rem' }} />
                                                    </Box>
                                                );
                                            })()}
                                        </TableCell>
                                        <TableCell>
                                            <Tooltip title="Eliminar del carrito">
                                                <IconButton size="small" color="error" onClick={() => removeFromCart(item.id)}><Delete /></IconButton>
                                            </Tooltip>
                                        </TableCell>
                                    </TableRow>
                                ))}
                                {cart.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={5} align="center" sx={{ py: 6, color: '#aaa' }}>
                                            <ShoppingCart sx={{ fontSize: 50, opacity: 0.3 }} />
                                            <Typography>Carrito vacío. Escanea productos.</Typography>
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </TableContainer>

                    <Box sx={{ mt: 'auto', pt: 2, borderTop: '2px dashed #ccc', flexShrink: 0 }}>
                        {resumen.descuento > 0 && (
                            <Box sx={{ px: 2, mb: 1 }}>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <Typography color="textSecondary">Precio normal:</Typography>
                                    <Typography color="textSecondary">{formatCurrency(resumen.subtotal)}</Typography>
                                </Box>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <Typography sx={{ color: '#c62828', fontWeight: 'bold' }}>Descuento:</Typography>
                                    <Typography sx={{ color: '#c62828', fontWeight: 'bold' }}>-{formatCurrency(resumen.descuento)}</Typography>
                                </Box>
                            </Box>
                        )}
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2, px: 2 }}>
                            <Typography variant="h4" fontWeight="bold">TOTAL:</Typography>
                            <Typography variant="h4" fontWeight="bold" color="primary">{formatCurrency(total)}</Typography>
                        </Box>
                        
                        <Button 
                            variant="contained" color="success" fullWidth size="large" 
                            onClick={handleCheckout} disabled={loading || cart.length === 0} 
                            sx={{ py: 1.5, fontSize: '1.2rem', fontWeight: 'bold', mb: 1, boxShadow: 3 }}
                        >
                            {loading ? <CircularProgress size={28} color="inherit"/> : 'COBRAR (F9)'}
                        </Button>

                        <Button 
                            variant="outlined" color="error" fullWidth 
                            onClick={handleCancelSale} disabled={cart.length === 0}
                            startIcon={<RemoveShoppingCart />}
                            sx={{ fontWeight: 'bold', border: '2px solid' }}
                        >
                            CANCELAR VENTA
                        </Button>
                    </Box>
                </Paper>
            </Box>

            <PaymentDialog
                open={pagoOpen}
                total={total}
                descuento={resumen.descuento}
                loading={loading}
                onClose={() => { setPagoOpen(false); focusInput(); }}
                onConfirm={procesarVenta}
            />
        </Box>
    );
};

export default PointOfSale;
