# Horarios generales y bloqueos permanentes

## Instalación

Aplicar booking-limits-three.sql una vez si booking_limits todavía no tiene la columna slot. Después aplicar shop-hours.sql y permanent-bans.sql antes de desplegar la API. Se requiere la migración de horarios de barberos. No volver a ejecutar versiones antiguas de reserve_online o agenda_booking_guard.

## Horarios

ADMIN edita la semana completa en Horarios. GET y PUT /api/admin/shop-hours leen y guardan siete filas ordenadas de lunes a domingo. Cada día permite cierre o una franja de al menos 45 minutos en hora argentina. El horario inicial abre de martes a sábado de 10 a 20.

La excepción de fecha reemplaza el horario general. El barbero puede restringir esa apertura mediante sus propias franjas. Las reservas se generan desde el inicio de la intersección en tramos de 45 minutos. La API y PostgreSQL leen shop_day para aplicar las mismas reglas.

Una modificación semanal que deja turnos futuros confirmados fuera de horario se revierte por completo. ADMIN puede agregar excepciones o reprogramar antes de intentar otra vez.

## Bloqueos

Desde /admin/bloqueos un ADMIN puede confirmar el bloqueo permanente del origen de una reserva reciente. El servidor obtiene IP y User-Agent del registro mediante su identificador. La combinación se guarda en booking_bans hasta que el administrador la elimine explícitamente. No se cancelan turnos existentes. El vencimiento y la liberación manual de cupos no afectan el bloqueo.

La API pública devuelve 403 para ese origen y no genera turnos, avisos ni correos. Desbloquear no libera cupos semanales. Las reservas desde ADMIN siguen permitidas. Si cambia la IP o el navegador la combinación puede dejar de coincidir. Dos clientes de una misma red pueden compartir ambos valores.

## Verificación

npm test comprueba permisos, prioridad de excepciones, protección de turnos, liberación de cupos y bloqueo permanente. Las pruebas de navegador ejercitan el guardado semanal y el ciclo de bloqueo, liberación de un cupo y desbloqueo mediante Supabase simulado.
