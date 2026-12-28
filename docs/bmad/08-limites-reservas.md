# Límite de reservas públicas

Aplicar supabase/booking-limits.sql antes de publicar. La función reserve_online y la tabla booking_limits se utilizan únicamente en el servidor. La API usa la dirección de origen provista por Vercel y el User-Agent en minúsculas con espacios normalizados. El despliegue presupone que Vercel es el punto de entrada y sobrescribe los encabezados del cliente. No exponer una instancia de Next.js detrás de un proxy que permita elegir la IP.

- La primera reserva web exitosa consume un cupo por combinación de IP y User-Agent durante 168 horas desde la creación, para todos los barberos. Una falla al guardar revierte el consumo.
- Reenviar el mismo formulario para un turno ya confirmado devuelve 422 sin marcarlo como abuso. Otra solicitud válida con la misma combinación devuelve 429 y Retry-After, marca el intento y conserva el vencimiento original. No dispara correos ni eventos de agenda.
- Cancelar o eliminar el turno no reinicia el límite. El administrador puede liberar el cupo en /admin/bloqueos o cargar un turno directamente sin restricciones. Liberar elimina el registro de origen, conserva el turno y permite una nueva reserva.
- Solo ADMIN puede consultar los orígenes vigentes. El vencimiento es automático. Los registros vencidos quedan fuera del listado y se purgan al procesar otra reserva web en una transacción que confirme sus cambios. No se recopilan datos retroactivos.
- La combinación no identifica personas ni dispositivos de forma inequívoca. Una red compartida con navegadores iguales puede generar coincidencias y cambiar de navegador o conexión puede evitar el límite.
- Verificación local mediante npm test, npm run build y npx playwright test --workers=1. En producción comprobar el encabezado real en el panel después de la primera reserva.
