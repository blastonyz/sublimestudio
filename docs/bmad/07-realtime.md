# Avisos privados de agenda

## Despliegue

1. Requiere roles.sql, multibarber.sql y barber-access.sql ya instalados. Aplicar barber-notifications.sql para el correo y realtime.sql para los avisos desde el editor SQL de Supabase.
2. En Realtime Settings desactivar Allow public access para exigir canales privados en todo el proyecto. Revisar antes si otras aplicaciones comparten el proyecto. El panel usa Broadcast privado. No agregar bookings a la publicación supabase_realtime.
3. Publicar la aplicación con las credenciales actuales. En /admin/accesos vincular cada cuenta verificada con el profesional que corresponde.
4. Abrir dos sesiones distintas y confirmar que aparece En vivo. Activar Sonido con un clic y, si el navegador lo admite, Avisos para notificaciones en segundo plano. Los controles se habilitan por pestaña y se reinician al recargar.

## Alcance

GET /api/realtime entrega a una sesión ADMIN o BARBER su token temporal de Supabase Auth y el canal agenda:<user_id>. El navegador usa el token en memoria para el WebSocket. La política de realtime.messages restringe la lectura al canal personal. Las políticas SELECT se combinan con OR, por lo que hay que evitar otras políticas amplias para broadcast.

El trigger calcula los destinatarios de cada evento a partir de user_roles y barbers. Todos los ADMIN reciben los cambios. BARBER recibe únicamente los de su perfil activo. Una reasignación comunica al profesional anterior la baja con su fecha y hora originales. El nuevo profesional recibe solo el horario actual. Una revocación deja de generar envíos para esa cuenta aunque mantenga el canal abierto.

Los eventos contienen tipo, fecha y hora local. El panel vuelve a consultar la API protegida tras un evento, al suscribirse y al recuperar el foco. Una corrección de contacto refresca la vista en silencio. Al vencer la sesión hay que ingresar otra vez.

## Verificación

- npm test cubre dos barberos, un administrador y la revocación con PostgreSQL local y transporte simulado.
- npm run build y npx playwright test --workers=1 comprueban el protocolo de suscripción privada, la actualización de agenda, el sonido y las notificaciones simuladas en Chrome.
- En producción validar con un turno de prueba autorizado. Comprobar el panel ADMIN, el profesional asignado y la ausencia de avisos en el otro. Con la pestaña cerrada o suspendida no se garantiza la entrega. Los cambios se recuperan al consultar la agenda. El envío por correo funciona por separado.
