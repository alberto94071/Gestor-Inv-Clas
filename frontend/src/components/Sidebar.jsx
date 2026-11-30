
import React from 'react';
import { 
    Drawer, List, ListItem, ListItemIcon, ListItemText, 
    Typography, Box, Divider, Avatar 
} from '@mui/material';
import { 
    Dashboard,      // Icono para Inicio
    Inventory,      // Icono para Inventario
    PointOfSale,    // Icono para POS
    Assessment,     // Icono para Reportes
    People,         // Icono para Usuarios
    History,        // Icono para Auditoría
    ReceiptLong,    // Icono para Personalizar Recibo
    ExitToApp,       // Icono para Salir
    Handyman,
    Sell,           // Icono para Remate
    Store           // Icono para Tiendas
} from '@mui/icons-material';
import TiendaSelector from './TiendaSelector';
import { useNavigate, useLocation } from 'react-router-dom';

// URL del logo proporcionada
const LOGO_URL = "https://res.cloudinary.com/dysps3d7k/image/upload/v1770765995/rtsz9gfye5xiwha8uywz.jpg";

const drawerWidth = 240;

const Sidebar = ({ handleLogout, user }) => {
    const navigate = useNavigate();
    const location = useLocation();

    // 1. Menú Básico (Para todos los usuarios)
    const menuItems = [
        { text: 'Inicio', icon: <Dashboard />, path: '/' },
        { text: 'Inventario', icon: <Inventory />, path: '/inventory' },
        { text: 'Punto de Venta', icon: <PointOfSale />, path: '/pos' },
    ];

    // Remate: visible para admin y cajero (no para empleado)
    if (user?.rol === 'admin' || user?.rol === 'cajero') {
        menuItems.push({ text: 'Remate', icon: <Sell />, path: '/remate' });
    }

    // 2. Menú de Administrador (Se agregan si el rol es admin)
    if (user?.rol === 'admin') {
        menuItems.push({ text: 'Reportes Financieros', icon: <Assessment />, path: '/reports' });
        menuItems.push({ text: 'Tiendas y Traslados', icon: <Store />, path: '/tiendas' });
        menuItems.push({ text: 'Usuarios', icon: <People />, path: '/users' });
        menuItems.push({ text: 'Auditoría', icon: <History />, path: '/audit' });
        // Configuración del Recibo
        menuItems.push({ text: 'Herramientas de Administrador', icon: <Handyman />, path: '/admin-tools' });
    }

    return (
        <Drawer
            variant="permanent"
            sx={{
                width: drawerWidth,
                flexShrink: 0,
                [`& .MuiDrawer-paper`]: { 
                    width: drawerWidth, 
                    boxSizing: 'border-box', 
                    bgcolor: '#1a202c', // Fondo oscuro profesional
                    color: 'white' 
                },
            }}
        >
            {/* 🟢 SECCIÓN DEL LOGO (NUEVO) */}
            <Box 
                sx={{ 
                    p: 3, 
                    display: 'flex', 
                    justifyContent: 'center', 
                    alignItems: 'center',
                    borderBottom: '1px solid #2d3748', // Separador sutil
                    bgcolor: '#131722' // Un tono ligeramente más oscuro para el header del logo
                }}
            >
                <img 
                    src={LOGO_URL} 
                    alt="Logo Empresa" 
                    style={{ 
                        maxWidth: '100%', 
                        height: 'auto', 
                        maxHeight: '80px', // Altura máxima para que no sea gigante
                        borderRadius: '12px', // Bordes redondeados suaves
                        boxShadow: '0 4px 6px rgba(0,0,0,0.3)' // Sombra para dar profundidad
                    }} 
                />
            </Box>

            {/* SECCIÓN PERFIL DE USUARIO */}
            <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 2, borderBottom: '1px solid #2d3748' }}>
                <Avatar sx={{ bgcolor: '#3182ce', width: 40, height: 40 }}>
                    {user?.nombre ? user.nombre.charAt(0).toUpperCase() : 'U'}
                </Avatar>
                <Box sx={{ overflow: 'hidden' }}>
                    <Typography variant="subtitle1" fontWeight="bold" noWrap>
                        {user?.nombre || 'Usuario'}
                    </Typography>
                    <Typography variant="caption" color="gray" sx={{ textTransform: 'capitalize' }}>
                        {user?.rol || 'Rol'}
                    </Typography>
                </Box>
            </Box>

            {/* TIENDA ACTIVA */}
            <TiendaSelector user={user} />

            {/* LISTA DE NAVEGACIÓN */}
            <List sx={{ mt: 2 }}>
                {menuItems.map((item) => (
                    <ListItem 
                        button 
                        key={item.text} 
                        onClick={() => navigate(item.path)}
                        sx={{ 
                            bgcolor: location.pathname === item.path ? '#2d3748' : 'transparent',
                            '&:hover': { bgcolor: '#4a5568' },
                            mb: 1, 
                            mx: 1, 
                            borderRadius: 1,
                            transition: 'background-color 0.2s',
                            cursor: 'pointer'
                        }}
                    >
                        <ListItemIcon sx={{ color: 'white', minWidth: '40px' }}>
                            {item.icon}
                        </ListItemIcon>
                        <ListItemText 
                            primary={item.text} 
                            primaryTypographyProps={{ fontSize: '0.9rem' }} 
                        />
                    </ListItem>
                ))}
            </List>

            {/* BOTÓN CERRAR SESIÓN (Fijo al final) */}
            <Box sx={{ mt: 'auto', p: 2 }}>
                <Divider sx={{ bgcolor: '#4a5568', mb: 2 }} />
                <ListItem 
                    button 
                    onClick={handleLogout} 
                    sx={{ 
                        color: '#fc8181', // Rojo suave para indicar salida
                        borderRadius: 1,
                        cursor: 'pointer',
                        '&:hover': { bgcolor: 'rgba(252, 129, 129, 0.1)' }
                    }}
                >
                    <ListItemIcon sx={{ color: '#fc8181', minWidth: '40px' }}>
                        <ExitToApp />
                    </ListItemIcon>
                    <ListItemText primary="Cerrar Sesión" />
                </ListItem>
            </Box>
        </Drawer>
    );
};

export default Sidebar;
