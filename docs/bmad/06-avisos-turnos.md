# Avisos por correo al barbero

Aplicar supabase/barber-notifications.sql después de barber-access.sql y antes de publicar. La API usa RESEND_API_KEY y EMAIL_FROM. AUTH_URL define el origen del enlace a /barbero.

- Las reservas públicas y administrativas confirmadas avisan al profesional asignado. Al cambiar fecha, hora o barbero o reactivar el turno se avisa al destinatario actual. Cancelar y editar solo el contacto no genera avisos.
- El servidor consulta booking_recipient con el identificador del turno, barbero, fecha y hora. La función comprueba que la reserva siga confirmada y el profesional activo. Solo service_role puede ejecutarla.
- Con cuenta vinculada se requiere un correo verificado. Sin vínculo se usa el correo opcional cargado por ADMIN en Barberos. Al revocar un vínculo vuelve a usarse ese correo si sigue cargado. Borrarlo si ya no corresponde.
- El mensaje incluye fecha, hora argentina, duración y acceso a la agenda. El correo de destino no se expone en la reserva pública. El aviso funciona con el panel cerrado.
- Un error de entrega no revierte la reserva. El campo emailSent de la API pública solo indica la aceptación del correo del cliente. El envío al profesional se intenta una vez, sin reintentos automáticos.
- Las pruebas locales usan Resend simulado. Verificar la primera entrega autorizada en el registro de Resend tras el despliegue.
